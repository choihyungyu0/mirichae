# -*- coding: utf-8 -*-
"""정비구역 팀별 보기용 건축HUB 자료 받기 (공공데이터포털, 키는 .env 의 DATA_GO_KR_KEY)

    python collect/collect_zone_hub.py probe     # 서비스별 1쪽만 불러 승인 여부·전체 건수 확인 (호출 수 출력)
    python collect/collect_zone_hub.py struct    # 건축물대장 표제부 구조 → data/zone_struct.csv
    python collect/collect_zone_hub.py permits   # 최근 2년 건축인허가 기본개요 → data/zone_permits.json

  struct  : BldRgstHubService/getBrTitleInfo, 법정동 단위로 쪽을 넘기며 받고 판정한 5개 구역 필지만 남긴다.
            남기는 열: pnu, mgm_bldrgst_pk, strct_cd, strct_nm, grnd_flr, totarea, main_purps_cd (소유자·건물명 칸은 남기지 않음)
  permits : ArchPmsHubService/getApBasisOulnInfo, 법정동 단위, startDate~endDate(허가일 기준 2년).
            남기는 열: 대지위치, pnu, 허가일·착공·사용승인 예정일, 건축구분, 주용도, 연면적, 관리번호 (건축주 칸은 없음, 넣지 않음)
키와 요청 주소는 출력하지 않는다. 키가 없으면 부르지 않는다.
"""
import csv
import datetime
import json
import os
import sys
import time

import requests

for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
BASE = "https://apis.data.go.kr/1613000/"
DONGS = ["2720010100", "2720010200", "2720010300"]
TODAY = datetime.date(2026, 12, 15)


