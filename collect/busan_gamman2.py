"""부산 남구 감만2 재개발구역 외부 검증: 공식 의안 수치와 우리 방식 계산값 나란히 → data/busan_gamman2.json

공식 값: 부산 남구의회 「감만2 재개발사업 정비계획 결정 및 정비구역 지정을 위한 의견청취의 건」
        (council.bsnamgu.go.kr/kr/bill/download?uid=13146, PDF 56쪽) 2쪽 「사업의 개요」 문장 그대로 OFFICIAL 에 적음
우리 값 (대구 남구와 같은 방식):
  구역 필지: 대표 필지 감만동 44 의 토지이용계획(브이월드 getLandUseAttr) 정비구역(UDT100) 관리번호와 같은 관리번호가
            「포함」 또는 「저촉」으로 붙은 필지. 대표 필지에서 RADIUS_M 안의 연속지적도 필지를 모두 조회한다
  건축물: 건축물대장 표제부(BldRgstHubService getBrTitleInfo, 감만동 전체)에서 구역 필지의 주건축물
  노후 연한: 부산광역시 도시 및 주거환경정비 조례(제7751호, 2025.10.1) 제3조 제2항 (국가법령정보센터 원문, ORD_TEXT)
            공동주택: 철근콘크리트·철골콘크리트·철골철근콘크리트·강구조 30년, 그 외 20년
            공동주택 외: 같은 구조 30년(단독주택은 제외), 그 외 20년
            참고로 30년 일괄 값도 함께 낸다. 구조 코드 묶음은 web/prescreen.js 와 같다(21, 41, 42, 3x)
  호수밀도: 조례 제2조 제8호는 공동주택을 「세대수가 가장 많은 층」의 세대로 세지만 표제부에 층별 세대수가 없어 세대수로 셌다(확인 필요)
  면적: 연속지적도 도형 면적 합(EPSG:5186)
키는 .env 의 VWORLD_KEY, DATA_GO_KR_KEY 에서만 읽고 출력하지 않는다.
사용: python collect/busan_gamman2.py
"""
import json
import math
import os
import sys
import time
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8")
    except Exception:
        pass
from shapely.geometry import shape  # noqa: E402
from shapely.ops import transform  # noqa: E402

from collect_gosi_zone import Api, load_key, landuse, DATA_API  # noqa: E402
import collect_zone_hub as hub  # noqa: E402

ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, "data", "busan_gamman2.json")
CACHE = os.path.join(ROOT, "data", "busan_gamman2_cache.json")
REP = "2629011100100440000"  # 부산 남구 감만동 44
RADIUS_M = 450
STOP_M = 100
# 2026-12-16: 부산 수영1 은 정비구역이 UDR100(주택재개발정비구역)으로만 붙어 있어 두 코드를 모두 본다.
# 처음 계산(UDT100 만)과 비교하려고 새 조회는 캐시의 landuse2 에 따로 둔다
CODES = ("UDT100", "UDR100")
BASES = ["2026-12-16", "2024-07-31"]  # 우리 자료 받은 날, 의안의 정비구역 지정 신청일(추진경위)

