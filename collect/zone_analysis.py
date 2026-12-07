# -*- coding: utf-8 -*-
"""남구 구역 도형 61개 분석 · 구역 필지 토지이용계획 조회 · 시범 3건 판정

입력: data/gosi_zone.geojson (collect_gosi_zone.py), data/buildings_남구.geojson (merge_register_namgu.py),
      data/gosi_zone_parcels.csv, data/gosi.json
단계 (python collect/zone_analysis.py <단계>)
  summary : 도형마다 레이어 종류·도형 고시일·면적·도형 안 건물 수·30년 이상 건물 수 → data/zone_summary.csv
            남구 건물이 0동인 도형은 namgu=「남구 해당 없음」으로 두고 남구 집계에서 뺀다
            건물은 도형 중심점이 구역 안에 있으면 센다. 30년 이상 = 대장 결합 사용승인일 19961130 이하
  count   : 연속지적도(LP_PA_CBND_BUBUN)를 도형으로 조회해 구역 안이나 경계에 닿는 필지를 모은다
            → data/zone_parcels.geojson. 필지 수만 알리고 끝난다 (토지이용계획 조회 없음)
  landuse : zone_parcels 필지 수가 MAX_QUERY(3,000) 이하일 때만 getLandUseAttr 조회 → data/zone_landuse.csv
  judge   : 시범 3건 필지 판정 → data/gosi_judge.csv
  pilot   : 시범 3개 구역 도형에 닿는 남구 필지 중 아직 속성을 조회하지 않은 필지만 getLandUseAttr 조회
            → data/zone_landuse.csv 에 덧붙임, 조회 기록 data/zone_landuse_log.csv.
            한 구역에서 호출 오류가 MAX_CONSEC_ERR(20)건 연속이면 그 구역은 건너뛰고 기록
  mismatch: 보조 사례에서 두 기준이 다른 필지 이유 (철거 / 도형 갱신 안 됨 / 경계 걸침) → data/gosi_mismatch.csv
            도형 기준 = 필지가 시범 구역 도형과 겹침(면적 비율 MIN_OVERLAP 이상)
            속성 기준 = 필지 토지이용계획에 대표 필지와 같은 정비구역 관리번호(UDT100)가 있음
            두 기준 모두 → 대상, 하나만 → 확인 필요, 둘 다 아님 → 해당 없음
            속성을 조회하지 않은 필지(attr_hit 빈칸)는 도형만으로 「확인 필요(속성 미조회)」로 둔다
            (gosi_zone_parcels.csv 는 대표 지번 300m 안 건물 필지만 조회했고, 구역 전체 조회는 3,000건을 넘어 하지 않음)
            도형 고시일이 그 구역의 최신 고시일(시범 고시)보다 이르면 pending=반영 대기 를 붙인다
"""
import csv
import json
import os
import sys
import time

from pyproj import Transformer
from shapely.geometry import shape, mapping
from shapely.ops import transform

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from collect_gosi_zone import (Api, load_key, landuse, jibun, DATA_API, PILOTS, KEYWORDS, EMD,  # noqa: E402
                               RADIUS_M, building_centers, dist_m)

for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8")

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DATA = os.path.join(ROOT, "data")
ZONE = os.path.join(DATA, "gosi_zone.geojson")
BLDG = os.path.join(DATA, "buildings_남구.geojson")
OUT_SUM = os.path.join(DATA, "zone_summary.csv")
OUT_PARCELS = os.path.join(DATA, "zone_parcels.geojson")
OUT_LANDUSE = os.path.join(DATA, "zone_landuse.csv")
OUT_JUDGE = os.path.join(DATA, "gosi_judge.csv")
OUT_MISMATCH = os.path.join(DATA, "gosi_mismatch.csv")
OUT_QLOG = os.path.join(DATA, "zone_landuse_log.csv")   # 조회한 필지 (ok/err) - 판정에서 「속성 조회함」 근거
MAX_CONSEC_ERR = 20
NEAR = os.path.join(DATA, "gosi_zone_parcels.csv")
GOSI = os.path.join(DATA, "gosi.json")

