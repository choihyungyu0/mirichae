"""고시 변경 종류 분류기: 구·군 하나를 통째로 빼고 평가 (leave-one-district-out, 2026-12-16)

자료: 같은 고시번호를 하나로 줄인 대구 고시 1,845건(data/gosi_region_dedup.json keep).
라벨: 분류 기준 2판 열(rule2, ai2)만 읽는다. 두 값이 같으면 그 값이 라벨, 다르면 라벨 없음(평가에서 뺌).
      1판 열(rule, ai)은 읽지 않는다. labels_v2() 가 2판 열만 골라 낸 사본을 만들고, 나머지 코드는 그 사본만 본다.
사람이 본 정답: 판정 58건(data/label_adjudication_eval.json rows 의 gold)과 남구 39건(train_gosi_cls.load 의 gold,
      gosi_human.csv 수정 반영) 가운데 1,845건 안에 있는 것만 떼어 따로 평가한다(판정 41건, 남구 38건). 학습에는 넣지 않는다.
      판정 58건 중 17건은 같은 고시번호의 다른 고시가 대표로 남아 1,845건 밖이다. 그 대표 고시는 구 단위 자료에 들어 있어
      17건을 평가에 넣으면 거의 같은 글로 학습한 셈이 되므로 뺀다.
      남구 39건 중 남구 고시 제2026-12호는 두 건(639557, 631347)이고 줄이면 639557 만 남는다.
구·군: collect/gosi_region_stats.py 의 gu_of (고시번호·기관 → 제목·본문의 「대구광역시 ○구」 → 「구·군 미상(시 고시)」).

모델: TF-IDF + 로지스틱 회귀, TF-IDF + 작은 신경망 (train_gosi_cls.py 와 같은 설정), klue/roberta-small (--bert).
기준선: 학습 겹에서 가장 많은 범주, 규칙 분류기(2판). 규칙 값은 라벨이 규칙과 같은 값이거나(일치 라벨)
      규칙을 그 정답을 보고 고친 묶음(판정 58건, 남구 39건)이라 모두 자기 참조 → 표에는 「해당 없음」, 값은 json 에만 남긴다.

python collect/lodo_gosi_cls.py          → data/gosi_cls_lodo.json, docs/figs/gosi_cls_lodo.png
python collect/lodo_gosi_cls.py --bert   → 위 json 에 roberta 결과를 더함 (건수 많은 구 3곳 + 사람이 본 정답)
"""
import json
import os
import random
import re
import sys
import time
from collections import Counter

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "collect"))
sys.stdout.reconfigure(encoding="utf-8")
import gosi_region_stats as S  # noqa: E402
import train_gosi_cls as T  # noqa: E402
from sklearn.feature_extraction.text import TfidfVectorizer  # noqa: E402
from sklearn.linear_model import LogisticRegression  # noqa: E402
from sklearn.metrics import f1_score  # noqa: E402

D = lambda *p: os.path.join(ROOT, *p)
OUT = D("data", "gosi_cls_lodo.json")
FIG = D("docs", "figs", "gosi_cls_lodo.png")
UNKNOWN = "구·군 미상(시 고시)"
V2_KEYS = ("rule2", "ai2")
BERT_TOP = 3
SEED = T.SEED
MODELS = ["TF-IDF + 로지스틱 회귀", "TF-IDF + 작은 신경망", "klue/roberta-small"]
HUMAN_SETS = ("판정 41건", "남구 38건")


def labels_v2(lab_items):
    """라벨 파일에서 2판 열만 남긴 사본. 이 함수 밖에서는 1판 열을 볼 수 없다"""
    return {s: {k: L.get(k) for k in V2_KEYS} for s, L in lab_items.items()}


def label_of(L):
    return L["rule2"] if L.get("rule2") and L["rule2"] == L.get("ai2") else None


