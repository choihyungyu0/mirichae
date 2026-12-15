"""미상 건물 노후 추정 모델 (collect/train_old_model.py) 결과 점검. 법정 계산에는 쓰지 않는다"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EV = json.load(open(os.path.join(ROOT, "data", "old_model_eval.json"), encoding="utf-8"))
PRED = json.load(open(os.path.join(ROOT, "web", "data", "namgu", "old_pred.json"), encoding="utf-8"))
PRE = json.load(open(os.path.join(ROOT, "web", "data", "namgu", "prescreen.json"), encoding="utf-8"))


def test_eval_shape():
    assert EV["folds"] == 5 and EV["grid_m"] == 250 and EV["k"] == 8
    for k in ("model", "baseline_knn8"):
        m = EV[k]
        assert 0.5 <= m["auc"] <= 1 and 0 <= m["accuracy"] <= 1
    assert "법정 산정 아님" in EV["note"]
    assert not any("구조" in f or "사용승인" in f for f in EV["features"])


def test_pred_only_unknown_buildings():
    pks = {b[13] for b in PRE["bldgs"] if b[2] == 1}
    assert PRED["pred"] and set(PRED["pred"]) <= pks
    assert all(0 <= v <= 1 for v in PRED["pred"].values())
    assert len(PRED["pred"]) == EV["unknown_pred"]["n"]
    assert os.path.exists(os.path.join(ROOT, "models", "old_model.joblib"))


def test_screen_label():
    src = open(os.path.join(ROOT, "web", "gosi.js"), encoding="utf-8").read()
    assert "추정, 법정 산정 아님" in src and "현장 확인 순서" in src


def test_chosen_model_is_better():
    a, b = EV["model"]["auc"], EV["model_no_neighbor"]["auc"]
    assert EV["chosen"] == ("model" if a > b else "model_no_neighbor")
    assert PRED["cv"]["auc"] == max(a, b) and PRED["cv"]["other_auc"] == min(a, b)
    assert PRED["features"] == EV["features"]
    assert os.path.exists(os.path.join(ROOT, "models", "old_model_no_neighbor.joblib"))
    if EV["chosen"] == "model_no_neighbor":
        assert not any("이웃" in f for f in PRED["features"])


def test_independent_check_in_docs():
    res = json.load(open(os.path.join(ROOT, "analysis", "independent_check", "res.json"), encoding="utf-8"))
    doc = open(os.path.join(ROOT, "docs", "ai_check.md"), encoding="utf-8").read()
    assert "| 그래디언트 부스팅 | %.3f |" % res["부스팅 (격자)"]["auc"] in doc
    assert "| 격자 분할, 이웃 통계 제외 | %.3f |" % res["부스팅: 이웃 통계 제외"]["auc"] in doc
    assert "| 무작위 분할 | %.3f |" % res["부스팅 (무작위 분할)"]["auc"] in doc
