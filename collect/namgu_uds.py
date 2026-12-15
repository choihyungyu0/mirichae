"""대구 남구 주거환경개선지구(UDS100) 필지 정리 → data/namgu_uds.json

판정을 마친 정비구역 5곳은 UDT100(정비구역)만 본다. 조회하면서 함께 저장된 토지이용계획 줄 가운데
UDS100(주거환경개선지구)이 붙은 필지를 모아, 구역 여부 확인 화면이 「5곳에는 없음. 주거환경개선지구 해당」으로
따로 알려 줄 수 있게 한다. 판정표와 5개 구역 숫자는 바꾸지 않는다.

입력
  data/gosi_zone_parcels.csv  시범 고시 구역 둘레 필지 조회 결과(대명3동 뉴타운 둘레에서 UDS100 151필지)
  data/zone_landuse.csv       5개 구역 필지 조회 때 저장한 정비 관련 토지이용계획 줄
  data/namgu_title.csv        남구 건축물대장 표제부(주건축물 수)
  web/data/namgu/resident.json 5개 구역 필지 색인(겹침 확인용)
지구 이름: 토지이용계획(브이월드)에는 「주거환경개선지구」라는 종류 이름만 있고, 토지이음 필지 화면도
「주거환경개선지구(…)<도시저소득주민의주거환경개선을위한임시조치법>」으로만 적혀 있다. 대구 고시 목록에서도
찾지 못해 이름은 「자료 없음」으로 둔다.
"""
import csv
import json
import os
from collections import Counter, defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DONG = {"2720010100": "이천동", "2720010200": "봉덕동", "2720010300": "대명동"}
NAME_NONE = "지구 이름 자료 없음"
EUM_TEXT = "주거환경개선지구(건축과에서 건축후퇴선 도면을 열람(발급)하시기 바랍니다.)<도시저소득주민의주거환경개선을위한임시조치법>"


def rd(p):
    return list(csv.DictReader(open(os.path.join(ROOT, p), encoding="utf-8-sig")))


def label_of(mn, gosi):
    extra = "" if not gosi or gosi.startswith("0000") else ", 등록 고시번호 " + gosi
    return "주거환경개선지구 해당(" + NAME_NONE + extra + ")"


def build():
    rows = []
    for r in rd("data/gosi_zone_parcels.csv"):
        if r["area_code"] == "UDS100":
            rows.append((r["pnu"], r["jibun"], r["manage_no"], r["zone_gosi"], "gosi_zone_parcels.csv (" + r["pilot_zone"] + " 둘레 조회)"))
    for r in rd("data/zone_landuse.csv"):
        if r["area_code"] == "UDS100":
            rows.append((r["pnu"], r["jibun"], r["manage_no"], r["zone_gosi"], "zone_landuse.csv (5개 구역 필지 조회)"))
    res = json.load(open(os.path.join(ROOT, "web/data/namgu/resident.json"), encoding="utf-8"))
    title = rd("data/namgu_title.csv")
    main = Counter(t["pnu"] for t in title if t["main_atch"] == "주건축물")
    allb = Counter(t["pnu"] for t in title)

    mns = sorted({r[2] for r in rows}, key=lambda m: (-sum(1 for x in rows if x[2] == m), m))
    dist = {m: {"manage_no": m, "name": None, "zone_gosi": next(x[3] for x in rows if x[2] == m)} for m in mns}
    par = {}
    for pnu, jb, mn, gosi, src in rows:
        p = par.setdefault(pnu, {"pnu": pnu, "dong": DONG[pnu[:10]], "jibun": jb, "manage_no": [], "src": []})
        if mn not in p["manage_no"]:
            p["manage_no"].append(mn)
        if src not in p["src"]:
            p["src"].append(src)
    for p in par.values():
        p["main_bldg"] = main[p["pnu"]]
        p["all_bldg"] = allb[p["pnu"]]
        p["in_zone5"] = p["jibun"] in res["parcels"].get(p["dong"], {})
    for m, d in dist.items():
        ps = [p for p in par.values() if m in p["manage_no"]]
        d["label"] = label_of(m, d["zone_gosi"])
        d["parcels"] = len(ps)
        d["main_bldg"] = sum(p["main_bldg"] for p in ps)
        d["parcels_with_bldg"] = sum(1 for p in ps if p["main_bldg"])
        by = defaultdict(lambda: [0, 0])
        for p in ps:
            k = p["dong"] + " " + p["jibun"].split("-")[0]
            by[k][0] += 1
            by[k][1] += p["main_bldg"]
        d["by_bonbun"] = {k: {"parcels": v[0], "main_bldg": v[1]} for k, v in sorted(by.items())}
        d["by_dong"] = dict(Counter(p["dong"] for p in ps))
    out = {
        "note": "남구 주거환경개선지구(UDS100) 필지. 5개 정비구역 판정에는 쓰지 않고, 구역 여부 확인에서 따로 표시만 한다",
        "code": "UDS100",
        "name_source": "브이월드 토지이용계획은 종류 이름만, 토지이음 필지 화면 문구: " + EUM_TEXT + ". 대구 고시 목록에 해당 고시 없음",
        "coverage": "5개 구역 조회와 시범 고시 구역 둘레 조회에서 함께 저장된 줄만 모았다. 지구 전체 필지를 찾은 것이 아니다",
        "districts": list(dist.values()),
        "parcels": sorted(par.values(), key=lambda p: (p["dong"], [int(x) for x in p["jibun"].replace("산", "").split("-")])),
        "overlap_zone5": sum(p["in_zone5"] for p in par.values()),
    }
    json.dump(out, open(os.path.join(ROOT, "data/namgu_uds.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    return out


if __name__ == "__main__":
    o = build()
    for d in o["districts"]:
        print(d["manage_no"], d["zone_gosi"], d["label"], "필지", d["parcels"], "주건축물", d["main_bldg"], d["by_dong"])
        for k, v in d["by_bonbun"].items():
            print("   ", k, v)
    print("필지", len(o["parcels"]), "5개 구역과 겹침", o["overlap_zone5"])
