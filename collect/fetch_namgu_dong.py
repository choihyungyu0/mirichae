# -*- coding: utf-8 -*-
"""남구 법정동 경계 (DAT-06) → web/data/namgu/dong.json

브이월드 데이터 API LT_C_ADEMD_INFO(읍면동 = 법정동 경계)에서 법정동 코드 2720010100·10200·10300 세 개를 받아
좌표 소수 5자리로 줄이고 단순화(약 5m)해서 저장한다.
행정동 13개 경계(vuski/admdongkor)는 외부 파일을 내려받아야 해서 이번에는 쓰지 않는다 (docs/decisions.md).
키: .env 의 VWORLD_KEY. 요청 주소에 키가 들어가므로 찍지 않는다.
"""
import json
import os
import sys

from shapely.geometry import shape, mapping

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from collect_gosi_zone import Api, load_key, DATA_API  # noqa: E402

for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "web", "data", "namgu", "dong.json")
DONG = {"2720010100": "이천동", "2720010200": "봉덕동", "2720010300": "대명동"}


def rnd(c):
    return round(c, 5) if isinstance(c, float) else [rnd(x) for x in c]


def main():
    api = Api(load_key())
    feats = []
    for code, name in DONG.items():
        js = api.get(DATA_API, {"service": "data", "request": "GetFeature", "version": "2.0", "data": "LT_C_ADEMD_INFO",
                                "format": "json", "crs": "EPSG:4326", "attrFilter": f"emd_cd:=:{code[:8]}",
                                "geometry": "true", "attribute": "true", "size": "10"})
        got = ((js.get("response", {}).get("result") or {}).get("featureCollection") or {}).get("features", [])
        if not got:
            print(f"{name}: 경계 없음 ({js.get('response', {}).get('status')})")
            continue
        g = shape(got[0]["geometry"]).simplify(0.00005)
        m = mapping(g)
        feats.append({"type": "Feature", "geometry": {"type": m["type"], "coordinates": rnd(json.loads(json.dumps(m["coordinates"])))},
                      "properties": {"code": code, "name": name}})
        print(f"{name}: 받음")
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": feats}, f, ensure_ascii=False, separators=(",", ":"))
    print(f"저장 {os.path.relpath(OUT, ROOT)}: {len(feats)}개, {os.path.getsize(OUT) / 1000:.0f}KB")
    return 0 if len(feats) == 3 else 1


if __name__ == "__main__":
    sys.exit(main())
