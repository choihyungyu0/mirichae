"""건축물조서 대조 (web/josuh.js): 시험용 조서 검증 결과(data/josuh_eval.json)와 규칙 동작"""
import json
import os
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EV = json.load(open(os.path.join(ROOT, "data", "josuh_eval.json"), encoding="utf-8"))


def test_eval_counts():
    assert "실제 제출 조서가 아님" in EV["note"]
    std = [r for r in EV["runs"] if not r.get("mode")]
    assert [r["file"].split(".")[-1] for r in std] == ["csv", "xlsx", "hwpx"]
    for r in std:
        res = r["result"]
        assert res["planted"] == EV["planted"]
        for k, n in EV["planted"].items():
            assert res["caught"][k] + res["missed"][k] == n
        assert res["false_pos"] == len(res["false_list"])
        assert sum(res["classes"].values()) == EV["buildings"] + EV["planted"]["add"]
    rule_only = [r for r in EV["runs"] if r.get("mode") == "규칙만"][0]
    assert rule_only["result"] is None  # 낯선 열 이름은 규칙으로 주소를 못 찾음


def test_verify_rejects_wrong_column():
    # AI 가 틀린 열(용도 칸)을 주소라고 해도 원문 대조에서 떨어져야 한다. 원문에 없는 열 이름도 떨어진다
    js = r"""
const J=require('./web/josuh.js');
const rows=[['건물 소재','쓰임새','골조'],['대명동 1-1번지','단독주택','벽돌구조'],['대명동 2번지','창고시설','블록구조']];
const a=J.prepare(rows,{header_row:0,columns:{addr:'쓰임새',use:'건물 소재',struct:'없는 열'}});
console.log(JSON.stringify(a.report.map(r=>[r.field,r.status])));
"""
    got = dict(json.loads(subprocess.check_output(["node", "-e", js], cwd=ROOT)))
    assert got["addr"] == "값 형식 불일치" and got["use"] == "값 형식 불일치" and got["struct"] == "원문 머리줄에 없음"


def test_address_key():
    js = "const J=require('./web/josuh.js');console.log(JSON.stringify([J.addrKey('대구광역시 남구 대명3동 3011-56번지'),J.addrKey('봉덕동 산12'),J.addrKey('엉뚱한 주소')]))"
    got = json.loads(subprocess.check_output(["node", "-e", js], cwd=ROOT))
    assert got == ["2720010300130110056", "2720010200200120000", None]
