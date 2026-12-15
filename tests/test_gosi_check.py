"""고시 판독 대조 함수 단위 테스트: python -m pytest tests/test_gosi_check.py

- collect/gosi_ocr.py : OCR 글과 근거 문구 대조 (공백 정규화, 날짜 표기, 표 미지원 판단)
- collect/gosi_eval.py: 정답표 비교 (정규형, 정밀도·재현율, 대조 통과 오답 유형)
- collect/gosi_rules.js verify: AI·규칙 값 원문 대조 (node 로 호출)
"""
import json
import os
import shutil
import subprocess
import sys

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "collect"))
import gosi_eval as E  # noqa: E402
import gosi_ocr as O  # noqa: E402


# ---------------------------------------------------------------- gosi_ocr
def test_contains_ignores_whitespace():
    ocr = "대구광역시 고시 제2026 - 169호\n서봉덕 재개발\n구역"
    assert O.contains(ocr, "대구광역시 고시 제2026-169호")
    assert O.contains(ocr, "서봉덕 재개발구역")
    assert not O.contains(ocr, "")
    assert not O.contains(ocr, "대명4동")


@pytest.mark.parametrize("text", ["2026년 9월 21일", "2026. 09. 21.", "2026-09-21", "2026년 09월 21일(월)", "2026.9.21"])
def test_date_in_accepts_formats(text):
    assert O.date_in(text, "2026-09-21")


def test_date_in_rejects_other_dates():
    assert not O.date_in("2026년 9월 2일", "2026-09-21")
    assert not O.date_in("2026년 9월 211", "2026-09-21")
    assert not O.date_in("2026년 9월 21일", "")
    assert not O.date_in("2025년 9월 21일", "2026-09-21")


def test_match_value_levels():
    text = "대구광역시 남구 이천로10길 50(봉덕동 540-1번지) 일원의 「서봉덕 재개발구역」"
    assert O.match_value("zone_name", "서봉덕 재개발구역", "「서봉덕 재개발구역」", text) == "일치"
    assert O.match_value("rep_jibun", "봉덕동 540-1번지", "(봉덕동 540-1번지) 일원의 다른 문구", text) == "값만 일치"
    assert O.match_value("rep_jibun", "봉덕동 541번지", "봉덕동 541번지", text) == "불일치"
    assert O.match_value("zone_name", "", "", text) == "값 없음"
    assert O.match_value("gosi_date", "2026-09-21", "", "2026년 9월 21일") == "일치"


def test_table_exclusion():
    boxes = [(90, 100, 450, 300)]
    assert O.in_boxes(100, 150, 120, 160, boxes)
    assert not O.in_boxes(100, 350, 120, 360, boxes)
    assert O.only_in_tables("본문 글", "구역 면적 28,425.9", "28,425.9")
    assert not O.only_in_tables("면적 28,425.9 ㎡", "28,425.9", "28,425.9")
    assert not O.only_in_tables("본문", "표", "")


def test_summarize_counts_table_excluded_separately():
    rows = [{"result": r} for r in ["일치", "일치", "불일치", O.TABLE, "값 없음", "값만 일치"]]
    s = O.summarize(rows)
    assert s == {"values": 6, "checked": 4, "match": 2, "value_only": 1, "mismatch": 1, "table_excluded": 1, "no_value": 1}


# ---------------------------------------------------------------- gosi_eval
def test_canon_and_same():
    assert E.same("봉덕동 540-1번지", "봉덕동540-1")
    assert E.same("「서봉덕 재개발구역」", "서봉덕 재개발구역")
    assert E.same("2026-09-21", "2026년 9월 21일")
    assert E.same("2026-09-21", "2026.09.21.")
    assert not E.same("봉덕동 540-1번지", "봉덕동 540-2번지")
    assert not E.same("", "")


