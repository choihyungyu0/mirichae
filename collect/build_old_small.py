"""남구 30년 이상 소규모 노후 건축물 후보 목록 → web/data/namgu/old_small.json

판정이 아니라 점검 대상 「후보」 목록이다. 점검 대상 확정은 건축안전팀(구조전문위원회 자문)이 한다.

기준 (원문 확인 2026-12-16, docs/ai_check.md 「소규모 노후 건축물 기준」)
  건축물관리법 제15조 제1항 제1호: 사용승인 후 30년 이상 지난 건축물 중 조례로 정하는 규모의 건축물
  대구광역시 남구 건축물관리 조례(제1443호, 2023.3.10.) 제6조 제1항:
    3층 이하로써 연면적 1천 제곱미터 이하인 건축물 중 구조전문위원회의 자문결과 점검이 필요하다고 인정되는 경우.
    제외: 1. 법 제13조·제14조 정기점검·긴급점검 대상  2. 시설물안전법 제7조 시설물  3. 도시정비법 제2조 정비구역 내 건축물
이 자료로 할 수 있는 것
  - 사용승인일 1996-12-16 이전(기준일 2026-12-16에서 30년), 지상층수 3 이하, 연면적 1,000㎡ 이하, 주건축물
  - 정비구역: 판정을 마친 5개 구역의 「대상」 필지 위 건물만 빼고, 「확인 필요」 필지는 표시만 한다(나머지 정비구역은 확인 못 함)
  - 사용승인 연도가 1900년보다 앞이거나 기준일보다 뒤인 줄은 대장 입력 오류로 보고 후보에서 빼며,
    「사용승인일 확인 필요」로 따로 센다(counts.useapr_check, 지번 목록 useapr_check). 지우지 않는다
  - 정기점검 대상·시설물 여부는 대장에 없어 거르지 못한다(1천㎡ 이하·3층 이하라 대부분 해당 없음, 문서에 적음)
입력 data/namgu_title.csv(표제부), data/bldginfo_남구.csv(위치), web/data/namgu/resident.json(5개 구역 필지)
"""
import csv
import json
import os
from collections import Counter, defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = "20261216"
CUT = "19961216"          # 이날 이전(같은 날 포함) 사용승인이면 30년 이상
MAX_FLR, MAX_AREA = 3, 1000.0
DONG = {"2720010100": "이천동", "2720010200": "봉덕동", "2720010300": "대명동"}
# 많은 사람이 드나드는 용도(대장 주용도 대분류). 학원·의원은 근린생활시설 안에 있어 주용도만으로는 가를 수 없다
MULTI = ["판매시설", "판매및영업시설", "의료시설", "교육연구시설", "교육연구및복지시설", "노유자시설", "문화및집회시설", "종교시설",
         "숙박시설", "위락시설", "운동시설", "수련시설", "관광휴게시설", "제1종근린생활시설", "제2종근린생활시설", "근린생활시설"]


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def jibun_of(pnu):
    b, s = int(pnu[11:15]), int(pnu[15:19])
    return ("산" if pnu[10] == "2" else "") + str(b) + ("-" + str(s) if s else "")


