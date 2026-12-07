# -*- coding: utf-8 -*-
"""남구 추가 공공데이터 받기 (건축HUB): 철거멸실관리대장, 건축물대장 총괄표제부, 건축물유지점검 정기점검이력

법정동(대명동·봉덕동·이천동) 단위로 쪽을 넘기며 받아 원본 그대로 data/extra_*.json 에 둔다.
키는 환경변수 DATA_GO_KR_KEY 로만 받고, 주소·예외 글은 찍지 않는다 (키가 들어 있음).
오퍼레이션 이름과 요청변수는 공공데이터포털 각 서비스의 Swagger(오픈API 상세)에서 확인했다 (2026-12-08).
  철거멸실관리대장   ArchPmsHubService/getApDemolExtngMgmRgstInfo   sigunguCd·bjdongCd 필수, startDate·endDate, _type=json
  건축물대장 총괄표제부 BldRgstHubService/getBrRecapTitleInfo        sigunguCd·bjdongCd, _type=json
  유지점검 정기점검이력 MtnChkHubService/getMaintenanceHistory         sigunguCd 필수, bjdongCd, returnType=json
JSON 을 달라고 해도 XML 로 답하는 경우가 있어 XML 도 읽는다.
"""
import csv, json, os, sys, time
import xml.etree.ElementTree as ET
import requests

for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8")
HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(os.path.dirname(HERE), "data")
KEY = (os.environ.get("DATA_GO_KR_KEY") or "").strip()
BASE = "https://apis.data.go.kr/1613000/"

def dongs():
    out = {}
    with open(os.path.join(DATA, "bldginfo_남구.csv"), encoding="utf-8-sig") as f:
        for r in csv.DictReader(f):
            p = r.get("pnu") or r.get("PNU") or ""
            if len(p) >= 10:
                out[p[:10]] = out.get(p[:10], 0) + 1
    return sorted(out)

# 서비스마다 응답 형식 변수 이름이 다르다 (둘 다 보내면 XML 로 답하는 서비스가 있음)
TYPE_PARAM = {"ArchPmsHubService": "_type", "BldRgstHubService": "_type", "MtnChkHubService": "returnType"}

def xml_to_json(text):
    """공공데이터포털 XML 응답 → JSON 응답과 같은 모양 {response:{header, body:{items:{item:[...]}, totalCount}}}"""
    root = ET.fromstring(text)
    head = {c.tag: (c.text or "") for c in (root.find("header") if root.find("header") is not None else [])}
    body = root.find("body")
    items, total = [], 0
    if body is not None:
        its = body.find("items")
        if its is not None:
            items = [{c.tag: (c.text or "").strip() for c in it} for it in its.findall("item")]
        total = int((body.findtext("totalCount") or "0").strip() or 0)
    return {"response": {"header": head, "body": {"items": {"item": items}, "totalCount": total}}}

def call(service, op, params):
    q = dict(params); q["serviceKey"] = KEY; q[TYPE_PARAM.get(service, "_type")] = "json"
    r = None
    for tryno in range(4):   # 일시 오류(5xx·연결 끊김)는 쉬었다가 다시
        try:
            r = requests.get(BASE + service + "/" + op, params=q, timeout=40)
        except Exception as e:
            r = None; err = "연결 실패 " + type(e).__name__
        else:
            if r.status_code < 500: break
            err = "HTTP %d" % r.status_code
        time.sleep(2 * (tryno + 1))
    if r is None or r.status_code >= 500:
        return None, err
    if r.status_code == 403:
        return None, "HTTP 403 (이 인증키로 이 서비스 활용 신청이 승인되지 않음)"
    if r.status_code != 200:
        return None, "HTTP %d" % r.status_code
    try:
        j = r.json()
    except Exception:
        try:
            j = xml_to_json(r.text)
        except Exception:
            return None, "읽을 수 없는 응답: " + r.text[:80].replace(KEY, "***")
    code = str(((j.get("response") or j).get("header") or {}).get("resultCode", "00"))
    if code not in ("00", "0", "000"):
        msg = str(((j.get("response") or j).get("header") or {}).get("resultMsg", ""))
        return None, "결과코드 %s %s" % (code, msg.replace(KEY, "***"))
    return j, ""

def items(j):
    b = (j.get("response") or j).get("body") or {}
    it = b.get("items") or {}
    if isinstance(it, dict): it = it.get("item") or []
    if isinstance(it, dict): it = [it]
    return it or [], int(b.get("totalCount") or 0)

def fetch(name, service, ops, extra=None):
    rows, used, note = [], "", ""
    by_dong = {}   # 법정동마다 받은 줄 수와 서버가 알려 준 전체 수(totalCount): 같아야 빠짐없이 받은 것
    for cd in dongs():
        before = len(rows); dong_total = None
        sg, bj = cd[:5], cd[5:]
        for op in ([used] if used else ops):
            page = 1
            got_any = False
            while page <= 300:
                p = {"sigunguCd": sg, "bjdongCd": bj, "numOfRows": 100, "pageNo": page}
                if extra: p.update(extra)
                j, err = call(service, op, p)
                if j is None:
                    note = op + ": " + err; break
                it, total = items(j)
                got_any = True; used = op; dong_total = total
                for x in it: x["_bjdong"] = cd
                rows.extend(it)
                if not it or page * 100 >= total: break
                page += 1; time.sleep(0.15)
            if got_any: break
        by_dong[cd] = {"got": len(rows) - before, "total": dong_total}
        print("%s %s: %d줄 / 전체 %s (%s)" % (name, cd, len(rows) - before, dong_total, used or note))
    complete = all(v["total"] is not None and v["got"] == v["total"] for v in by_dong.values())
    if complete: note = ""
    out = os.path.join(DATA, "extra_%s_남구.json" % name)
    if not complete and os.path.exists(out):   # 이미 빠짐없이 받은 파일을 덜 받은 결과로 덮지 않는다
        old = json.load(open(out, encoding="utf-8"))
        if old.get("complete"):
            print("저장 안 함 extra_%s_남구.json: 이번에 %d줄만 받음 (%s), 기존 %d줄(빠짐없음) 유지" % (name, len(rows), note, old.get("count", 0)))
            return
    json.dump({"service": service, "operation": used, "note": note, "complete": complete, "by_dong": by_dong,
               "fetched": time.strftime("%Y-%m-%d"), "count": len(rows), "items": rows},
              open(os.path.join(DATA, "extra_%s_남구.json" % name), "w", encoding="utf-8"), ensure_ascii=False)
    print("저장 extra_%s_남구.json: %d줄, 오퍼레이션 %s, 빠짐없음 %s %s" % (name, len(rows), used or "없음", complete, note))

if not KEY:
    print("DATA_GO_KR_KEY 없음"); sys.exit(0)
# 일부만 받기: python collect/collect_extra_namgu.py mtnchk  (인자 없으면 셋 다)
ONLY = set(sys.argv[1:]) or {"demolition", "recap", "mtnchk"}
_fetch = fetch
fetch = lambda name, *a, **k: _fetch(name, *a, **k) if name in ONLY else None
print("법정동", dongs())
fetch("demolition", "ArchPmsHubService", ["getApDemolExtngMgmRgstInfo"])   # 기간을 주지 않으면 전체 이력
fetch("recap", "BldRgstHubService", ["getBrRecapTitleInfo"])
fetch("mtnchk", "MtnChkHubService", ["getMaintenanceHistory"])
print("끝")
