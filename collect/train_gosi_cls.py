"""자체 고시 분류기: 변경 종류 9개 (지정, 변경, 정정, 해제·연장, 인가, 승인, 작성, 준공, 확인 필요)

변경 종류 기준: 제목에 행위어가 여러 개면 맨 뒤 행위어를 따른다 (collect/gosi_rules.js changeTypeLast 설명).
학습 자료: data/gosi_region.json (토지이음 고시 목록·본문) 중 「맨 뒤 행위어」 규칙과 gpt-4o-mini 가 같은 값을 고른 건 (data/gosi_cls_labels.json).
         남구 39건(data/gosi.json)은 고시번호·제목이 같은 것까지 학습에서 뺀다.
평가: 남구 39건. 정답은 팀 재판독(data/gosi_second_read.csv 「변경종류_재판독」)을 9개 분류로 옮긴 값.
      재판독이 「애매」이고 팀이 확정한 값(data/gosi_human.csv)이 있으면 그 값. 옮긴 규칙은 gold_of().
모델: ① TF-IDF(글자 2~3개 묶음, 3,000개, 서버 분야 분류와 같은 입력) + 로지스틱 회귀
      ② 같은 입력 + 작은 신경망 (은닉 64, relu, 드롭아웃 0.2, 출력 softmax, Adam 0.005, 분류 가중, 검증 정확도가 15번 안 오르면 멈춤). server/lib/nn.js 형식으로 내보낸다
      ③ klue/roberta-small 파인튜닝 (CPU). 한 번 학습이 40분을 넘을 것 같으면 표본·길이를 줄이고 그 사실을 남긴다
비교: 다수 분류(기준선) / 규칙만 / ①②③ / gpt-4o-mini. 남구 39건 정확도, 분류별 재현율, 처리 시간, 호출 비용
2판 (--v2, 2026-12-16): 정답 후보를 규칙 2판(changeTypeLast2)과 AI 2판(같은 기준 지시문)의 일치분으로 바꾸고,
      같은 고시번호를 하나로 줄인 고시(data/gosi_region_dedup.json keep)만 쓴다. 1판 결과표는 data/gosi_cls_eval_v1.json 에 남긴다
결과: data/gosi_cls_eval.json, models/gosi_cls_*.joblib|pt, web/data/namgu/gosi_cls.json (화면 「자체 모델 판독」 열)
사용: python collect/train_gosi_cls.py [--no-bert]
"""
import base64
import csv
import json
import os
import random
import sys
import re
import time
from collections import Counter

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "collect", "_shim"))  # regex DLL 이 막힌 PC 용 (collect/_shim/regex 설명 참조)
sys.stdout.reconfigure(encoding="utf-8")
from sklearn.feature_extraction.text import TfidfVectorizer  # noqa: E402
from sklearn.linear_model import LogisticRegression  # noqa: E402
from sklearn.model_selection import train_test_split  # noqa: E402
import joblib  # noqa: E402

TYPES = ["지정", "변경", "정정", "해제·연장", "인가", "승인", "작성", "준공", "확인 필요"]
SEED = 42
TEXT_MAX = 1000          # TF-IDF 모델에 넣는 글: 제목 + 본문 앞 1,000자
BERT_MODEL = "klue/roberta-small"
BERT_LEN = 128           # 토큰 수 (제목 + 본문 앞부분)
BERT_EPOCHS = 2
BERT_BUDGET_MIN = 40
# gpt-4o-mini 공개 단가 (달러, 100만 토큰당). 바뀌면 여기만 고친다. 토큰 수는 결과에 따로 남긴다
PRICE_IN, PRICE_OUT = 0.15, 0.60
D = lambda *p: os.path.join(ROOT, *p)


