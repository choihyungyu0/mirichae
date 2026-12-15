"""주거정비지수 사전 검증: web/prescreen.js 결과(data/prescreen_zones.json)를 파이썬으로 따로 다시 세어 맞춰 본다."""
import csv
import json
import os
import re
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
OUT = json.load(open(os.path.join(DATA, "prescreen_zones.json"), encoding="utf-8"))
BASE = OUT["base_date"].replace("-", "")
TITLE = list(csv.DictReader(open(os.path.join(DATA, "namgu_title.csv"), encoding="utf-8-sig")))
AREA = {r["pnu"]: float(r["area_m2"]) for r in csv.DictReader(open(os.path.join(DATA, "namgu_parcel_area.csv"), encoding="utf-8-sig"))}
JUDGE = list(csv.DictReader(open(os.path.join(DATA, "gosi_judge.csv"), encoding="utf-8-sig")))


def day_ok(s):
    return bool(re.fullmatch(r"\d{8}", s or "")) and 1900 <= int(s[:4]) and 1 <= int(s[4:6]) <= 12 and 1 <= int(s[6:]) <= 31


def limit(r):
    """조례 제3조 제2항 (사용자 지시 그대로)"""
    if r["main_purps_cd"] == "02000":
        if not day_ok(r["useapr_day"]):
            return None
        y = int(r["useapr_day"][:4])
        return 30 if y >= 1994 else 21 + (y - 1985) if y >= 1985 else 20
    if not r["strct_cd"] or not day_ok(r["useapr_day"]):
        return None
    cd = r["strct_cd"]
    return 30 if cd in ("21", "41", "42") or re.fullmatch(r"3\d", cd) else 20


def is_old(r, n):
    d = r["useapr_day"]
    return str(int(d[:4]) + n) + d[4:] <= BASE


def zone_rows(name):
    pnus = {r["pnu"] for r in JUDGE if r["judge"] == "대상" and r["pilot_zone"] == name}
    return pnus, [r for r in TITLE if r["pnu"] in pnus and r["main_atch"] == "주건축물"]


def test_zone_counts_match_python():
    assert len(OUT["zones"]) == 5
    for z in OUT["zones"]:
        pnus, rows = zone_rows(z["name"])
        s = z["summary"]
        assert z["parcels"] == len(pnus)
        assert abs(s["area_m2"] - sum(AREA[p] for p in pnus)) < 0.5
        lim = [(r, limit(r)) for r in rows]
        unknown = sum(1 for _, n in lim if n is None)
        old = sum(1 for r, n in lim if n is not None and is_old(r, n))
        old30 = sum(1 for r in rows if day_ok(r["useapr_day"]) and is_old(r, 30))
        assert (s["main"], s["unknown"], s["old"], s["old30"]) == (len(rows), unknown, old, old30), z["name"]
        if len(rows) - unknown:
            assert abs(s["old_cnt_pct"] - old / (len(rows) - unknown) * 100) < 1e-6
            assert s["blocked"] == (s["old_cnt_pct"] < 60)


def test_ordinance_limits():
    # 조례 연한: 공동주택 1984년 20년, 1985년 21년, 1993년 29년, 1994년 30년. 그 외 철근콘크리트 30년, 벽돌 20년
    cases = {("02000", "", "19840101"): 20, ("02000", "", "19850101"): 21, ("02000", "", "19930101"): 29, ("02000", "", "19940101"): 30,
             ("01000", "21", "19900101"): 30, ("01000", "11", "19900101"): 20, ("01000", "32", "19900101"): 30, ("01000", "", "19900101"): None}
    js = "const P=require('./web/prescreen.js');console.log(JSON.stringify(%s.map(c=>{const b=['x','',1,c[0],'',c[1],c[1]?'구조':'',c[2],'','','','',''];const L=P.limitOf(b);return L.years==null?null:L.years;})))" % json.dumps([list(k) for k in cases])
    got = json.loads(subprocess.check_output(["node", "-e", js], cwd=ROOT))
    assert got == list(cases.values())


def test_score_table():
    js = ("const P=require('./web/prescreen.js');console.log(JSON.stringify([P.scoreOf('old_cnt',59.9),P.scoreOf('old_cnt',60),P.scoreOf('old_cnt',80),"
          "P.scoreOf('old_area',64.9),P.scoreOf('area',9999),P.scoreOf('area',30000),P.scoreOf('density',55),P.scoreOf('newb',4.9),P.scoreOf('newb',25)]))")
    assert json.loads(subprocess.check_output(["node", "-e", js], cwd=ROOT)) == [None, 20, 40, 2, 0, 10, 2, 0, -5]


def test_status_table():
    for z in OUT["zones"]:
        st = z["status"]
        assert sum(st["struct"].values()) == st["main"] == sum(st["age"].values())


def test_screen_words():
    src = open(os.path.join(ROOT, "web", "gosi.js"), encoding="utf-8").read()
    assert "점검 순서" not in src and "위험" not in src
    assert "사전 검토용 집계, 법정 판정 아님, 확정은 담당자" in src
