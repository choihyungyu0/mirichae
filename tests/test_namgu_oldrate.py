"""F. 남구 전체 노후도 대조 (collect/namgu_oldrate.js): 표제부를 파이썬으로 다시 세어 30년 이상 건수가 맞는지"""
import csv
import json
import os
import re
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def test_oldrate():
    subprocess.check_call(["node", "collect/namgu_oldrate.js"], cwd=ROOT, stdout=subprocess.DEVNULL)
    o = json.load(open(os.path.join(ROOT, "data", "namgu_oldrate.json"), encoding="utf-8"))
    assert o["report"]["pct"] == 72.6 and o["report"]["page"] == 484
    base = int(o["base_date"].replace("-", ""))
    rows = list(csv.DictReader(open(os.path.join(ROOT, "data", "namgu_title.csv"), encoding="utf-8-sig")))
    mains = [r for r in rows if r["main_atch"] == "주건축물"]
    assert o["main"]["n"] == len(mains) and o["all"]["n"] == len(rows)
    days = [r["useapr_day"] for r in mains]
    ok = lambda d: bool(re.fullmatch(r"\d{8}", d or "")) and int(d[:4]) >= 1900 and 1 <= int(d[4:6]) <= 12 and 1 <= int(d[6:]) <= 31
    unk = sum(1 for d in days if not ok(d))  # 일이 00 인 날짜(예: 19460600)도 미상
    old = sum(1 for d in days if ok(d) and int(d) + 300000 <= base)
    assert o["main"]["y30"]["old"] == old and o["main"]["y30"]["unknown"] == unk
    assert sum(c["n"] for c in o["by_dong"].values()) == o["main"]["n"]
    for k in ("y30", "ord"):
        c = o["main"][k]
        assert c["known"] + c["unknown"] == o["main"]["n"]
