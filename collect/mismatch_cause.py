"""불일치 필지(필지 속성엔 정비구역이 있는데 구역 도형 밖) 원인 나누기 → data/gosi_mismatch_cause.csv

    python collect/mismatch_cause.py

원인 (위에서부터 먼저 맞는 것 하나)
  (다) 지목이 도로·구거·하천 (지적도 지번 표기의 끝 글자 도·구·천)
  (가) 구역 도형과 겹침 0%
  (나) 0% 초과 5% 미만으로 경계에 걸침
  (라) 그 밖 (도형·지목을 알 수 없음)
지목을 먼저 보는 까닭: 도로·구거·하천은 길게 이어진 필지라 구역 도형과 0%든 5% 미만이든 겹치는 모양이 지목 때문에 생긴다.
겹침 비율 0과 5%는 collect/zone_analysis.py 와 같은 계산(EPSG:5186 면적 비율)이다.

입력: data/gosi_judge.csv(불일치 필지, 겹침 비율), data/zone_parcels.geojson(지번 표기·도형), data/gosi_zone.geojson(구역 도형)
zone_parcels.geojson 에 없는 필지(구역 도형에 닿지 않아 처음 조회에서 빠진 필지)만 브이월드 연속지적도에서 pnu 로 한 건씩 조회한다.
키는 .env 의 VWORLD_KEY, 출력하지 않는다.
"""
import csv
import json
import os
import sys
import time

from shapely.geometry import shape
from shapely.ops import transform

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from zone_analysis import zones, TO_M, MIN_OVERLAP, DATA  # noqa: E402

# 접함 반영(apply_cnflc.py) 전 판정 91필지 기준으로 돌린다
JUDGE_IN = os.path.join(DATA, "gosi_judge_before_cnflc.csv") if os.path.exists(os.path.join(DATA, "gosi_judge_before_cnflc.csv")) else os.path.join(DATA, "gosi_judge.csv")

for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8")

OUT = os.path.join(DATA, "gosi_mismatch_cause.csv")
JIMOK = {"도": "도로", "구": "구거", "천": "하천"}
LABEL = {"가": "(가) 구역 도형과 겹침 0%", "나": "(나) 0% 초과 5% 미만으로 경계에 걸침", "다": "(다) 지목이 도로·구거·하천", "라": "(라) 그 밖"}


def jimok_of(jibun_text):
    s = str(jibun_text or "").strip()
    return s.split(" ")[-1] if " " in s else ""


def classify(ratio, jm):
    """(원인 기호, 설명)"""
    if jm in JIMOK:
        return "다", JIMOK[jm]
    if ratio is None:
        return "라", "도형·지목 알 수 없음"
    if ratio == 0:
        return "가", ""
    if ratio < MIN_OVERLAP:
        return "나", ""
    return "라", "겹침 5% 이상인데 도형 밖으로 분류됨"


def fetch_missing(pnus):
    if not pnus:
        return {}
    from collect_gosi_zone import Api, load_key, DATA_API
    api = Api(load_key())
    got = {}
    for p in pnus:
        js = api.get(DATA_API, {"service": "data", "request": "GetFeature", "version": "2.0", "data": "LP_PA_CBND_BUBUN",
                                "format": "json", "crs": "EPSG:4326", "attrFilter": "pnu:=:" + p, "size": "10",
                                "geometry": "true", "attribute": "true"})
        feats = (((js.get("response") or {}).get("result") or {}).get("featureCollection") or {}).get("features", [])
        if feats:
            got[p] = feats[0]
        time.sleep(0.1)
    print("브이월드 연속지적도 조회", len(pnus), "건, 받음", len(got))
    return got


def main():
    rows = list(csv.DictReader(open(JUDGE_IN, encoding="utf-8-sig")))
    seen, mism = set(), []
    for r in rows:
        k = (r["pilot_zone"], r["pnu"])
        if k in seen:
            continue
        seen.add(k)
        if r["attr_hit"] == "True" and r["shape_hit"] == "False":
            mism.append(r)
    zp = {f["properties"]["pnu"]: f for f in json.load(open(os.path.join(DATA, "zone_parcels.geojson"), encoding="utf-8"))["features"]}
    miss = sorted({r["pnu"] for r in mism if r["pnu"] not in zp})
    extra = fetch_missing(miss)
    zg = {z["zone_id"]: transform(TO_M, z["geom"]) for z in zones()}
    out = []
    for r in mism:
        f = zp.get(r["pnu"]) or extra.get(r["pnu"])
        src = "zone_parcels.geojson" if r["pnu"] in zp else ("브이월드 pnu 조회" if f else "없음")
        ratio = float(r["overlap_ratio"]) if r["overlap_ratio"] not in ("", None) else None
        if ratio is None and f:
            pm = transform(TO_M, shape(f["geometry"]))
            ratio = round(pm.intersection(zg[r["zone_id"]]).area / pm.area, 3) if pm.area else 0.0
        jm = jimok_of(f["properties"].get("jibun")) if f else ""
        c, note = classify(ratio, jm)
        out.append({"pilot_zone": r["pilot_zone"], "zone_id": r["zone_id"], "pnu": r["pnu"], "jibun": r["jibun"], "jimok": jm,
                    "overlap": "" if ratio is None else ratio, "cause": c, "cause_label": LABEL[c], "note": note, "source": src})
    with open(OUT, "w", encoding="utf-8-sig", newline="") as fo:
        w = csv.DictWriter(fo, fieldnames=list(out[0].keys()))
        w.writeheader()
        w.writerows(out)
    zs = []
    for o in out:
        if o["pilot_zone"] not in zs:
            zs.append(o["pilot_zone"])
    print("| 구역 | 불일치 | (가) 겹침 0% | (나) 0~5% 걸침 | (다) 도로·구거·하천 | (라) 그 밖 |")
    print("|---|---|---|---|---|---|")
    for z in zs + ["합계"]:
        L = [o for o in out if z == "합계" or o["pilot_zone"] == z]
        print("| %s | %d | %s |" % (z, len(L), " | ".join(str(sum(o["cause"] == c for o in L)) for c in "가나다라")))
    geo = {"0%": [o for o in out if o["overlap"] == 0], "0~5%": [o for o in out if o["overlap"] not in ("", 0) and o["overlap"] < MIN_OVERLAP]}
    print("겹침 기준만 보면: 0%% %d, 0~5%% %d, 알 수 없음 %d · 지목 도로·구거·하천 %d (그중 겹침 0%% %d, 0~5%% %d)" % (
        len(geo["0%"]), len(geo["0~5%"]), sum(o["overlap"] == "" for o in out), sum(o["cause"] == "다" for o in out),
        sum(o["cause"] == "다" and o["overlap"] == 0 for o in out), sum(o["cause"] == "다" and o in geo["0~5%"] for o in out)))
    print("지목 분포", {k: sum(o["jimok"] == k for o in out) for k in sorted({o["jimok"] for o in out})})
    print("저장", os.path.relpath(OUT, os.path.dirname(HERE)), len(out), "줄")


if __name__ == "__main__":
    main()