def load(lab_items=None):
    reg = json.load(open(D("data", "gosi_region.json"), encoding="utf-8"))["items"]
    keep = json.load(open(D("data", "gosi_region_dedup.json"), encoding="utf-8"))["keep"]
    if lab_items is None:
        lab_items = json.load(open(D("data", "gosi_cls_labels.json"), encoding="utf-8"))["items"]
    lab = labels_v2(lab_items)
    # train_gosi_cls.load 는 V2 가 꺼져 있으면 1판 열(rule, ai)을 돌려준다. 여기서는 2판 열로 켜고 부른다 (gold 는 판과 무관)
    T.V2, T.RK, T.AK = True, "rule2", "ai2"
    _, _, test39, _, _ = T.load()
    adj = [r for r in json.load(open(D("data", "label_adjudication_eval.json"), encoding="utf-8"))["rows"] if r.get("gold")]
    nseq = {g["seq"] for g in test39}
    nno = {re.sub(r"\s+", "", g["no"]) for g in test39}
    ntt = {(g["no"], g["title"]) for g in test39}
    aseq = {r["seq"] for r in adj}
    rows, held = [], Counter()
    for s in keep:
        it = reg[s]
        if s in nseq or re.sub(r"\s+", "", it["no"]) in nno or (it["no"], it["title"]) in ntt:
            held["남구 39건과 같은 고시"] += 1
            continue
        if s in aseq:
            held["판정 58건"] += 1
            continue
        L = lab.get(s, {})
        if not L.get("ai2"):
            held["2판 AI 값 없음"] += 1
            continue
        rows.append({"seq": s, "title": it["title"], "body": it.get("body") or "", "gu": S.gu_of(it), "label": label_of(L), "rule": L["rule2"]})
    kset = set(keep)
    human = []
    for r in adj:
        if r["seq"] in kset:
            human.append({"seq": r["seq"], "title": r["title"], "body": reg[r["seq"]].get("body") or "", "gold": r["gold"], "rule": r["rule2"], "set": HUMAN_SETS[0]})
    # 남구 고시마다 1,845건 안의 같은 고시(같은 seq, 같은 고시번호, 같은 번호·제목)를 찾는다. 한 대표에 둘이 걸리면 seq 가 같은 쪽
    by_hit = {}
    for g in test39:
        hit = [s for s in keep if s == g["seq"] or re.sub(r"\s+", "", reg[s]["no"]) == re.sub(r"\s+", "", g["no"]) or (reg[s]["no"], reg[s]["title"]) == (g["no"], g["title"])]
        assert len(hit) == 1, (g["seq"], hit)
        cur = by_hit.get(hit[0])
        if cur is None or g["seq"] == hit[0]:
            by_hit[hit[0]] = g
    for k, g in by_hit.items():
        human.append({"seq": g["seq"], "keep_seq": k, "title": g["title"], "body": g["body"], "gold": g["gold"], "rule": g["rule"], "set": HUMAN_SETS[1]})
    return rows, human, held, len(keep)


def text(d):
    return T.text_of(d)