OLD_CUTOFF = "19961130"
MAX_QUERY = 3000
MIN_OVERLAP = 0.05   # 필지 면적의 5% 이상이 구역과 겹치면 도형 기준 해당 (선만 닿는 이웃 필지는 제외)
TO_M = Transformer.from_crs("EPSG:4326", "EPSG:5186", always_xy=True).transform
KIND = {"LT_C_UPISUQ161": "지구단위계획", "LT_C_UD601": "주거환경개선", "LT_C_UB901": "시장정비"}


def zones():
    feats = json.load(open(ZONE, encoding="utf-8"))["features"]
    out = []
    for i, ft in enumerate(feats, 1):
        p = ft["properties"]
        ntfc = p.get("ntfc_sn") or ""
        date = f"{ntfc[8:12]}-{ntfc[12:14]}-{ntfc[14:16]}" if len(ntfc) >= 16 and ntfc[8:16].isdigit() else ""
        dy, dn = p.get("dyear") or "", p.get("dnum") or ""
        g = shape(ft["geometry"])
        out.append({"zone_id": f"Z{i:02d}", "geom": g, "kind": KIND.get(p["layer"], p["layer"]), "layer": p["layer"],
                    "name": p.get("dgm_nm") or p.get("uname") or "",
                    "gosi_date": date,
                    "gosi_no": f"{dy}-{int(dn)}" if dy.isdigit() and dn.isdigit() and dy != "0000" else "",
                    "area_m2": round(transform(TO_M, g).area, 1),
                    "area_attr_m2": p.get("dgm_ar") or "",
                    "pilot": p.get("pilot") or "", "pilot_zone": p.get("pilot_zone") or ""})
    return out


def run_summary():
    zs = zones()
    blds = []
    for ft in json.load(open(BLDG, encoding="utf-8"))["features"]:
        p = ft["properties"]
        blds.append((shape(ft["geometry"]).centroid, p.get("useapr_day") or ""))
    rows = []
    for z in zs:
        g = z["geom"]
        inside = [d for c, d in blds if g.contains(c)]
        rows.append({k: z[k] for k in ("zone_id", "kind", "name", "gosi_date", "gosi_no", "area_m2", "area_attr_m2",
                                       "pilot", "pilot_zone")} |
                    {"bldg_cnt": len(inside), "useapr_known": sum(1 for d in inside if d),
                     "old30_cnt": sum(1 for d in inside if d and d <= OLD_CUTOFF),
                     "old30_pct_known": round(100 * sum(1 for d in inside if d and d <= OLD_CUTOFF)
                                              / max(1, sum(1 for d in inside if d)), 1) if inside else "",
                     # 도형 안에 남구 건물이 하나도 없으면 남구 집계에서 뺀다 (이웃 구 구역이거나 건물이 없는 구역)
                     "namgu": "남구" if inside else "남구 해당 없음"})
    with open(OUT_SUM, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    nm = [r for r in rows if r["namgu"] == "남구"]
    print(f"저장 {os.path.relpath(OUT_SUM, ROOT)}: 도형 {len(rows)}개 (남구 {len(nm)}, 남구 해당 없음 {len(rows) - len(nm)}), "
          f"남구 구역 안 건물 {sum(r['bldg_cnt'] for r in nm)}동, 30년 이상 {sum(r['old30_cnt'] for r in nm)}동")


def cbnd_in(api, g):
    """도형에 닿는 연속지적도 필지. 도형을 조금 단순화·확대해 조회하고 원래 도형과 닿는지 다시 확인"""
    q = g.simplify(0.00002).buffer(0.00003)
    parts = list(q.geoms) if q.geom_type == "MultiPolygon" else [q]
    got = {}
    for part in parts:
        wkt = part.exterior.coords
        wkt = "POLYGON((" + ",".join(f"{x:.6f} {y:.6f}" for x, y in wkt) + "))"
        box = "BOX(%f,%f,%f,%f)" % part.bounds
        page, gf = 1, wkt
        while True:
            params = {"service": "data", "request": "GetFeature", "version": "2.0",
                      "data": "LP_PA_CBND_BUBUN", "format": "json", "crs": "EPSG:4326",
                      "geomFilter": gf, "size": "1000", "page": str(page),
                      "geometry": "true", "attribute": "true"}
            try:
                js = api.get(DATA_API, params)
            except SystemExit:
                if gf == box:
                    raise
                # 도형 조건이 길거나 복잡해 서버가 거절하면 사각형 범위로 받고 아래에서 도형과 닿는지 거른다
                print("    도형 조건 실패 → 사각형 범위로 다시 조회")
                page, gf = 1, box
                continue
            resp = js.get("response", {})
            feats = ((resp.get("result") or {}).get("featureCollection") or {}).get("features", [])
            for ft in feats:
                if shape(ft["geometry"]).intersects(g):
                    got[ft["properties"]["pnu"]] = ft
            if page >= int((resp.get("page") or {}).get("total") or 1) or not feats:
                break
            page += 1
            time.sleep(0.1)
    return got


def run_count(api):
    zs = zones()
    parcels, member = {}, {}
    for z in zs:
        got = cbnd_in(api, z["geom"])
        for pnu, ft in got.items():
            parcels[pnu] = ft
            member.setdefault(pnu, []).append(z["zone_id"])
        print(f"  {z['zone_id']} {z['kind']} {z['name']}: 필지 {len(got)}")
    feats = []
    for pnu, ft in parcels.items():
        g = shape(ft["geometry"])
        feats.append({"type": "Feature", "geometry": ft["geometry"],
                      "properties": {"pnu": pnu, "jibun": ft["properties"].get("jibun", ""),
                                     "zones": ",".join(member[pnu]), "area_m2": round(transform(TO_M, g).area, 1)}})
    with open(OUT_PARCELS, "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": feats}, f, ensure_ascii=False)
    namgu = sum(1 for p in parcels if p.startswith("27200"))
    print(f"구역 안이나 경계에 닿는 필지 {len(parcels)}개 (남구 {namgu}, 다른 구 {len(parcels) - namgu}) "
          f"→ {os.path.relpath(OUT_PARCELS, ROOT)}. 조회 한도 {MAX_QUERY}건 "
          + ("이하: landuse 단계로 조회 가능" if namgu <= MAX_QUERY else "초과: 조회하지 않음"))
    return namgu