def gold_of(text):
    """팀 재판독 글 → 9개 분류. 이번 고시가 하는 일을 가리키는 낱말을 이 순서로 본다"""
    t = text or ""
    for keys, v in ((("정정",), "정정"), (("준공",), "준공"), (("해제", "연장"), "해제·연장"), (("인가",), "인가"), (("승인",), "승인"),
                    (("작성",), "작성"), (("변경", "결정"), "변경"), (("지정",), "지정"), (("완료",), "확인 필요")):
        if any(k in t for k in keys):
            return v
    return "확인 필요"


V2 = "--v2" in sys.argv
RK, AK = ("rule2", "ai2") if V2 else ("rule", "ai")


def load():
    reg = json.load(open(D("data", "gosi_region.json"), encoding="utf-8"))["items"]
    lab = json.load(open(D("data", "gosi_cls_labels.json"), encoding="utf-8"))
    nam = json.load(open(D("data", "gosi.json"), encoding="utf-8"))
    bodies = json.load(open(D("data", "gosi_bodies.json"), encoding="utf-8"))
    second = {r["seq"]: r for r in csv.DictReader(open(D("data", "gosi_second_read.csv"), encoding="utf-8-sig"))}
    human = {r["seq"]: r["value"] for r in csv.DictReader(open(D("data", "gosi_human.csv"), encoding="utf-8-sig")) if r["field"] == "change_type"}
    test = []
    for g in nam:
        s = second[g["seq"]]
        # 팀 확정값(gosi_human.csv)이 있으면 그 값 (2026-12-16 기준 명문화 뒤 4건 수정으로 「애매」가 아닌 고시에도 적용)
        gold = human[g["seq"]] if g["seq"] in human else gold_of(s["변경종류_재판독"])
        L = lab["items"].get(g["seq"], {})
        test.append({"seq": g["seq"], "no": g["no"], "title": g["title"], "body": (bodies.get(g["seq"]) or {}).get("body", ""), "gold": gold,
                     "gold_src": "팀 확정(gosi_human.csv)" if g["seq"] in human else "팀 재판독", "rule": L.get(RK), "rule_old": L.get("rule_old"), "ai": L.get(AK)})
    excl = {g["seq"] for g in nam} | {(g["no"], g["title"]) for g in nam}
    keep = None
    if V2:
        keep = set(json.load(open(D("data", "gosi_region_dedup.json"), encoding="utf-8"))["keep"])
        excl |= {re.sub(r"\s+", "", g["no"]) for g in nam}
    pool, agree = [], []
    for seq, it in reg.items():
        if seq in excl or (it["no"], it["title"]) in excl or (V2 and re.sub(r"\s+", "", it["no"]) in excl):
            continue
        if keep is not None and seq not in keep:
            continue
        L = lab["items"].get(seq, {})
        if not L.get(AK):
            continue
        row = {"seq": seq, "title": it["title"], "body": it.get("body") or "", "rule": L[RK], "rule_old": L.get("rule_old"), "ai": L[AK], "sido": it.get("sido"),
               "rule1": L.get("rule"), "ai1": L.get("ai")}
        pool.append(row)
        if L[RK] == L[AK]:
            agree.append(row)
    return reg, lab, test, pool, agree


def text_of(d, n=TEXT_MAX):
    return d["title"] + "\n" + (d["body"] or "")[:n]


def scores(pred, gold):
    acc = sum(p == g for p, g in zip(pred, gold)) / len(gold)
    rec = {}
    for c in TYPES:
        idx = [i for i, g in enumerate(gold) if g == c]
        if idx:
            rec[c] = {"n": len(idx), "hit": sum(pred[i] == c for i in idx)}
    return round(acc, 4), rec


