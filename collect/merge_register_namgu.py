# -*- coding: utf-8 -*-
"""남구 건물(브이월드 위치) + 건축물대장 표제부 결합 → data/buildings_남구.geojson, data/buildings_남구.csv

기준: 빼곡남구판 기능명세서 v1.0 (DAT-01, DAT-02, BR-D1, BR-D2)
  DAT-01  건물 키는 bd_mgt_sn(25자리, 중복 없음). PNU 앞 5자리는 27200(남구)
  DAT-02  표제부 값 검증: 연면적 0 이하 → null, 사용승인일 YYYYMMDD 형식 아니면 null, 용도 코드 5자리 아니면 null
  BR-D1   같은 PNU 에 표제부가 있으면 용도·연면적·사용승인일·층수·세대수는 표제부 값. 브이월드는 위치(도형)·좌표만
          (표제부 지상층수가 비었을 때만 브이월드 층수를 남기고 grnd_flr_src=vworld 로 적는다)
  BR-D2   한 PNU 에 표제부 여러 줄:
            - 지도 건물 1동 · 표제부 1줄 → 그대로 맞춤 (match=1:1)
            - 지도 건물 수 = 표제부 줄 수 이고 지상층수 목록이 같음 → 층수 순으로 짝지음 (match=층수대응)
            - 그 밖 → 필지의 주건축물(연면적 최대) 값을 그 필지 모든 건물에 (match=주건축물)
          주건축물 값을 넣은 건물은 reg_flag=REG_PARCEL, reg_reason=필지 대표값, reliability=계산
          표제부가 없는 건물은 reg_flag=REG_NA, reg_reason=건축물대장 없음, reliability=정보 없음

화면용 경량 파일: web/data/namgu/buildings.min.geojson (원본 data/buildings_남구.geojson 은 그대로)
  좌표 소수 6자리, 필드는 id, pnu, main_purps_cd(용도), totarea(연면적), grnd_flr(층수),
  useapr_day(사용승인일), hhld_cnt(세대수), reg_flag 만
          표제부가 없는 필지는 match=없음, 대장 속성은 null (0으로 채우지 않음)

노후(30년 이상) 기준일: 2026-11-30 → 사용승인일 19961130 이하
"""
import csv
import json
import os
import sys
from collections import Counter, defaultdict

for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8")

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(os.path.dirname(HERE), "data")
SRC = os.path.join(DATA, "bldginfo_남구.geojson")
REG = os.path.join(DATA, "bldg_register_남구.csv")
OUT_GEO = os.path.join(DATA, "buildings_남구.geojson")
OUT_CSV = os.path.join(DATA, "buildings_남구.csv")
OUT_STAT = os.path.join(DATA, "buildings_남구_stats.csv")

EMD = {"2720010100": "이천동", "2720010200": "봉덕동", "2720010300": "대명동"}
OLD_CUTOFF = "19961130"   # 2026-11-30 기준 30년
ATTRS = ["main_purps_cd", "main_purps_nm", "totarea", "useapr_day", "grnd_flr", "hhld_cnt"]
COLS = ["id", "pnu", "emd", "match", "reg_flag", "reg_reason", "reliability"] + ATTRS + ["grnd_flr_src", "lon", "lat"]
# 필지 주건축물 값을 넣은 건물(match=주건축물): 플래그 REG_PARCEL, 판정 사유 「필지 대표값」, 데이터 신뢰도 「계산」
PARCEL_FLAG = ("REG_PARCEL", "필지 대표값", "계산")
# 표제부가 없는 건물(match=없음): 플래그 REG_NA, 판정 사유 「건축물대장 없음」, 데이터 신뢰도 「정보 없음」
NA_FLAG = ("REG_NA", "건축물대장 없음", "정보 없음")
OUT_MIN = os.path.join(os.path.dirname(HERE), "web", "data", "namgu", "buildings.min.geojson")
MIN_FIELDS = ["id", "pnu", "main_purps_cd", "totarea", "grnd_flr", "useapr_day", "hhld_cnt", "reg_flag"]


def round_coords(c, nd=6):
    return round(c, nd) if isinstance(c, (int, float)) else [round_coords(x, nd) for x in c]


def write_min(out_feats):
    os.makedirs(os.path.dirname(OUT_MIN), exist_ok=True)
    feats = [{"type": "Feature",
              "geometry": {"type": ft["geometry"]["type"], "coordinates": round_coords(ft["geometry"]["coordinates"])},
              "properties": {k: ft["properties"].get(k) for k in MIN_FIELDS}} for ft in out_feats]
    with open(OUT_MIN, "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": feats}, f, ensure_ascii=False, separators=(",", ":"))
    print(f"경량 파일 {os.path.relpath(OUT_MIN, os.path.dirname(HERE))}: {os.path.getsize(OUT_MIN) / 1e6:.2f} MB")


