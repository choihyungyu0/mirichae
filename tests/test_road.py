"""도로 4m 미만 점유율 (web/prescreen.js roadShare) 이 analysis/road_width/road2.py 결과와 같은지, 배점표가 서식과 같은지"""
import csv
import json
import os
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def node(js):
    return json.loads(subprocess.check_output(["node", "-e", js], cwd=ROOT))


def test_zone_values_match_road2():
    ref = {r["구역"]: r for r in csv.DictReader(open(os.path.join(ROOT, "analysis", "road_width", "road_zone2.csv"), encoding="utf-8-sig"))}
    got = node("const P=require('./web/prescreen.js'),p=require('./web/data/namgu/prescreen.json'),R=require('./web/data/namgu/road.json').road;"
               "console.log(JSON.stringify(p.zones.map(z=>[z.name,P.roadShare(z.pnus,R)])))")
    assert len(got) == len(ref) == 5
    for name, r in got:
        e = ref[name]
        assert r["n"] == int(e["도로 필지"])
        assert round(r["parcel"]["pct"] / 100, 3) == float(e["필지 단독 점유율"]) and r["parcel"]["score"] == int(e["배점"])
        assert round(r["merged"]["pct"] / 100, 3) == float(e["병합 후 점유율(길이)"]) and r["merged"]["score"] == int(e["배점2"])


def test_score_table_form():
    # 서식: 10% 미만 -, 10~20 2, 20~30 4, 30~40 6, 40~50 8, 50 이상 10
    got = node("const P=require('./web/prescreen.js');console.log(JSON.stringify([5,10,19.9,20,35,45,50,90].map(v=>P.scoreOf('road',v))))")
    assert got == [0, 2, 2, 4, 6, 8, 10, 10]


def test_road_not_in_subtotal_and_label():
    src = open(os.path.join(ROOT, "web", "prescreen.js"), encoding="utf-8").read()
    assert "도형으로 추정한 폭, 확인 필요" in src and "it.estimated" in src
