"""판정 필지의 토지이용계획(브이월드 getLandUseAttr) 정비구역 줄을 포함·저촉·접함 구분까지 다시 받는다

    python collect/landuse_cnflc.py fields     # 불일치 필지 1곳 응답의 필드 이름만 출력
    python collect/landuse_cnflc.py query      # 불일치 91필지 먼저, 이어서 판정 2,802필지 전체 (이어받기 됨)

→ data/zone_landuse_cnflc.csv : pnu, manage_no, cnflc_at, cnflc_nm, regist_dt, last_updt_dt (정비구역 UDT100 줄만)
→ data/zone_landuse_cnflc_log.csv : pnu, status (ok / err)
키는 .env 의 VWORLD_KEY, 출력하지 않는다. 응답에는 소유자 정보가 없다.
"""
import csv
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from collect_gosi_zone import Api, load_key, LANDUSE  # noqa: E402

for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(HERE)
DATA = os.path.join(ROOT, "data")
# 접함 반영(apply_cnflc.py) 전 판정 필지 기준으로 돌린다
JUDGE_IN = os.path.join(DATA, "gosi_judge_before_cnflc.csv") if os.path.exists(os.path.join(DATA, "gosi_judge_before_cnflc.csv")) else os.path.join(DATA, "gosi_judge.csv")
OUT = os.path.join(DATA, "zone_landuse_cnflc.csv")
LOG = os.path.join(DATA, "zone_landuse_cnflc_log.csv")
COLS = ["pnu", "manage_no", "cnflc_at", "cnflc_nm", "regist_dt", "last_updt_dt"]


def judge_rows():
    rows, seen = [], set()
    for r in csv.DictReader(open(JUDGE_IN, encoding="utf-8-sig")):
        k = (r["pilot_zone"], r["pnu"])
        if k not in seen:
            seen.add(k)
            rows.append(r)
    return rows


def fetch(api, pnu):
    try:
        js = api.get(LANDUSE, {"pnu": pnu, "format": "json", "numOfRows": "100"})
    except SystemExit:
        return None
    if not isinstance(js, dict) or "landUses" not in js:
        return None
    f = (js.get("landUses") or {}).get("field") or []
    return [f] if isinstance(f, dict) else f


def main(mode):
    rows = judge_rows()
    mism = [r["pnu"] for r in rows if r["attr_hit"] == "True" and r["shape_hit"] == "False"]
    api = Api(load_key())
    if mode == "fields":
        res = fetch(api, mism[0]) or []
        keys = []
        for r in res:
            keys += [k for k in r if k not in keys]
        print("필드", len(keys), "개:", ", ".join(keys))
        return
    order = list(dict.fromkeys(mism + sorted(r["pnu"] for r in rows)))
    done = {}
    if os.path.exists(LOG):
        done = {r["pnu"]: r["status"] for r in csv.DictReader(open(LOG, encoding="utf-8-sig"))}
    out = list(csv.DictReader(open(OUT, encoding="utf-8-sig"))) if os.path.exists(OUT) else []
    todo = [p for p in order if done.get(p) != "ok"]
    print(f"대상 {len(order)}필지 (불일치 {len(set(mism))} 먼저), 이미 받음 {len(order) - len(todo)}, 이번 조회 {len(todo)}")
    out = [r for r in out if r["pnu"] not in set(todo)]
    calls, err, consec = 0, 0, 0
    for i, pnu in enumerate(todo, 1):
        res = fetch(api, pnu)
        calls += 1
        if res is None:
            err += 1
            consec += 1
            done[pnu] = "err"
            if consec >= 10:
                print("연속 오류 10회, 멈춤")
                break
            continue
        consec = 0
        done[pnu] = "ok"
        for r in res:
            if r.get("prposAreaDstrcCode") == "UDT100":
                out.append({"pnu": pnu, "manage_no": r.get("manageNo") or "", "cnflc_at": r.get("cnflcAt") or "",
                            "cnflc_nm": r.get("cnflcAtNm") or "", "regist_dt": r.get("registDt") or "",
                            "last_updt_dt": r.get("lastUpdtDt") or ""})
        if i % 200 == 0 or i == len(todo):
            save(out, done)
            print(f"  {i}/{len(todo)} (오류 {err})", flush=True)
        time.sleep(0.05)
    save(out, done)
    ok = sum(1 for p in order if done.get(p) == "ok")
    print(f"조회 {calls}회, 오류 {err}. 받은 필지 {ok}/{len(order)}, 정비구역 줄 {len(out)}")


def save(out, done):
    with open(OUT, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLS)
        w.writeheader()
        w.writerows(out)
    with open(LOG, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["pnu", "status"])
        w.writerows(sorted(done.items()))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "query")
