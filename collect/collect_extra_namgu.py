# -*- coding: utf-8 -*-
"""남구 추가 공공데이터 받기 (건축HUB): 철거멸실관리대장, 건축물대장 총괄표제부, 건축물유지점검 정기점검이력

법정동(대명동·봉덕동·이천동) 단위로 쪽을 넘기며 받아 원본 그대로 data/extra_*.json 에 둔다.
키는 환경변수 DATA_GO_KR_KEY 로만 받고, 주소·예외 글은 찍지 않는다 (키가 들어 있음).
오퍼레이션 이름이 문서에 없는 서비스는 후보를 차례로 불러 보고 되는 것을 쓴다.
"""
import csv, json, os, sys, time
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

def call(service, op, params):
    q = dict(params); q["serviceKey"] = KEY; q["_type"] = "json"; q["returnType"] = "json"
    try:
        r = requests.get(BASE + service + "/" + op, params=q, timeout=40)
    except Exception as e:
        return None, "연결 실패 " + type(e).__name__
    if r.status_code != 200:
        return None, "HTTP %d" % r.status_code
    try:
        j = r.json()
    except Exception:
        return None, "JSON 아님: " + r.text[:80].replace(KEY, "***")
    return j, ""

def items(j):
    b = (j.get("response") or j).get("body") or {}
    it = b.get("items") or {}
    if isinstance(it, dict): it = it.get("item") or []
    if isinstance(it, dict): it = [it]
    return it or [], int(b.get("totalCount") or 0)

def fetch(name, service, ops, extra=None):
    rows, used, note = [], "", ""
    for cd in dongs():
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
                got_any = True; used = op
                for x in it: x["_bjdong"] = cd
                rows.extend(it)
                if not it or page * 100 >= total: break
                page += 1; time.sleep(0.15)
            if got_any: break
        print("%s %s: 누적 %d줄 (%s)" % (name, cd, len(rows), used or note))
    json.dump({"service": service, "operation": used, "note": note, "count": len(rows), "items": rows},
              open(os.path.join(DATA, "extra_%s_남구.json" % name), "w", encoding="utf-8"), ensure_ascii=False)
    print("저장 extra_%s_남구.json: %d줄, 오퍼레이션 %s %s" % (name, len(rows), used or "없음", note))

if not KEY:
    print("DATA_GO_KR_KEY 없음"); sys.exit(0)
print("법정동", dongs())
fetch("demolition", "ArchPmsHubService", ["getApDemolExtngMgmInfo"], {"startDate": "20150101", "endDate": "20261207"})
fetch("recap", "BldRgstHubService", ["getBrRecapTitleInfo"])
fetch("mtnchk", "MtnChkHubService", ["getMcRglrChkHist", "getRglrChkHist", "getMtnChkRglrChkHist", "getRegularChkHist", "getMcRegularChkHist", "getMtnChkHist", "getChkHist"])
print("끝")