def train_nn(Xtr, ytr, Xva, yva, n_cls):
    import torch
    torch.manual_seed(SEED)
    Xt = torch.tensor(Xtr.toarray(), dtype=torch.float32)
    yt = torch.tensor(ytr)
    Xv = torch.tensor(Xva.toarray(), dtype=torch.float32)
    net = torch.nn.Sequential(torch.nn.Linear(Xt.shape[1], 64), torch.nn.ReLU(), torch.nn.Dropout(0.2), torch.nn.Linear(64, n_cls))
    opt = torch.optim.Adam(net.parameters(), lr=5e-3)
    cnt = np.bincount(ytr, minlength=n_cls).astype("float32")
    w = torch.tensor(np.where(cnt > 0, len(ytr) / (n_cls * np.maximum(cnt, 1)), 0), dtype=torch.float32)   # 로지스틱 회귀의 balanced 와 같은 가중
    lossf = torch.nn.CrossEntropyLoss(weight=w)
    best, best_state, wait, ep_done = -1, None, 0, 0
    for ep in range(200):
        net.train()
        perm = torch.randperm(len(yt))
        for i in range(0, len(yt), 32):
            b = perm[i:i + 32]
            opt.zero_grad()
            lossf(net(Xt[b]), yt[b]).backward()
            opt.step()
        net.eval()
        with torch.no_grad():
            va = (net(Xv).argmax(1).numpy() == np.array(yva)).mean()
        ep_done = ep + 1
        if va > best:
            best, best_state, wait = va, {k: v.clone() for k, v in net.state_dict().items()}, 0
        else:
            wait += 1
            if wait >= 15:
                break
    net.load_state_dict(best_state)
    net.eval()
    return net, ep_done, float(best)


def export_nn(net, vec, labels, metrics, path):
    """server/lib/nn.js 형식 (W: base64 float32, 행=입력 열=출력)"""
    sd = net.state_dict()
    layers = []
    for (w, b), act in ((("0.weight", "0.bias"), "relu"), (("3.weight", "3.bias"), "softmax")):
        W = sd[w].numpy().T.astype("<f4")
        layers.append({"units": int(W.shape[1]), "activation": act, "W": base64.b64encode(W.tobytes()).decode(), "b": [round(float(x), 6) for x in sd[b].numpy()]})
    spec = {"type": "tfidf_char_wb", "ngram": [2, 3], "lowercase": True, "sublinear_tf": True, "norm": "l2",
            "vocab": {k: int(v) for k, v in vec.vocabulary_.items()}, "idf": [round(float(x), 6) for x in vec.idf_]}
    json.dump({"name": "gosi_change_type", "input": spec, "layers": layers, "labels": labels, "metrics": metrics}, open(path, "w", encoding="utf-8"), ensure_ascii=False)


