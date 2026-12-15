"""E. 요건 충족 후보 묶음 (collect/build_candidates.py): 내부 검토용 표시, 요건, 기존 정비구역 제외, 블록 단위 도형만"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
C = json.load(open(os.path.join(ROOT, "web", "data", "namgu", "candidates.json"), encoding="utf-8"))
S = json.load(open(os.path.join(ROOT, "data", "candidates_summary.json"), encoding="utf-8"))


def test_groups_meet_rule():
    blk = {b["id"]: b for b in C["blocks"]}
    assert C["note"] == "내부 검토용, 공개 금지"
    seen = set()
    for g in C["groups"]:
        assert g["area"] >= 10000 and g["pct"] >= 60
        assert abs(sum(blk[x]["area"] for x in g["blocks"]) - g["area"]) <= len(g["blocks"])
        assert sum(blk[x]["old"] for x in g["blocks"]) == g["old"] and sum(blk[x]["known"] for x in g["blocks"]) == g["known"]
        assert not any(blk[x]["ex"] for x in g["blocks"])  # 기존 정비구역과 겹치는 블록 없음
        assert not (seen & set(g["blocks"]))  # 묶음끼리 겹치지 않음
        seen |= set(g["blocks"])
    assert S["groups"] == len(C["groups"]) and sum(S["by_dong"].values()) == len(C["groups"])


def test_zone_parcels_excluded_and_no_parcel_geometry():
    assert all(set(b) == {"id", "g", "ex", "dong", "area", "bldg", "old", "known", "geom"} for b in C["blocks"])
    assert "pnu" not in json.dumps(C)
    pre = json.load(open(os.path.join(ROOT, "web", "data", "namgu", "prescreen.json"), encoding="utf-8"))
    assert len(C["blocks"]) <= C["blocks_total"] and C["blocks_excluded"] > 0 and pre["zones"]


def test_internal_only():
    gosi = open(os.path.join(ROOT, "web", "gosi.js"), encoding="utf-8").read()
    assert "내부 검토용, 공개 금지" in gosi
    for f in os.listdir(os.path.join(ROOT, "web")):
        if f.endswith((".js", ".html")) and f not in ("gosi.js",):
            assert "candidates.json" not in open(os.path.join(ROOT, "web", f), encoding="utf-8").read(), f
