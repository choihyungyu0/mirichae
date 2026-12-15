"""평가 그림 (docs/figs/). 숫자는 data/*_eval.json 에서만 읽는다.
사용: python collect/fig_eval.py [guide|gosi|aerial ...]  (인자 없으면 있는 것 전부)
"""
import json
import os
import sys

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib import font_manager as fm  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FIG = os.path.join(ROOT, "docs", "figs")
os.makedirs(FIG, exist_ok=True)
for f in ("C:/Windows/Fonts/malgun.ttf", "/usr/share/fonts/truetype/nanum/NanumGothic.ttf"):
    if os.path.exists(f):
        fm.fontManager.addfont(f)
        plt.rcParams["font.family"] = fm.FontProperties(fname=f).get_name()
        break
plt.rcParams["axes.unicode_minus"] = False
INK, MUTED, ACC, BASE = "#2b2b2b", "#8a8a8a", "#c27a12", "#b9b9b9"
sys.stdout.reconfigure(encoding="utf-8")


def load(name):
    p = os.path.join(ROOT, "data", name)
    return json.load(open(p, encoding="utf-8")) if os.path.exists(p) else None


def style(ax):
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)
    ax.spines["left"].set_color(MUTED)
    ax.spines["bottom"].set_color(MUTED)
    ax.tick_params(colors=INK)


def guide():
    e = load("guide_eval.json")
    if not e:
        return
    names = list(e["retrieval"].keys())
    r = e["retrieval"]
    fig, ax = plt.subplots(figsize=(7.2, 3.6))
    y = range(len(names))
    n = r[names[0]]["n"]
    ax.barh([i + 0.2 for i in y], [r[k]["top3"] for k in names], height=0.38, color=[BASE if "기준선" in k else ACC for k in names], label="상위 3개 안")
    ax.barh([i - 0.2 for i in y], [r[k]["top1"] for k in names], height=0.38, color=[BASE if "기준선" in k else ACC for k in names], alpha=0.55, label="상위 1개")
    for i, k in enumerate(names):
        ax.text(r[k]["top3"] + 0.2, i + 0.2, "%d/%d" % (r[k]["top3"], n), va="center", fontsize=9, color=INK)
        ax.text(r[k]["top1"] + 0.2, i - 0.2, "%d/%d" % (r[k]["top1"], n), va="center", fontsize=9, color=MUTED)
    ax.set_yticks(list(y))
    ax.set_yticklabels(names)
    ax.invert_yaxis()
    ax.set_xlim(0, n + 3)
    ax.set_xlabel("정답 문단이 든 질문 수 (답이 문서에 있는 %d개 중)" % n)
    ax.set_title("지침 근거 검색: 방식별 정답 문단 적중", loc="left", fontsize=11, color=INK)
    ax.legend(frameon=False, loc="lower right", fontsize=8)
    style(ax)
    fig.tight_layout()
    fig.savefig(os.path.join(FIG, "guide_retrieval.png"), dpi=150)
    plt.close(fig)
    print("저장 docs/figs/guide_retrieval.png")


def gosi():
    e = load("gosi_cls_eval.json")
    if not e or "compare" not in e:
        return
    rows = e["compare"]
    names = [r["name"] for r in rows]
    acc = [r["accuracy"] for r in rows]
    fig, ax = plt.subplots(figsize=(7.2, 3.4))
    ax.barh(names, acc, color=[BASE if r.get("baseline") else ACC for r in rows])
    for i, v in enumerate(acc):
        ax.text(v + 0.01, i, "%.3f" % v, va="center", fontsize=9, color=INK)
    ax.invert_yaxis()
    ax.set_xlim(0, 1.12)
    ax.set_xlabel("남구 %d건 정확도 (팀 확인값 기준)" % e["test_n"])
    ax.set_title("고시 변경 종류 분류: 방식별 정확도", loc="left", fontsize=11, color=INK)
    style(ax)
    fig.tight_layout()
    fig.savefig(os.path.join(FIG, "gosi_cls_accuracy.png"), dpi=150)
    plt.close(fig)
    print("저장 docs/figs/gosi_cls_accuracy.png")


def aerial():
    e = load("aerial_eval.json")
    if not e or "cv" not in e:
        return
    rows = e["cv"]
    names = [r["name"] for r in rows]
    auc = [r["auc"] if r["auc"] is not None else 0 for r in rows]
    fig, ax = plt.subplots(figsize=(7.2, 3.0))
    ax.barh(names, auc, color=[BASE if r.get("baseline") else ACC for r in rows])
    for i, r in enumerate(rows):
        ax.text(auc[i] + 0.01, i, "-" if r["auc"] is None else "%.3f" % r["auc"], va="center", fontsize=9, color=INK)
    ax.invert_yaxis()
    ax.set_xlim(0, 1.12)
    ax.set_xlabel("구역 단위 교차검증 AUC")
    ax.set_title("항공사진 건물 있음/없음 분류", loc="left", fontsize=11, color=INK)
    style(ax)
    fig.tight_layout()
    fig.savefig(os.path.join(FIG, "aerial_auc.png"), dpi=150)
    plt.close(fig)
    print("저장 docs/figs/aerial_auc.png")


todo = sys.argv[1:] or ["guide", "gosi", "aerial"]
for t in todo:
    globals()[t]()
