"""경계설정 적정성 점검 (web/boundary.js): 5개 구역 결과의 일관성과 작은 가짜 지도에서의 규칙 동작"""
import json
import os
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = json.load(open(os.path.join(ROOT, "data", "boundary_zones.json"), encoding="utf-8"))


def test_zone_results():
    assert len(OUT["zones"]) == 5
    for z in OUT["zones"]:
        assert z["missing"] == 0
        assert z["residual"] <= z["adj_out"]
        assert z["main"].endswith("UDT1000001001")


def test_rules_on_toy_map():
    # 필지 0~4: 0,1 구역. 2는 0·1 에 둘러싸임(둘레 100m 중 80m), 3은 조금 닿음, 4는 도로(구역)로만 닿는 먼 필지
    js = r"""
const Bd=require('./web/boundary.js');
const p=(n)=>'27200103001'+String(n).padStart(4,'0')+'0000';
const B={parcels:[[p(1),'대',40,0,0],[p(2),'대',40,0,0],[p(3),'대',100,0,0],[p(4),'대',40,0,0],[p(5),'도',900,0,0],[p(6),'대',40,0,0]],
 adj:[[0,1,10],[0,2,40],[1,2,40],[1,3,3],[4,5,20],[0,4,5]],
 bpn:{2:[['20200101',3,'단독주택']]}, bmulti:[['b1','19900101',2,[[1,0.5],[3,0.5]]],['b2','',1,[[0,0.95],[3,0.05]]]],
 reg:{0:[['M1','포함']],1:[['M1','포함'],['M2','포함']]}};
const b=(pnu,day)=>[pnu,'',1,'01000','단독주택','11','벽돌구조',day,100,100,1,0,1];
const by={[p(1)]:[b(p(1),'19700101'),b(p(1),'19700101')],[p(2)]:[b(p(2),'19700101'),b(p(2),'20200101')],[p(3)]:[b(p(3),'20200101'),b(p(3),'20210101'),b(p(3),'20220101')]};
const r=Bd.check([p(1),p(2),p(5)],B,by,'2026-12-16');
console.log(JSON.stringify({adj:r.adjOut.map(x=>x.pnu),newP:r.adjOut.filter(x=>x.hasNew).map(x=>x.pnu),st:r.straddle.map(x=>x.id),main:r.main,other:r.otherZone.map(x=>x.pnu),res:r.residual.map(x=>x.pnu),pct:r.oldPct,sens:r.sens.map(x=>[x.pnu,x.act])}));
"""
    got = json.loads(subprocess.check_output(["node", "-e", js], cwd=ROOT))
    p = lambda n: "27200103001" + str(n).zfill(4) + "0000"
    assert sorted(got["adj"]) == [p(3), p(4)]          # 도로(5)를 통한 6 은 빠짐
    assert got["newP"] == [p(3)]                       # 2020년 사용승인 = 10년 이하
    assert got["st"] == ["b1"]                         # b2 는 밖이 5%라 아님
    assert got["main"] == "M1" and got["other"] == [p(2)]
    assert got["res"] == [p(3)]                        # 둘레 100m 중 80m
    assert abs(got["pct"] - 75.0) < 1e-9               # 노후 3 / 4
    assert [p(1), "빼기"] in got["sens"] and [p(3), "더하기"] in got["sens"]
