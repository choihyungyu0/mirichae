"""도로 폭 추정(analysis/road_width/road2.py 결과)을 화면용으로 줄인다 → web/data/namgu/road.json

도로(지목 도) 필지마다 [이어 붙인 뒤 폭 하한(m), 필지 단독 폭(m), 필지 단독 길이(m), 이어 붙인 뒤 길이(m)].
이어 붙인 뒤 폭은 2, 3, 4, 6, 8, 12m 단계 (0 은 2m 미만). 도형으로 추정한 폭이라 확인 필요. 법정 산정 아님.
사용: python analysis/road_width/road.py → python analysis/road_width/road2.py → python collect/build_road_web.py
"""
import csv
import json
import os
import sys

sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "analysis", "road_width", "road_width2.csv")
OUT = os.path.join(ROOT, "web", "data", "namgu", "road.json")
rows, unk = {}, 0
for r in csv.DictReader(open(SRC, encoding="utf-8-sig")):
    vals = []
    for k in ("w_merged_ge", "w_core", "len", "len2"):
        try:
            v = float(r[k])
        except (TypeError, ValueError):
            v = None
        vals.append(None if v is None or v != v else round(v, 6))
    if vals[1] in (None, 0) or vals[2] in (None, 0):
        unk += 1
    rows[r["pnu"]] = vals
json.dump({"note": "도형으로 추정한 폭, 확인 필요", "method": "이어 붙인 뒤 깎기 (analysis/road_width/road2.py)",
           "fields": ["폭 하한(이어 붙인 뒤, m)", "폭(필지 단독, m)", "길이(필지 단독, m)", "길이(이어 붙인 뒤, m)"], "road": rows},
          open(OUT, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("도로 필지", len(rows), "· 폭이나 길이가 0·없음", unk, "· 저장", OUT, os.path.getsize(OUT), "바이트")
