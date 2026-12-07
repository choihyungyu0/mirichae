# -*- coding: utf-8 -*-
"""시범 고시 3건의 정비구역을 브이월드로 찾기 (지번조서가 없어서 구역 판정 방식을 바꿈)

① 토지이용계획 속성 (NED getLandUseAttr, 필지 PNU 하나씩)
   대표 지번 주변(같은 법정동, 대표 필지에서 RADIUS_M 안) 건물 필지의 토지이용계획을 조회해서
   용도지역·지구 이름에 정비구역·재개발·재건축·주거환경개선 이 들어간 줄만 data/gosi_zone_parcels.csv 로.
   관리번호(manageNo)는 '기관 7 + 시군구 5 + 고시 연도 4 + 고시 번호 4 + 지역지구 코드 6 + 일련' 이라
   대표 필지와 관리번호가 같으면 같은 구역으로 본다 (same_zone_as_rep). 관리번호의 연도·번호(zone_gosi)는
   그 구역을 처음 지정·마지막 변경한 고시 번호와 비교할 수 있다.
② 구역 도형 (데이터 API, 남구 범위)
   브이월드에는 정비구역(UDT100) 도형 레이어가 따로 없다. 정비구역과 함께 결정되는 지구단위계획구역
   LT_C_UPISUQ161, 주거환경개선지구 LT_C_UD601, 시장정비구역 LT_C_UB901 을 받아 data/gosi_zone.geojson 으로.
   대표 필지 중심점이 들어가는 도형을 시범 고시에 붙인다 (pilot).

키는 .env 의 VWORLD_KEY (환경변수가 먼저). 요청 주소·오류 글에 키가 들어가므로 찍지 않는다.
사용: python collect/collect_gosi_zone.py [parcels|zone|all|add]   (기본 all)
  add : PILOTS 가운데 아직 data/gosi_zone_parcels.csv 에 없는 구역만 ①을 조회해 덧붙이고,
        data/gosi_zone.geojson 은 다시 받지 않고 대표 지번이 들어가는 도형에 pilot 만 붙인다.
        (먼저 판정한 구역의 결과·도형 번호가 바뀌지 않게)
"""
import csv
import json
import math
import os
import sys
import time

import requests
from shapely.geometry import shape, Point

for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8")

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DATA = os.path.join(ROOT, "data")
BUILD = os.path.join(ROOT, "web", "data", "namgu", "buildings.min.json")
OUT_PARCELS = os.path.join(DATA, "gosi_zone_parcels.csv")
OUT_ZONE = os.path.join(DATA, "gosi_zone.geojson")

DOMAIN = os.environ.get("VWORLD_DOMAIN", "https://cbnu-lawmap.github.io")
LANDUSE = "https://api.vworld.kr/ned/data/getLandUseAttr"
DATA_API = "https://api.vworld.kr/req/data"
KEYWORDS = ("정비구역", "재개발", "재건축", "주거환경개선")
RADIUS_M = 300   # 구역 면적 2.8만~9.2만㎡ 를 넉넉히 덮는 거리. 700m 는 구역당 3천 필지가 넘어 줄임
SLEEP = 0.05
ZONE_LAYERS = {"LT_C_UPISUQ161": "지구단위계획구역", "LT_C_UD601": "주거환경개선지구", "LT_C_UB901": "시장정비구역"}

