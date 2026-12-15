"""부산 수영1·부민3 외부 검증 결과(data/busan_more.json)가 스스로 맞는지"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
R = json.load(open(os.path.join(ROOT, "data", "busan_more.json"), encoding="utf-8"))
G = json.load(open(os.path.join(ROOT, "data", "busan_gamman2.json"), encoding="utf-8"))


def test_counts_add_up():
    for z in R["zones"]:
        p = z["parcels"]
        assert p["include"] + p["touch"] == p["all"] == len(z["zone_pnus"])
        assert z["area_m2"]["include"] <= z["area_m2"]["all"]
        assert z["main_bldg"]["include"] <= z["main_bldg"]["all"]
        # 2021 기준은 그 뒤 사용승인된 건물을 뺀 값
        assert z["stats"]["2021-06-11"]["all"]["main"] == z["main_bldg"]["all"] - z["after_2021_useapr"]


def test_codes_and_unknowns_stated():
    codes = {z["key"]: z["code"] for z in R["zones"]}
    assert codes == {"suyeong1": ["UDR100"], "bumin3": ["UDT100"]}
    assert R["score"].startswith("구간표 없음") and R["demolished"].startswith("조회 불가, 미집계")


def test_gamman2_same_after_udr100():
    """UDR100 을 더해 다시 조회해도 감만2 값은 처음과 같다"""
    assert G["zone_parcels"] == 516 and G["by_cnflc"]["1"]["main_bldg"] == 227 and G["by_cnflc"]["1"]["area_m2"] == 51055.2
