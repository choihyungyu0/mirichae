"""공식 수치(고시)와 우리 계산 나란히 → data/zone_official_compare.json

공식 값: data/zone_official.json 에서 구역마다 가장 최근 고시의 글 그대로 (아래 OFFICIAL, 쪽 번호와 함께 사람이 옮김. 숫자는 그 글에 있는 그대로)
우리 계산 (같은 기준일 = 그 공식 값이 실린 고시의 고시일):
  건물: 건축물대장 표제부(web/data/namgu/prescreen.json, 2026-12-16 받음) 중 구역 필지 위, 사용승인일이 기준일 이전인 건물.
        사용승인일이 없는 건물은 따로 센다. 주건축물만 / 부속 포함 두 가지
  되살림: 철거멸실관리대장(data/extra_demolition_남구.json)에서 구역 필지의 「철거·멸실·부분철거」 기록 하나를 한 동으로 센다.
        멸실일이 비어 있으면 날짜로 거를 수 없어 모두 더한다. 기록의 bldCnt 칸 합은 따로 남긴다(대명4동에서 기록 56건에 1,224로 나와 동수로 쓰지 않음)
  면적: 연속지적도 도형 면적 합 (구역 필지)
  세대수: 표제부 세대수 합 (주건축물, 기준일 이전)
차이 이유는 적지 않는다 (확인된 것만 note 에).
사용: python collect/zone_official_compare.py
"""
import json
import os
import sys
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.stdout.reconfigure(encoding="utf-8")
# 구역 → (기준 고시, 고시일, 면적, 면적 쪽, 정비개량계획 동수, 동수 쪽, 현재 세대수, 세대수 고시·쪽)
OFFICIAL = {
    "10-19": {"gosi": "대구광역시 고시 제2026-169호", "date": "2026-09-21", "area": 28425.9, "area_at": "제2026-169호 첨부 PDF 1쪽 「정비구역의 위치 및 면적」",
              "bldg": 117, "bldg_at": "제2026-169호 첨부 PDF 4쪽 「정비개량계획(동) 계 117」", "hhld": 264, "hhld_at": "제2026-169호 첨부 PDF 9쪽 「현재 세대수 264세대」"},
    "10-44": {"gosi": "대구광역시 고시 제2019-43호", "date": "2019-03-11", "area": 38752.1, "area_at": "제2019-43호 첨부 PDF 4쪽 「정비개량계획」 표의 구역 면적",
              "bldg": 75, "bldg_at": "제2019-43호 첨부 PDF 4쪽 「정비개량계획(동) 합계 75」", "hhld": 568, "hhld_at": "제2019-43호 첨부 PDF 6쪽 「기존 : 568세대」"},
    "10-01": {"gosi": "대구광역시 고시 제2026-25호", "date": "2026-02-20", "area": 91526.6, "area_at": "제2026-25호 첨부 PDF 2쪽 「정비구역의 위치 및 면적」",
              "bldg": 485, "bldg_at": "제2026-25호 첨부 PDF 4쪽 「정비개량계획(동) 계 485」", "hhld": None, "hhld_at": "현재 세대수 문장 없음"},
    "10-05": {"gosi": "대구광역시 고시 제2025-206호", "date": "2025-11-10", "area": 81068.8, "area_at": "제2025-206호 첨부 PDF 1쪽 「정비구역의 위치 및 면적」",
              "bldg": 472, "bldg_at": "제2025-206호 첨부 PDF 3쪽 「정비개량계획(동) 합계 472」", "hhld": 1072, "hhld_at": "제2025-206호 첨부 PDF 7쪽 「현재 세대수 1,072」(기정 칸)"},
    "10-36": {"gosi": "대구광역시 고시 제2022-78호", "date": "2022-03-30", "area": 178029.4, "area_at": "제2022-78호 첨부 PDF 1쪽 「정비구역의 위치 및 면적」",
              "bldg": 986, "bldg_at": "제2022-78호 첨부 PDF 7쪽 「정비개량계획(동) 계 986」", "hhld": 1832, "hhld_at": "제2022-78호 첨부 PDF 10쪽 「현재 세대수 1,832세대」"},
}


def pnu_of(r):
    return r["sigunguCd"] + r["bjdongCd"] + ("1" if r.get("platGbCd", "0") == "0" else "2") + r["bun"].zfill(4) + r["ji"].zfill(4)


def main():
    P = json.load(open(os.path.join(ROOT, "web", "data", "namgu", "prescreen.json"), encoding="utf-8"))
    area = dict(P["parcels"])
    dem = json.load(open(os.path.join(ROOT, "data", "extra_demolition_남구.json"), encoding="utf-8"))
    dem = dem["items"] if "items" in dem else [r for v in dem["by_dong"].values() for r in (v if isinstance(v, list) else v.get("items", []))]
    out = []
    for z in P["zones"]:
        o = OFFICIAL[z["no"]]
        ps = set(z["pnus"])
        base = o["date"].replace("-", "")
        B = [b for b in P["bldgs"] if b[0] in ps]
        main = [b for b in B if b[2] == 1]
        def until(L):
            return [b for b in L if b[7] and b[7][:8] <= base]
        nodate_main = [b for b in main if not b[7]]
        D = [r for r in dem if pnu_of(r) in ps]
        dday = Counter("날짜 없음" if not str(r.get("demolExtngDay", "")).strip() else str(r["demolExtngDay"])[:4] for r in D)
        restored = len(D)
        bldcnt_sum = sum(int(r.get("bldCnt") or 0) for r in D)
        ours_main, ours_all = len(until(main)), len(until(B))
        row = {"zone": z["name"], "no": z["no"], "official": o,
               "ours": {"area": round(sum(area.get(x, 0) for x in ps), 1), "parcels": len(ps), "parcels_with_area": sum(1 for x in ps if x in area),
                        "bldg_main_until": ours_main, "bldg_all_until": ours_all, "bldg_main_nodate": len(nodate_main),
                        "bldg_main_now": len(main), "hhld_main_until": sum(int(b[12] or 0) for b in until(main)),
                        "demol_records": len(D), "demol_bldg": restored, "demol_bldcnt_sum": bldcnt_sum, "demol_kinds": dict(Counter(r.get("demolExtngGbCdNm") for r in D)), "demol_days": dict(dday),
                        "bldg_main_until_plus_demol": ours_main + restored,
                        "not_restored": (o["bldg"] - ours_main - restored) if o["bldg"] is not None else None}}
        out.append(row)
        u = row["ours"]
        print(z["no"], z["name"], "| 면적 공식", o["area"], "우리", u["area"], "| 동수 공식", o["bldg"], "우리(주, 기준일 이전)", ours_main, "(부속 포함", ours_all, ") 사용승인일 없음", u["bldg_main_nodate"],
              "+ 멸실대장", restored, "→", u["bldg_main_until_plus_demol"], "못 되살림", u["not_restored"], "| 세대 공식", o["hhld"], "우리", u["hhld_main_until"])
    json.dump({"note": __doc__.strip().split("\n")[0], "zones": out}, open(os.path.join(ROOT, "data", "zone_official_compare.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
