"""부산 두 구역 더 외부 검증 (2026-12-16): 수영1(2021 사전타당성 「(가칭)수영·망미」), 부민3 → data/busan_more.json

방법은 collect/busan_gamman2.py 와 같다.
  구역 필지: 대표 필지의 토지이용계획(브이월드 getLandUseAttr)에서 정비구역 관리번호를 읽고, 대표 필지에서 가까운 필지부터
            같은 관리번호가 「포함(1)」 또는 「저촉(2)」으로 붙은 필지를 찾는다. 수영1 은 코드가 UDR100(주택재개발정비구역),
            부민3 은 UDT100(정비구역)이라 두 코드를 모두 본다
  건축물: 건축물대장 표제부(getBrTitleInfo)를 구역 필지가 걸친 법정동마다 받아 구역 필지의 주건축물
  노후 연한: 부산 조례 제3조 제2항 (busan_gamman2.busan_years). 기준일은 심의일 2021-06-11 과 자료 받은 날 2026-12-16
  호수밀도: 공동주택은 세대수, 그 외 1동 1호 (busan_gamman2 와 같음. 조례의 「세대수가 가장 많은 층」 기준이 아님, 확인 필요)
  신축 비율: 사용승인 10년 이하 동수 ÷ 사용승인일 있는 주건축물 (대구 서식 정의를 빌림. 부산 구간표의 정의는 못 찾음)
공개 값: 파이낸셜뉴스 2021-06-14 기사 두 건(2021-06-11 사전타당성 심의), 지정 고시문(토지이음 첨부 PDF, OCR) 면적
배점: 2021 당시 부산 주거정비지수 구간표를 찾지 못했다(부산시 자료실 PDF 가 자동 내려받기를 막음). 점수는 내지 않는다.
철거: 건축HUB 철거·멸실 정보(getApDemolExtngInfo)가 이 키로 HTTP 400 이라 2021 뒤 철거 동수는 세지 못한다.
키는 .env 에서만 읽고 출력하지 않는다. 사용: python collect/busan_more.py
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
from busan_gamman2 import busan_years, is_old, ORD  # noqa: E402

ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, "data", "busan_more.json")
CACHE = os.path.join(ROOT, "data", "busan_more_cache.json")
CODES = ("UDT100", "UDR100")
STOP_M = 100
BASES = ["2021-06-11", "2026-12-16"]
NEWB_YEARS = 10

ZONES = [
    {"key": "suyeong1", "name": "수영1 재개발 (2021 사전타당성 「(가칭)수영·망미」)", "rep": "2650010200104840001", "radius_m": 550,
     "news": {"url": "https://www.fnnews.com/news/202106141843585449", "date": "2021-06-14",
              "quote": "(가칭)수영·망미 재개발 추진사업은 부산 수영구 망미동 484-1번지 일원 면적 8만4500㎡를 공동주택과 부대복리시설 및 근린생활시설로 재개발하는 사업이다.",
              "area_m2": 84500, "score": 71, "consent_pct": 72,
              "quote2": "이번 사타에는 전체 주민 중 72%가 재개발 사업에 동의했으며, 주거정비지수는 71점을 얻었다. (https://www.fnnews.com/news/202106141455539949)"},
     "gosi": {"no": "부산광역시 고시 제2023-333호", "date": "2023-10-11", "seq": "575974",
              "where": "부산광역시 수영구 수영동 484-1번지 일원 (고시문 1쪽, OCR)",
              "area_m2": 84501.0, "area_how": "고시문 2쪽 「토지이용에 관한 계획」 표 계 84,501.0㎡ (OCR 판독, 원문 대조 필요. 잘라 둔 그림 docs/figs/busan_suyeong1_area.png)"},
     "addr": "수영동 484-1 일원(보도에는 망미동으로 표기)", "addr_note": "기사의 「망미동 484-1」은 브이월드 주소 검색에 없고(NOT_FOUND), 지정 고시는 「수영동 484-1번지 일원」이다. 보도 면적 84,500㎡ 와 고시 84,501.0㎡ 가 같아 같은 구역으로 보았다(확인 필요)"},
    {"key": "bumin3", "name": "부민3 재개발", "rep": "2614011100100070043", "radius_m": 400,
     "news": {"url": "https://www.fnnews.com/news/202106141843585449", "date": "2021-06-14",
              "quote": "(가칭)부민3 재개발 추진사업은 부산 서구 부민동3가 7-43번지 일원 면적 3만4765.6㎡를 사업구역으로 하고 있다.",
              "area_m2": 34765.6, "score": 95, "consent_pct": 76.2,
              "quote2": "이곳 주민 중 76.2%가 재개발 사업에 동의했으며, 이번 심의에서 주거정비지수 95점이라는 만점에 가까운 점수를 받았다."},
     "gosi": {"no": "부산광역시 고시 제2023-255호", "date": "2023-07-12", "seq": "570236",
              "where": "부산광역시 서구 부민동3가 7-43번지 일원 (고시문 1쪽, OCR)",
              "area_m2": 36246.3, "area_how": "고시문 2쪽 「토지이용계획」 표 계 36,246.3㎡ (OCR 판독, 원문 대조 필요. 잘라 둔 그림 docs/figs/busan_bumin3_area.png)"},
     "addr": "부민동3가 7-43 일원",
     "addr_note": "구역 경계가 2023년 지정 때 바뀌었다(보도 34,765.6㎡, 지정 고시 36,246.3㎡). 그래서 2021 보도 수치(면적·95점)와 비교하지 않고 지정 고시 면적과만 대조한다"},
]


def load_cache():
    return json.load(open(CACHE, encoding="utf-8")) if os.path.exists(CACHE) else {}


def save(C):
    json.dump(C, open(CACHE, "w", encoding="utf-8"), ensure_ascii=False)


def parcels_near(api, rep, radius):
    js = api.get(DATA_API, {"service": "data", "request": "GetFeature", "version": "2.0", "data": "LP_PA_CBND_BUBUN", "format": "json",
                            "crs": "EPSG:4326", "attrFilter": f"pnu:=:{rep}", "geometry": "true", "attribute": "true", "size": "1"})
    c = shape(js["response"]["result"]["featureCollection"]["features"][0]["geometry"]).centroid
    dx, dy = radius / (111320 * math.cos(math.radians(c.y))), radius / 110540
    box = f"BOX({c.x - dx},{c.y - dy},{c.x + dx},{c.y + dy})"
    feats, page = [], 1
    while True:
        js = api.get(DATA_API, {"service": "data", "request": "GetFeature", "version": "2.0", "data": "LP_PA_CBND_BUBUN", "format": "json",
                                "crs": "EPSG:4326", "geomFilter": box, "geometry": "true", "attribute": "true", "size": "1000", "page": str(page)})
        res = js.get("response", {})
        part = ((res.get("result") or {}).get("featureCollection") or {}).get("features", [])
        feats += part
        if page >= int((res.get("page") or {}).get("total", 1)) or not part:
            break
        page += 1
    return {f["properties"]["pnu"]: {"jibun": f["properties"].get("jibun"), "geometry": f["geometry"]} for f in feats}, [c.x, c.y]


def zone_one(api, z, C):
    c = C.setdefault(z["key"], {})
    rep_rows = [r for r in landuse(api, z["rep"]) if r.get("prposAreaDstrcCode") in CODES]
    mn = sorted({r.get("manageNo") for r in rep_rows})
    reg = sorted({r.get("registDt") for r in rep_rows})
    print("==", z["name"], "· 대표 필지 정비구역", [(r.get("prposAreaDstrcCode"), r.get("prposAreaDstrcCodeNm")) for r in rep_rows], "등록일", reg)
    if not mn:
        return {"key": z["key"], "name": z["name"], "status": "도형 없음", "note": "대표 필지에 정비구역 관리번호 없음"}
    if "parcels" not in c:
        c["parcels"], c["center"] = parcels_near(api, z["rep"], z["radius_m"])
        save(C)
    P = c["parcels"]
    cx, cy = c["center"]
    kx, ky = 111320 * math.cos(math.radians(cy)), 110540
    D = {p: math.hypot((shape(v["geometry"]).centroid.x - cx) * kx, (shape(v["geometry"]).centroid.y - cy) * ky) for p, v in P.items()}
    c.setdefault("landuse", {})
    hit = lambda rows: [r for r in rows if r["mn"] in mn and r["cnflc"] in ("1", "2")]
    zmax = lambda: max([D[p] for p, rows in c["landuse"].items() if p in D and hit(rows)] or [0])
    todo = sorted((p for p in P if p not in c["landuse"]), key=lambda p: D[p])
    stop_at = c.get("stop_at")
    for i, p in enumerate(todo):
        if i % 50 == 0 and zmax() > 0 and D[p] > zmax() + STOP_M:
            stop_at = round(D[p], 1)
            break
        c["landuse"][p] = [{"code": r.get("prposAreaDstrcCode"), "mn": r.get("manageNo"), "cnflc": r.get("cnflcAt")} for r in landuse(api, p)
                           if r.get("prposAreaDstrcCode") in CODES]
        time.sleep(0.05)
        if i % 50 == 49:   # 50필지마다 저장 (끊겨도 이어받기)
            save(C)
            print("  토지이용계획", i + 1, "/", len(todo), time.strftime("%H:%M:%S"), flush=True)
    else:
        stop_at = stop_at if todo == [] else None
    c["stop_at"] = stop_at
    save(C)
    zone = sorted(p for p, rows in c["landuse"].items() if hit(rows))
    cz = {p: ("1" if any(r["cnflc"] == "1" for r in hit(c["landuse"][p])) else "2") for p in zone}
    asked = [p for p in c["landuse"] if p in D]
    edge = [p for p in zone if D[p] > z["radius_m"] * 0.9]
    print("  조회", len(asked), "/", len(P), "· 구역 필지", len(zone), dict(Counter(cz.values())), "· 가장 먼", round(zmax(), 1), "m · 멈춤", stop_at, "· 가장자리", len(edge))
    from pyproj import Transformer
    tr = Transformer.from_crs("EPSG:4326", "EPSG:5186", always_xy=True).transform
    area = {p: transform(tr, shape(P[p]["geometry"])).area for p in zone}
    # 표제부: 구역 필지가 걸친 법정동마다
    c.setdefault("title", {})
    for cd in sorted({p[:10] for p in zone}):
        if cd in c["title"]:
            continue
        got, total, err = hub.fetch_all("BldRgstHubService", "getBrTitleInfo", cd, 100)
        if total is None or len(got) != total:
            raise SystemExit(f"표제부 빠짐 {cd}: {len(got)} / {total} {err}")
        c["title"][cd] = [{"pnu": hub.pnu_of(x), "main": str(x.get("mainAtchGbCdNm") or ""), "purps_cd": str(x.get("mainPurpsCd") or "").strip(),
                           "purps_nm": str(x.get("mainPurpsCdNm") or ""), "strct_cd": str(x.get("strctCd") or "").strip(), "strct_nm": str(x.get("strctCdNm") or "").strip(),
                           "useapr": str(x.get("useAprDay") or "").strip(), "hhld": int(x.get("hhldCnt") or 0), "tot": float(x.get("totArea") or 0)} for x in got]
        save(C)
    zs = set(zone)
    allb = [b for cd in c["title"] for b in c["title"][cd] if b["pnu"] in zs]
    main = [b for b in allb if b["main"] == "주건축물"]
    inc = [b for b in main if cz[b["pnu"]] == "1"]

    def stats(bs, base, area_m2):
        # 기준일 뒤에 사용승인된 건물은 그때 없던 건물이라 뺀다 (사용승인일 없는 건물은 남김)
        bs = [b for b in bs if not (len(b["useapr"]) >= 8 and b["useapr"][:8].isdigit() and b["useapr"][:8] > base.replace("-", ""))]
        yrs = [busan_years(b)[0] for b in bs]
        st = [is_old(b["useapr"], y, base) for b, y in zip(bs, yrs)]
        known = [(b, s) for b, s in zip(bs, st) if s is not None]
        old = sum(1 for _, s in known if s)
        ka = [(b, s) for b, s in known if b["tot"] > 0]
        oa = sum(b["tot"] for b, s in ka if s)
        ta = sum(b["tot"] for b, _ in ka)
        dated = [b for b in bs if len(b["useapr"]) >= 8 and b["useapr"][:8].isdigit() and b["useapr"][:8] <= base.replace("-", "")]
        newb = sum(1 for b in dated if int(b["useapr"][:4]) + NEWB_YEARS > int(base[:4]) or (int(b["useapr"][:4]) + NEWB_YEARS == int(base[:4]) and b["useapr"][4:8] > base[5:].replace("-", "")))
        ho = sum(b["hhld"] if b["purps_cd"] == "02000" else 1 for b in bs)
        return {"main": len(bs), "old": old, "known": len(known), "unknown": len(bs) - len(known), "old_pct": round(old / len(known) * 100, 1) if known else None,
                "old_area": round(oa, 1), "known_area": round(ta, 1), "old_area_pct": round(oa / ta * 100, 1) if ta else None,
                "newb": newb, "dated": len(dated), "newb_pct": round(newb / len(dated) * 100, 1) if dated else None,
                "ho": ho, "density": round(ho / (area_m2 / 10000), 1) if area_m2 else None}

    a_all, a_inc = sum(area.values()), sum(area[p] for p in zone if cz[p] == "1")
    after21 = [b for b in main if len(b["useapr"]) >= 8 and b["useapr"][:8].isdigit() and b["useapr"][:8] > BASES[0].replace("-", "")]
    out = {"key": z["key"], "name": z["name"], "status": "계산함", "news": z["news"], "gosi": z["gosi"], "addr": z["addr"], "addr_note": z["addr_note"],
           "rep_pnu": z["rep"], "manage_no": mn, "regist_dt": reg, "code": sorted({r.get("prposAreaDstrcCode") for r in rep_rows}),
           "radius_m": z["radius_m"], "searched": len(P), "asked": len(asked), "zone_max_dist_m": round(zmax(), 1), "stop_dist_m": stop_at, "near_edge": len(edge),
           "parcels": {"all": len(zone), "include": sum(1 for p in zone if cz[p] == "1"), "touch": sum(1 for p in zone if cz[p] == "2")},
           "area_m2": {"all": round(a_all, 1), "include": round(a_inc, 1)},
           "main_bldg": {"all": len(main), "include": len(inc)},
           "jimok": {k: dict(Counter((P[p]["jibun"] or "")[-1:] for p in zone if cz[p] == k)) for k in ("1", "2")},
           "jimok_area_m2": {k: {j: round(sum(area[p] for p in zone if cz[p] == k and (P[p]["jibun"] or "")[-1:] == j), 1)
                                 for j in sorted({(P[p]["jibun"] or "")[-1:] for p in zone if cz[p] == k})} for k in ("1", "2")}, "atch_bldg": len(allb) - len(main), "dongs": sorted({p[:10] for p in zone}),
           "stats": {base: {"include": stats(inc, base, a_inc), "all": stats(main, base, a_all)} for base in BASES},
           "after_2021_useapr": len(after21), "after_2021_list": sorted(b["useapr"][:8] + " " + b["purps_nm"] for b in after21),
           "purps": dict(Counter(b["purps_nm"] for b in main).most_common(6)), "zone_pnus": zone}
    return out


def main():
    api = Api(load_key())
    C = load_cache()
    res = [zone_one(api, z, C) for z in ZONES]
    out = {"note": __doc__.strip().split("\n")[0], "ordinance": ORD, "bases": BASES, "newb_years": NEWB_YEARS,
           "score": "구간표 없음: 2021 당시 부산 주거정비지수 배점 구간표(2030 부산광역시 도시·주거환경정비기본계획, 2019.12)를 받지 못해 점수는 내지 않음",
           "score_items_news": "주민동의 50, 노후도 30, 과소필지 5, 도로 5, 호수밀도 10, 구역면적 +5, 신축 건물률 -5, 표고 -5 (파이낸셜뉴스 2021-05-16 https://www.fnnews.com/news/202105161935504203)",
           "demolished": "조회 불가, 미집계 (건축HUB 철거·멸실 정보 ArchPmsHubService getApDemolExtngInfo 가 HTTP 400)", "zones": res}
    json.dump(out, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    for z in res:
        print(json.dumps({k: v for k, v in z.items() if k not in ("zone_pnus", "news", "gosi", "after_2021_list")}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
