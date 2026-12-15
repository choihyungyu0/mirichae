"""경계설정 적정성 점검·후보 묶음 탐색용 공간 자료 (남구 전체)

입력: data/namgu_parcels.geojson (collect_prescreen.py parcels), data/buildings_남구.geojson (지도 건물),
      data/zone_landuse_cnflc.csv (토지이용계획 정비구역 등록, 조회한 필지만)
출력: web/data/namgu/boundary.json
  parcels : [pnu, 지목, 둘레(m), 경도, 위도]                       (색인 i)
  adj     : [i, j, 맞닿은 길이(m)]                                (1m 이상 맞닿은 필지 쌍)
  bpn     : {i: [[사용승인일, 지상층, 주용도], ...]}              (지도 건물, 필지별)
  bmulti  : [[건물 id, 사용승인일, 지상층, [[i, 겹친 비율], ...]]] (두 필지 이상에 2㎡·5% 이상 걸친 건물)
  reg     : {i: [[관리번호, 포함·저촉·접함], ...]}                 (조회한 필지만, 나머지는 자료 없음)
사용: python collect/build_boundary.py
"""
import csv
import json
import os
import sys

from pyproj import Transformer
from shapely.geometry import shape
from shapely.ops import transform
from shapely.strtree import STRtree

for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8")
    except Exception:
        pass
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
OUT = os.path.join(ROOT, "web", "data", "namgu", "boundary.json")
TO_M = Transformer.from_crs("EPSG:4326", "EPSG:5186", always_xy=True).transform
TOUCH_M = 1.0      # 이보다 짧게 닿으면(꼭짓점 접촉 등) 맞닿음으로 안 본다
TOL = 0.25         # 지적 도형의 미세한 틈을 메우는 거리(m)
MIN_PART = 2.0     # 건물이 필지에 2㎡ 이상이면서
MIN_SHARE = 0.05   # 건물 면적의 5% 이상 걸쳐야 그 필지에 걸친 것으로 본다 (건물 도형과 지적의 어긋남을 거름)


def main():
    gj = json.load(open(os.path.join(DATA, "namgu_parcels.geojson"), encoding="utf-8"))
    pn, geo, rows = [], [], []
    for ft in gj["features"]:
        g4326 = shape(ft["geometry"])
        g = transform(TO_M, g4326).buffer(0)
        jb = ft["properties"].get("jibun", "")
        jimok = jb.split(" ")[-1] if " " in jb else ""
        c = g4326.representative_point()
        pn.append(ft["properties"]["pnu"])
        geo.append(g)
        rows.append([ft["properties"]["pnu"], jimok, round(g.length, 1), round(c.x, 6), round(c.y, 6)])
    idx = {p: i for i, p in enumerate(pn)}
    tree = STRtree(geo)
    adj = []
    for i, g in enumerate(geo):
        gb = g.buffer(TOL)
        for j in tree.query(gb):
            j = int(j)
            if j <= i:
                continue
            L = gb.intersection(geo[j].boundary).length
            if L >= TOUCH_M:
                adj.append([i, j, round(L, 1)])
    print("필지", len(pn), "· 맞닿은 쌍", len(adj))

    bj = json.load(open(os.path.join(DATA, "buildings_남구.geojson"), encoding="utf-8"))
    bpn, bmulti = {}, []
    for ft in bj["features"]:
        pr = ft["properties"]
        info = [pr.get("useapr_day") or "", pr.get("grnd_flr") if pr.get("grnd_flr") is not None else "", pr.get("main_purps_nm") or ""]
        if pr.get("pnu") in idx:
            bpn.setdefault(idx[pr["pnu"]], []).append(info)
        g = transform(TO_M, shape(ft["geometry"])).buffer(0)
        parts = []
        for j in tree.query(g):
            a = g.intersection(geo[int(j)]).area
            if a >= MIN_PART and a >= MIN_SHARE * g.area:
                parts.append([int(j), round(a / g.area, 3)])
        if len(parts) >= 2:
            bmulti.append([pr["id"], info[0], info[1], parts])
    print("지도 건물", len(bj["features"]), "· 두 필지 이상에 걸친 건물", len(bmulti))

    reg = {}
    for r in csv.DictReader(open(os.path.join(DATA, "zone_landuse_cnflc.csv"), encoding="utf-8-sig")):
        if r["pnu"] in idx:
            reg.setdefault(idx[r["pnu"]], []).append([r["manage_no"], r["cnflc_nm"]])
    print("정비구역 등록 자료가 있는 필지", len(reg))
    out = {"parcels": rows, "adj": adj, "bpn": bpn, "bmulti": bmulti, "reg": reg,
           "rule": {"touch_m": TOUCH_M, "tol_m": TOL, "min_part_m2": MIN_PART, "min_share": MIN_SHARE},
           "sources": {"parcels": "브이월드 연속지적도 (LP_PA_CBND_BUBUN)", "buildings": "지도 건물 (브이월드 건물 도형)",
                       "reg": "토지이용계획 정비구역 등록 (getLandUseAttr), 조회한 필지 %d곳만" % len(reg)}}
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print("저장 web/data/namgu/boundary.json", os.path.getsize(OUT), "바이트")


if __name__ == "__main__":
    main()
