"""불일치 91필지(필지 속성엔 정비구역, 구역 도형 밖)에 토지이용계획 재조회 값을 붙인다 → data/gosi_mismatch.csv

    python collect/mismatch_cause.py           # 원인 (가)(나)(다)(라) (지목·겹침)
    python collect/landuse_cnflc.py query      # 토지이용계획 재조회 (data/zone_landuse_cnflc.csv)
    python collect/mismatch_landuse.py

원인은 collect/mismatch_cause.py 분류를 그대로 쓴다
  (가) 구역 도형과 겹침 0%  (나) 0% 초과 5% 미만  (다) 지목 도로·구거·하천  (라) 그 밖
여기에 필지별로 붙이는 열: 저촉 구분(cnflcAtNm), 등록일(registDt), 관리번호(manageNo). 구역 「대표 관리번호」 줄과 다른 관리번호 줄을 나눠 적는다.
대표 관리번호는 대표 필지의 정비구역 관리번호(data/gosi_zone_parcels.csv, 판정 때와 같은 값).

(가) 겹침 0% 필지는 한 번 더 나눈다 (위에서부터 먼저 맞는 것 하나)
  접함               : 대표 관리번호 줄이 있고 모두 「접함」
  다른 구역 관리번호 : 대표 관리번호 줄이 없고 다른 정비구역 관리번호로만 등록
  등록일 뒤          : 대표 관리번호 줄의 가장 이른 등록일이 구역 도형 고시일보다 뒤
  그 밖
판정 2,802필지 전체에서 대표 관리번호가 접함으로만 등록된 필지도 세고 data/zone_touch_only.csv 에 적는다.
참고로 「불일치 중 접함으로만 등록된 필지를 구역 필지에서 뺐을 때」 구역별 필지·일치·일치율·건물 수를 함께 출력한다 (화면에는 반영하지 않음).
"""
import csv
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from zone_analysis import DATA  # noqa: E402

# 접함 반영(apply_cnflc.py) 전 판정 91필지 기준으로 돌린다
JUDGE_IN = os.path.join(DATA, "gosi_judge_before_cnflc.csv") if os.path.exists(os.path.join(DATA, "gosi_judge_before_cnflc.csv")) else os.path.join(DATA, "gosi_judge.csv")

for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(HERE)
OUT = os.path.join(DATA, "gosi_mismatch.csv")
SUB = ["접함", "다른 구역 관리번호", "등록일 뒤", "그 밖"]


def rep_manage_nos():
    from collect_gosi_zone import PILOTS
    near = list(csv.DictReader(open(os.path.join(DATA, "gosi_zone_parcels.csv"), encoding="utf-8-sig")))
    return {pl["zone"]: {r["manage_no"] for r in near if r["pilot_gosi"] == pl["gosi"] and r["pnu"] == pl["rep_pnu"]
                         and r["area_code"] == "UDT100"} for pl in PILOTS}


def touch_only(rows):
    return bool(rows) and all(r["cnflc_nm"] == "접함" for r in rows)


def sub_zero(mine, other, first, shape_date):
    if touch_only(mine):
        return "접함"
    if not mine and other:
        return "다른 구역 관리번호"
    if mine and first and shape_date and first > shape_date:
        return "등록일 뒤"
    return "그 밖"


def uniq(path):
    seen, rows = set(), []
    for r in csv.DictReader(open(path, encoding="utf-8-sig")):
        k = (r["pilot_zone"], r["pnu"])
        if k not in seen:
            seen.add(k)
            rows.append(r)
    return rows