def run_landuse(api):
    feats = json.load(open(OUT_PARCELS, encoding="utf-8"))["features"]
    pnus = sorted({f["properties"]["pnu"] for f in feats if f["properties"]["pnu"].startswith("27200")})
    if len(pnus) > MAX_QUERY:
        print(f"남구 대상 필지 {len(pnus)}개 > {MAX_QUERY}: 조회하지 않고 멈춤")
        return 1
    zones_of = {f["properties"]["pnu"]: f["properties"]["zones"] for f in feats}
    rows = []
    for i, pnu in enumerate(pnus, 1):
        for r in landuse(api, pnu):
            nm = r.get("prposAreaDstrcCodeNm") or ""
            if any(k in nm for k in KEYWORDS):
                mn = r.get("manageNo") or ""
                rows.append({"pnu": pnu, "emd": EMD.get(pnu[:10], ""), "jibun": jibun(pnu), "zones": zones_of[pnu],
                             "area_code": r.get("prposAreaDstrcCode"), "area_name": nm, "manage_no": mn,
                             "zone_gosi": f"{mn[12:16]}-{int(mn[16:20])}" if len(mn) >= 20 and mn[12:20].isdigit() else "",
                             "regist_dt": r.get("registDt") or ""})
        if i % 200 == 0:
            print(f"  {i}/{len(pnus)}")
        time.sleep(0.05)
    with open(OUT_LANDUSE, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["pnu", "emd", "jibun", "zones", "area_code", "area_name", "manage_no",
                                          "zone_gosi", "regist_dt"])
        w.writeheader()
        w.writerows(rows)
    print(f"저장 {os.path.relpath(OUT_LANDUSE, ROOT)}: 필지 {len(pnus)}개 조회, 해당 줄 {len(rows)} "
          f"(정비구역 등이 있는 필지 {len({r['pnu'] for r in rows})}개)")
    return 0


def landuse_safe(api, pnu):
    """오류면 None (재시도는 Api.get 안에서)"""
    try:
        js = api.get("https://api.vworld.kr/ned/data/getLandUseAttr", {"pnu": pnu, "format": "json", "numOfRows": "100"})
    except SystemExit:
        return None
    if not isinstance(js, dict) or "landUses" not in js:
        return None
    f = (js.get("landUses") or {}).get("field") or []
    return [f] if isinstance(f, dict) else f


