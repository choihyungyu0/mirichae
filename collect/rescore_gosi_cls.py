"""분류기 39건 정확도를 정답 4건을 고친 뒤 다시 센다 (2026-12-16)

다시 학습하지 않는다. 평가 39건은 학습에서 뺀 고시라 정답을 고쳐도 모델은 같고, 각 방법의 답은
data/gosi_cls_eval.json 의 compare[].pred 에 저장되어 있다. 그 답을 새 정답과 다시 맞춘다.
새 정답: data/gosi_human.csv 에 팀 확정값이 있으면 그 값, 없으면 이전 정답 (train_gosi_cls.load 와 같은 규칙).
고치기 전 표(data/gosi_cls_eval.json)는 그대로 두고 결과는 data/gosi_cls_eval_fix4.json 에 쓴다.
"""
import csv
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = lambda *p: os.path.join(ROOT, *p)


def rescore(ev, human):
    test = ev["test"]
    old = [t["gold"] for t in test]
    new = [human.get(t["seq"], t["gold"]) for t in test]
    changed = [{"seq": t["seq"], "title": t["title"], "before": o, "after": n} for t, o, n in zip(test, old, new) if o != n]
    rows = []
    for c in ev["compare"]:
        pred = c["pred"]
        acc_b = sum(p == g for p, g in zip(pred, old)) / len(test)
        acc_a = sum(p == g for p, g in zip(pred, new)) / len(test)
        wrong = [t["seq"] for t, p, g in zip(test, pred, new) if p != g]
        rows.append({"name": c["name"], "baseline": c.get("baseline", False), "accuracy_before": round(acc_b, 4),
                     "accuracy_after": round(acc_a, 4), "wrong_after": wrong})
    return {"changed": changed, "rows": rows, "test_n": len(test)}


def main():
    ev = json.load(open(D("data", "gosi_cls_eval.json"), encoding="utf-8"))
    human = {r["seq"]: r["value"] for r in csv.DictReader(open(D("data", "gosi_human.csv"), encoding="utf-8-sig")) if r["field"] == "change_type"}
    out = rescore(ev, human)
    out["note"] = "정답 4건을 고친 뒤 (기준 명문화 뒤 수정 2026.12.16). 다시 학습하지 않고 저장된 답을 새 정답과 다시 맞춤. 고치기 전 표는 data/gosi_cls_eval.json"
    json.dump(out, open(D("data", "gosi_cls_eval_fix4.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("바뀐 정답", [(c["seq"], c["before"], c["after"]) for c in out["changed"]])
    for r in out["rows"]:
        print(r["name"], r["accuracy_before"], "→", r["accuracy_after"], "틀림", len(r["wrong_after"]), r["wrong_after"])


if __name__ == "__main__":
    main()
