# -*- coding: utf-8 -*-
"""남구 요약 숫자 → data/namgu_numbers.json (화면과 빌드 숫자 단언 BR-V1 의 기준)

모든 숫자는 원자료 파일에서 다시 센다. 손으로 적은 숫자는 없다.
  data/buildings_남구.csv     건물 수·법정동별·대장 결합·30년 이상
  data/bldg_register_남구.csv 표제부 결합 필지
  data/gosi.json              고시 수
  data/zone_summary.csv       구역 수·구역 안 건물·노후 (남구 해당 없음 도형 제외)
  data/gosi_judge.csv         시범 고시 판정 (대표 사례 2025-184)
"""
import csv
import json
import os
import sys

for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
OUT = os.path.join(DATA, "namgu_numbers.json")
OLD_CUTOFF = "19961130"
BASE_DATE = "2026-11-30"


def rows(name):
    return list(csv.DictReader(open(os.path.join(DATA, name), encoding="utf-8-sig")))


def pct(a, b):
    return round(100 * a / b, 1) if b else None


def main():
    b = rows("buildings_남구.csv")
    reg = rows("bldg_register_남구.csv")
    pnus = {r["pnu"] for r in b}
    reg_pnus = {r["pnu"] for r in reg} & pnus
    known = [r for r in b if r["useapr_day"]]
    old = [r for r in known if r["useapr_day"] <= OLD_CUTOFF]
    gosi = json.load(open(os.path.join(DATA, "gosi.json"), encoding="utf-8"))
    zs = rows("zone_summary.csv")
    zn = [z for z in zs if z["namgu"] == "남구"]
    zb = sum(int(z["bldg_cnt"]) for z in zn)
    zo = sum(int(z["old30_cnt"]) for z in zn)
    zk = sum(int(z["useapr_known"]) for z in zn)
    j = rows("gosi_judge.csv")
    bmap = {}
    for r in b:
        bmap.setdefault(r["pnu"], []).append(r)

    # 사례 순서: 처음 판정한 3건(첫째가 대표 사례), 그 뒤로 gosi_judge.csv 의 나머지 고시를 최신순
    CASE_ORDER = ["대구광역시 고시 제2025-184호", "대구광역시 고시 제2026-25호", "대구광역시 고시 제2026-169호"]
    gdate = {g["no"]: g["date"] for g in gosi}
    more = sorted({r["pilot_gosi"] for r in j} - set(CASE_ORDER), key=lambda n: gdate.get(n, ""), reverse=True)

    def case(no):
        jj = [r for r in j if r["pilot_gosi"] == no]
        tgt = [r for r in jj if r["judge"] == "대상"]
        tb = [x for r in tgt for x in bmap.get(r["pnu"], [])]
        tk = [x for x in tb if x["useapr_day"]]
        # 같은 구역의 다른 고시(gosi_judge.csv 에서 구역 판정을 함께 쓰는 고시)는 구역 번호로 찾는다
        z = next((z for z in zs if z["pilot"] == no), None) or next((z for z in zs if jj and z["zone_id"] == jj[0]["zone_id"]), {})
        return {
            "gosi": no, "zone": jj[0]["pilot_zone"] if jj else "", "role": jj[0]["case_role"] if jj else "",
            "zone_id": z.get("zone_id", ""), "zone_area_m2": float(z["area_m2"]) if z else None,
            "zone_gosi_date": z.get("gosi_date", ""), "latest_gosi_date": jj[0]["latest_gosi_date"] if jj else "",
            "pending": jj[0]["pending"] if jj else "",
            "parcels_target": len(tgt),
            "parcels_check": sum(1 for r in jj if r["judge"] == "확인 필요"),
            "parcels_unqueried": sum(1 for r in jj if r["judge"] == "확인 필요(속성 미조회)"),
            "bldg_target": len(tb), "bldg_target_old30": sum(1 for x in tk if x["useapr_day"] <= OLD_CUTOFF),
            "bldg_target_useapr_known": len(tk),
            "bldg_target_old30_pct": pct(sum(1 for x in tk if x["useapr_day"] <= OLD_CUTOFF), len(tk)),
        }

    out = {
        "base_date": BASE_DATE,
        "old_cutoff": OLD_CUTOFF,
        "buildings": {"total": len(b), "by_emd": {e: sum(1 for r in b if r["emd"] == e) for e in ("대명동", "봉덕동", "이천동")},
                      "parcels": len(pnus)},
        "register": {"rows": len(reg), "parcels_matched": len(reg_pnus), "parcels_total": len(pnus),
                     "parcel_match_pct": pct(len(reg_pnus), len(pnus)),
                     "bldg_reg_na": sum(1 for r in b if r["reg_flag"] == "REG_NA"),
                     "bldg_reg_parcel": sum(1 for r in b if r["reg_flag"] == "REG_PARCEL"),
                     "bldg_matched": sum(1 for r in b if r["match"] != "없음")},
        "old30": {"count": len(old), "useapr_known": len(known), "pct_of_known": pct(len(old), len(known)),
                  "pct_of_all": pct(len(old), len(b)),
                  "by_emd": {e: {"count": sum(1 for r in old if r["emd"] == e),
                                 "known": sum(1 for r in known if r["emd"] == e),
                                 "pct": pct(sum(1 for r in old if r["emd"] == e), sum(1 for r in known if r["emd"] == e))}
                             for e in ("대명동", "봉덕동", "이천동")}},
        "gosi": {"total": len(gosi), "from": min(g["date"] for g in gosi), "to": max(g["date"] for g in gosi),
                 "daegu": sum(1 for g in gosi if "남구" not in g["no"]), "namgu": sum(1 for g in gosi if "남구" in g["no"])},
        "zones": {"total": len(zs), "namgu": len(zn), "excluded_no_namgu_bldg": len(zs) - len(zn),
                  "by_kind": {k: sum(1 for z in zn if z["kind"] == k) for k in ("지구단위계획", "주거환경개선", "시장정비")},
                  "bldg_in_zones": zb, "old30_in_zones": zo, "useapr_known_in_zones": zk, "old30_pct_in_zones": pct(zo, zk)},
        "cases": [case(no) for no in CASE_ORDER + more],
    }
    out["representative"] = out["cases"][0]
    # 상황판 결론 줄: 구역을 확인한 고시 수, 닿는 건물(대상) 합계, 반영 대기 수
    #   같은 구역 고시가 여러 건이어도 건물은 한 번만 센다 (대상 필지 합집합 위 건물)
    tgt_pnus = {r["pnu"] for r in j if r["judge"] == "대상"}
    out["pilot_total"] = {"gosi": len(out["cases"]), "bldg": sum(len(bmap.get(p, [])) for p in tgt_pnus),
                          "bldg_sum": sum(c["bldg_target"] for c in out["cases"]),
                          "zones": len({c["zone_id"] for c in out["cases"]}),
                          "pending": sum(1 for c in out["cases"] if c["pending"])}
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print(json.dumps(out, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
