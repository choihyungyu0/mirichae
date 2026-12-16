"""노후 건축물 후보 목록(web/data/namgu/old_small.json): 기준대로 뽑혔고 건수가 맞는지"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
O = json.load(open(os.path.join(ROOT, "web", "data", "namgu", "old_small.json"), encoding="utf-8"))
RES = json.load(open(os.path.join(ROOT, "web", "data", "namgu", "resident.json"), encoding="utf-8"))


def test_counts_add_up():
    c = O["counts"]
    assert c["no_useapr"] + c["under30"] + c["over30"] == O["total_main"]
    assert c["over30_size_unknown"] + c["over30_too_big"] + c["in_zone5"] + c["candidates"] == c["over30"]
    assert c["candidates"] == len(O["rows"])


def test_rows_meet_rule():
    for r in O["rows"]:
        assert r[6] <= "19961216" and r[8] <= 3 and 0 < r[7] <= 1000 and r[9] >= 30
        assert r[10] == (1 if r[4] in O["multi_uses"] else 0)
        hit = RES["parcels"].get(r[0], {}).get(r[1])
        assert not (hit and min(h[1] for h in hit) == 1)   # 정비구역 5곳 「대상」 필지 건물은 빠짐


def test_screen_says_who_decides():
    src = open(os.path.join(ROOT, "web", "admin.js"), encoding="utf-8").read()
    assert "점검 대상 확정은 건축안전팀" in src and '"/old"' in src
    assert 'href="#/old"' in open(os.path.join(ROOT, "web", "admin.html"), encoding="utf-8").read()


def test_scope_counts():
    """노후 건축물 탭 좁히기 단추 세 범위: 전체 / 다중이용 용도(r[10]) / 다중이용 용도 중 연면적(r[7]) 500㎡ 이상"""
    rows = O["rows"]
    multi = [r for r in rows if r[10] == 1]
    assert len(rows) == 16069
    assert len(multi) == 3625
    assert len([r for r in multi if r[7] >= 500]) == 214
    src = open(os.path.join(ROOT, "web", "admin.js"), encoding="utf-8").read()
    assert "r[10] === 1 && r[7] >= 500" in src and "대구시 긴급 점검과 같은 조건(다중이용, 500㎡ 이상)" in src