# 시범 고시 3건: 대표 지번은 고시 본문(토지이음 상세)에 적힌 「○○번지 일원」
PILOTS = [
    {"gosi": "대구광역시 고시 제2026-169호", "zone": "서봉덕 재개발구역", "rep_pnu": "2720010200105400001",
     "rep": "봉덕동 540-1", "history": ["2009-42", "2019-38", "2020-42"]},
    {"gosi": "대구광역시 고시 제2025-184호", "zone": "대명6동 44구역 재건축구역", "rep_pnu": "2720010300111110000",
     "rep": "대명동 1111", "history": ["2019-43", "2023-147"]},
    {"gosi": "대구광역시 고시 제2026-25호", "zone": "대명3동 뉴타운 재개발구역", "rep_pnu": "2720010300123010002",
     "rep": "대명동 2301-2", "history": ["2008-76", "2019-177", "2022-60"]},
    # 정비구역 대장(build_zone_ledger.py)으로 고시와 연결된 구역 3곳 (2026-12-08 추가). 대표 지번은 대장 위치·고시 본문의 「○○번지 일원」
    #   gosi = 그 구역 고시 중 가장 최근 것, also = 같은 구역의 다른 고시 (구역 판정을 함께 씀)
    {"gosi": "대구광역시 고시 제2025-206호", "zone": "대명2동 명덕지구 재개발구역", "rep_pnu": "2720010300120170002",
     "rep": "대명동 2017-2", "ledger": "10-05", "also": ["대구광역시 남구 고시 제2025-137호"]},
    {"gosi": "대구광역시 남구 고시 제2025-134호", "zone": "문화지구 재개발구역", "rep_pnu": "2720010100104740001",
     # 2026-12-08 조회 결과: 대표 지번 이천동 474-1 이 연속지적도(LP_PA_CBND_BUBUN)·PNU 검색·브이월드 주소 검색 모두에 없음
     #   (2025-11 준공 뒤 지번이 정리된 것으로 보임) → 위치를 못 찾아 구역 판정 보류. 새 지번을 확인하면 rep_pnu 를 바꿔 add 로 다시 조회
     "rep": "이천동 474-1", "ledger": "10-09", "also": ["대구광역시 남구 고시 제2025-127호"]},
    {"gosi": "대구광역시 고시 제2026-27호", "zone": "대명4동 재개발구역", "rep_pnu": "2720010300130200001",
     "rep": "대명동 3020-1", "ledger": "10-36", "also": []},
]
# 먼저 판정한 구역의 다른 고시 (같은 대장 구역): 구역 판정을 함께 쓴다
ALSO = {"대구광역시 고시 제2026-25호": ["대구광역시 고시 제2026-51호", "대구광역시 남구 고시 제2026-29호"],
        "대구광역시 고시 제2025-184호": ["대구광역시 남구 고시 제2025-123호"]}
for _pl in PILOTS:
    _pl.setdefault("also", ALSO.get(_pl["gosi"], []))
EMD = {"2720010100": "이천동", "2720010200": "봉덕동", "2720010300": "대명동"}
COLS = ["pilot_gosi", "pilot_zone", "pnu", "emd", "jibun", "dist_m", "area_code", "area_name",
        "manage_no", "zone_gosi", "same_zone_as_rep"]


def load_key():
    k = os.environ.get("VWORLD_KEY", "").strip()
    if not k and os.path.exists(os.path.join(ROOT, ".env")):
        for line in open(os.path.join(ROOT, ".env"), encoding="utf-8"):
            if line.startswith("VWORLD_KEY="):
                k = line.split("=", 1)[1].strip()
    if not k:
        raise SystemExit("VWORLD_KEY 없음")
    return k


class Api:
    def __init__(self, key):
        self.key, self.calls = key, 0
        self.s = requests.Session()
        self.s.headers["Referer"] = DOMAIN + "/"

    def get(self, url, params):
        self.calls += 1
        for wait in (2, 5, 15, 30, 60, 120, 0):   # 브이월드는 가끔 몇십 초씩 응답이 없다
            try:
                r = self.s.get(url, params={**params, "key": self.key, "domain": DOMAIN}, timeout=30)
                if r.status_code < 500:
                    return r.json()
            except (requests.RequestException, ValueError) as e:
                err = type(e).__name__
            if wait:
                time.sleep(wait)
        raise SystemExit(f"브이월드 응답 없음 ({url.split('/')[-1]})")


def parcel_point(api, pnu, centers):
    """대표 필지 중심점: 건물이 있으면 건물 중심, 없으면 연속지적도(LP_PA_CBND_BUBUN) 도형 중심"""
    if pnu in centers:
        return centers[pnu]
    js = api.get(DATA_API, {"service": "data", "request": "GetFeature", "version": "2.0", "data": "LP_PA_CBND_BUBUN",
                            "format": "json", "crs": "EPSG:4326", "attrFilter": f"pnu:=:{pnu}",
                            "geometry": "true", "attribute": "true", "size": "1"})
    feats = ((js.get("response", {}).get("result") or {}).get("featureCollection") or {}).get("features", [])
    if not feats:
        return None
    c = shape(feats[0]["geometry"]).centroid
    return (c.x, c.y)


def dist_m(a, b):
    dx = (a[0] - b[0]) * 111320 * math.cos(math.radians(a[1]))
    dy = (a[1] - b[1]) * 110540
    return math.hypot(dx, dy)


def jibun(pnu):
    bun, ji = int(pnu[11:15]), int(pnu[15:19])
    return ("산" if pnu[10] == "2" else "") + (f"{bun}-{ji}" if ji else str(bun))


