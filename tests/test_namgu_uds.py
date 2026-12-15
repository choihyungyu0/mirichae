"""남구 주거환경개선지구(UDS100) 필지: 5개 구역 판정과 섞이지 않고, 구역 여부 확인에서 따로 표시되는지"""
import json
import os
import re
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
U = json.load(open(os.path.join(ROOT, "data", "namgu_uds.json"), encoding="utf-8"))
RES = json.load(open(os.path.join(ROOT, "web", "data", "namgu", "resident.json"), encoding="utf-8"))
LABEL = "주거환경개선지구 해당(지구 이름 자료 없음)"


def test_151_parcels_summary():
    g = [p for p in U["parcels"] if any("gosi_zone_parcels" in s for s in p["src"])]
    assert len(g) == 151 and {p["dong"] for p in g} == {"대명동"}
    assert all(p["manage_no"] == ["15000002720000000000UDS1000003003"] for p in g)
    assert sum(p["main_bldg"] for p in g) == 151
    assert len(U["parcels"]) == 152  # 5개 구역 조회에서 나온 대명동 2321-1 하나 더


def test_no_overlap_and_zone_numbers_unchanged():
    assert U["overlap_zone5"] == 0
    assert RES["total"] == 2702 and len(RES["zones"]) == 5
    for d, js in RES["uds"]["parcels"].items():
        assert not set(js) & set(RES["parcels"].get(d, {}))
    assert sum(len(v) for v in RES["uds"]["parcels"].values()) == 152
    assert RES["uds"]["labels"][0] == LABEL


def test_lookup_text_from_gosi_js():
    """gosi.js 의 udsText 를 그대로 꺼내 돌려 본다"""
    src = open(os.path.join(ROOT, "web", "gosi.js"), encoding="utf-8").read()
    fn = re.search(r"  function udsText\(dong, j\) \{.*?\n  \}\n", src, re.S).group(0)
    js = ("var fmt=function(n){return String(n)};var D={res:" + json.dumps({"uds": RES["uds"]}, ensure_ascii=False) +
          ",off:{zones:[1,2,3,4,5]}};" + fn +
          "console.log(JSON.stringify([udsText('대명동','2250-20'),udsText('대명동','1097-1'),udsText('대명동','2321-1')]))")
    out = json.loads(subprocess.check_output(["node", "-e", js], cwd=ROOT, encoding="utf-8"))
    assert out[0] == "5곳에는 없음. " + LABEL
    assert out[1] == ""
    assert out[2].startswith("5곳에는 없음. " + LABEL + " · ") and "2021-367" in out[2]


def test_resident_uses_same_words():
    src = open(os.path.join(ROOT, "web", "resident.js"), encoding="utf-8").read()
    assert 'D.zones.length + "곳에는 없음. " + esc(L.join(" · "))' in src
    assert "D.uds.labels" in src
