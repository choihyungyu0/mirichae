"""사전타당성 실제 사례 찾기: 수집한 대구 고시 본문 전체에서 낱말 검색 → data/pre_feasibility_cases.json

낱말: 사전타당성, 입안 제안, 입안 요청, 생활권계획, 주거정비지수 (띄어쓰기는 무시하고 찾는다)
대상: data/gosi_region.json 중 시·도가 대구광역시인 고시의 제목과 본문 (첨부 PDF 는 보지 않음)
구·군: 고시번호나 기관에 든 구·군 이름. 없으면 「대구광역시」
2026-04-30 이후(그날 포함) 건수를 따로 센다
사용: python collect/find_pre_feasibility.py
"""
import json
import os
import re
import sys
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.stdout.reconfigure(encoding="utf-8")
WORDS = ["사전타당성", "입안 제안", "입안 요청", "생활권계획", "주거정비지수"]
GUGUN = ["중구", "동구", "서구", "남구", "북구", "수성구", "달서구", "달성군", "군위군"]
CUT = "2026-04-30"


def gugun(it):
    for s in (it["no"], it.get("org", "")):
        for g in GUGUN:
            if re.search(r"(대구광역시\s*)?" + g + r"(?![가-힣])", s.replace("대구광역시", " ")):
                return g
    return "대구광역시"


def sentences(text, word):
    pat = re.compile(r"\s*".join(map(re.escape, word.replace(" ", ""))))
    out = []
    for sent in re.split(r"(?<=[.다])\s+|\n", text):
        if pat.search(sent):
            out.append(sent.strip()[:300])
    return out


def main():
    reg = json.load(open(os.path.join(ROOT, "data", "gosi_region.json"), encoding="utf-8"))["items"]
    dg = [it for it in reg.values() if it.get("sido") == "대구광역시"]
    hits = []
    for it in dg:
        text = it["title"] + "\n" + (it.get("body") or "")
        found = {w: sentences(text, w) for w in WORDS}
        found = {w: v for w, v in found.items() if v}
        if found:
            hits.append({"seq": it["seq"], "no": it["no"], "date": it["date"], "gugun": gugun(it), "title": it["title"], "words": sorted(found), "sentences": found})
    hits.sort(key=lambda h: h["date"])
    out = {"note": __doc__.strip().split("\n")[0], "searched": len(dg), "date_range": [min(i["date"] for i in dg), max(i["date"] for i in dg)],
           "hits": len(hits), "after_2026_04_30": sum(1 for h in hits if h["date"] >= CUT),
           "by_word": {w: sum(1 for h in hits if w in h["words"]) for w in WORDS},
           "by_word_after": {w: sum(1 for h in hits if w in h["words"] and h["date"] >= CUT) for w in WORDS},
           "by_gugun": dict(Counter(h["gugun"] for h in hits)), "items": hits}
    json.dump(out, open(os.path.join(ROOT, "data", "pre_feasibility_cases.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("대구 고시", len(dg), out["date_range"], "· 낱말 든 고시", len(hits), "· 2026-04-30 이후", out["after_2026_04_30"])
    print("낱말별", out["by_word"], "· 이후", out["by_word_after"])


if __name__ == "__main__":
    main()
