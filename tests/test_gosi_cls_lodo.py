"""구·군 단위 빼고 평가(collect/lodo_gosi_cls.py): 2판 열만 쓰는지, 사람이 본 정답이 학습에 안 섞이는지, 저장 결과와 맞는지"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "collect"))
import lodo_gosi_cls as L  # noqa: E402

LAB = json.load(open(os.path.join(ROOT, "data", "gosi_cls_labels.json"), encoding="utf-8"))["items"]
RES = json.load(open(os.path.join(ROOT, "data", "gosi_cls_lodo.json"), encoding="utf-8"))


def test_only_v2_columns():
    """1판 열(rule, ai)을 모두 엉터리 값으로 바꿔도 구 단위 평가 자료와 라벨이 그대로다"""
    rows, human, held, n = L.load(LAB)
    bad = {s: dict(v, rule="엉터리", ai="엉터리", rule_old="엉터리") for s, v in LAB.items()}
    rows2, human2, held2, n2 = L.load(bad)
    assert [(r["seq"], r["label"], r["rule"]) for r in rows] == [(r["seq"], r["label"], r["rule"]) for r in rows2]
    assert [(h["seq"], h["gold"], h["rule"]) for h in human] == [(h["seq"], h["gold"], h["rule"]) for h in human2]
    assert set(L.labels_v2(LAB)[next(iter(LAB))]) == {"rule2", "ai2"}
    assert RES["label_keys"] == ["rule2", "ai2"]


def test_human_sets_held_out():
    rows, human, held, n = L.load(LAB)
    hs = {h["seq"] for h in human}
    assert not hs & {r["seq"] for r in rows}
    assert n == 1845 == len(rows) + sum(held.values())
    # 1,845건 안에 있는 것만: 판정 58건 중 41건, 남구 39건 중 38건 (남구 고시 제2026-12호 두 건이 한 건으로)
    assert sum(1 for h in human if h["set"] == "판정 41건") == 41 and sum(1 for h in human if h["set"] == "남구 38건") == 38
    keep = set(json.load(open(os.path.join(ROOT, "data", "gosi_region_dedup.json"), encoding="utf-8"))["keep"])
    nam = [h for h in human if h["set"] == "남구 38건"]
    assert len({h["keep_seq"] for h in nam}) == 38 and all(h["keep_seq"] in keep for h in nam)
    assert {h["seq"] for h in human if h["set"] == "판정 41건"} <= keep
    assert "631347" not in hs and "639557" in hs
    assert not {h["keep_seq"] for h in nam} & {r["seq"] for r in rows}
    assert all(r["label"] is None or r["label"] == LAB[r["seq"]]["rule2"] == LAB[r["seq"]]["ai2"] for r in rows)


def test_saved_folds_cover_all_labeled():
    assert sum(f["n"] for f in RES["folds"]) == RES["n_labeled"] == RES["pooled"]["TF-IDF + 로지스틱 회귀"]["n"]
    assert len({f["gu"] for f in RES["folds"]}) == len(RES["folds"])
    for f in RES["folds"]:
        assert f["n_train"] + f["n"] == RES["n_labeled"]
        for m in f["models"].values():
            acc = sum(p == g for p, g in zip(m["pred"], f["gold"])) / f["n"]
            assert round(acc, 4) == m["accuracy"]
