"""판정 60건(analysis/label_adjudication/판정.csv)으로 규칙·AI 1판과 2판이 몇 건 맞았는지 세기 → data/label_adjudication_eval.json

표본: data/label_disagree_sample.csv (규칙·AI 1판이 어긋난 60건, 줄 순서 = 판정 순번)
판정의 정답:
  「규칙이 맞음」 → 표본의 규칙 값(1판), 「AI가 맞음」 → 표본의 AI 값(1판),
  「둘 다 아님」 → 「맞다고 본 값」의 괄호 앞 분류 (예: 「해제·연장(취하)」 → 해제·연장), 「애매」 → 세지 않음
판정은 사람 정답이 아니라 세 번째 판독이다 (analysis/label_adjudication/결과요약.md)
사용: python collect/eval_adjudication.py
"""
import csv
import json
import os
import sys
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.stdout.reconfigure(encoding="utf-8")
TYPES = ["지정", "변경", "정정", "해제·연장", "인가", "승인", "작성", "준공", "확인 필요"]


def main():
    S = list(csv.DictReader(open(os.path.join(ROOT, "data", "label_disagree_sample.csv"), encoding="utf-8-sig")))
    J = list(csv.reader(open(os.path.join(ROOT, "analysis", "label_adjudication", "판정.csv"), encoding="utf-8-sig")))[1:]
    L = json.load(open(os.path.join(ROOT, "data", "gosi_cls_labels.json"), encoding="utf-8"))["items"]
    rows, kinds = [], Counter()
    for r in J:
        i, verdict, val = int(r[0]), r[1].strip(), (r[2] if len(r) > 2 else "").strip()
        s = S[i - 1]
        kinds[verdict] += 1
        if verdict == "규칙이 맞음":
            gold = s["규칙 값"]
        elif verdict == "AI가 맞음":
            gold = s["AI 값"]
        elif verdict == "둘 다 아님":
            gold = next((t for t in TYPES if val.startswith(t)), None)
        else:
            gold = None
        lab = L.get(s["seq"], {})
        rows.append({"n": i, "seq": s["seq"], "title": s["제목"], "verdict": verdict, "gold": gold,
                     "rule1": lab.get("rule"), "ai1": lab.get("ai"), "rule2": lab.get("rule2"), "ai2": lab.get("ai2")})
    ok = [x for x in rows if x["gold"]]
    count = {k: sum(1 for x in ok if x[k] == x["gold"]) for k in ("rule1", "ai1", "rule2", "ai2")}
    missing_ai2 = [x["n"] for x in ok if not x["ai2"]]
    out = {"note": __doc__.strip().split("\n")[0], "verdicts": dict(kinds), "scored": len(ok), "correct": count, "ai2_missing": missing_ai2,
           "still_wrong_rule2": [[x["n"], x["title"][:50], x["rule2"], x["gold"]] for x in ok if x["rule2"] != x["gold"]],
           "still_wrong_ai2": [[x["n"], x["title"][:50], x["ai2"], x["gold"]] for x in ok if x["ai2"] != x["gold"]], "rows": rows}
    json.dump(out, open(os.path.join(ROOT, "data", "label_adjudication_eval.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("판정", dict(kinds), "· 센 건수", len(ok), "· 맞은 건수", count, "· 2판 AI 값 없음", missing_ai2)
    print("2판 규칙이 아직 다른 건", out["still_wrong_rule2"])
    print("2판 AI 가 아직 다른 건", len(out["still_wrong_ai2"]))


if __name__ == "__main__":
    main()
