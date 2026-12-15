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
    v2 = EV.get("version") == 2
    if v2:   # 2판 결과표면 학습 스크립트도 2판 칸(rule2, ai2)과 줄인 고시로 읽는다
        T.V2, T.RK, T.AK = True, "rule2", "ai2"
    reg, lab, test, pool, agree = T.load()
    assert len(test) == 39
    tseq = {d["seq"] for d in test}
    tkey = {(d["no"], d["title"]) for d in test}
    assert not any(d["seq"] in tseq for d in pool)
    assert not any((reg[d["seq"]]["no"], reg[d["seq"]]["title"]) in tkey for d in pool)
    assert all(d["rule"] == d["ai"] for d in agree)
    before = sum(1 for d in pool if d["rule1"] == d["ai1"]) if v2 else sum(1 for d in pool if d["rule_old"] == d["ai"])
    assert EV["agree"] == len(agree) and EV["agree_before"] == before and EV["test_n"] == 39
    if v2:
        keep = set(json.load(open(os.path.join(ROOT, "data", "gosi_region_dedup.json"), encoding="utf-8"))["keep"])
        assert all(d["seq"] in keep for d in pool)


def test_eval_numbers():
    gold = [d["gold"] for d in EV["test"]]
    names = [r["name"] for r in EV["compare"]]
    assert any("기준선" in n for n in names) and any(n.startswith("규칙만 (맨 뒤 행위어") for n in names) and any("기존 규칙" in n for n in names) and any(n.startswith("gpt-4o-mini") for n in names)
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


def test_last_action_word_v2():
    # 2판: 해제·연장 = 해제, 폐지, 취소, 실효, 취하, 기간 연장 / 의견청취·열람 공고와 지형도면만 고시는 확인 필요 / 지형도면(…) 괄호는 행위어 아님
    import subprocess
    T2 = ["주택건설사업계획 변경승인 및 지형도면(일부취소) 고시", "도시계획시설사업 실시계획인가 취소 고시", "도로구역 결정(폐지) 및 지형도면 고시",
          "도로구역 결정 및 사업인정을 위한 주민 등의 의견청취 공고", "창리천 소하천구역 지형도면 고시", "도시계획시설(공원)사업 실시계획인가(변경) 고시",
          "도시관리계획 변경결정 및 지형도면 취하 고시", "결정의 실효 및 지형도면 작성 고시", "해제기한 연장 고시"]
    js = "const R=require('./collect/gosi_rules.js');console.log(JSON.stringify(%s.map(t=>R.changeTypeLast2(t,'').value)))" % json.dumps(T2, ensure_ascii=False)
    got = json.loads(subprocess.check_output(["node", "-e", js], cwd=ROOT))
    assert got == ["승인", "해제·연장", "해제·연장", "확인 필요", "확인 필요", "변경", "해제·연장", "해제·연장", "해제·연장"]


def test_dedup_counts():
    d = json.load(open(os.path.join(ROOT, "data", "gosi_region_dedup.json"), encoding="utf-8"))
    reg = json.load(open(os.path.join(ROOT, "data", "gosi_region.json"), encoding="utf-8"))["items"]
    assert d["before"] == len(reg) and d["after"] == len(d["keep"]) == len({"".join(v["no"].split()) for v in reg.values()})
    assert d["before"] - d["after"] == len(d["dropped"])


def test_rescore_fix4():
    """정답 4건을 고친 뒤 다시 센 표: 고치기 전 값은 원래 표와 같고, 바뀐 정답은 사람이 정한 4건뿐"""
    import csv
    sys.path.insert(0, os.path.join(ROOT, "collect"))
    import rescore_gosi_cls as R
    ev = json.load(open(os.path.join(ROOT, "data", "gosi_cls_eval.json"), encoding="utf-8"))
    human = {r["seq"]: r["value"] for r in csv.DictReader(open(os.path.join(ROOT, "data", "gosi_human.csv"), encoding="utf-8-sig")) if r["field"] == "change_type"}
    out = R.rescore(ev, human)
    assert {(c["seq"], c["before"], c["after"]) for c in out["changed"]} == {
        ("639541", "작성", "인가"), ("639536", "작성", "변경"), ("624617", "작성", "변경"), ("631347", "정정", "변경")}
    for r, c in zip(out["rows"], ev["compare"]):
        assert r["accuracy_before"] == c["accuracy"]
    saved = json.load(open(os.path.join(ROOT, "data", "gosi_cls_eval_fix4.json"), encoding="utf-8"))
    assert [r["accuracy_after"] for r in saved["rows"]] == [r["accuracy_after"] for r in out["rows"]]
