"""대구 고시 통계 (정비사업 관련) → data/gosi_region_stats.json

대상: data/gosi_region.json 대구광역시 고시 (토지이음 목록, 고시일 2023-12-17 ~ 2026-12-16 로 받음)
정비사업 관련: 제목에 정비구역·정비계획·정비사업·재개발·재건축·주거환경개선·가로주택정비·소규모주택정비·소규모재건축·소규모재개발 중 하나
구·군: 고시번호나 기관의 구·군 이름 (collect/find_pre_feasibility.py 의 gugun). 대구광역시 고시처럼 없으면 제목·본문에 처음 나오는
       「대구광역시 ○구·군」(또는 「○구 ○동」), 그래도 없으면 「구·군 미상(시 고시)」
       남구 값: 고시번호·기관이 남구이거나, 제목·본문에 남구 동 이름(대명·봉덕·이천)이 든 고시
구역: 구·군 + 제목에서 「(이름) (재개발|재건축|가로주택정비|주거환경개선|소규모재건축|소규모재개발)」 앞의 이름 + 사업 종류.
      이름이 주택·LH참여형처럼 일반 낱말이면 구역 미상. 구역 미상은 분포에서 뺀다
변경 고시 사이 간격: 같은 구역에서 변경 종류(맨 뒤 행위어 규칙)가 「변경」인 고시의 서로 다른 고시일이 둘 이상일 때 이웃한 두 날짜 사이 일수
      (같은 날 고시가 둘이면 한 날로 본다)
사용: python collect/gosi_region_stats.py
"""
import json
import os
import re
import statistics
import sys
from collections import Counter, defaultdict
from datetime import date

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "collect"))
sys.stdout.reconfigure(encoding="utf-8")
from find_pre_feasibility import gugun  # noqa: E402

REL = re.compile(r"정비구역|정비계획|정비사업|재개발|재건축|주거환경개선|가로주택정비|소규모주택정비")
ZONE = re.compile(r"([가-힣A-Za-z0-9\-·]+(?:\s?[0-9]+구역|\s?[가-힣]+지구|구역)?)\s*(재개발|재건축|가로주택정비|주거환경개선|소규모재건축|소규모재개발)")
NAMGU_DONG = re.compile(r"대명|봉덕|이천동")


GENERIC = {"주택", "LH참여형", "대구", "사업", "도시", "공공"}
GU_RE = re.compile(r"대구광역시\s*(중구|동구|서구|남구|북구|수성구|달서구|달성군|군위군)|(중구|동구|서구|남구|북구|수성구|달서구|달성군|군위군)\s+[가-힣]+[동읍면리]")


def gu_of(it):
    g = gugun(it)
    if g != "대구광역시":
        return g
    m = GU_RE.search(it["title"] + " " + (it.get("body") or ""))
    return (m.group(1) or m.group(2)) if m else "구·군 미상(시 고시)"


def zone_of(it):
    m = ZONE.search(it["title"])
    if not m or m.group(1).strip() in GENERIC:
        return None
    return (gu_of(it), m.group(1).strip(), m.group(2))


def is_namgu(it):
    return gu_of(it) == "남구" or bool(NAMGU_DONG.search(it["title"]))


def stats(items, lab):
    by_gugun = Counter(gu_of(it) for it in items)
    by_year = Counter(it["date"][:4] for it in items)
    zones = defaultdict(list)
    for it in items:
        k = zone_of(it)
        if k:
            zones[k].append(it)
    dist = Counter(len(v) for v in zones.values())
    gaps = []
    for v in zones.values():
        ds = sorted({date.fromisoformat(it["date"]) for it in v if lab.get(it["seq"], {}).get("rule") == "변경"})
        gaps += [(b - a).days for a, b in zip(ds, ds[1:])]
    return {"n": len(items), "by_gugun": dict(by_gugun.most_common()), "by_year": dict(sorted(by_year.items())),
            "zones": len(zones), "zone_unknown": sum(1 for it in items if not zone_of(it)),
            "gosi_per_zone": {str(k): dist[k] for k in sorted(dist)}, "change_gaps_n": len(gaps),
            "change_gap_median_days": statistics.median(gaps) if gaps else None, "top_zones": [[" ".join(k), len(v)] for k, v in sorted(zones.items(), key=lambda x: -len(x[1]))[:8]]}


def main():
    reg = json.load(open(os.path.join(ROOT, "data", "gosi_region.json"), encoding="utf-8"))["items"]
    lab = json.load(open(os.path.join(ROOT, "data", "gosi_cls_labels.json"), encoding="utf-8"))["items"]
    dg = [it for it in reg.values() if it.get("sido") == "대구광역시"]
    rel = [it for it in dg if REL.search(it["title"])]
    out = {"note": __doc__.strip().split("\n")[0], "all_gosi": len(dg), "date_range": [min(i["date"] for i in dg), max(i["date"] for i in dg)],
           "daegu": stats(rel, lab), "namgu": stats([it for it in rel if is_namgu(it)], lab)}
    json.dump(out, open(os.path.join(ROOT, "data", "gosi_region_stats.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    for k in ("daegu", "namgu"):
        s = out[k]
        print(k, "정비 관련", s["n"], "구역", s["zones"], "구역 미상", s["zone_unknown"], "연도", s["by_year"], "구역당 고시 수 분포", s["gosi_per_zone"], "변경 간격", s["change_gaps_n"], "개 중앙값", s["change_gap_median_days"], "일")
        print("   구·군", s["by_gugun"])
        print("   많은 구역", s["top_zones"][:5])


if __name__ == "__main__":
    main()