def train_bert(tr, va, test, labels):
    import torch
    from transformers import AutoTokenizer, AutoModelForSequenceClassification
    torch.manual_seed(SEED)
    random.seed(SEED)
    tok = AutoTokenizer.from_pretrained(BERT_MODEL)
    model = AutoModelForSequenceClassification.from_pretrained(BERT_MODEL, num_labels=len(labels))
    L = {c: i for i, c in enumerate(labels)}
    enc = lambda ds: tok([text_of(d, 400) for d in ds], truncation=True, max_length=BERT_LEN, padding="max_length", return_tensors="pt")
    note = []
    # 시간 재기: 8단계를 돌려 한 번 학습(에포크 x 단계) 시간을 어림하고, 40분을 넘으면 표본을 줄인다
    data = list(tr)
    bs = 16
    opt = torch.optim.AdamW(model.parameters(), lr=5e-5)
    model.train()
    probe = enc(data[:bs * 4])
    py = torch.tensor([L[d["ai"]] for d in data[:bs * 4]])
    t0 = time.time()
    for i in range(0, bs * 4, bs):
        opt.zero_grad()
        model(input_ids=probe["input_ids"][i:i + bs], attention_mask=probe["attention_mask"][i:i + bs], labels=py[i:i + bs]).loss.backward()
        opt.step()
    per_step = (time.time() - t0) / 4
    est = per_step * BERT_EPOCHS * (len(data) / bs) / 60
    if est > BERT_BUDGET_MIN:
        keep = int(len(data) * BERT_BUDGET_MIN / est * 0.9)
        random.shuffle(data)
        data = data[:keep]
        note.append("한 번 학습 어림 %.1f분이 40분을 넘어 학습 표본을 %d건으로 줄임" % (est, keep))
    # 앞의 시험 단계로 바뀐 가중치는 버리고 처음부터
    model = AutoModelForSequenceClassification.from_pretrained(BERT_MODEL, num_labels=len(labels))
    opt = torch.optim.AdamW(model.parameters(), lr=5e-5)
    X = enc(data)
    y = torch.tensor([L[d["ai"]] for d in data])
    t0 = time.time()
    for ep in range(BERT_EPOCHS):
        model.train()
        perm = torch.randperm(len(y))
        for i in range(0, len(y), bs):
            b = perm[i:i + bs]
            opt.zero_grad()
            model(input_ids=X["input_ids"][b], attention_mask=X["attention_mask"][b], labels=y[b]).loss.backward()
            opt.step()
    train_s = time.time() - t0
    model.eval()

    def predict(ds):
        out = []
        with torch.no_grad():
            for i in range(0, len(ds), 32):
                e = enc(ds[i:i + 32])
                out += model(input_ids=e["input_ids"], attention_mask=e["attention_mask"]).logits.argmax(1).tolist()
        return [labels[k] for k in out]
    va_pred = predict(va)
    t1 = time.time()
    te_pred = predict(test)
    te_s = time.time() - t1
    os.makedirs(D("models"), exist_ok=True)
    torch.save({"state_dict": model.state_dict(), "labels": labels, "base": BERT_MODEL, "max_len": BERT_LEN}, D("models", "gosi_cls_roberta_small.pt"))
    return {"va_pred": va_pred, "te_pred": te_pred, "train_s": round(train_s), "test_s": round(te_s, 2), "n_train": len(data), "est_min": round(est, 1), "note": note}