OFFICIAL = {
    "source": "부산 남구의회 의안 「감만2 재개발사업 정비계획 결정 및 정비구역 지정을 위한 의견청취의 건」 (council.bsnamgu.go.kr/kr/bill/download?uid=13146)",
    "quotes": [
        {"page": 2, "text": "1) 위치 : 부산광역시 남구 감만동 44번지 일원 2) 면적 : 52,762㎡ (약 15,960평) 3) 현 황  : 토 지  516필 지, 건 축 물  226동, 상 주 가 구  482세 대(가 옥 주  337세 대, 세 입 자  145세 대)"},
        {"page": 15, "text": "8. 기존 건축물의 정비․개량에 관한 계획 (표 끝줄, PDF 글자 그대로) 계52,762-226--226--",
         "columns": "표 머리: 정비개량계획(동) 계, 존치, 개수, 철거후신축, 철거이주. 끝줄은 면적 52,762, 계 226, 철거후신축 226 으로 읽힘"},
        {"page": 9, "text": "2024.07.31. : 감만2 재개발사업 정비계획 결정 및 정비구역 지정 신청"},
    ],
    "area_m2": 52762, "parcels": 516, "bldg": 226, "households_resident": 482,
    "not_in_document": ["노후·불량건축물 동수", "노후도", "호수밀도", "현황 수치의 기준 시점"],
    "note": "PDF 56쪽의 글자를 모두 뽑아 찾았다. 그림만 있는 쪽은 5쪽(토지이용계획도), 7쪽(배치도), 8쪽(현황 사진)이다.",
}
ORD = "부산광역시 도시 및 주거환경정비 조례(제7751호, 2025.10.1) 제3조 제2항"
ORD_TEXT = ("1. 공동주택 가.철근콘크리트ㆍ철골콘크리트ㆍ철골철근콘크리트 또는 강구조인 공동주택: 30년 나.가목 외의 공동주택: 20년 "
            "2. 공동주택 외의 건축물 가.철근콘크리트ㆍ철골콘크리트ㆍ철골철근콘크리트 또는 강구조 건축물: 30년(「건축법 시행령」 별표 1 제1호에 따른 단독주택은 제외한다) "
            "나.가목 외의 건축물(기존무허가건축물 포함): 20년")


def is_rc(cd):
    cd = str(cd or "")
    return cd in ("21", "41", "42") or (len(cd) == 2 and cd[0] == "3")


def busan_years(b):
    if not b["strct_cd"] and not b["strct_nm"]:
        return None, "구조 없음"
    apt = b["purps_cd"] == "02000"
    house = b["purps_cd"].startswith("01")
    if apt:
        return (30, "공동주택 " + b["strct_nm"] + " 30년") if is_rc(b["strct_cd"]) else (20, "공동주택 " + b["strct_nm"] + " 20년")
    if is_rc(b["strct_cd"]) and not house:
        return 30, "공동주택 외 " + b["strct_nm"] + " 30년"
    return 20, ("단독주택 " if house else "공동주택 외 ") + b["strct_nm"] + " 20년"


def daegu_years(b):
    """대구 조례(제6552호) 제3조 제2항: web/prescreen.js limitOf 와 같음"""
    if b["purps_cd"] == "02000":
        y = int(b["useapr"][:4]) if b["useapr"][:4].isdigit() else None
        if y is None:
            return None
        return 30 if y >= 1994 else (21 + (y - 1985) if y >= 1985 else 20)
    if not b["strct_cd"] and not b["strct_nm"]:
        return None
    return 30 if is_rc(b["strct_cd"]) else 20


def is_old(useapr, years, base):
    if not useapr or len(useapr) < 8 or not useapr[:8].isdigit() or years is None:
        return None
    y, md = int(useapr[:4]), useapr[4:8]
    return (str(y + years) + md) <= base.replace("-", "")


def load_cache():
    return json.load(open(CACHE, encoding="utf-8")) if os.path.exists(CACHE) else {}


