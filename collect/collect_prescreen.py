"""주거정비지수 사전 검증용 자료 수집 (남구 전체)

  title   : 건축물대장 표제부(BldRgstHubService/getBrTitleInfo)를 남구 법정동 3곳 전체로 받아 data/namgu_title.csv 로 저장
            (구조, 사용승인일, 연면적, 용적률산정연면적, 세대수, 층수). 키는 .env 의 DATA_GO_KR_KEY 에서만 읽고 출력하지 않는다.
  parcels : 브이월드 연속지적도(LP_PA_CBND_BUBUN)를 법정동별 pnu 앞자리로 받아 필지 면적(도형 면적, EPSG:5186)을
            data/namgu_parcel_area.csv 로, 도형을 data/namgu_parcels.geojson 으로 저장. 키는 .env 의 VWORLD_KEY 에서만 읽는다.

사용: python collect/collect_prescreen.py title | parcels
"""
import csv
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8")
    except Exception:
        pass

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
DONGS = {"2720010100": "이천동", "2720010200": "봉덕동", "2720010300": "대명동"}
TITLE_OUT = os.path.join(DATA, "namgu_title.csv")
AREA_OUT = os.path.join(DATA, "namgu_parcel_area.csv")
GEO_OUT = os.path.join(DATA, "namgu_parcels.geojson")


def s(x):
    return str(x if x is not None else "").strip()


def title():
    import collect_zone_hub as hub
    if not hub.KEY:
        print("DATA_GO_KR_KEY 없음: 부르지 않음")
        return 1
    out, status = [], {}
    for cd, nm in DONGS.items():
        got, total, err = hub.fetch_all("BldRgstHubService", "getBrTitleInfo", cd, 100)
        status[cd] = {"got": len(got), "total": total, "err": err}
        print(nm, "표제부", len(got), "/", total, err)
        for x in got:
            p = hub.pnu_of(x)
            if not p:
                continue
            out.append({"pnu": p, "mgm_bldrgst_pk": s(x.get("mgmBldrgstPk")), "plat_plc": s(x.get("platPlc")),
                        "bld_nm": s(x.get("bldNm")), "dong_nm": s(x.get("dongNm")), "main_atch": s(x.get("mainAtchGbCdNm")),
                        "main_purps_cd": s(x.get("mainPurpsCd")), "main_purps_nm": s(x.get("mainPurpsCdNm")),
                        "strct_cd": s(x.get("strctCd")), "strct_nm": s(x.get("strctCdNm")), "useapr_day": s(x.get("useAprDay")),
                        "tot_area": s(x.get("totArea")), "vl_rat_area": s(x.get("vlRatEstmTotArea")),
                        "grnd_flr": s(x.get("grndFlrCnt")), "ugrnd_flr": s(x.get("ugrndFlrCnt")),
                        "hhld_cnt": s(x.get("hhldCnt")), "ho_cnt": s(x.get("hoCnt")), "fmly_cnt": s(x.get("fmlyCnt"))})
    complete = all(v["total"] is not None and v["got"] == v["total"] for v in status.values())
    if not complete:
        print("빠짐 있음: 저장 안 함", status)
        return 1
    with open(TITLE_OUT, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(out[0].keys()))
        w.writeheader()
        w.writerows(out)
    print("저장 data/namgu_title.csv", len(out), "줄 · 호출 수", hub.CALLS)
    return 0


def rnd(g):
    """좌표를 소수 6자리(약 0.1m)로 줄인다"""
    def r(c):
        return [round(c[0], 6), round(c[1], 6)] if isinstance(c[0], (int, float)) else [r(x) for x in c]
    return {"type": g["type"], "coordinates": r(g["coordinates"])}


def parcels():
    from pyproj import Transformer
    from shapely.geometry import shape
    from shapely.ops import transform
    from collect_gosi_zone import Api, load_key, DATA_API
    to_m = Transformer.from_crs("EPSG:4326", "EPSG:5186", always_xy=True).transform
    api = Api(load_key())
    rows, calls, geo = {}, 0, {}
    for cd, nm in DONGS.items():
        page, total = 1, None
        while True:
            js = api.get(DATA_API, {"service": "data", "request": "GetFeature", "version": "2.0", "data": "LP_PA_CBND_BUBUN",
                                    "format": "json", "crs": "EPSG:4326", "attrFilter": "pnu:like:" + cd, "size": "1000",
                                    "page": str(page), "geometry": "true", "attribute": "true"})
            calls += 1
            resp = js.get("response", {})
            if resp.get("status") not in ("OK", None):
                print(nm, "응답", resp.get("status"), (resp.get("error") or {}).get("text", ""))
                return 1
            feats = ((resp.get("result") or {}).get("featureCollection") or {}).get("features", [])
            total = int((resp.get("page") or {}).get("total") or 1)
            for ft in feats:
                pr = ft["properties"]
                rows[pr["pnu"]] = {"pnu": pr["pnu"], "jibun": pr.get("jibun", ""),
                                   "area_m2": round(transform(to_m, shape(ft["geometry"])).area, 1)}
                geo[pr["pnu"]] = {"type": "Feature", "geometry": rnd(ft["geometry"]), "properties": {"pnu": pr["pnu"], "jibun": pr.get("jibun", "")}}
            if page >= total or not feats:
                break
            page += 1
            time.sleep(0.1)
        print(nm, "필지", sum(1 for p in rows if p.startswith(cd)), "· 쪽", total)
    with open(AREA_OUT, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["pnu", "jibun", "area_m2"])
        w.writeheader()
        w.writerows(sorted(rows.values(), key=lambda r: r["pnu"]))
    with open(GEO_OUT, "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": [geo[k] for k in sorted(geo)]}, f, ensure_ascii=False, separators=(",", ":"))
    print("저장 data/namgu_parcel_area.csv", len(rows), "필지 · data/namgu_parcels.geojson · 호출", calls)
    return 0


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else ""
    sys.exit({"title": title, "parcels": parcels}.get(mode, lambda: print(__doc__) or 1)())