def landuse(api, pnu):
    js = api.get(LANDUSE, {"pnu": pnu, "format": "json", "numOfRows": "100"})
    f = (js.get("landUses") or {}).get("field") or []
    return [f] if isinstance(f, dict) else f


def building_centers():
    g = json.load(open(BUILD, encoding="utf-8"))
    acc = {}
    for ft in g["features"]:
        c = shape(ft["geometry"]).centroid
        acc.setdefault(ft["properties"]["pnu"], []).append((c.x, c.y))
    return {p: (sum(x for x, _ in v) / len(v), sum(y for _, y in v) / len(v)) for p, v in acc.items()}


def run_parcels(api, centers):
    rows, total_q = [], 0
    for pl in PILOTS:
        rp = parcel_point(api, pl["rep_pnu"], centers)
        if rp is None:
            print(f"  {pl['zone']}: 대표 필지 위치를 찾지 못함, 건너뜀")
            continue
        pl["rep_point"] = rp
        rep_mn = {r.get("manageNo") for r in landuse(api, pl["rep_pnu"])
                  if r.get("prposAreaDstrcCode") == "UDT100"}
        pl["rep_manage_no"] = sorted(rep_mn)
        near = sorted((p for p, c in centers.items()
                       if p[:10] == pl["rep_pnu"][:10] and dist_m(c, rp) <= RADIUS_M),
                      key=lambda p: dist_m(centers[p], rp))
        if pl["rep_pnu"] not in near:
            near.insert(0, pl["rep_pnu"])
        hit = 0
        for pnu in near:
            total_q += 1
            for r in landuse(api, pnu):
                nm = r.get("prposAreaDstrcCodeNm") or ""
                if not any(k in nm for k in KEYWORDS):
                    continue
                mn = r.get("manageNo") or ""
                rows.append({"pilot_gosi": pl["gosi"], "pilot_zone": pl["zone"], "pnu": pnu,
                             "emd": EMD.get(pnu[:10], ""), "jibun": jibun(pnu),
                             "dist_m": round(dist_m(centers.get(pnu, rp), rp)),
                             "area_code": r.get("prposAreaDstrcCode"), "area_name": nm, "manage_no": mn,
                             "zone_gosi": f"{mn[12:16]}-{int(mn[16:20])}" if len(mn) >= 20 and mn[12:20].isdigit() else "",
                             "same_zone_as_rep": mn in rep_mn})
                hit += 1
            time.sleep(SLEEP)
        same = {r["pnu"] for r in rows if r["pilot_gosi"] == pl["gosi"] and r["same_zone_as_rep"]}
        print(f"  {pl['zone']}: 주변 필지 {len(near)}개 조회, 해당 줄 {hit}, 대표 필지와 같은 정비구역 필지 {len(same)}개, "
              f"대표 관리번호 {pl['rep_manage_no']}")
    with open(OUT_PARCELS, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLS)
        w.writeheader()
        w.writerows(rows)
    print(f"저장 {os.path.relpath(OUT_PARCELS, ROOT)}: {len(rows)}줄 (필지 조회 {total_q}건)")


def run_zone(api, centers):
    g = json.load(open(BUILD, encoding="utf-8"))
    xs, ys = [], []
    for ft in g["features"]:
        b = shape(ft["geometry"]).bounds
        xs += [b[0], b[2]]
        ys += [b[1], b[3]]
    box = (min(xs), min(ys), max(xs), max(ys))
    for pl in PILOTS:
        pl.setdefault("rep_point", parcel_point(api, pl["rep_pnu"], centers))
    feats = []
    for layer, label in ZONE_LAYERS.items():
        page = 1
        while True:
            js = api.get(DATA_API, {"service": "data", "request": "GetFeature", "version": "2.0", "data": layer,
                                    "format": "json", "crs": "EPSG:4326", "geomFilter": "BOX(%f,%f,%f,%f)" % box,
                                    "size": "1000", "page": str(page), "geometry": "true", "attribute": "true"})
            resp = js.get("response", {})
            got = ((resp.get("result") or {}).get("featureCollection") or {}).get("features", [])
            for ft in got:
                p = ft["properties"]
                if p.get("sigg_name") and p["sigg_name"] != "남구":
                    continue
                geom = shape(ft["geometry"])
                pilot = [pl["gosi"] for pl in PILOTS if pl.get("rep_point") and geom.contains(Point(pl["rep_point"]))]
                p.update({"layer": layer, "layer_name": label, "pilot": pilot[0] if pilot else "",
                          "pilot_zone": next((pl["zone"] for pl in PILOTS if pilot and pl["gosi"] == pilot[0]), "")})
                feats.append({"type": "Feature", "geometry": ft["geometry"], "properties": p})
            total = int((resp.get("page") or {}).get("total") or 1)
            if page >= total or not got:
                break
            page += 1
        print(f"  {layer} {label}: 누적 {len(feats)}개")
    with open(OUT_ZONE, "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": feats}, f, ensure_ascii=False)
    print(f"저장 {os.path.relpath(OUT_ZONE, ROOT)}: 도형 {len(feats)}개")
    for pl in PILOTS:
        m = [ft["properties"] for ft in feats if ft["properties"]["pilot"] == pl["gosi"]]
        print(f"  {pl['zone']} ({pl['gosi']}): 대표 지번이 들어가는 도형 {len(m)}개 "
              + "; ".join(f"{x['layer_name']} {x.get('dgm_nm') or x.get('uname')} 면적 {x.get('dgm_ar', '-')}㎡ "
                          f"고시 {x.get('ntfc_sn', x.get('dyear', ''))}" for x in m))


