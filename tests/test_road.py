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


def test_access_matches_access_py():
    # 4m 이상 주택 접도율 (web/prescreen.js accessShare) 이 analysis/road_width/access.py 결과(허용 0.5m)와 같은지
    ref = {r["구역"]: r for r in csv.DictReader(open(os.path.join(ROOT, "analysis", "road_width", "access_zone.csv"), encoding="utf-8-sig")) if r["허용거리"] == "0.5"}
    got = node("const P=require('./web/prescreen.js'),p=require('./web/data/namgu/prescreen.json'),R=require('./web/data/namgu/road.json');"
               "const by={};p.bldgs.forEach(b=>(by[b[0]]=by[b[0]]||[]).push(b));"
               "console.log(JSON.stringify(p.zones.map(z=>{const bs=[];z.pnus.forEach(q=>(by[q]||[]).forEach(b=>bs.push(b)));"
               "const it=P.compute(bs,1,p.base_date,{access:R.access}).items.find(i=>i.key==='access');return [z.name,it.value,it.score,it.estimated||false]})))")
    for name, v, sc, est in got:
        r = ref[name]
        if not r["4m 이상 접도율"]:
            assert v is None
            continue
        assert abs(v / 100 - float(r["4m 이상 접도율"])) < 0.0006 and est
        assert (sc or 0) == int(float(r["배점"]))


def test_access_score_form():
    # 서식: 40% 이하 10, 40 초과~50 이하 8, 50~60 6, 60~70 4, 70~80 2, 80 초과 -
    got = node("const P=require('./web/prescreen.js');console.log(JSON.stringify([30,40,40.1,50,55,70,80,80.1].map(v=>P.accessScore(v))))")
    assert got == [10, 10, 8, 8, 6, 4, 2, None]