def load_key():
    k = (os.environ.get("DATA_GO_KR_KEY") or "").strip()
    if k:
        return k
    p = os.path.join(ROOT, ".env")
    if os.path.exists(p):
        for line in open(p, encoding="utf-8"):
            if line.strip().startswith("DATA_GO_KR_KEY="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    return ""


KEY = load_key()
CALLS = 0


def call(service, op, params):
    """(json 또는 None, 오류 글). 오류 글에 키가 들어가지 않게 한다"""
    global CALLS
    q = dict(params, serviceKey=KEY, _type="json")
    err = ""
    for t in range(3):
        CALLS += 1
        try:
            r = requests.get(BASE + service + "/" + op, params=q, timeout=60)
        except Exception as e:
            err = "연결 실패 " + type(e).__name__
            time.sleep(2 * (t + 1))
            continue
        if r.status_code >= 500:
            err = "HTTP %d" % r.status_code
            time.sleep(2 * (t + 1))
            continue
        if r.status_code == 403:
            return None, "HTTP 403 (이 인증키로 이 서비스 활용 신청이 승인되지 않음)"
        if r.status_code != 200:
            return None, "HTTP %d" % r.status_code
        try:
            j = r.json()
        except Exception:
            return None, "JSON 아님: " + r.text[:80].replace(KEY, "***")
        h = (j.get("response") or {}).get("header") or {}
        if str(h.get("resultCode", "00")) not in ("00", "0", "000"):
            return None, "결과코드 %s %s" % (h.get("resultCode"), str(h.get("resultMsg", "")).replace(KEY, "***"))
        return j, ""
    return None, err


def items(j):
    b = (j.get("response") or {}).get("body") or {}
    it = b.get("items") or {}
    if isinstance(it, dict):
        it = it.get("item") or []
    if isinstance(it, dict):
        it = [it]
    return it or [], int(b.get("totalCount") or 0)


def pnu_of(x):
    gb = str(x.get("platGbCd", "0") or "0").strip() or "0"
    bun, ji = str(x.get("bun", "") or "").strip(), str(x.get("ji", "") or "").strip()
    if not bun.isdigit():
        return ""
    return str(x.get("sigunguCd", "")) + str(x.get("bjdongCd", "")) + str(int(gb) + 1) + bun.zfill(4) + (ji if ji.isdigit() else "0").zfill(4)


def zone_pnus():
    rows = list(csv.DictReader(open(os.path.join(DATA, "gosi_judge.csv"), encoding="utf-8-sig")))
    return {r["pnu"] for r in rows}


def fetch_all(service, op, cd, rows, extra=None):
    page, got, total = 1, [], None
    while page <= 500:
        p = {"sigunguCd": cd[:5], "bjdongCd": cd[5:], "numOfRows": rows, "pageNo": page}
        p.update(extra or {})
        j, err = call(service, op, p)
        if j is None:
            return got, total, err
        it, total = items(j)
        got.extend(it)
        if not it or page * rows >= total:
            break
        page += 1
        time.sleep(0.15)
    return got, total, ""


def probe():
    if not KEY:
        print("DATA_GO_KR_KEY 없음: 부르지 않음")
        return 1
    start = (TODAY - datetime.timedelta(days=730)).strftime("%Y%m%d")
    for service, op, extra in [("BldRgstHubService", "getBrTitleInfo", {}),
                               ("ArchPmsHubService", "getApBasisOulnInfo", {"startDate": start, "endDate": TODAY.strftime("%Y%m%d")})]:
        for rows in (1000, 100):
            j, err = call(service, op, dict({"sigunguCd": "27200", "bjdongCd": "10300", "numOfRows": rows, "pageNo": 1}, **extra))
            if j is None:
                print(service, op, "numOfRows", rows, "실패:", err)
                continue
            it, total = items(j)
            print(service, op, "numOfRows", rows, "→ 받은 줄", len(it), "/ 전체", total, "· 칸", sorted(it[0].keys())[:40] if it else [])
            break
    print("호출 수", CALLS)
    return 0


def struct():
    if not KEY:
        print("DATA_GO_KR_KEY 없음: 부르지 않음")
        return 1
    want = zone_pnus()
    out, status = [], {}
    for cd in sorted({p[:10] for p in want}):
        got, total, err = fetch_all("BldRgstHubService", "getBrTitleInfo", cd, 100)
        status[cd] = {"got": len(got), "total": total, "err": err}
        print(cd, "표제부", len(got), "/", total, err)
        for x in got:
            p = pnu_of(x)
            if p in want:
                out.append({"pnu": p, "mgm_bldrgst_pk": x.get("mgmBldrgstPk", ""), "strct_cd": str(x.get("strctCd", "") or "").strip(),
                            "strct_nm": str(x.get("strctCdNm", "") or "").strip(), "grnd_flr": x.get("grndFlrCnt", ""),
                            "totarea": x.get("totArea", ""), "main_purps_cd": str(x.get("mainPurpsCd", "") or "").strip(),
                            "main_atch": str(x.get("mainAtchGbCdNm", "") or "").strip()})
    complete = all(v["total"] is not None and v["got"] == v["total"] for v in status.values())
    if not complete:
        print("빠짐 있음: 저장 안 함", status)
        return 1
    with open(os.path.join(DATA, "zone_struct.csv"), "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(out[0].keys()))
        w.writeheader()
        w.writerows(out)
    print("저장 data/zone_struct.csv", len(out), "줄 · 호출 수", CALLS)
    return 0


def permits():
    if not KEY:
        print("DATA_GO_KR_KEY 없음: 부르지 않음")
        return 1
    start = (TODAY - datetime.timedelta(days=730)).strftime("%Y%m%d")
    end = TODAY.strftime("%Y%m%d")
    rows, status = [], {}
    for cd in DONGS:
        got, total, err = fetch_all("ArchPmsHubService", "getApBasisOulnInfo", cd, 100, {"startDate": start, "endDate": end})
        status[cd] = {"got": len(got), "total": total, "err": err}
        print(cd, "인허가", len(got), "/", total, err)
        for x in got:
            rows.append({"plat_plc": str(x.get("platPlc", "") or "").strip(), "pnu": pnu_of(x), "mgm_pk": x.get("mgmPmsrgstPk", ""),
                         "arch_gb": str(x.get("archGbCdNm", "") or "").strip(), "arch_pms_day": str(x.get("archPmsDay", "") or "").strip(),
                         "stcns_day": str(x.get("realStcnsDay", "") or x.get("stcnsSchedDay", "") or "").strip(),
                         "useapr_day": str(x.get("useAprDay", "") or "").strip(), "main_purps": str(x.get("mainPurpsCdNm", "") or "").strip(),
                         "totarea": x.get("totArea", ""), "crtn_day": str(x.get("crtnDay", "") or "").strip()})
    complete = all(v["total"] is not None and v["got"] == v["total"] for v in status.values())
    json.dump({"service": "ArchPmsHubService", "operation": "getApBasisOulnInfo", "start": start, "end": end, "fetched": TODAY.isoformat(),
               "complete": complete, "by_dong": status, "count": len(rows), "calls": CALLS, "items": rows},
              open(os.path.join(DATA, "zone_permits.json"), "w", encoding="utf-8"), ensure_ascii=False)
    print("저장 data/zone_permits.json", len(rows), "건 · 빠짐없음", complete, "· 호출 수", CALLS)
    return 0


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "probe"
    sys.exit({"probe": probe, "struct": struct, "permits": permits}[mode]())