def main():
    t_all = time.time()
    reg, lab, test, pool, agree = load()
    print("수집 고시", len(reg), "· AI 값 있는 학습 후보", len(pool), "· 규칙·AI 일치", len(agree), "· 남구 평가", len(test))
    labels = [c for c in TYPES if any(d["ai"] == c for d in agree)]
    cnt = Counter(d["ai"] for d in agree)
    # 학습 안의 검증용 20% (정답은 규칙·AI 일치값)
    major0 = cnt.most_common(1)[0][0]
    strat = [d["ai"] if cnt[d["ai"]] >= 2 else major0 for d in agree]   # 1건뿐인 분류는 층화에서 가장 많은 분류와 같이 본다
    tr, va = train_test_split(agree, test_size=0.2, random_state=SEED, stratify=strat)
    gold = [d["gold"] for d in test]
    rows = []

    major = cnt.most_common(1)[0][0]
    acc, rec = scores([major] * len(test), gold)
    rows.append({"name": "기준선: 가장 많은 분류(%s)" % major, "baseline": True, "accuracy": acc, "recall": rec, "pred": [major] * len(test), "seconds_39": 0, "cost_usd": 0})
    acc, rec = scores([d["rule"] for d in test], gold)
    # 규칙 처리 시간: node 안에서 39건 판정에 걸린 시간 (node 시작 시간 제외)
    import subprocess
    js = ("const R=require('./collect/gosi_rules.js');const T=JSON.parse(require('fs').readFileSync(0,'utf8'));"
          "const t=process.hrtime.bigint();T.forEach(d=>R.%s(d[0],d[1]));console.log(Number(process.hrtime.bigint()-t)/1e9)") % ("changeTypeLast2" if V2 else "changeTypeLast")
    rule_s = float(subprocess.run(["node", "-e", js], input=json.dumps([[d["title"], d["body"]] for d in test]), capture_output=True, text=True, encoding="utf-8", cwd=ROOT).stdout.strip())
    acc_o, rec_o = scores([d["rule_old"] for d in test], gold)
    rows.append({"name": "기존 규칙 (화면 값, changeTypeEv)", "baseline": True, "accuracy": acc_o, "recall": rec_o, "pred": [d["rule_old"] for d in test], "seconds_39": None, "cost_usd": 0})
    rows.append({"name": "규칙만 (맨 뒤 행위어 2판)" if V2 else "규칙만 (맨 뒤 행위어)", "baseline": True, "accuracy": acc, "recall": rec, "pred": [d["rule"] for d in test], "seconds_39": round(rule_s, 4), "cost_usd": 0,
                 "note": "규칙은 남구 39건을 보며 다듬었으므로 이 39건 정확도는 높게 나온다"})

    vec = TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 3), lowercase=True, sublinear_tf=True, max_features=3000)
    t0 = time.time()
    Xtr = vec.fit_transform([text_of(d) for d in tr])
    Xva = vec.transform([text_of(d) for d in va])
    ytr = [labels.index(d["ai"]) for d in tr]
    yva = [labels.index(d["ai"]) for d in va]
    lr = LogisticRegression(max_iter=3000, C=10, class_weight="balanced")
    lr.fit(Xtr, ytr)
    lr_train = time.time() - t0
    t1 = time.time()
    lr_pred = [labels[k] for k in lr.predict(vec.transform([text_of(d) for d in test]))]
    lr_s = time.time() - t1
    acc, rec = scores(lr_pred, gold)
    rows.append({"name": "TF-IDF + 로지스틱 회귀", "accuracy": acc, "recall": rec, "pred": lr_pred, "seconds_39": round(lr_s, 3), "train_seconds": round(lr_train, 1), "cost_usd": 0,
                 "val_accuracy": round(float((lr.predict(Xva) == np.array(yva)).mean()), 4)})
    joblib.dump({"vec": vec, "model": lr, "labels": labels}, D("models", "gosi_cls_tfidf_lr.joblib"))

    t0 = time.time()
    net, eps, va_acc = train_nn(Xtr, ytr, Xva, yva, len(labels))
    nn_train = time.time() - t0
    import torch
    t1 = time.time()
    with torch.no_grad():
        nn_pred = [labels[k] for k in net(torch.tensor(vec.transform([text_of(d) for d in test]).toarray(), dtype=torch.float32)).argmax(1).tolist()]
    nn_s = time.time() - t1
    acc, rec = scores(nn_pred, gold)
    rows.append({"name": "TF-IDF + 작은 신경망 (은닉 64)", "accuracy": acc, "recall": rec, "pred": nn_pred, "seconds_39": round(nn_s, 3), "train_seconds": round(nn_train, 1), "cost_usd": 0,
                 "val_accuracy": round(va_acc, 4), "epochs": eps})
    export_nn(net, vec, labels, {"남구39_정확도": acc, "검증_정확도": round(va_acc, 4)}, D("models", "gosi_cls_nn.json"))

    if "--no-bert" not in sys.argv:
        try:
            b = train_bert(tr, va, test, labels)
            acc, rec = scores(b["te_pred"], gold)
            rows.append({"name": "klue/roberta-small 파인튜닝", "accuracy": acc, "recall": rec, "pred": b["te_pred"], "seconds_39": b["test_s"], "train_seconds": b["train_s"], "cost_usd": 0,
                         "val_accuracy": round(sum(p == d["ai"] for p, d in zip(b["va_pred"], va)) / len(va), 4), "n_train": b["n_train"], "est_minutes": b["est_min"], "note": b["note"]})
        except Exception as e:  # 막히면 이유를 남기고 나머지는 그대로
            rows.append({"name": "klue/roberta-small 파인튜닝", "accuracy": None, "recall": {}, "pred": [], "error": "%s: %s" % (type(e).__name__, str(e)[:200])})

    ai_pred = [d["ai"] or "확인 필요" for d in test]
    acc, rec = scores(ai_pred, gold)
    u = lab.get("usage2" if V2 else "usage", {})
    per_call_in = u.get("prompt_tokens", 0) / max(1, u.get("calls", 1))
    per_call_out = u.get("completion_tokens", 0) / max(1, u.get("calls", 1))
    cost39 = len(test) * (per_call_in * PRICE_IN + per_call_out * PRICE_OUT) / 1e6
    sec_per_call = lab.get("seconds2" if V2 else "seconds", 0) / max(1, u.get("calls", 1))
    rows.append({"name": "gpt-4o-mini (2판 지시문)" if V2 else "gpt-4o-mini", "baseline": True, "accuracy": acc, "recall": rec, "pred": ai_pred, "seconds_39": round(sec_per_call * len(test), 1), "cost_usd": round(cost39, 4),
                 "tokens_per_call": [round(per_call_in), round(per_call_out)]})

    # 기준 적용 전후 규칙·AI 일치율, 학습에서 빠진 불일치 건의 분류별 개수 (남구 39건 뺀 학습 후보 기준)
    # 2판: 기준 적용 전 = 1판 규칙·1판 AI (같은 줄인 고시에서), 1판: 기존 규칙(changeTypeEv)·AI
    agree_old = sum(1 for d in pool if d["rule1"] == d["ai1"]) if V2 else sum(1 for d in pool if d["rule_old"] == d["ai"])
    dis = [d for d in pool if d["rule"] != d["ai"]]
    dis_by = {c: {"rule": sum(1 for d in dis if d["rule"] == c), "ai": sum(1 for d in dis if d["ai"] == c)} for c in TYPES}
    dis_pairs = Counter((d["rule"], d["ai"]) for d in dis).most_common(12)
    out = {"note": __doc__.strip().split("\n")[0],
           "agree_before": agree_old, "agree_before_rate": round(agree_old / max(1, len(pool)), 4),
           "disagree": len(dis), "disagree_by_class": dis_by, "disagree_pairs": [[a, b, n] for (a, b), n in dis_pairs], "types": TYPES, "collected": len(reg), "sido": dict(Counter(v.get("sido") for v in reg.values())),
           "pool": len(pool), "agree": len(agree), "agree_rate": round(len(agree) / max(1, len(pool)), 4), "train_n": len(tr), "val_n": len(va),
           "train_labels": dict(cnt), "labels": labels, "test_n": len(test), "test_gold": dict(Counter(gold)),
           "version": 2 if V2 else 1, "dedup": json.load(open(D("data", "gosi_region_dedup.json"), encoding="utf-8")) and {k: v for k, v in json.load(open(D("data", "gosi_region_dedup.json"), encoding="utf-8")).items() if k in ("before", "after", "groups", "groups_title_diff")} if V2 else None,
           "ai_model": lab.get("model2" if V2 else "model"), "ai_usage": u, "ai_seconds": lab.get("seconds2" if V2 else "seconds"), "price_per_1m": [PRICE_IN, PRICE_OUT],
           "compare": rows, "test": [{k: d[k] for k in ("seq", "no", "title", "gold", "gold_src", "rule", "ai")} for d in test],
           "seconds_total": round(time.time() - t_all)}
    json.dump(out, open(D("data", "gosi_cls_eval.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    # 화면용: 자체 모델 중 남구 39건 정확도가 가장 높은 것의 판독
    own = [r for r in rows if not r.get("baseline") and r.get("accuracy") is not None]
    best = max(own, key=lambda r: r["accuracy"])
    json.dump({"note": "자체 모델 판독 (" + best["name"] + "). 화면의 기존 변경 종류를 덮어쓰지 않고 옆에 보인다. collect/train_gosi_cls.py",
               "model": best["name"], "accuracy_39": best["accuracy"], "train_n": len(tr),
               "pred": {d["seq"]: p for d, p in zip(test, best["pred"])}}, open(D("web", "data", "namgu", "gosi_cls.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    for r in rows:
        print("  %-32s 정확도 %s  39건 처리 %s초  비용 %s달러" % (r["name"], r.get("accuracy"), r.get("seconds_39"), r.get("cost_usd")), r.get("error", ""), r.get("note", ""))
    print("화면 자체 모델:", best["name"])


if __name__ == "__main__":
    main()