def test_error_type():
    assert E.error_type("대명로 42(대명6동 1111번지)", "대명6동 1111번지").startswith("범위 차이")
    assert E.error_type("대명동 1111번지", "대명동 1112번지") == "숫자·지번이 다름"
    assert E.error_type("영선2 소공원", "없음").startswith("정답은 값 없음")
    assert E.error_type("변경", "인가") == "다른 값"


def _row(seq, **kv):
    r = {"seq": seq}
    for _, lab in E.FIELDS:
        r[lab + "_참고"], r[lab + "_대조"], r[lab + "_정답"], r[lab + "_출처"] = "", "X", "", ""
    for lab, (pred, chk, gold) in kv.items():
        r[lab + "_참고"], r[lab + "_대조"], r[lab + "_정답"] = pred, chk, gold
    return r


def test_evaluate_precision_recall():
    rows = [
        _row("1", 구역명=("서봉덕 재개발구역", "O", "서봉덕 재개발구역")),   # 맞음
        _row("2", 구역명=("영선2 소공원", "O", "없음")),                 # 예측했지만 정답 없음 → 정밀도만 깎임
        _row("3", 구역명=("", "X", "대명4동 재개발구역")),               # 못 뽑음 → 재현율만 깎임
        _row("4", 구역명=("대명로 42", "O", "")),                        # 정답 빈칸 → 평가 제외
        _row("5", 구역명=("대명동 1111번지", "O", "대명동 1112번지")),     # 대조 통과 오답
    ]
    res, wrong, passed_wrong = E.evaluate(rows)
    t = res["구역명"]
    assert (t["filled"], t["pred"], t["correct"], t["gold_has"]) == (4, 3, 1, 3)
    assert t["precision"] == round(1 / 3, 3) and t["recall"] == round(1 / 3, 3)
    assert len(wrong) == 3
    assert [w["seq"] for w in passed_wrong] == ["2", "5"]
    assert passed_wrong[1]["type"] == "숫자·지번이 다름"
    assert res["고시일"]["precision"] is None


# ---------------------------------------------------------------- gosi_rules.verify (node)
@pytest.mark.skipif(shutil.which("node") is None, reason="node 없음")
def test_rules_verify_via_node():
    cases = [
        ["zone_name", {"value": "서봉덕 재개발구역", "evidence": "「서봉덕 재개발구역」에 대하여"}, "남구 「서봉덕 재개발구역」에 대하여 고시"],
        ["zone_name", {"value": "서봉덕 재개발구역", "evidence": "없는 문구"}, "남구 「서봉덕 재개발구역」에 대하여 고시"],
        ["rep_jibun", {"value": "봉덕동 541번지", "evidence": "봉덕동 540-1번지"}, "(봉덕동 540-1번지) 일원"],
        ["change_type", {"value": "연장", "evidence": "연장 고시"}, "연장 고시"],
        ["change_type", {"value": "변경", "evidence": "변경지정"}, "정비구역 변경지정"],
    ]
    js = "const {verify}=require(process.argv[1]);const c=JSON.parse(process.argv[2]);console.log(JSON.stringify(c.map(x=>verify(x[0],x[1],x[2]))));"
    out = subprocess.run(["node", "-e", js, os.path.join(ROOT, "collect", "gosi_rules.js"), json.dumps(cases, ensure_ascii=False)],
                         capture_output=True, text=True, encoding="utf-8", check=True).stdout
    r = json.loads(out)
    assert [x["ok"] for x in r] == [True, False, False, False, True]
    assert r[1]["why"] == "근거 문구가 원문에 없음"
    assert r[2]["why"].startswith("값의 숫자·지번이 근거에 없음")
    assert r[3]["why"] == "변경 종류 목록 밖 값"


# ---------------------------------------------------------------- 변경 종류 규칙 (독립 재판독 4건)
def _node(js, *args):
    return json.loads(subprocess.run(["node", "-e", js, os.path.join(ROOT, "collect", "gosi_rules.js")] + list(args),
                                     capture_output=True, text=True, encoding="utf-8", check=True).stdout)


