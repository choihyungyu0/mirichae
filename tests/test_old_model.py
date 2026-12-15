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