def main():
    api = Api(load_key())
    C = load_cache()
    # 1. 대표 필지 정비구역 관리번호
    rep_rows = landuse(api, REP)
    rep_mn = sorted({r.get("manageNo") for r in rep_rows if r.get("prposAreaDstrcCode") in CODES})
    rep_reg = [r.get("registDt") for r in rep_rows if r.get("prposAreaDstrcCode") in CODES]
    print("대표 필지 정비구역 관리번호", rep_mn, "등록일", rep_reg)
    # 2. 주변 연속지적도 필지
    if "parcels" not in C:
        js = api.get(DATA_API, {"service": "data", "request": "GetFeature", "version": "2.0", "data": "LP_PA_CBND_BUBUN", "format": "json",
                                "crs": "EPSG:4326", "attrFilter": f"pnu:=:{REP}", "geometry": "true", "attribute": "true", "size": "1"})
        f0 = js["response"]["result"]["featureCollection"]["features"][0]
        c = shape(f0["geometry"]).centroid
        dx, dy = RADIUS_M / (111320 * math.cos(math.radians(c.y))), RADIUS_M / 110540
        box = f"BOX({c.x - dx},{c.y - dy},{c.x + dx},{c.y + dy})"
        feats, page = [], 1
        while True:
            js = api.get(DATA_API, {"service": "data", "request": "GetFeature", "version": "2.0", "data": "LP_PA_CBND_BUBUN", "format": "json",
                                    "crs": "EPSG:4326", "geomFilter": box, "geometry": "true", "attribute": "true", "size": "1000", "page": str(page)})
            res = js.get("response", {})
            part = ((res.get("result") or {}).get("featureCollection") or {}).get("features", [])
            feats += part
            total = int((res.get("page") or {}).get("total", 1))
            if page >= total or not part:
                break
            page += 1
        C["parcels"] = {f["properties"]["pnu"]: {"jibun": f["properties"].get("jibun"), "geometry": f["geometry"]} for f in feats}
        C["center"] = [c.x, c.y]
        json.dump(C, open(CACHE, "w", encoding="utf-8"), ensure_ascii=False)
    P = C["parcels"]
    print("주변 필지", len(P))
    # 3. 토지이용계획 (이어받기). 대표 필지에서 가까운 필지부터 조회하고, 구역 필지 중 가장 먼 것보다 STOP_M 더 나간 뒤에도
    #    새 구역 필지가 없으면 멈춘다 (구역 52,762㎡ 에 비해 조회 범위가 넓어 3천 필지를 모두 묻지 않으려고)
    LU = "landuse2"
    C.setdefault(LU, {})
    cx, cy = C["center"]
    kx, ky = 111320 * math.cos(math.radians(cy)), 110540
    def dist(p):
        c = shape(P[p]["geometry"]).centroid
        return math.hypot((c.x - cx) * kx, (c.y - cy) * ky)
    D = {p: dist(p) for p in P}
    def zmax():
        z = [D[p] for p, rows in C[LU].items() if p in D and any(r["mn"] in rep_mn and r["cnflc"] in ("1", "2") for r in rows)]
        return max(z) if z else 0
    todo = sorted((p for p in P if p not in C[LU]), key=lambda p: D[p])
    stop_at = None
    for i, p in enumerate(todo):
        if i % 50 == 0 and zmax() > 0 and D[p] > zmax() + STOP_M:
            stop_at = round(D[p], 1)
            break
        C[LU][p] = [{"code": r.get("prposAreaDstrcCode"), "mn": r.get("manageNo"), "cnflc": r.get("cnflcAt")} for r in landuse(api, p)
                    if r.get("prposAreaDstrcCode") in CODES]
        time.sleep(0.05)
        if i % 50 == 49:
            json.dump(C, open(CACHE, "w", encoding="utf-8"), ensure_ascii=False)
            print("  토지이용계획", i + 1, "/", len(todo), time.strftime("%H:%M:%S"), flush=True)
    json.dump(C, open(CACHE, "w", encoding="utf-8"), ensure_ascii=False)
    zone = sorted(p for p, rows in C[LU].items() if any(r["mn"] in rep_mn and r["cnflc"] in ("1", "2") for r in rows))
    cnf = Counter(r["cnflc"] for p in zone for r in C[LU][p] if r["mn"] in rep_mn)
    edge = [p for p in zone if p in D and D[p] > RADIUS_M * 0.9]
    asked = [p for p in C[LU] if p in D]
    print("조회한 필지", len(asked), "/", len(P), "· 구역 필지 가장 먼 거리", round(zmax(), 1), "m · 멈춘 거리", stop_at)
    print("구역 필지", len(zone), dict(cnf), "· 조회 범위 가장자리 가까운 구역 필지", len(edge))
    # 4. 면적 (EPSG:5186)
    from pyproj import Transformer
    tr = Transformer.from_crs("EPSG:4326", "EPSG:5186", always_xy=True).transform
    area = {p: transform(tr, shape(P[p]["geometry"])).area for p in zone}
    jimok = Counter((P[p]["jibun"] or "")[-1:] for p in zone)
    # 5. 표제부
    if "title" not in C:
        got, total, err = hub.fetch_all("BldRgstHubService", "getBrTitleInfo", "2629011100", 100)
        if total is None or len(got) != total:
            raise SystemExit(f"표제부 빠짐: {len(got)} / {total} {err}")
        C["title"] = [{"pnu": hub.pnu_of(x), "main": str(x.get("mainAtchGbCdNm") or ""), "purps_cd": str(x.get("mainPurpsCd") or "").strip(),
                       "purps_nm": str(x.get("mainPurpsCdNm") or ""), "strct_cd": str(x.get("strctCd") or "").strip(), "strct_nm": str(x.get("strctCdNm") or "").strip(),
                       "useapr": str(x.get("useAprDay") or "").strip(), "hhld": int(x.get("hhldCnt") or 0), "vl": float(x.get("vlRatEstmTotArea") or 0),
                       "tot": float(x.get("totArea") or 0)} for x in got]
        json.dump(C, open(CACHE, "w", encoding="utf-8"), ensure_ascii=False)
    zs = set(zone)
    B = [b for b in C["title"] if b["pnu"] in zs]
    main = [b for b in B if b["main"] == "주건축물"]
    print("표제부 감만동", len(C["title"]), "· 구역 안", len(B), "· 주건축물", len(main))
    res = {}
    for base in BASES:
        r = {}
        for name, fn in (("busan", lambda b: busan_years(b)[0]), ("daegu", daegu_years), ("all30", lambda b: 30)):
            st = [is_old(b["useapr"], fn(b), base) for b in main]
            old, unk = sum(1 for s in st if s), sum(1 for s in st if s is None)
            known = len(main) - unk
            r[name] = {"old": old, "unknown": unk, "known": known, "rate": round(old / known * 100, 1) if known else None}
        res[base] = r
    cz = {p: next(r["cnflc"] for r in C[LU][p] if r["mn"] in rep_mn and r["cnflc"] in ("1", "2")) for p in zone}
    by_cnflc = {k: {"parcels": sum(1 for p in zone if cz[p] == k), "area_m2": round(sum(area[p] for p in zone if cz[p] == k), 1),
                    "main_bldg": sum(1 for b in main if cz[b["pnu"]] == k)} for k in ("1", "2")}
    print("포함(1)·저촉(2) 나눔", by_cnflc)
    ha = sum(area.values()) / 10000
    ho = sum(b["hhld"] if b["purps_cd"] == "02000" else 1 for b in main)
    out = {"note": __doc__.strip().split("\n")[0], "official": OFFICIAL, "ordinance": ORD, "ordinance_text": ORD_TEXT,
           "rep_pnu": REP, "rep_manage_no": rep_mn, "rep_regist_dt": rep_reg, "radius_m": RADIUS_M, "searched_parcels": len(P),
           "asked_parcels": len(asked), "zone_max_dist_m": round(zmax(), 1), "stop_dist_m": stop_at, "stop_rule_m": STOP_M,
           "asked_max_dist_m": round(max(D[p] for p in asked), 1), "zone_parcels": len(zone), "zone_cnflc": dict(cnf), "zone_parcels_near_edge": len(edge),
           "zone_area_m2": round(sum(area.values()), 1), "by_cnflc": by_cnflc, "zone_jimok": dict(jimok), "title_rows_in_zone": len(B), "main_bldg": len(main), "atch_bldg": len(B) - len(main),
           "apt_main": sum(1 for b in main if b["purps_cd"] == "02000"), "hhld_sum": sum(b["hhld"] for b in main),
           "ho": ho, "density": round(ho / ha, 1) if ha else None, "old": res,
           "purps": dict(Counter(b["purps_nm"] for b in main).most_common(8)), "strct": dict(Counter(b["strct_nm"] for b in main).most_common(8)),
           "useapr_years": dict(sorted(Counter((b["useapr"][:3] + "0년대") if b["useapr"][:4].isdigit() else "없음" for b in main).items())),
           "zone_pnus": zone}
    json.dump(out, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(json.dumps({k: v for k, v in out.items() if k not in ("zone_pnus", "official", "ordinance_text")}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
