"""미상 건물 노후 추정 모델 (학습 모델, 법정 계산에는 쓰지 않음)

라벨: 조례 제3조 제2항 연한으로 판정한 노후 여부 (web/prescreen.js 를 node 로 불러 같은 식으로 셈). 남구 표제부 주건축물 중 미상이 아닌 건물.
입력: 미상 건물에도 있는 값만 쓴다. 구조·사용승인일은 쓰지 않는다.
  nb_old  이웃 건물(가까운 8동, 같은 묶음의 학습 건물만) 노후 비율
  area    연면적(log), flr 지상층, ugrnd 지하층, hhld 세대수, purps 주용도(범주), parcel 필지 면적(log)
평가: 250m 격자 단위로 묶은 5겹 교차검증 (같은 격자 건물은 학습과 평가에 같이 들어가지 않음).
      이웃 특성도 그 겹의 학습 건물로만 계산한다. 기준선: 이웃 8동 다수결(노후 비율 0.5 이상이면 노후).
두 모델: 기존(이웃 통계 포함)과 이웃 통계 제외. 같은 격자 5겹 AUC 가 높은 쪽을 화면(old_pred.json)에 쓴다.
출력: models/old_model.joblib (기존), models/old_model_no_neighbor.joblib, data/old_model_eval.json, web/data/namgu/old_pred.json (미상 건물 대장 관리번호 → 추정 확률)
사용: python collect/train_old_model.py
"""
import json
import math
import os
import subprocess
import sys

import joblib
import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import accuracy_score, roc_auc_score
from sklearn.neighbors import KDTree

for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8")
    except Exception:
        pass
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, "web", "data", "namgu")
K, GRID, FOLDS, SEED = 8, 250.0, 5, 2026

pre = json.load(open(os.path.join(WEB, "prescreen.json"), encoding="utf-8"))
bnd = json.load(open(os.path.join(WEB, "boundary.json"), encoding="utf-8"))
status = json.loads(subprocess.check_output(["node", "-e", (
    "const P=require('./web/prescreen.js');const p=require('./web/data/namgu/prescreen.json');"
    "console.log(JSON.stringify(p.bldgs.map(b=>P.oldOf(b,p.base_date).status)))")], cwd=ROOT))
area = {r[0]: r[1] for r in pre["parcels"]}
xy = {r[0]: (r[3], r[4]) for r in bnd["parcels"]}
lat0 = 35.84
mx, my = 111320.0 * math.cos(math.radians(lat0)), 110540.0

rows = []
for b, st in zip(pre["bldgs"], status):
    if b[2] != 1 or b[0] not in xy:
        continue
    lon, lat = xy[b[0]]
    f = lambda v: float(v) if v not in ("", None) else np.nan
    rows.append({"pk": b[13], "pnu": b[0], "x": lon * mx, "y": lat * my, "st": st,
                 "area": math.log1p(f(b[8])) if b[8] not in ("", None) else np.nan, "flr": f(b[10]), "ugrnd": f(b[11]), "hhld": f(b[12]),
                 "purps": b[3] or "", "parcel": math.log1p(area.get(b[0], np.nan)) if b[0] in area else np.nan})
lab = [r for r in rows if r["st"] != "미상"]
unk = [r for r in rows if r["st"] == "미상"]
purps_codes = sorted({r["purps"] for r in rows})
pc = {c: i for i, c in enumerate(purps_codes)}
y_all = np.array([1 if r["st"] == "노후" else 0 for r in lab])
print("주건축물(위치 있음)", len(rows), "· 라벨", len(lab), "(노후", int(y_all.sum()), ") · 미상", len(unk))


def nb_feat(train_xy, train_y, q_xy, exclude_self):
    """가까운 K동(학습 건물) 노후 비율. exclude_self 면 자기 자신(거리 0의 첫째)을 뺀다"""
    tree = KDTree(train_xy)
    k = K + 1 if exclude_self else K
    _, idx = tree.query(q_xy, k=min(k, len(train_xy)))
    if exclude_self:
        idx = idx[:, 1:]
    return train_y[idx].mean(axis=1)


def X_of(rs, nb):
    """nb 가 None 이면 이웃 통계를 뺀 입력 (주용도 범주 열 위치가 하나 앞으로)"""
    if nb is None:
        return np.column_stack([[r["area"] for r in rs], [r["flr"] for r in rs], [r["ugrnd"] for r in rs],
                                [r["hhld"] for r in rs], [pc[r["purps"]] for r in rs], [r["parcel"] for r in rs]])
    return np.column_stack([nb, [r["area"] for r in rs], [r["flr"] for r in rs], [r["ugrnd"] for r in rs],
                            [r["hhld"] for r in rs], [pc[r["purps"]] for r in rs], [r["parcel"] for r in rs]])


def model(nb=True):
    return HistGradientBoostingClassifier(max_iter=300, learning_rate=0.05, categorical_features=[5 if nb else 4], random_state=SEED)


