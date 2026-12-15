"""1. 지침 근거 검색: 색인, 시험 질문, 평가 결과, 숫자 근거 확인"""
import json
import os
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IX = json.load(open(os.path.join(ROOT, "data", "guide_index.json"), encoding="utf-8"))
Q = json.load(open(os.path.join(ROOT, "data", "guide_questions.json"), encoding="utf-8"))["questions"]
EV = json.load(open(os.path.join(ROOT, "data", "guide_eval.json"), encoding="utf-8"))


def test_index_sources():
    assert set(IX["docs"]) == {"2030 대구광역시 도시·주거환경정비기본계획(변경) 보고서", "사전타당성검토 가이드라인 별지서식",
                               "대구광역시 도시 및 주거환경정비 조례", "대구광역시 남구 건축물관리 조례"}
    locs = {p["loc"] for p in IX["paras"]}
    for pg in list(range(231, 240)) + list(range(453, 467)) + [484]:
        assert "%d쪽" % pg in locs
    assert any(l.startswith("제3조") for l in locs) and any(l.startswith("제5조") for l in locs) and any(l.startswith("제6조") for l in locs)


def test_questions():
    assert len(Q) == 30 and sum(1 for q in Q if not q["gold"]) == 6
    P = IX["paras"]
    for q in Q:
        assert all(0 <= g < len(P) for g in q["gold"])


def test_eval_consistent():
    r = EV["retrieval"]
    assert len(r) == 4 and any("기준선" in k for k in r)
    for v in r.values():
        assert v["n"] == 24 and 0 <= v["top1"] <= v["top3"] <= 24
    for name, a in EV["answers"].items():
        assert a["refused"] == a["refused_answerable"] + a["refused_unanswerable"]
        assert a["correct"] <= a["answerable"]


def test_number_check():
    js = ("const G=require('./web/guide.js');console.log(JSON.stringify(["
          "G.checkNumbers('면적은 1만제곱미터 이상', ['1만제곱미터 이상을 말한다']).ok,"
          "G.checkNumbers('3년 이내, 최대 5년 연장', ['3년 이내에 … 최대 2년 연장']).bad,"
          "G.checkNumbers('2024.7.10. 개정', ['<개정 2024.7.10.>']).ok]))")
    assert json.loads(subprocess.check_output(["node", "-e", js], cwd=ROOT)) == [True, ["5"], True]
