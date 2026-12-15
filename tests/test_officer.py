"""담당자 업무 자료(web/data/namgu/officer.json) 검사: 숫자가 입력 자료와 맞고 개인정보가 없는지.

    python -m pytest tests/test_officer.py
자료를 다시 만들려면 node collect/build_officer.js
"""
import csv
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "collect"))

OFF = json.load(open(os.path.join(ROOT, "web", "data", "namgu", "officer.json"), encoding="utf-8"))
RES = json.load(open(os.path.join(ROOT, "web", "data", "namgu", "resident.json"), encoding="utf-8"))
GOSI = json.load(open(os.path.join(ROOT, "web", "data", "namgu", "gosi.json"), encoding="utf-8"))
ROWS = list(csv.DictReader(open(os.path.join(ROOT, "data", "gosi_judge.csv"), encoding="utf-8-sig")))


def uniq_rows():
    seen, out = set(), []
    for r in ROWS:
        k = (r["pilot_zone"], r["pnu"])
        if k not in seen:
            seen.add(k)
            out.append(r)
    return out


def test_mismatch_counts_match_judge_csv():
    rows = uniq_rows()
    for z in OFF["zones"]:
        zr = [r for r in rows if r["pilot_zone"] == z["name"]]
        assert z["parcels"] == len(zr)
        attr_only = {r["pnu"] for r in zr if r["attr_hit"] == "True" and r["shape_hit"] == "False"}
        shape_only = {r["pnu"] for r in zr if r["shape_hit"] == "True" and r["attr_hit"] == "False"}
        assert {p["pnu"] for p in z["attr_only"]} == attr_only
        assert {p["pnu"] for p in z["shape_only"]} == shape_only
        assert z["both"] + len(attr_only) + len(shape_only) + z["unqueried"] == z["parcels"]
    t = OFF["totals"]
    assert t["attr_only"] == sum(len(z["attr_only"]) for z in OFF["zones"])
    assert t["parcels"] == RES["total"]


def test_building_totals_match_screen_counts():
    """공람·통지 목록 동수 = 고시 화면의 대상 + 확인 필요 동수 (구역의 최근 판정 고시 기준)"""
    by_zone = {}
    for g in GOSI:
        if g.get("status") == "판정":
            by_zone[g["zone"]] = g["counts"]["대상"] + g["counts"]["경계선"]
    for z in OFF["zones"]:
        assert z["bldg_total"] == sum(b["n"] for b in z["buildings"])
        assert z["bldg_total"] == by_zone[z["name"]]


def test_no_personal_fields():
    allowed = {"addr", "dong", "jibun", "n", "years", "no_year", "uses", "judge"}
    for z in OFF["zones"]:
        for b in z["buildings"]:
            assert set(b) <= allowed
            assert b["addr"].startswith("대구광역시 남구 ")
    text = json.dumps(OFF, ensure_ascii=False)
    for w in ("소유자", "성명", "owner", "전화"):
        assert w not in text


def test_lookup_index_shares_zones():
    """저촉 확인은 resident.json 필지 색인을 쓴다: 구역 이름이 officer.json 과 같아야 한다"""
    assert [z["name"] for z in RES["zones"]] == [z["name"] for z in OFF["zones"]]
    for z in OFF["zones"]:
        assert z["gosi"] and z["gosi"][0]["date"] == max(g["date"] for g in z["gosi"])
        assert z["gosi"][0]["change"]


def test_jibun_sort_key():
    import subprocess
    out = subprocess.run(["node", "-e", "const {jibunKey}=require('./collect/build_officer.js');"
                          "console.log(['2-1','10','2','산1'].sort((a,b)=>jibunKey(a)-jibunKey(b)).join(','))"],
                         cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    assert out.stdout.strip() == "2,2-1,10,산1"


def test_human_decisions_applied():
    from gosi_second_compare import judge_type
    hum = {r["seq"]: r["value"] for r in csv.DictReader(open(os.path.join(ROOT, "data", "gosi_human.csv"), encoding="utf-8-sig"))}
    assert hum == {"639550": "정정", "640354": "확인 필요"}
    g = {x["id"]: x for x in GOSI}
    for seq, v in hum.items():
        assert g[seq]["change"] == v
        assert g[seq]["human"]["change_type"]["value"] == v
    row = {"변경종류_화면값": "인가", "변경종류_재판독": "실시계획 변경 인가", "변경종류_판정": "애매"}
    assert judge_type(row, "정정", "정정") == ("사람 확정", "사람 확정")
    assert judge_type(row, "정정")[0] == "다름"

def test_team_views_data():
    """팀별 보기: 구역 전체 42 = CSV 행 수, 판정 5, 연혁은 날짜순, 인허가는 구역 필지 안·기간 안만"""
    import json as _j
    L = _j.load(open(os.path.join(ROOT, "web", "data", "namgu", "zones_ledger.json"), encoding="utf-8"))
    assert len(OFF["zones_all"]) == L["total"] == OFF["sources"]["zones_csv"]["rows"]
    assert sum(z["judged"] for z in OFF["zones_all"]) == len(OFF["zones"]) == 5
    assert OFF["base_date"]
    for z in OFF["zones"]:
        ds = [h["date"] for h in z["history"] if h["date"]]
        assert ds == sorted(ds)
        assert z["designated"] == min(h["date"] for h in z["history"] if h["type"] == "지정" and h["date"])
        for h in z["history"]:
            if h["cited"]:
                g = next(x for x in GOSI if x["no"] == h["from"])
                assert " ".join(h["evidence"].split()) in " ".join(g["body"]["text"].split())
        assert len(z["bldgs"]) == z["bldg_total"]
    pm = OFF["sources"]["permits"]
    if pm.get("available"):
        zp = {}
        for r in uniq_rows():
            zp.setdefault(r["pilot_zone"], set()).add(r["jibun"])
        for name, p in OFF["permits"].items():
            assert p["count"] == len(p["items"])
            for it in p["items"]:
                assert it["day"] >= pm["start"] and it["jibun"] in zp[name]
                assert set(it) <= {"addr", "jibun", "judge", "gb", "day", "use", "area", "after"}


def test_history_citation_parse():
    import subprocess
    js = ("const m=require('./collect/build_officer.js');"
          "const t='대구광역시 고시 제2009-42호(2009.03.10.)로 정비구역 지정 고시되고, 대구광역시 고시 제2019-38호(2019.02.28.), "
          "대구광역시 고시 제2020-42호 (2020.03.02.)로 변경지정 고시된';"
          "console.log(JSON.stringify(m.citations(t,'').map(c=>[c.no,c.date,c.type])))")
    out = subprocess.run(["node", "-e", js], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    assert json.loads(out.stdout) == [["대구광역시 고시 제2009-42호", "2009-03-10", "지정"],
                                      ["대구광역시 고시 제2019-38호", "2019-02-28", "변경"],
                                      ["대구광역시 고시 제2020-42호", "2020-03-02", "변경"]]
