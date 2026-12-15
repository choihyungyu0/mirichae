"""수집 고시에서 같은 고시번호가 겹친 건을 하나로 줄이기 → data/gosi_region_dedup.json

입력: data/gosi_region.json (토지이음 목록, 같은 고시가 여러 seq 로 다시 올라온 경우가 있음)
같은 고시번호: 고시번호의 공백을 모두 지운 글자가 같으면 같은 고시로 본다
남길 것: 본문이 가장 긴 것, 같으면 seq 가 큰 것 (가장 나중에 올라온 것)
제목이 다른데 고시번호가 같은 묶음도 하나로 줄인다 (고시와 공고가 번호를 같이 쓰는 등). 그런 묶음 수를 따로 센다
결과: {before, after, groups, groups_title_diff, keep: [seq], dropped: {seq: 남긴 seq}}
사용: python collect/dedupe_gosi_region.py
"""
import json
import os
import re
import sys
from collections import Counter, defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.stdout.reconfigure(encoding="utf-8")


def key_no(no):
    return re.sub(r"\s+", "", no or "")


def key_title(t):
    return re.sub(r"[\s·ㆍ.,()\[\]「」<>]", "", t or "")


def main():
    reg = json.load(open(os.path.join(ROOT, "data", "gosi_region.json"), encoding="utf-8"))["items"]
    G = defaultdict(list)
    for s, it in reg.items():
        G[key_no(it["no"])].append(it)
    keep, dropped, diff = [], {}, 0
    for k, v in G.items():
        v = sorted(v, key=lambda it: (len(it.get("body") or ""), int(it["seq"])), reverse=True)
        keep.append(v[0]["seq"])
        for it in v[1:]:
            dropped[it["seq"]] = v[0]["seq"]
        if len({key_title(it["title"]) for it in v}) > 1:
            diff += 1
    multi = [v for v in G.values() if len(v) > 1]
    out = {"note": __doc__.strip().split("\n")[0], "before": len(reg), "after": len(keep), "groups": len(multi),
           "group_sizes": {str(k): c for k, c in sorted(Counter(len(v) for v in multi).items())},
           "groups_title_diff": diff, "keep": sorted(keep, key=int), "dropped": dropped}
    json.dump(out, open(os.path.join(ROOT, "data", "gosi_region_dedup.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    print("줄이기 전", out["before"], "· 후", out["after"], "· 겹친 고시번호", out["groups"], out["group_sizes"], "· 그중 제목이 다른 묶음", diff)


if __name__ == "__main__":
    main()