def build():
    T = [t for t in csv.DictReader(open(os.path.join(ROOT, "data/namgu_title.csv"), encoding="utf-8-sig")) if t["main_atch"] == "주건축물"]
    pos = defaultdict(list)
    for b in csv.DictReader(open(os.path.join(ROOT, "data/bldginfo_남구.csv"), encoding="utf-8-sig")):
        if b["lon"] and b["lat"]:
            pos[b["pnu"]].append((float(b["lon"]), float(b["lat"])))
    res = json.load(open(os.path.join(ROOT, "web/data/namgu/resident.json"), encoding="utf-8"))
    zone_hit = {}
    for d, js in res["parcels"].items():
        for j, hs in js.items():
            zone_hit[(d, j)] = (min(h[1] for h in hs), res["zones"][hs[0][0]]["name"])

    cnt = Counter()
    rows, useapr_check = [], []
    for t in T:
        u = (t["useapr_day"] or "").strip()
        if not (len(u) == 8 and u.isdigit() and u[:4] != "0000"):
            cnt["no_useapr"] += 1
            continue
        if u[:4] < "1900" or u > BASE:   # 대장 입력 오류로 보이는 사용승인일: 후보에 넣지 않고 따로 남긴다
            cnt["useapr_check"] += 1
            useapr_check.append([DONG.get(t["pnu"][:10], ""), jibun_of(t["pnu"]), u, t["main_purps_nm"] or "용도 미상", num(t["grnd_flr"]), num(t["tot_area"])])
            continue
        if u > CUT:
            cnt["under30"] += 1
            continue
        cnt["over30"] += 1
        f, a = num(t["grnd_flr"]), num(t["tot_area"])
        if f is None or a is None or a <= 0:
            cnt["over30_size_unknown"] += 1
            continue
        if f > MAX_FLR or a > MAX_AREA:
            cnt["over30_too_big"] += 1
            continue
        pnu = t["pnu"]
        dong = DONG.get(pnu[:10], "")
        jb = jibun_of(pnu)
        z = zone_hit.get((dong, jb))
        if z and z[0] == 1:
            cnt["in_zone5"] += 1
            continue
        p = pos.get(pnu)
        lon = round(sum(x for x, _ in p) / len(p), 6) if p else None
        lat = round(sum(y for _, y in p) / len(p), 6) if p else None
        cnt["no_pos"] += p is None
        purps = t["main_purps_nm"] or "용도 미상"
        rows.append([dong, jb, t["bld_nm"] or "", t["dong_nm"] or "", purps, t["strct_nm"] or "", u, round(a, 2), int(f),
                     int(BASE[:4]) - int(u[:4]) - (1 if BASE[4:] < u[4:] else 0), 1 if purps in MULTI else 0,
                     z[1] if z else "", lon, lat])
    cnt["candidates"] = len(rows)
    cnt["edge_1000"] = sum(1 for r in rows if r[7] == 1000.0)
    out = {
        "base_date": BASE[:4] + "-" + BASE[4:6] + "-" + BASE[6:],
        "cut_date": CUT[:4] + "-" + CUT[4:6] + "-" + CUT[6:],
        "rule": "사용승인 30년 이상 · 지상 3층 이하 · 연면적 1,000㎡ 이하 · 주건축물 (건축물관리법 제15조 제1항 제1호, 대구광역시 남구 건축물관리 조례 제6조 제1항)",
        "exclude": "판정을 마친 정비구역 5곳의 「대상」 필지 건물은 뺌 (조례 제6조 제1항 제3호). 나머지 정비구역, 정기점검·긴급점검 대상, 시설물 여부는 거르지 못함",
        "multi_uses": MULTI,
        "counts": dict(cnt),
        "useapr_check": sorted(useapr_check),
        "useapr_check_rule": "사용승인 연도가 1900년보다 앞이거나 기준일보다 뒤인 줄. 후보에서 빼고 따로 셈 (대장 확인 필요)",
        "total_main": len(T),
        "cols": ["법정동", "지번", "건물명", "동명", "주용도", "구조", "사용승인일", "연면적", "지상층수", "경과연수", "다중이용", "정비구역 확인 필요", "경도", "위도"],
        "rows": sorted(rows, key=lambda r: (r[0], r[6])),
    }
    json.dump(out, open(os.path.join(ROOT, "web/data/namgu/old_small.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    return out


if __name__ == "__main__":
    o = build()
    print(json.dumps(o["counts"], ensure_ascii=False))
    print("동별", Counter(r[0] for r in o["rows"]))
    print("용도별", Counter(r[4] for r in o["rows"]).most_common())
    print("다중이용", sum(r[10] for r in o["rows"]), "정비구역 확인 필요", sum(1 for r in o["rows"] if r[11]))
    print("크기", os.path.getsize(os.path.join(ROOT, "web/data/namgu/old_small.json")))