def main():
    lu = {}
    for r in csv.DictReader(open(os.path.join(DATA, "zone_landuse_cnflc.csv"), encoding="utf-8-sig")):
        lu.setdefault(r["pnu"], []).append(r)
    ok = {r["pnu"] for r in csv.DictReader(open(os.path.join(DATA, "zone_landuse_cnflc_log.csv"), encoding="utf-8-sig")) if r["status"] == "ok"}
    rep = rep_manage_nos()
    rows = uniq(JUDGE_IN)
    cause = {(r["pilot_zone"], r["pnu"]): r for r in csv.DictReader(open(os.path.join(DATA, "gosi_mismatch_cause.csv"), encoding="utf-8-sig"))}
    old = {(r["pilot_zone"], r["pnu"]): r for r in csv.DictReader(open(OUT, encoding="utf-8-sig"))} if os.path.exists(OUT) else {}
    mism = [r for r in rows if r["attr_hit"] == "True" and r["shape_hit"] == "False"]

    out = []
    for r in mism:
        z, pnu = r["pilot_zone"], r["pnu"]
        c = cause[(z, pnu)]
        mine = [x for x in lu.get(pnu, []) if x["manage_no"] in rep[z]]
        other = [x for x in lu.get(pnu, []) if x["manage_no"] not in rep[z]]
        first = min((x["regist_dt"] for x in mine if x["regist_dt"]), default="")
        o = old.get((z, pnu), {})
        out.append({"pilot_gosi": r["pilot_gosi"], "pilot_zone": z, "pnu": pnu, "jibun": r["jibun"], "jimok": c["jimok"],
                    "parcel_overlap": c["overlap"], "overlap_src": "판정 때 계산" if r["overlap_ratio"] not in ("", None) else "연속지적도 pnu 조회로 계산 (mismatch_cause.py)",
                    "bldg_cnt": r["bldg_cnt"], "zone_gosi_date": r["zone_gosi_date"],
                    "cause": c["cause"], "cause_label": c["cause_label"],
                    "sub_zero": sub_zero(mine, other, first, r["zone_gosi_date"]) if c["cause"] == "가" and pnu in ok else "",
                    "rep_manage_no": ";".join(sorted(rep[z])),
                    "cnflc_at": ";".join(x["cnflc_at"] for x in mine), "cnflc_nm": ";".join(x["cnflc_nm"] for x in mine),
                    "regist_dt": ";".join(x["regist_dt"] for x in mine), "manage_no": ";".join(x["manage_no"] for x in mine),
                    "other_manage_no": ";".join(x["manage_no"] for x in other), "other_cnflc_nm": ";".join(x["cnflc_nm"] for x in other),
                    "other_regist_dt": ";".join(x["regist_dt"] for x in other),
                    "landuse_regist_dt": first, "queried": "ok" if pnu in ok else "err",
                    "reason": o.get("reason", ""), "note": o.get("note", "")})
    with open(OUT, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(out[0].keys()))
        w.writeheader()
        w.writerows(out)

    zs = list(dict.fromkeys(o["pilot_zone"] for o in out))
    print("조회 실패 필지:", sum(o["queried"] != "ok" for o in out))
    print("저촉 구분 (대표 관리번호 줄):", {k: sum(o["cnflc_nm"] == k for o in out) for k in sorted({o["cnflc_nm"] for o in out})})
    print("다른 관리번호에 포함·저촉 등록:", sum(any(n in ("포함", "저촉") for n in o["other_cnflc_nm"].split(";")) for o in out))
    print("\n(가) 겹침 0% 필지 다시 나누기")
    print("| 구역 | (가) 겹침 0% | " + " | ".join(SUB) + " |")
    print("|---|---|" + "---|" * len(SUB))
    for zn in zs + ["합계"]:
        L = [o for o in out if o["cause"] == "가" and (zn == "합계" or o["pilot_zone"] == zn)]
        print("| %s | %d | %s |" % (zn, len(L), " | ".join(str(sum(o["sub_zero"] == s for o in L)) for s in SUB)))
    print("\n원인별 저촉 구분")
    for c in "가나다라":
        L = [o for o in out if o["cause"] == c]
        print(" ", c, len(L), "접함으로만", sum(touch_only([{"cnflc_nm": n} for n in o["cnflc_nm"].split(";") if n]) for o in L))

    # 2,802 전체
    cnt = {"일치": [0, 0], "불일치": [0, 0], "도형만": [0, 0]}
    miss, touch = 0, []
    for r in rows:
        z, pnu = r["pilot_zone"], r["pnu"]
        if pnu not in ok:
            miss += 1
            continue
        t = touch_only([x for x in lu.get(pnu, []) if x["manage_no"] in rep[z]])
        g = "일치" if r["shape_hit"] == "True" and r["attr_hit"] == "True" else ("불일치" if r["attr_hit"] == "True" else "도형만")
        cnt[g][0] += 1
        cnt[g][1] += t
        if t:
            touch.append({"pilot_zone": z, "pnu": pnu, "jibun": r["jibun"], "group": g, "overlap": r["overlap_ratio"]})
    print(f"\n판정 {len(rows)}필지 중 조회됨 {len(rows) - miss}, 미조회 {miss}: 대표 관리번호가 접함으로만 등록 {len(touch)}필지 "
          f"(일치 {cnt['일치'][1]}/{cnt['일치'][0]}, 불일치 {cnt['불일치'][1]}/{cnt['불일치'][0]}, 도형만 {cnt['도형만'][1]}/{cnt['도형만'][0]})")
    for zn in zs:
        print("  ", zn, "일치 중 접함으로만", sum(1 for t in touch if t["pilot_zone"] == zn and t["group"] == "일치"))
    with open(os.path.join(DATA, "zone_touch_only.csv"), "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["pilot_zone", "pnu", "jibun", "group", "overlap"])
        w.writeheader()
        w.writerows(touch)

    # 참고 재계산: 불일치 중 접함으로만 등록된 필지를 뺐을 때 (화면에는 반영하지 않음)
    bld = {}
    for f in json.load(open(os.path.join(ROOT, "web", "data", "namgu", "buildings.min.json"), encoding="utf-8"))["features"]:
        bld[f["properties"]["pnu"]] = bld.get(f["properties"]["pnu"], 0) + 1
    drop = {(t["pilot_zone"], t["pnu"]) for t in touch if t["group"] == "불일치"}
    print("\n| 구역 | 필지 (전) | 필지 (후) | 일치 (전) | 일치 (후) | 일치율 (전) | 일치율 (후) | 건물 (전) | 건물 (후) |")
    print("|---|---|---|---|---|---|---|---|---|")
    tot = [0] * 6
    for zn in zs + ["합계"]:
        if zn == "합계":
            a, b, c1, c2, d, e = tot
        else:
            zr = [r for r in rows if r["pilot_zone"] == zn]
            zr2 = [r for r in zr if (zn, r["pnu"]) not in drop]
            both = lambda L: sum(1 for r in L if r["shape_hit"] == "True" and r["attr_hit"] == "True")
            a, b, c1, c2 = len(zr), len(zr2), both(zr), both(zr2)
            d, e = sum(bld.get(r["pnu"], 0) for r in zr), sum(bld.get(r["pnu"], 0) for r in zr2)
            tot = [x + y for x, y in zip(tot, (a, b, c1, c2, d, e))]
        print(f"| {zn} | {a:,} | {b:,} | {c1:,} | {c2:,} | {100 * c1 / a:.1f}% | {100 * c2 / b:.1f}% | {d:,} | {e:,} |")
    print("\n저장", os.path.relpath(OUT, ROOT), len(out), "줄, data/zone_touch_only.csv", len(touch), "줄")


if __name__ == "__main__":
    main()