def clean(r):
    """표제부 한 줄 → 검증한 값 (DAT-02)"""
    def num(v, cast):
        try:
            return cast(float(v))
        except (TypeError, ValueError):
            return None
    area = num(r.get("totalarea"), lambda x: round(x, 2))
    day = (r.get("useapr_day") or "").replace("-", "").strip()[:8]
    cd = (r.get("main_purps_cd") or "").strip()
    flr = num(r.get("grnd_flr"), int)
    hh = num(r.get("hhld_cnt"), int)
    return {
        "main_purps_cd": cd if len(cd) == 5 and cd.isdigit() else None,
        "main_purps_nm": (r.get("main_purps_nm") or "").strip() or None,
        "totarea": area if area and area > 0 else None,
        "useapr_day": day if len(day) == 8 and day.isdigit() and day[:2] in ("19", "20") else None,
        "grnd_flr": flr if flr and flr > 0 else None,
        "hhld_cnt": hh if hh is not None and hh >= 0 else None,
    }


def main():
    if not os.path.exists(REG):
        print("bldg_register_남구.csv 없음: 표제부 수집부터 하세요")
        return 1
    feats = json.load(open(SRC, encoding="utf-8"))["features"]
    reg = defaultdict(list)
    with open(REG, encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            reg[r["pnu"].strip()].append(clean(r))

    by_pnu = defaultdict(list)
    for i, ft in enumerate(feats):
        by_pnu[str(ft["properties"]["pnu"])].append(i)

    assign = {}   # 건물 순번 → (match, 표제부 값)
    for pnu, idx in by_pnu.items():
        rows = reg.get(pnu, [])
        if not rows:
            continue
        if len(idx) == 1 and len(rows) == 1:
            assign[idx[0]] = ("1:1", rows[0])
            continue
        vf = [int(feats[i]["properties"].get("grnd_flr") or 0) for i in idx]
        rf = [r["grnd_flr"] or 0 for r in rows]
        if len(idx) == len(rows) and sorted(vf) == sorted(rf):
            bi = sorted(idx, key=lambda i: int(feats[i]["properties"].get("grnd_flr") or 0))
            br = sorted(rows, key=lambda r: r["grnd_flr"] or 0)
            for i, r in zip(bi, br):
                assign[i] = ("층수대응", r)
            continue
        main_row = max(rows, key=lambda r: r["totarea"] or 0)
        for i in idx:
            assign[i] = ("주건축물", main_row)

    out_feats, rows_out = [], []
    for i, ft in enumerate(feats):
        p = ft["properties"]
        match, r = assign.get(i, ("없음", {}))
        rec = {"id": p["bd_mgt_sn"], "pnu": p["pnu"], "emd": EMD.get(p["pnu"][:10], "?"), "match": match}
        rec["reg_flag"], rec["reg_reason"], rec["reliability"] = (PARCEL_FLAG if match == "주건축물"
                                                               else NA_FLAG if match == "없음" else ("", "", ""))
        for a in ATTRS:
            rec[a] = r.get(a)
        if rec["grnd_flr"] is None and p.get("grnd_flr") not in (None, "", 0, "0"):
            rec["grnd_flr"], rec["grnd_flr_src"] = int(p["grnd_flr"]), "vworld"
        else:
            rec["grnd_flr_src"] = "register" if rec["grnd_flr"] is not None else None
        rec["lon"], rec["lat"] = p.get("lon"), p.get("lat")
        rows_out.append(rec)
        out_feats.append({"type": "Feature", "geometry": ft["geometry"], "properties": rec})

    with open(OUT_GEO, "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": out_feats}, f, ensure_ascii=False)
    write_min(out_feats)
    with open(OUT_CSV, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLS)
        w.writeheader()
        w.writerows(rows_out)

    # 법정동별 결측률 · 30년 이상 비율 (SUM-02)
    stat = []
    for emd in ["대명동", "봉덕동", "이천동", "합계"]:
        g = [r for r in rows_out if emd == "합계" or r["emd"] == emd]
        n = len(g)
        s = {"법정동": emd, "건물수": n}
        s["대장없음"] = sum(r["match"] == "없음" for r in g)
        for a, label in [("main_purps_cd", "용도"), ("totarea", "연면적"), ("useapr_day", "사용승인일"),
                         ("grnd_flr", "층수"), ("hhld_cnt", "세대수")]:
            s[f"{label}_결측률%"] = round(100 * sum(r[a] is None for r in g) / n, 1)
        known = [r for r in g if r["useapr_day"]]
        old = sum(r["useapr_day"] <= OLD_CUTOFF for r in known)
        s["승인일있음"] = len(known)
        s["30년이상"] = old
        s["30년이상_비율%(승인일있는건물중)"] = round(100 * old / len(known), 1) if known else None
        s["30년이상_비율%(전체건물중)"] = round(100 * old / n, 1)
        for m in ["1:1", "층수대응", "주건축물"]:
            s[f"match_{m}"] = sum(r["match"] == m for r in g)
        stat.append(s)
    with open(OUT_STAT, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(stat[0]))
        w.writeheader()
        w.writerows(stat)
    for s in stat:
        print(s)
    return 0


if __name__ == "__main__":
    sys.exit(main())