def run_add(api, centers):
    """아직 조회하지 않은 시범 구역만 ① 조회해 덧붙이고, 도형에는 pilot 만 붙인다 (도형 다시 받지 않음)"""
    old = list(csv.DictReader(open(OUT_PARCELS, encoding="utf-8-sig"))) if os.path.exists(OUT_PARCELS) else []
    have = {r["pilot_gosi"] for r in old}
    new = [pl for pl in PILOTS if pl["gosi"] not in have]
    keep = PILOTS[:]
    try:
        for pl in new:                         # 구역마다 따로 조회해 바로 덧붙인다 (중간에 끊겨도 앞 구역은 남게)
            PILOTS[:] = [pl]
            run_parcels(api, centers)          # 이 구역만 조회해 OUT_PARCELS 에 쓰고
            added = list(csv.DictReader(open(OUT_PARCELS, encoding="utf-8-sig")))
            with open(OUT_PARCELS, "w", encoding="utf-8-sig", newline="") as f:   # 기존 줄 뒤에 붙인다
                w = csv.DictWriter(f, fieldnames=COLS)
                w.writeheader()
                w.writerows(old + added)
            old += added
            print(f"덧붙임 {os.path.relpath(OUT_PARCELS, ROOT)}: {pl['zone']} 새 {len(added)}줄, 합계 {len(old)}줄")
        if not new:
            print("새로 조회할 구역 없음")
    finally:
        PILOTS[:] = keep
    g = json.load(open(OUT_ZONE, encoding="utf-8"))
    for pl in PILOTS:
        if any(ft["properties"].get("pilot") == pl["gosi"] for ft in g["features"]):
            continue
        rp = pl.get("rep_point") or parcel_point(api, pl["rep_pnu"], centers)
        if rp is None:
            print(f"  {pl['zone']}: 대표 필지 위치 없음 → 도형 못 붙임")
            continue
        hit = [ft for ft in g["features"] if shape(ft["geometry"]).contains(Point(rp))]
        free = [ft for ft in hit if not ft["properties"].get("pilot")]
        if not free:
            why = "대표 지번이 들어가는 도형 없음" if not hit else "들어가는 도형이 이미 다른 시범 구역에 붙어 있음"
            print(f"  {pl['zone']}: {why}")
            continue
        # 여러 개면 가장 작은 도형 (구역에 가장 가까운 경계)
        ft = min(free, key=lambda f: shape(f["geometry"]).area)
        ft["properties"].update({"pilot": pl["gosi"], "pilot_zone": pl["zone"]})
        p = ft["properties"]
        print(f"  {pl['zone']}: {p['layer_name']} {p.get('dgm_nm') or p.get('uname')} 고시 {p.get('ntfc_sn', '')} (대표 지번 포함 도형 {len(hit)}개)")
    with open(OUT_ZONE, "w", encoding="utf-8") as f:
        json.dump(g, f, ensure_ascii=False)


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "all"
    api = Api(load_key())
    centers = building_centers()
    if mode == "add":
        run_add(api, centers)
        print(f"브이월드 호출 {api.calls}건")
        return 0
    if mode in ("parcels", "all"):
        run_parcels(api, centers)
    if mode in ("zone", "all"):
        run_zone(api, centers)
    print(f"브이월드 호출 {api.calls}건")
    return 0


if __name__ == "__main__":
    sys.exit(main())