@pytest.mark.skipif(shutil.which("node") is None, reason="node 없음")
def test_change_type_rules():
    cases = [
        # 639545: 정정 고시. 본문의 「변경지정 고시된」은 앞선 고시
        ["대명3동 뉴타운 재개발사업 정비기본계획 변경 정비구역 변경지정 정정 고시",
         "대구광역시 고시 제2026-25호(2026.02.20.)로 정비구역 변경지정 고시된 「대명3동 뉴타운 재개발구역」에 대하여 누락된 사항이 있어 다음과 같이 정정 고시합니다."],
        # 본문 끝이 「정정 고시」 (제목에 정정 없음)
        ["허용기준 변경 고시", "허용기준에 정정 사항이 있어 다음과 같이 정정 고시합니다."],
        # 639573: 변경 승인
        ["주택건설사업계획 변경 승인 고시", "「주택법」제15조 규정에 따라 승인하고 이를 고시합니다."],
        # 639516: 인가 없는 실시계획 고시 → 작성
        ["도시계획시설(공원)사업 실시계획 고시", "아래와 같이 실시계획을 작성 및 고시하며 관계도서를 비치합니다."],
        # 인가가 있으면 인가
        ["도시계획시설(학교)사업 실시계획 변경인가 고시", "실시계획을 변경인가하고"],
        # 앞선 고시 구절만 있는 본문에서는 작성·정정을 찾지 않는다
        ["도시계획시설 실시계획 고시", "제2020-1호로 실시계획을 작성 고시된 시설에 대하여, 다음과 같이 알립니다."],
    ]
    js = "const R=require(process.argv[1]);const c=JSON.parse(process.argv[2]);console.log(JSON.stringify(c.map(x=>R.changeTypeEv(x[0],x[1]))));"
    r = _node(js, json.dumps(cases, ensure_ascii=False))
    assert [x["value"] for x in r] == ["정정", "정정", "승인", "작성", "인가", "확인 필요"]
    assert r[1]["evidence"].startswith("정정") and "고시" in r[1]["evidence"]
    assert r[3]["evidence"].startswith("실시계획을 작성")


@pytest.mark.skipif(shutil.which("node") is None, reason="node 없음")
def test_types_and_prior_phrase():
    js = ("const R=require(process.argv[1]);const src='제2026-25호로 정비구역 변경지정 고시된 구역을 정정 고시합니다.';"
          "console.log(JSON.stringify({types:R.TYPES,"
          "prior:R.verify('change_type',{value:'변경',evidence:'정비구역 변경지정 고시된'},src),"
          "ok:R.verify('change_type',{value:'정정',evidence:'정정 고시합니다'},src),"
          "strip:R.stripPrior('가. 변경지정 고시된 구역, 나. 정정 고시합니다.')}));")
    r = _node(js)
    assert {"정정", "승인", "작성"} <= set(r["types"])
    assert r["prior"] == {"ok": False, "why": "근거가 앞선 고시를 가리키는 구절"}
    assert r["ok"] == {"ok": True}
    assert "고시된" not in r["strip"] and "정정 고시합니다" in r["strip"]


# ---------------------------------------------------------------- 독립 재판독 비교
def test_second_read_judging():
    import gosi_second_compare as S
    assert S.same_type("작성", "실시계획 작성")
    assert S.same_type("승인", "변경승인")
    assert S.same_type("해제·연장", "해제기한 연장")
    assert not S.same_type("정정", "실시계획 변경 인가")
    assert not S.same_type("", "정정")
    row = {"변경종류_화면값": "인가", "변경종류_재판독": "승인", "변경종류_판정": "다름"}
    assert S.judge_type(row, "인가") == ("다름", "사람 판정 그대로")
    assert S.judge_type(row, "승인") == ("일치", "새 값 재판정")
