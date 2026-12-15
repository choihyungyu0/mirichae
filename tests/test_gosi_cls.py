"""2. 자체 고시 분류기: 정답 옮기기, 학습·평가 분리, 결과 숫자 일관성"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "collect"))
import train_gosi_cls as T  # noqa: E402

EV = json.load(open(os.path.join(ROOT, "data", "gosi_cls_eval.json"), encoding="utf-8"))
WEB = json.load(open(os.path.join(ROOT, "web", "data", "namgu", "gosi_cls.json"), encoding="utf-8"))


def test_gold_of():
    assert T.gold_of("시행자 지정 및 실시계획인가") == "인가"
    assert T.gold_of("변경지정") == "변경"
    assert T.gold_of("실시계획 변경 작성") == "작성"
    assert T.gold_of("변경승인") == "승인"
    assert T.gold_of("부분 준공인가") == "준공"
    assert T.gold_of("해제기한 연장") == "해제·연장"
    assert T.gold_of("정정") == "정정"
    assert T.gold_of("완료") == "확인 필요"


def test_split_and_agree():
    reg, lab, test, pool, agree = T.load()
    assert len(test) == 39
    tseq = {d["seq"] for d in test}
    tkey = {(d["no"], d["title"]) for d in test}
    assert not any(d["seq"] in tseq for d in pool)
    assert not any((reg[d["seq"]]["no"], reg[d["seq"]]["title"]) in tkey for d in pool)
    assert all(d["rule"] == d["ai"] for d in agree)
    assert EV["agree"] == len(agree) and EV["agree_before"] == sum(1 for d in pool if d["rule_old"] == d["ai"]) and EV["test_n"] == 39


def test_eval_numbers():
    gold = [d["gold"] for d in EV["test"]]
    names = [r["name"] for r in EV["compare"]]
    assert any("기준선" in n for n in names) and "규칙만 (맨 뒤 행위어)" in names and any("기존 규칙" in n for n in names) and "gpt-4o-mini" in names
    for r in EV["compare"]:
        if r.get("accuracy") is None:
            assert r.get("error")
            continue
        assert round(sum(p == g for p, g in zip(r["pred"], gold)) / len(gold), 4) == r["accuracy"]
        for c, v in r["recall"].items():
            assert v["n"] == gold.count(c)


def test_web_does_not_overwrite():
    assert set(WEB["pred"]) == {d["seq"] for d in EV["test"]}
    assert all(v in T.TYPES for v in WEB["pred"].values())
    g = json.load(open(os.path.join(ROOT, "web", "data", "namgu", "gosi.json"), encoding="utf-8"))
    assert all("change" in x for x in g)   # 기존 변경 종류 칸은 그대로 있다


def test_last_action_word():
    import subprocess
    js = ("const R=require('./collect/gosi_rules.js');console.log(JSON.stringify(["
          "'주택건설사업계획 변경 승인 고시','정비구역 변경지정 정정 고시','시행자 지정 및 실시계획인가 고시',"
          "'부분 준공인가(동별 사용검사) 고시','결정 변경 및 지형도면고시','결정 및 지형도면 작성 고시','해제기한 연장 고시']"
          ".map(t=>R.changeTypeLast(t,'').value)))")
    assert json.loads(subprocess.check_output(["node", "-e", js], cwd=ROOT)) == ["승인", "정정", "인가", "준공", "변경", "지정", "해제·연장"]