def run_pilot(api):
    zs = {z["zone_id"]: z for z in zones() if z["pilot"]}
    feats = json.load(open(OUT_PARCELS, encoding="utf-8"))["features"]
    near = list(csv.DictReader(open(NEAR, encoding="utf-8-sig")))
    centers = building_centers()
    done = set()
    for pl in PILOTS:   # collect_gosi_zone 이 이미 조회한 필지 (대표 지번 300m 안 건물 필지)
        rp = centers.get(pl["rep_pnu"])
        if rp:
            done |= {p for p, c in centers.items() if p[:10] == pl["rep_pnu"][:10] and dist_m(c, rp) <= RADIUS_M}
        done.add(pl["rep_pnu"])
    log = list(csv.DictReader(open(OUT_QLOG, encoding="utf-8-sig"))) if os.path.exists(OUT_QLOG) else []
    done |= {r["pnu"] for r in log if r["status"] == "ok"}
    lu = list(csv.DictReader(open(OUT_LANDUSE, encoding="utf-8-sig"))) if os.path.exists(OUT_LANDUSE) else []
    for zid, z in zs.items():
        todo = sorted({f["properties"]["pnu"] for f in feats if zid in f["properties"]["zones"].split(",")
                       and f["properties"]["pnu"].startswith("27200")} - done)
        consec, n_ok, skipped = 0, 0, False
        for pnu in todo:
            res = landuse_safe(api, pnu)
            if res is None:
                consec += 1
                log.append({"pnu": pnu, "zone_id": zid, "status": "err"})
                if consec >= MAX_CONSEC_ERR:
                    skipped = True
                    log.append({"pnu": "", "zone_id": zid, "status": f"skip_after_{MAX_CONSEC_ERR}_errors"})
                    break
                continue
            consec, n_ok = 0, n_ok + 1
            done.add(pnu)
            log.append({"pnu": pnu, "zone_id": zid, "status": "ok"})
            for r in res:
                nm = r.get("prposAreaDstrcCodeNm") or ""
                if any(k in nm for k in KEYWORDS):
                    mn = r.get("manageNo") or ""
                    lu.append({"pnu": pnu, "emd": EMD.get(pnu[:10], ""), "jibun": jibun(pnu), "zones": zid,
                               "area_code": r.get("prposAreaDstrcCode"), "area_name": nm, "manage_no": mn,
                               "zone_gosi": f"{mn[12:16]}-{int(mn[16:20])}" if len(mn) >= 20 and mn[12:20].isdigit() else "",
                               "regist_dt": r.get("registDt") or ""})
            time.sleep(0.05)
        print(f"  {zid} {z['pilot_zone']}: 조회 대상 {len(todo)}, 성공 {n_ok}" + (" (연속 오류로 건너뜀)" if skipped else ""))
    for path, rows, cols in ((OUT_LANDUSE, lu, ["pnu", "emd", "jibun", "zones", "area_code", "area_name", "manage_no",
                                                "zone_gosi", "regist_dt"]),
                             (OUT_QLOG, log, ["pnu", "zone_id", "status"])):
        with open(path, "w", encoding="utf-8-sig", newline="") as f:
            w = csv.DictWriter(f, fieldnames=cols)
            w.writeheader()
            w.writerows(rows)
    print(f"저장 {os.path.relpath(OUT_LANDUSE, ROOT)} {len(lu)}줄, {os.path.relpath(OUT_QLOG, ROOT)} {len(log)}줄")


