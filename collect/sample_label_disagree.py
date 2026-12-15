"""규칙(맨 뒤 행위어)과 gpt-4o-mini 가 어긋난 고시 60건 표본 → data/label_disagree_sample.csv

남구 고시는 뺀다: 남구 39건(data/gosi.json)과 고시번호·기관에 「남구」가 들어간 고시.
분류별로 고르게: 규칙 값 분류를 돌아가며 한 건씩 뽑고, 같은 분류 안에서는 AI 값이 다른 쌍을 번갈아 뽑는다 (난수 씨앗 2026).
열: 고시번호, 날짜, 제목, 본문 앞 600자, 규칙 값, AI 값 (확인용으로 seq 도 붙인다)
사용: python collect/sample_label_disagree.py
"""
import csv
import json
import os
import random
import sys
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.stdout.reconfigure(encoding="utf-8")
N = 60


def main():
    reg = json.load(open(os.path.join(ROOT, "data", "gosi_region.json"), encoding="utf-8"))["items"]
    lab = json.load(open(os.path.join(ROOT, "data", "gosi_cls_labels.json"), encoding="utf-8"))["items"]
    nam = {g["seq"] for g in json.load(open(os.path.join(ROOT, "data", "gosi.json"), encoding="utf-8"))}
    rows = [dict(reg[s], rule=v["rule"], ai=v["ai"]) for s, v in lab.items()
            if s in reg and v.get("ai") and v["rule"] != v["ai"] and s not in nam and "남구" not in reg[s]["no"] and "남구" not in reg[s].get("org", "")]
    rnd = random.Random(2026)
    by = defaultdict(lambda: defaultdict(list))
    for r in rows:
        by[r["rule"]][r["ai"]].append(r)
    for c in by.values():
        for L in c.values():
            rnd.shuffle(L)
    pick, classes = [], sorted(by)
    turn = {c: 0 for c in classes}
    while len(pick) < min(N, len(rows)):
        for c in classes:
            if len(pick) >= N:
                break
            ais = [a for a in sorted(by[c]) if by[c][a]]
            if not ais:
                continue
            a = ais[turn[c] % len(ais)]
            turn[c] += 1
            pick.append(by[c][a].pop())
    out = os.path.join(ROOT, "data", "label_disagree_sample.csv")
    with open(out, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["고시번호", "날짜", "제목", "본문 앞 600자", "규칙 값", "AI 값", "seq"])
        for r in pick:
            w.writerow([r["no"], r["date"], r["title"], (r.get("body") or "")[:600], r["rule"], r["ai"], r["seq"]])
    cnt = defaultdict(int)
    for r in pick:
        cnt[r["rule"]] += 1
    print("어긋난 고시(남구 뺌)", len(rows), "· 표본", len(pick), "· 규칙 값별", dict(cnt))


if __name__ == "__main__":
    main()