def tfidf_models(tr, te_sets):
    """tr: [(text, label)], te_sets: {이름: [text]} → {모델: {이름: 예측}}"""
    vec = TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 3), lowercase=True, sublinear_tf=True, max_features=3000)
    Xtr = vec.fit_transform([t for t, _ in tr])
    ytr = [y for _, y in tr]
    out = {MODELS[0]: {}, MODELS[1]: {}}
    lr = LogisticRegression(max_iter=3000, C=10, class_weight="balanced").fit(Xtr, ytr)
    labs = sorted(set(ytr), key=T.TYPES.index)
    L = {c: i for i, c in enumerate(labs)}
    idx = list(range(len(tr)))
    random.Random(SEED).shuffle(idx)
    nv = max(1, len(idx) // 5)
    va, trn = idx[:nv], idx[nv:]
    net, _, _ = T.train_nn(Xtr[trn], np.array([L[ytr[i]] for i in trn]), Xtr[va], [L[ytr[i]] for i in va], len(labs))
    import torch
    for k, texts in te_sets.items():
        X = vec.transform(texts)
        out[MODELS[0]][k] = list(lr.predict(X))
        with torch.no_grad():
            out[MODELS[1]][k] = [labs[i] for i in net(torch.tensor(X.toarray(), dtype=torch.float32)).argmax(1).tolist()]
    return out


def bert_model(tr, te_sets):
    """train_gosi_cls.train_bert 와 같은 설정(klue/roberta-small, 128토큰, 2에포크, lr 5e-5, 배치 16). 모델 파일은 저장하지 않는다"""
    import torch
    from transformers import AutoTokenizer, AutoModelForSequenceClassification
    torch.manual_seed(SEED)
    labs = sorted({y for _, y in tr}, key=T.TYPES.index)
    L = {c: i for i, c in enumerate(labs)}
    tok = AutoTokenizer.from_pretrained(T.BERT_MODEL)
    model = AutoModelForSequenceClassification.from_pretrained(T.BERT_MODEL, num_labels=len(labs))
    enc = lambda ts: tok(ts, truncation=True, max_length=T.BERT_LEN, padding="max_length", return_tensors="pt")
    X = enc([t for t, _ in tr])
    y = torch.tensor([L[v] for _, v in tr])
    opt = torch.optim.AdamW(model.parameters(), lr=5e-5)
    t0 = time.time()
    for _ in range(T.BERT_EPOCHS):
        model.train()
        perm = torch.randperm(len(y))
        for i in range(0, len(y), 16):
            b = perm[i:i + 16]
            opt.zero_grad()
            model(input_ids=X["input_ids"][b], attention_mask=X["attention_mask"][b], labels=y[b]).loss.backward()
            opt.step()
    model.eval()
    out = {}
    with torch.no_grad():
        for k, texts in te_sets.items():
            p = []
            for i in range(0, len(texts), 32):
                e = enc(texts[i:i + 32])
                p += model(input_ids=e["input_ids"], attention_mask=e["attention_mask"]).logits.argmax(1).tolist()
            out[k] = [labs[i] for i in p]
    return out, round(time.time() - t0)


def bert_text(d):
    return T.text_of(d, 400)


def metrics(pred, gold):
    acc = sum(p == g for p, g in zip(pred, gold)) / len(gold)
    present = sorted(set(gold), key=T.TYPES.index)
    f1 = f1_score(gold, pred, labels=present, average="macro", zero_division=0)
    return round(acc, 4), round(float(f1), 4)


def recall_conf(pred, gold):
    rec = {c: {"n": sum(g == c for g in gold), "hit": sum(g == c and p == c for p, g in zip(pred, gold))} for c in T.TYPES if c in gold}
    conf = {g: dict(Counter(p for p, gg in zip(pred, gold) if gg == g)) for g in T.TYPES if g in gold}
    return rec, conf


def run_tfidf():
    rows, human, held, n_keep = load()
    lab = [r for r in rows if r["label"]]
    gus = Counter(r["gu"] for r in rows)
    gus_l = Counter(r["gu"] for r in lab)
    print("중복 줄인 고시", n_keep, "· 사람이 본 정답으로 뗀 것", dict(held), "· 구 단위 평가 대상", len(rows), "(라벨 있음", len(lab), ")")
    print("라벨 읽는 열:", V2_KEYS, "· 1판 열(rule, ai) 사용: 없음")
    print("\n구·군별 건수 (전체 / 2판 규칙·AI 일치 라벨)")
    for g, n in gus.most_common():
        print("  %-14s %4d / %4d" % (g, n, gus_l[g]))
    folds = [g for g, _ in gus_l.most_common()]
    res = {"folds": [], "pooled": {}, "human": {}}
    pooled = {m: ([], []) for m in MODELS[:2] + ["기준선: 가장 많은 범주", "규칙 (2판)"]}
    t0 = time.time()
    for g in folds:
        tr = [r for r in lab if r["gu"] != g]
        te = [r for r in lab if r["gu"] == g]
        gold = [r["label"] for r in te]
        major = Counter(r["label"] for r in tr).most_common(1)[0][0]
        P = tfidf_models([(text(r), r["label"]) for r in tr], {"te": [text(r) for r in te]})
        f = {"gu": g, "n": len(te), "n_train": len(tr), "major": major, "models": {}}
        for m, pred in [(MODELS[0], P[MODELS[0]]["te"]), (MODELS[1], P[MODELS[1]]["te"]), ("기준선: 가장 많은 범주", [major] * len(te)), ("규칙 (2판)", [r["rule"] for r in te])]:
            a, f1 = metrics(pred, gold)
            f["models"][m] = {"accuracy": a, "macro_f1": f1, "pred": pred}
            pooled[m][0].extend(pred)
            pooled[m][1].extend(gold)
        f["seq"] = [r["seq"] for r in te]
        f["gold"] = gold
        res["folds"].append(f)
        print("  빼고 평가 %-14s n=%4d  로지스틱 %.3f / F1 %.3f  신경망 %.3f / F1 %.3f  최빈(%s) %.3f" % (
            g, len(te), f["models"][MODELS[0]]["accuracy"], f["models"][MODELS[0]]["macro_f1"], f["models"][MODELS[1]]["accuracy"], f["models"][MODELS[1]]["macro_f1"],
            major, f["models"]["기준선: 가장 많은 범주"]["accuracy"]))
    for m, (p, gd) in pooled.items():
        a, f1 = metrics(p, gd)
        rec, conf = recall_conf(p, gd)
        res["pooled"][m] = {"accuracy": a, "macro_f1": f1, "recall": rec, "confusion": conf, "n": len(gd)}
    # 사람이 본 정답: 구 단위 평가 자료 중 라벨 있는 것 전부로 학습
    tr = [(text(r), r["label"]) for r in lab]
    sets = {k: [h for h in human if h["set"] == k] for k in HUMAN_SETS}
    P = tfidf_models(tr, {k: [text(h) for h in v] for k, v in sets.items()})
    major = Counter(y for _, y in tr).most_common(1)[0][0]
    for k, v in sets.items():
        gold = [h["gold"] for h in v]
        res["human"][k] = {"n": len(v), "models": {}}
        for m, pred in [(MODELS[0], P[MODELS[0]][k]), (MODELS[1], P[MODELS[1]][k]), ("기준선: 가장 많은 범주", [major] * len(v)), ("규칙 (2판)", [h["rule"] for h in v])]:
            a, f1 = metrics(pred, gold)
            res["human"][k]["models"][m] = {"accuracy": a, "macro_f1": f1, "pred": pred}
        res["human"][k]["seq"] = [h["seq"] for h in v]
        res["human"][k]["gold"] = gold
        print("  사람이 본 정답 %s n=%d  로지스틱 %.3f  신경망 %.3f  최빈 %.3f" % (k, len(v), res["human"][k]["models"][MODELS[0]]["accuracy"],
                                                                     res["human"][k]["models"][MODELS[1]]["accuracy"], res["human"][k]["models"]["기준선: 가장 많은 범주"]["accuracy"]))
    res.update({"note": "구·군 하나를 통째로 빼고 평가. 라벨은 분류 기준 2판 규칙·AI 일치값이라 규칙에 유리하다. collect/lodo_gosi_cls.py",
                "label_keys": list(V2_KEYS), "n_keep": n_keep, "held_out": dict(held), "n_rows": len(rows), "n_labeled": len(lab),
                "by_gu": {g: {"all": gus[g], "labeled": gus_l[g]} for g in gus}, "seconds_tfidf": round(time.time() - t0)})
    json.dump(res, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    return res


def run_bert():
    res = json.load(open(OUT, encoding="utf-8"))
    rows, human, _, _ = load()
    lab = [r for r in rows if r["label"]]
    top = [g for g, _ in Counter(r["gu"] for r in lab).most_common() if g != UNKNOWN][:BERT_TOP]
    print("roberta: 건수 많은 구", top)
    for f in res["folds"]:
        if f["gu"] not in top:
            continue
        if MODELS[2] in f["models"]:   # 끊긴 뒤 다시 돌릴 때: 이미 끝난 구는 건너뜀
            print("  %s roberta 이미 있음, 건너뜀" % f["gu"], flush=True)
            continue
        print("  %s roberta 학습 시작 %s" % (f["gu"], time.strftime("%H:%M:%S")), flush=True)
        tr = [r for r in lab if r["gu"] != f["gu"]]
        te = [r for r in lab if r["gu"] == f["gu"]]
        assert [r["seq"] for r in te] == f["seq"]
        P, sec = bert_model([(bert_text(r), r["label"]) for r in tr], {"te": [bert_text(r) for r in te]})
        a, f1 = metrics(P["te"], f["gold"])
        f["models"][MODELS[2]] = {"accuracy": a, "macro_f1": f1, "pred": P["te"], "train_seconds": sec}
        json.dump(res, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)   # 구마다 저장
        print("  %s roberta %.3f / F1 %.3f (%d초) 저장" % (f["gu"], a, f1, sec), flush=True)
    sets = {k: [h for h in human if h["set"] == k] for k in HUMAN_SETS}
    print("  사람이 본 정답용 roberta 학습 시작 %s" % time.strftime("%H:%M:%S"), flush=True)
    P, sec = bert_model([(bert_text(r), r["label"]) for r in lab], {k: [bert_text(h) for h in v] for k, v in sets.items()})
    for k, v in sets.items():
        a, f1 = metrics(P[k], res["human"][k]["gold"])
        res["human"][k]["models"][MODELS[2]] = {"accuracy": a, "macro_f1": f1, "pred": P[k], "train_seconds": sec}
        print("  사람이 본 정답 %s roberta %.3f" % (k, a))
    p, gd = [], []
    for f in res["folds"]:
        if MODELS[2] in f["models"]:
            p += f["models"][MODELS[2]]["pred"]
            gd += f["gold"]
    a, f1 = metrics(p, gd)
    rec, conf = recall_conf(p, gd)
    res["pooled"][MODELS[2]] = {"accuracy": a, "macro_f1": f1, "recall": rec, "confusion": conf, "n": len(gd), "folds": top}
    res["bert_folds"] = top
    json.dump(res, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)


def figure():
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib import font_manager as fm
    for f in ("C:/Windows/Fonts/malgun.ttf", "/usr/share/fonts/truetype/nanum/NanumGothic.ttf"):
        if os.path.exists(f):
            fm.fontManager.addfont(f)
            plt.rcParams["font.family"] = fm.FontProperties(fname=f).get_name()
            break
    plt.rcParams["axes.unicode_minus"] = False
    res = json.load(open(OUT, encoding="utf-8"))
    folds = res["folds"]
    names = ["%s\n(n=%d)" % (f["gu"].replace("(시 고시)", "\n(시 고시)"), f["n"]) for f in folds]
    cols = {MODELS[0]: "#c27a12", MODELS[1]: "#5b7fa6", MODELS[2]: "#6c9a5b"}
    w = 0.26
    fig, ax = plt.subplots(figsize=(11, 5.2), dpi=150)
    x = np.arange(len(folds))
    for k, m in enumerate(MODELS):
        ys = [f["models"].get(m, {}).get("accuracy") for f in folds]
        xs = [x[i] + (k - 1) * w for i, v in enumerate(ys) if v is not None]
        ax.bar(xs, [v for v in ys if v is not None], w, label=m + (" (건수 많은 구 3곳만)" if m == MODELS[2] else ""), color=cols[m])
    base = [f["models"]["기준선: 가장 많은 범주"]["accuracy"] for f in folds]
    ax.scatter(x, base, marker="_", s=400, color="#2b2b2b", label="기준선: 가장 많은 범주", zorder=3)
    ax.set_xticks(x)
    ax.set_xticklabels(names, fontsize=8)
    ax.set_ylim(0, 1)
    ax.set_ylabel("정확도 (뺀 구·군)")
    ax.set_title("구·군 하나를 통째로 빼고 평가 · 라벨은 2판 규칙·AI 일치값(규칙에 유리)", fontsize=11)
    ax.legend(fontsize=8, loc="upper center", bbox_to_anchor=(0.5, -0.2), ncol=4, frameon=False)
    ax.spines[["top", "right"]].set_visible(False)
    fig.tight_layout()
    fig.savefig(FIG)
    print("저장", FIG)


if __name__ == "__main__":
    if "--bert" in sys.argv:
        run_bert()
    elif "--fig" not in sys.argv:
        run_tfidf()
    figure()