def run_judge():
    zs = {z["pilot"]: z for z in zones() if z["pilot"]}
    gosi_date = {g["no"]: g["date"] for g in json.load(open(GOSI, encoding="utf-8"))}
    parcels = {f["properties"]["pnu"]: f for f in json.load(open(OUT_PARCELS, encoding="utf-8"))["features"]}
    lu = list(csv.DictReader(open(OUT_LANDUSE, encoding="utf-8-sig"))) if os.path.exists(OUT_LANDUSE) else []
    near = list(csv.DictReader(open(NEAR, encoding="utf-8-sig")))
    centers = building_centers()
    bld = {}
    for ft in json.load(open(BLDG, encoding="utf-8"))["features"]:
        p = ft["properties"]
        bld.setdefault(p["pnu"], []).append(p)
    rows = []
    for pl in PILOTS:
        z = zs.get(pl["gosi"])
        if not z:
            continue
        rep_mn = {r["manage_no"] for r in near if r["pilot_gosi"] == pl["gosi"] and r["pnu"] == pl["rep_pnu"]
                  and r["area_code"] == "UDT100"}
        attr = {r["pnu"] for r in lu + near if r["manage_no"] in rep_mn}
        rp = centers.get(pl["rep_pnu"]) or shape(parcels[pl["rep_pnu"]]["geometry"]).centroid.coords[0]
        queried = {p for p, c in centers.items() if p[:10] == pl["rep_pnu"][:10] and dist_m(c, rp) <= RADIUS_M}
        queried |= {r["pnu"] for r in lu} | {pl["rep_pnu"]}
        if os.path.exists(OUT_QLOG):
            queried |= {r["pnu"] for r in csv.DictReader(open(OUT_QLOG, encoding="utf-8-sig")) if r["status"] == "ok"}
        latest = gosi_date.get(pl["gosi"], "")
        pending = "반영 대기" if z["gosi_date"] and latest and z["gosi_date"] < latest else ""
        zg, zm = z["geom"], transform(TO_M, z["geom"])
        cand = {p for p, f in parcels.items() if z["zone_id"] in f["properties"]["zones"].split(",")} | attr
        for pnu in sorted(cand):
            f = parcels.get(pnu)
            ratio = None
            if f:
                pm = transform(TO_M, shape(f["geometry"]))
                ratio = round(pm.intersection(zm).area / pm.area, 3) if pm.area else 0.0
            shp = ratio is not None and ratio >= MIN_OVERLAP
            att = pnu in attr if pnu in queried else None
            if not (shp or att):
                continue
            judge = "대상" if shp and att else "확인 필요" if att is not None else "확인 필요(속성 미조회)"
            bs = bld.get(pnu, [])
            rec = {"pilot_gosi": pl["gosi"], "pilot_zone": pl["zone"], "case_role": "대표" if pl["gosi"].endswith("2025-184호") else "보조",
                   "zone_id": z["zone_id"], "pnu": pnu, "jibun": jibun(pnu), "shape_hit": shp, "overlap_ratio": ratio,
                   "attr_hit": att, "judge": judge, "pending": pending,
                   "judge_label": judge + (f" · {pending}" if pending else ""),
                   "zone_gosi_date": z["gosi_date"], "latest_gosi_date": latest,
                   "bldg_cnt": len(bs), "old30_cnt": sum(1 for b in bs if b.get("useapr_day") and b["useapr_day"] <= OLD_CUTOFF),
                   "reliability": "계산"}
            rows.append(rec)
        cnt = {k: sum(1 for r in rows if r["pilot_gosi"] == pl["gosi"] and r["judge"] == k)
               for k in ("대상", "확인 필요", "확인 필요(속성 미조회)")}
        print(f"  {pl['zone']}: {cnt}, 도형 {z['gosi_date']} / 최신 {latest} {pending}")
        # 같은 구역(정비구역 대장 번호가 같은) 다른 고시: 구역 판정을 그대로 쓰고, 반영 대기만 그 고시 날짜로 다시 본다
        base = [r for r in rows if r["pilot_gosi"] == pl["gosi"]]
        for other in pl.get("also", []):
            od = gosi_date.get(other, "")
            if not od:
                print(f"    {other}: 고시 목록에 없음 → 건너뜀")
                continue
            op = "반영 대기" if z["gosi_date"] and z["gosi_date"] < od else ""
            for r in base:
                rows.append(dict(r, pilot_gosi=other, case_role="보조", pending=op, latest_gosi_date=od,
                                 judge_label=r["judge"] + (f" · {op}" if op else "")))
            print(f"    {other}: 같은 구역 판정 {len(base)}필지, 고시 {od} {op}")
    with open(OUT_JUDGE, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    print(f"저장 {os.path.relpath(OUT_JUDGE, ROOT)} {len(rows)}줄")


REG_LAG_DAYS = 60   # 고시 뒤 토지이용계획에 등록되기까지 걸리는 기간 (서봉덕: 고시 2020-03-02 → 등록 2020-03-16)


def run_mismatch(api):
    """시범 보조 사례(서봉덕·대명3동)에서 속성으로는 같은 구역인데 도형 안에 건물 중심점이 없는 필지의 이유.
       철거된 필지   : 필지가 도형 안(95% 이상)인데 건물이 없음
       도형 갱신 안 됨: 그 필지의 정비구역 등록일이 도형 고시일 + REG_LAG_DAYS 보다 늦음 (도형 이후 구역 변경)
       경계 걸침     : 위 둘이 아니고 필지가 도형 경계에 맞닿거나 조금 걸침 (도면 경계와 지적 경계 차이)"""
    from datetime import date, timedelta
    zs = {z["pilot"]: z for z in zones() if z["pilot"]}
    near = list(csv.DictReader(open(NEAR, encoding="utf-8-sig")))
    parcels = {f["properties"]["pnu"]: f for f in json.load(open(OUT_PARCELS, encoding="utf-8"))["features"]}
    blds = {}
    for ft in json.load(open(BLDG, encoding="utf-8"))["features"]:
        blds.setdefault(ft["properties"]["pnu"], []).append(ft)
    out = []
    for pl in PILOTS:
        z = zs.get(pl["gosi"])
        if not z or "2025-184" in pl["gosi"]:   # 대표 사례는 두 기준이 모두 일치
            continue
        zm = transform(TO_M, z["geom"])
        rows = [r for r in near if r["pilot_gosi"] == pl["gosi"] and r["same_zone_as_rep"] == "True"]
        rep_mn = {r["manage_no"] for r in rows}
        for pnu in sorted({r["pnu"] for r in rows}):
            bs = blds.get(pnu, [])
            if any(z["geom"].contains(shape(b["geometry"]).centroid) for b in bs):
                continue
            f = parcels.get(pnu)
            ratio = None
            if f:
                pm = transform(TO_M, shape(f["geometry"]))
                ratio = round(pm.intersection(zm).area / pm.area, 3)
            reg = [r for r in landuse(api, pnu) if r.get("manageNo") in rep_mn]
            rd = (reg[0].get("registDt") or "") if reg else ""
            limit = (date.fromisoformat(z["gosi_date"]) + timedelta(days=REG_LAG_DAYS)).isoformat()
            if not bs and ratio is not None and ratio >= 0.95:
                why = "철거된 필지"
                note = f"필지 {ratio:.0%}가 도형 안, 지도 건물 없음"
            elif rd and rd > limit:
                why = "도형 갱신 안 됨"
                note = f"정비구역 등록 {rd} > 도형 고시 {z['gosi_date']}: 도형 이후 구역에 편입"
            else:
                why = "경계 걸침"
                note = (f"필지의 {ratio:.1%}만 도형 안, 정비구역 등록 {rd}(도형 고시 {z['gosi_date']} 무렵)"
                        if ratio is not None else f"필지가 도형에 닿지 않음, 등록 {rd}")
            out.append({"pilot_gosi": pl["gosi"], "pilot_zone": pl["zone"], "pnu": pnu, "jibun": jibun(pnu),
                        "parcel_overlap": ratio, "bldg_cnt": len(bs), "landuse_regist_dt": rd,
                        "zone_gosi_date": z["gosi_date"], "reason": why, "note": note})
    with open(OUT_MISMATCH, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(out[0]))
        w.writeheader()
        w.writerows(out)
    for o in out:
        print(f"  {o['pilot_zone']} {o['jibun']}: {o['reason']} ({o['note']})")
    print(f"저장 {os.path.relpath(OUT_MISMATCH, ROOT)} {len(out)}줄")


def main():
    step = sys.argv[1] if len(sys.argv) > 1 else "summary"
    if step == "summary":
        run_summary()
    elif step == "count":
        api = Api(load_key())
        run_count(api)
        print(f"브이월드 호출 {api.calls}건")
    elif step == "landuse":
        api = Api(load_key())
        rc = run_landuse(api)
        print(f"브이월드 호출 {api.calls}건")
        return rc
    elif step == "judge":
        run_judge()
    elif step == "pilot":
        api = Api(load_key())
        run_pilot(api)
        print(f"브이월드 호출 {api.calls}건")
    elif step == "mismatch":
        api = Api(load_key())
        run_mismatch(api)
        print(f"브이월드 호출 {api.calls}건")
    return 0


if __name__ == "__main__":
    sys.exit(main())
