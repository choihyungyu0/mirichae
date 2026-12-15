"""3. 항공사진 철거 판독: 촬영 시기 확인 (학습 전 단계)

브이월드 WMTS Satellite 타일(17단계)을 구역 범위만큼 이어 붙이고 구역 경계(구역 필지 합친 선)를 그린다.
정답 「없음」을 붙일 구역(대명3동 뉴타운, 명덕, 서봉덕)의 사진이 지금 건물 도형(브이월드 lt_c_bldginfo, 2026-11-30 수집)과
같은 시기인지 눈으로 본다. 타일은 저장소에 넣지 않고 그림(docs/figs/aerial_date_check.png)만 남긴다.
키는 .env 의 VWORLD_KEY (값은 찍지 않는다).
사용: python collect/aerial_date_check.py
"""
import io
import json
import math
import os
import sys

import requests
from PIL import Image, ImageDraw, ImageFont
from shapely.geometry import shape
from shapely.ops import unary_union

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "collect"))
sys.stdout.reconfigure(encoding="utf-8")
from collect_gosi_zone import load_key  # noqa: E402

Z = 17
ZONES = ["10-01", "10-05", "10-19", "10-36"]   # 뉴타운, 명덕, 서봉덕, 비교용 대명4동


def xy(lon, lat, z):
    n = 2 ** z
    return (lon + 180) / 360 * n * 256, (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n * 256


def main():
    key = load_key()
    p = json.load(open(os.path.join(ROOT, "web", "data", "namgu", "prescreen.json"), encoding="utf-8"))
    G = {f["properties"]["pnu"]: f for f in json.load(open(os.path.join(ROOT, "data", "zone_parcels.geojson"), encoding="utf-8"))["features"]}
    B = json.load(open(os.path.join(ROOT, "data", "bldginfo_남구.geojson"), encoding="utf-8"))["features"]
    s = requests.Session()
    panels = []
    for no in ZONES:
        zn = next(z for z in p["zones"] if z["no"] == no)
        u = unary_union([shape(G[x]["geometry"]) for x in zn["pnus"] if x in G]).buffer(0)
        x0, y1 = xy(u.bounds[0], u.bounds[1], Z)
        x1, y0 = xy(u.bounds[2], u.bounds[3], Z)
        pad = 40
        tx0, ty0, tx1, ty1 = int((x0 - pad) // 256), int((y0 - pad) // 256), int((x1 + pad) // 256), int((y1 + pad) // 256)
        img = Image.new("RGB", ((tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256))
        for tx in range(tx0, tx1 + 1):
            for ty in range(ty0, ty1 + 1):
                r = s.get("https://api.vworld.kr/req/wmts/1.0.0/%s/Satellite/%d/%d/%d.jpeg" % (key, Z, ty, tx), timeout=30)
                img.paste(Image.open(io.BytesIO(r.content)).convert("RGB"), ((tx - tx0) * 256, (ty - ty0) * 256))
        d = ImageDraw.Draw(img)
        to = lambda lon, lat: (xy(lon, lat, Z)[0] - tx0 * 256, xy(lon, lat, Z)[1] - ty0 * 256)
        polys = [u] if u.geom_type == "Polygon" else list(u.geoms)
        for pg in polys:
            d.line([to(*c) for c in pg.exterior.coords], fill=(255, 150, 0), width=3)
        nb = 0
        for f in B:   # 지금 건물 도형 (구역 안)
            g = shape(f["geometry"])
            if g.intersects(u):
                nb += 1
                for pg in ([g] if g.geom_type == "Polygon" else list(g.geoms)):
                    d.line([to(*c) for c in pg.exterior.coords], fill=(0, 220, 255), width=1)
        cx0, cy0 = max(0, int(x0 - tx0 * 256 - pad)), max(0, int(y0 - ty0 * 256 - pad))
        img = img.crop((cx0, cy0, min(img.width, int(x1 - tx0 * 256 + pad)), min(img.height, int(y1 - ty0 * 256 + pad))))
        panels.append((zn["name"], img, nb, len(zn["pnus"])))
        print(zn["name"], "구역 필지", len(zn["pnus"]), "· 지금 건물 도형(구역과 겹침)", nb)
    h = 360
    rs = [(n, im.resize((int(im.width * h / im.height), h)), nb, np_) for n, im, nb, np_ in panels]
    W = sum(im.width for _, im, _, _ in rs) + 20 * (len(rs) + 1)
    out = Image.new("RGB", (W, h + 92), "white")
    font = ImageFont.truetype("C:/Windows/Fonts/malgun.ttf", 16) if os.path.exists("C:/Windows/Fonts/malgun.ttf") else ImageFont.load_default()
    small = ImageFont.truetype("C:/Windows/Fonts/malgun.ttf", 13) if os.path.exists("C:/Windows/Fonts/malgun.ttf") else ImageFont.load_default()
    x = 20
    for n, im, nb, np_ in rs:
        out.paste(im, (x, 30))
        ImageDraw.Draw(out).text((x, 6), n, fill=(30, 30, 30), font=font)
        ImageDraw.Draw(out).text((x, h + 36), "구역 필지 %d · 지금 건물 도형 %d" % (np_, nb), fill=(90, 90, 90), font=small)
        x += im.width + 20
    ImageDraw.Draw(out).text((20, h + 60), "브이월드 Satellite 17단계. 주황: 구역 경계, 하늘색: 지금 건물 도형(브이월드 lt_c_bldginfo, 2026-11-30 수집)", fill=(90, 90, 90), font=small)
    os.makedirs(os.path.join(ROOT, "docs", "figs"), exist_ok=True)
    out.save(os.path.join(ROOT, "docs", "figs", "aerial_date_check.png"))
    print("저장 docs/figs/aerial_date_check.png")


def zoom19(no="10-19", name="aerial_seobongdeok_z19.png"):
    """서봉덕을 19단계로 이어 붙이고 옛 구역 필지 경계(주황)를 그린다. 철거가 어디까지 됐는지 보려고"""
    key = load_key()
    p = json.load(open(os.path.join(ROOT, "web", "data", "namgu", "prescreen.json"), encoding="utf-8"))
    G = {f["properties"]["pnu"]: f for f in json.load(open(os.path.join(ROOT, "data", "zone_parcels.geojson"), encoding="utf-8"))["features"]}
    zn = next(z for z in p["zones"] if z["no"] == no)
    gs = [shape(G[x]["geometry"]) for x in zn["pnus"] if x in G]
    u = unary_union(gs)
    x0, y1 = xy(u.bounds[0], u.bounds[1], 19)
    x1, y0 = xy(u.bounds[2], u.bounds[3], 19)
    tx0, ty0, tx1, ty1 = int(x0 // 256), int(y0 // 256), int(x1 // 256), int(y1 // 256)
    img = Image.new("RGB", ((tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256))
    s = requests.Session()
    for tx in range(tx0, tx1 + 1):
        for ty in range(ty0, ty1 + 1):
            r = s.get("https://api.vworld.kr/req/wmts/1.0.0/%s/Satellite/19/%d/%d.jpeg" % (key, ty, tx), timeout=30)
            img.paste(Image.open(io.BytesIO(r.content)).convert("RGB"), ((tx - tx0) * 256, (ty - ty0) * 256))
    d = ImageDraw.Draw(img)
    to = lambda lon, lat: (xy(lon, lat, 19)[0] - tx0 * 256, xy(lon, lat, 19)[1] - ty0 * 256)
    for g in gs:
        for pg in ([g] if g.geom_type == "Polygon" else list(g.geoms)):
            d.line([to(*c) for c in pg.exterior.coords], fill=(255, 150, 0), width=2)
    img = img.resize((img.width // 2, img.height // 2))
    img.save(os.path.join(ROOT, "docs", "figs", name))
    print(zn["name"], "구역 필지", len(gs), "· 저장 docs/figs/" + name)


if __name__ == "__main__":
    main()
    zoom19()
