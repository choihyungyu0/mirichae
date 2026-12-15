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
BEFORE = list(csv.DictReader(open(os.path.join(ROOT, "data", "gosi_judge_before_cnflc.csv"), encoding="utf-8-sig")))
NEIGH = list(csv.DictReader(open(os.path.join(ROOT, "data", "zone_neighbors.csv"), encoding="utf-8-sig")))
INSIDE = list(csv.DictReader(open(os.path.join(ROOT, "data", "zone_touch_inside.csv"), encoding="utf-8-sig")))


def uniq_rows(src=None):
    seen, out = set(), []
    for r in (ROWS if src is None else src):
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
    # 2026-12-16 기준 명문화 뒤 4건 수정(639541·639536·624617·631347)을 더한 값
    assert hum == {"639550": "정정", "640354": "확인 필요", "639541": "인가", "639536": "변경", "624617": "변경", "631347": "변경"}
    g = {x["id"]: x for x in GOSI}
    for seq, v in hum.items():
        assert g[seq]["change"] == v
        assert g[seq]["human"]["change_type"]["value"] == v
    row = {"변경종류_화면값": "인가", "변경종류_재판독": "실시계획 변경 인가", "변경종류_판정": "애매"}
    assert judge_type(row, "정정", "정정") == ("팀 확인", "팀 확인")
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


def test_mismatch_cause():
    """불일치 91필지 원인: 지목 도·구·천 → (다), 겹침 0 → (가), 0 초과 5% 미만 → (나), 나머지 (라)"""
    rows = list(csv.DictReader(open(os.path.join(ROOT, "data", "gosi_mismatch_cause.csv"), encoding="utf-8-sig")))
    assert len(rows) == sum(1 for r in uniq_rows(BEFORE) if r["attr_hit"] == "True" and r["shape_hit"] == "False")
    for r in rows:
        ov = float(r["overlap"]) if r["overlap"] else None
        want = "다" if r["jimok"] in ("도", "구", "천") else ("라" if ov is None else ("가" if ov == 0 else ("나" if ov < OFF["min_overlap"] else "라")))
        assert r["cause"] == want


def test_stage_single():
    """사업 단계는 한 값. 원문 근거가 있으면 그 문구가 고시 제목·본문에 있어야 함"""
    for z in OFF["zones"]:
        f = z["stage_final"]
        assert f["value"] and "," not in f["value"]
        if f["evidence"]:
            g = next(x for x in GOSI if f["source"].startswith(x["no"]))
            assert f["evidence"] in g["title"] + " " + g["body"]["text"]
    d3 = next(z for z in OFF["zones"] if z["name"].startswith("대명3동"))
    assert d3["stage_final"]["value"] == "준공"


def test_wording():
    src = open(os.path.join(ROOT, "web", "gosi.js"), encoding="utf-8").read()
    for w in ("담당자 확정", "공람", "통지", "제15조"):
        assert w not in src


def test_mismatch_landuse_columns():
    """gosi_mismatch.csv: 91필지 모두 원인(mismatch_cause 그대로)·저촉 구분·등록일·관리번호. (가)만 세분, 순서대로 하나"""
    m = list(csv.DictReader(open(os.path.join(ROOT, "data", "gosi_mismatch.csv"), encoding="utf-8-sig")))
    c = {(r["pilot_zone"], r["pnu"]): r for r in csv.DictReader(open(os.path.join(ROOT, "data", "gosi_mismatch_cause.csv"), encoding="utf-8-sig"))}
    assert len(m) == len(c) == sum(1 for r in uniq_rows(BEFORE) if r["attr_hit"] == "True" and r["shape_hit"] == "False")
    for r in m:
        assert r["cause"] == c[(r["pilot_zone"], r["pnu"])]["cause"]
        assert {"cnflc_nm", "regist_dt", "manage_no", "landuse_regist_dt"} <= set(r)
        nm = [x for x in r["cnflc_nm"].split(";") if x]
        if r["cause"] != "가":
            assert r["sub_zero"] == ""
            continue
        if nm and all(x == "접함" for x in nm):
            assert r["sub_zero"] == "접함"
        elif not nm and r["other_manage_no"]:
            assert r["sub_zero"] == "다른 구역 관리번호"
        elif nm and r["landuse_regist_dt"] > r["zone_gosi_date"]:
            assert r["sub_zero"] == "등록일 뒤"
        else:
            assert r["sub_zero"] == "그 밖"


def test_cnflc_groups():
    """접함 반영: 필지 넷. 구역 필지 + 이웃 필지 = 이전 판정 필지, 대상 = 포함·저촉 + 도형 안"""
    b, k, n, i = uniq_rows(BEFORE), uniq_rows(), uniq_rows(NEIGH), uniq_rows(INSIDE)
    assert len(k) + len(n) + len(i) == len(b)
    for r in i:
        assert r["group"] == "접함·도형 안" and r["cnflc"] == "접함만" and r["shape_hit"] == "True"
    for r in k:
        inc = r["cnflc"] == "포함·저촉"
        assert (r["attr_hit"] == "True") == inc
        assert (r["judge"] == "대상") == (inc and r["shape_hit"] == "True")
        assert r["group"] in ("일치", "포함·도형 밖", "도형만")
    for r in n:
        assert r["group"] == "이웃 필지" and r["cnflc"] == "접함만" and r["shape_hit"] == "False"
    t = OFF["totals"]
    assert t["parcels"] == len(k) and t["neighbors"] == len(n) and t["touch_in"] == len(i)
    for z in OFF["zones"]:
        assert z["before"]["parcels"] == z["parcels"] + len(z["neighbors"]) + len(z["touch_in"])
        assert all(p["group"] in ("포함·도형 밖",) for p in z["attr_only"])
        assert all(p["group"] in ("접함·도형 안", "도형만") for p in z["shape_only"])