# 250m 격자 → 겹 (격자 번호를 섞어 5묶음)
xy_l = np.array([[r["x"], r["y"]] for r in lab])
cell = [(int(r["x"] // GRID), int(r["y"] // GRID)) for r in lab]
cells = sorted(set(cell))
rng = np.random.default_rng(SEED)
order = rng.permutation(len(cells))
fold_of_cell = {cells[i]: k % FOLDS for k, i in enumerate(order)}
fold = np.array([fold_of_cell[c] for c in cell])

# 두 모델을 같은 겹으로 평가: 기존(이웃 통계 포함)과 이웃 통계 제외
p_m, p_n, p_b = np.zeros(len(lab)), np.zeros(len(lab)), np.zeros(len(lab))
for k in range(FOLDS):
    tr, te = np.where(fold != k)[0], np.where(fold == k)[0]
    L_tr, L_te = [lab[i] for i in tr], [lab[i] for i in te]
    nb_tr = nb_feat(xy_l[tr], y_all[tr], xy_l[tr], True)
    nb_te = nb_feat(xy_l[tr], y_all[tr], xy_l[te], False)
    p_m[te] = model(True).fit(X_of(L_tr, nb_tr), y_all[tr]).predict_proba(X_of(L_te, nb_te))[:, 1]
    p_n[te] = model(False).fit(X_of(L_tr, None), y_all[tr]).predict_proba(X_of(L_te, None))[:, 1]
    p_b[te] = nb_te


def metrics(p):
    hi = p >= 0.9
    return {"auc": round(float(roc_auc_score(y_all, p)), 4), "accuracy": round(float(accuracy_score(y_all, (p >= 0.5).astype(int))), 4),
            "p90_n": int(hi.sum()), "p90_old_rate": round(float(y_all[hi].mean()), 4) if hi.any() else None}


FEAT_NB = ["이웃 8동 노후 비율", "연면적(log)", "지상층", "지하층", "세대수", "주용도(범주)", "필지 면적(log)"]
FEAT_NO = FEAT_NB[1:]
m_nb, m_no = metrics(p_m), metrics(p_n)
use_nb = m_nb["auc"] > m_no["auc"]  # 격자 5겹 AUC 가 높은 쪽을 화면에 쓴다 (같으면 단순한 쪽)
ev = {"labels": len(lab), "old": int(y_all.sum()), "old_rate": round(float(y_all.mean()), 4), "unknown": len(unk), "grid_m": GRID, "folds": FOLDS,
      "cells": len(cells), "k": K, "model": m_nb, "model_no_neighbor": m_no, "baseline_knn8": metrics(p_b),
      "chosen": "model" if use_nb else "model_no_neighbor", "features": FEAT_NB if use_nb else FEAT_NO,
      "features_by_model": {"model": FEAT_NB, "model_no_neighbor": FEAT_NO},
      "note": "학습 모델 추정, 법정 산정 아님. 구조·사용승인일은 입력에 쓰지 않음"}
print("교차검증 (250m 격자 5겹)")
print("  기존 모델 (이웃 통계 포함)", m_nb)
print("  이웃 통계 제외 모델       ", m_no)
print("  기준선 (이웃 8동 다수결)  ", ev["baseline_knn8"])
print("  화면에 쓰는 모델:", "기존 모델" if use_nb else "이웃 통계 제외 모델")

# 전체로 다시 학습해 미상 건물 추정 (두 모델 모두 저장, 화면에는 고른 쪽)
nb_l = nb_feat(xy_l, y_all, xy_l, True)
final_nb = model(True).fit(X_of(lab, nb_l), y_all)
final_no = model(False).fit(X_of(lab, None), y_all)
pred, pred_other = {}, {}
if unk:
    xy_u = np.array([[r["x"], r["y"]] for r in unk])
    pu_nb = final_nb.predict_proba(X_of(unk, nb_feat(xy_l, y_all, xy_u, False)))[:, 1]
    pu_no = final_no.predict_proba(X_of(unk, None))[:, 1]
    a, b = (pu_nb, pu_no) if use_nb else (pu_no, pu_nb)
    pred = {r["pk"]: round(float(p), 3) for r, p in zip(unk, a)}
    pred_other = {r["pk"]: round(float(p), 3) for r, p in zip(unk, b)}
ev["unknown_pred"] = {"n": len(pred), "p90": sum(1 for v in pred.values() if v >= 0.9), "p50": sum(1 for v in pred.values() if v >= 0.5)}
ev["unknown_pred_other"] = {"n": len(pred_other), "p90": sum(1 for v in pred_other.values() if v >= 0.9), "p50": sum(1 for v in pred_other.values() if v >= 0.5),
                            "same_side_of_0.5": sum(1 for k in pred if (pred[k] >= 0.5) == (pred_other[k] >= 0.5))}
os.makedirs(os.path.join(ROOT, "models"), exist_ok=True)
joblib.dump({"model": final_nb, "purps_codes": purps_codes, "k": K, "features": FEAT_NB}, os.path.join(ROOT, "models", "old_model.joblib"))
joblib.dump({"model": final_no, "purps_codes": purps_codes, "features": FEAT_NO}, os.path.join(ROOT, "models", "old_model_no_neighbor.joblib"))
json.dump(ev, open(os.path.join(ROOT, "data", "old_model_eval.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
chosen = m_nb if use_nb else m_no
json.dump({"base_date": pre["base_date"], "note": ev["note"], "model": "기존 모델 (이웃 통계 포함)" if use_nb else "이웃 통계 제외 모델", "features": ev["features"],
           "cv": {"auc": chosen["auc"], "other_auc": (m_no if use_nb else m_nb)["auc"], "baseline_auc": ev["baseline_knn8"]["auc"], "grid_m": GRID, "folds": FOLDS},
           "pred": pred}, open(os.path.join(WEB, "old_pred.json"), "w", encoding="utf-8"), ensure_ascii=False)
print("미상 건물 추정", ev["unknown_pred"], "· 다른 모델과 0.5 기준 같은 쪽", ev["unknown_pred_other"]["same_side_of_0.5"], "동")
print("저장 models/old_model.joblib, models/old_model_no_neighbor.joblib, data/old_model_eval.json, web/data/namgu/old_pred.json")
