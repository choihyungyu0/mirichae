# -*- coding: utf-8 -*-
"""시범 구역 필지의 구역 도형 겹침 비율(필지 면적 중 도형 안 면적)을 계산해 3단계로 나눈다.
  포함(>= 0.5) · 걸침(0 < r < 0.5) · 밖(0). 서울시 「정비(예정)구역 자료구축 및 실태조사 가이드라인」(2013)의
  '구역에 걸치는 필지는 일정 기준으로 포함 여부 결정' 절차를 수치 기준으로 옮긴 것.
입력: data/gosi_zone_parcels.csv(정비구역 속성 필지), data/zone_parcels.geojson(필지 도형), data/gosi_zone.geojson(구역 도형, pilot 표시)
출력: data/gosi_parcel_overlap.csv, web/data/namgu/gosi.json 의 overlap 칸"""
import collections, csv, json, os
from shapely.geometry import shape
import warnings; warnings.simplefilter("ignore")
from shapely.ops import transform, unary_union
import pyproj
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = lambda *p: os.path.join(ROOT, *p)
tf = pyproj.Transformer.from_crs(4326, 5186, always_xy=True).transform
proj = lambda g: transform(tf, shape(g)).buffer(0)
zones = collections.defaultdict(list)
for f in json.load(open(D("data", "gosi_zone.geojson"), encoding="utf-8"))["features"]:
    if f["properties"].get("pilot"): zones[f["properties"]["pilot"]].append(proj(f["geometry"]))
zones = {k: unary_union(v) for k, v in zones.items()}
parcels = {f["properties"]["pnu"]: f["geometry"] for f in json.load(open(D("data", "zone_parcels.geojson"), encoding="utf-8"))["features"]}
rows, summ = [], {}
for r in csv.DictReader(open(D("data", "gosi_zone_parcels.csv"), encoding="utf-8-sig")):
    z = zones.get(r["pilot_gosi"]); g = parcels.get(r["pnu"])
    if z is None or g is None or r.get("same_zone_as_rep") != "True":
        continue
    p = proj(g); ratio = round(p.intersection(z).area / p.area, 4) if p.area else 0
    cls = "포함" if ratio >= 0.5 else "걸침" if ratio > 0 else "밖"
    rows.append([r["pilot_gosi"], r["pnu"], r["jibun"], round(p.area, 1), ratio, cls])
    s = summ.setdefault(r["pilot_gosi"], {"포함": 0, "걸침": 0, "밖": 0, "n": 0, "full": 0}); s[cls] += 1; s["n"] += 1; s["full"] += ratio >= 0.99
with open(D("data", "gosi_parcel_overlap.csv"), "w", encoding="utf-8-sig", newline="") as f:
    w = csv.writer(f); w.writerow(["pilot_gosi", "pnu", "jibun", "parcel_m2", "overlap", "class"]); w.writerows(rows)
gp = D("web", "data", "namgu", "gosi.json"); gosi = json.load(open(gp, encoding="utf-8"))
for g in gosi:
    g.pop("overlap", None)
    if g["no"] in summ and summ[g["no"]]["n"] >= 20: g["overlap"] = summ[g["no"]]   # 필지 도형이 충분히 있는 구역만 (나머지는 도형 추가 수집 필요)
json.dump(gosi, open(gp, "w", encoding="utf-8"), ensure_ascii=False)
print("pilot keys", list(zones)[:5]); print(json.dumps(summ, ensure_ascii=False))
