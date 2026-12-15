"""독립 재판독(data/gosi_second_read.csv)과 지금 화면 값(web/data/namgu/gosi.json) 비교.

    python collect/gosi_second_compare.py

재판독 CSV 는 사람이 고시 39건을 다시 읽어 「화면값」(그때 화면 값)·「재판독」·「판정」을 적은 것이다.
변경 종류 판정 규칙
  - 화면 값이 CSV 의 화면값과 같으면 사람 판정을 그대로 쓴다 (일치 / 다름 / 애매)
  - 화면 값이 바뀌었으면 새 값을 재판독 글과 다시 맞춘다: same_type()
    새 값의 낱말이 재판독 글에 들어 있으면 「일치」, 아니면 「다름」. 해제·연장은 해제 또는 연장이 있으면 된다.
    바뀐 행은 모두 표로 따로 낸다 (사람이 다시 확인할 수 있게)
  - data/gosi_human.csv 에 사람이 확정한 변경 종류가 있으면 「사람 확정」으로 따로 센다 (기계 판정과 섞지 않음)
구역명·대표 지번은 이번에 다시 읽지 않았으므로 화면 값이 CSV 화면값과 같은지만 확인한다.
"""
import csv
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CSV = os.path.join(ROOT, "data", "gosi_second_read.csv")
GOSI = os.path.join(ROOT, "web", "data", "namgu", "gosi.json")
HUMAN = os.path.join(ROOT, "data", "gosi_human.csv")

for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8")
    except Exception:
        pass


def squash(s):
    return re.sub(r"\s+", "", str(s or ""))


def same_type(value, second):
    """새 변경 종류 값이 재판독 글과 맞는가"""
    v, s = squash(value), squash(second)
    if not v or not s:
        return False
    if v == "해제·연장":
        return "해제" in s or "연장" in s
    return v in s


def judge_type(row, screen, human=None):
    """(판정, 근거) : 사람 확정이 있으면 「사람 확정」, 화면 값이 그대로면 사람 판정, 바뀌었으면 same_type"""
    if human is not None and squash(human) == squash(screen):
        return "사람 확정", "사람 확정"
    if squash(screen) == squash(row["변경종류_화면값"]):
        return row["변경종류_판정"], "사람 판정 그대로"
    return ("일치" if same_type(screen, row["변경종류_재판독"]) else "다름"), "새 값 재판정"


def main():
    with open(CSV, encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    with open(GOSI, encoding="utf-8") as f:
        items = json.load(f)
    gosi = {g["id"]: g for g in (items["items"] if isinstance(items, dict) else items)}
    human = {}
    if os.path.exists(HUMAN):
        with open(HUMAN, encoding="utf-8-sig") as f:
            human = {h["seq"]: h["value"] for h in csv.DictReader(f) if h["field"] == "change_type"}
    before = {"일치": 0, "다름": 0, "애매": 0}
    after = {"일치": 0, "다름": 0, "애매": 0, "사람 확정": 0}
    changed, other = [], []
    for r in rows:
        g = gosi[r["seq"]]
        before[r["변경종류_판정"]] = before.get(r["변경종류_판정"], 0) + 1
        verdict, how = judge_type(r, g["change"], human.get(r["seq"]))
        after[verdict] = after.get(verdict, 0) + 1
        if how != "사람 판정 그대로":
            src = "사람 확정" if how == "사람 확정" else ((g.get("read") or {}).get("fields") or {}).get("change_type", {}).get("source", "규칙")
            changed.append((r["seq"], r["제목"], r["변경종류_화면값"], g["change"], src, r["변경종류_재판독"], r["변경종류_판정"], verdict))
        f = (g.get("read") or {}).get("fields") or {}
        zn = (f.get("zone_name") or {}).get("value", "")
        rj = (f.get("rep_jibun") or {}).get("value", "")
        if squash(zn) != squash(r["구역명_화면값"]) or squash(rj) != squash(r["대표지번_화면값"]):
            other.append((r["seq"], zn, r["구역명_화면값"], rj, r["대표지번_화면값"]))
    n = len(rows)
    print("| 변경 종류 | 고치기 전 | 고친 뒤 |")
    print("|---|---|---|")
    for k in ("일치", "다름", "애매", "사람 확정"):
        print("| %s | %d | %d |" % (k, before.get(k, 0), after.get(k, 0)))
    print("| 일치율 | %d/%d | %d/%d |" % (before["일치"], n, after["일치"], n))
    print("\n화면 값이 바뀐 고시 %d건" % len(changed))
    print("| seq | 제목 | 전 | 후 | 출처 | 재판독 | 전 판정 | 후 판정 |")
    print("|---|---|---|---|---|---|---|---|")
    for c in changed:
        print("| %s | %s | %s | %s | %s | %s | %s | %s |" % c)
    print("\n구역명·대표 지번 화면 값이 재판독 CSV 의 화면값과 다른 고시: %d건" % len(other))
    for o in other:
        print("  %s 구역명 %r (CSV %r) · 대표 지번 %r (CSV %r)" % o)
    return 0


if __name__ == "__main__":
    sys.exit(main())
