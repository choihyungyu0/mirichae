# -*- coding: utf-8 -*-
"""남구 정비구역 대장 만들기: 남구 재건축재개발현황(남구청) + 전국 도시정비사업 통합 데이터(국토교통부) + 고시 39건 연결

입력: data/extra/대구광역시 남구_재건축재개발현황_*.csv, data/extra/국토교통부_전국 도시정비사업 통합 데이터_*.csv (공공데이터포털 파일데이터)
출력: web/data/namgu/zones_ledger.json, web/data/namgu/gosi.json 의 각 고시에 ledger(구역번호·대표 위치·세대수·추진단계) 붙임
연결은 구역 이름의 핵심어(동·지구 이름)가 고시 제목에 들어 있는지로 한다. 이름이 겹치면 붙이지 않는다.
"""
import csv, glob, io, json, os, re
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def rd(pat):
    f = sorted(glob.glob(os.path.join(ROOT, "data", "extra", pat)))[-1]
    b = open(f, "rb").read()
    for e in ("utf-8-sig", "cp949"):
        try: return os.path.basename(f), list(csv.DictReader(io.StringIO(b.decode(e))))
        except UnicodeDecodeError: pass
def key(name):
    s = re.sub(r"(주택)?\s*(재개발|재건축)정비사업|주택|구역|지구|아파트", "", name).strip()
    return re.sub(r"\s+", "", s)
f1, ng = rd("대구광역시 남구_재건축재개발현황_*.csv")
f2, mo = rd("국토교통부_전국 도시정비사업 통합 데이터_*.csv")
mo = [r for r in mo if r["시도"] == "대구광역시" and r["시군구"] == "남구" and "주거환경개선" not in r["사업유형"]]
zones = []
for r in ng:
    k = key(r["구역명"])
    st = [m for m in mo if key(m["구역명칭"]) == k]
    if not st: st = [m for m in mo if (len(key(m["구역명칭"])) >= 2 and key(m["구역명칭"]) in k) or (len(k) >= 4 and k in key(m["구역명칭"]))]
    m = re.search(r"남구\s+(\S+동)\s+(산?\s?[\d-]+)번지", r["위치"])
    zones.append({"no": re.sub(r"\s+", "", r["구역번호"]).replace("제", "").replace("구역", ""), "kind": r["구분"], "name": r["구역명"].strip(), "key": k,
                  "dong": m.group(1) if m else "", "jibun": m.group(2).replace(" ", "") if m else "", "loc": r["위치"].strip(),
                  "households": int(r["세대수"]) if r["세대수"].strip().isdigit() else None, "note": r["비고"].strip(),
                  "stage": re.sub(r"^\d+\)", "", st[0]["현 사업추진단계"]) if len(st) == 1 else "", "gosi": []})
gp = os.path.join(ROOT, "web", "data", "namgu", "gosi.json")
gosi = json.load(open(gp, encoding="utf-8"))
ALIAS = {"대명3동뉴타운": "대명3동뉴타운", "명덕": "대명2동명덕", "문화지구": "문화", "서봉덕": "서봉덕", "대명4동": "대명4동", "대명6동44": "대명6동44"}
for g in gosi:
    t = re.sub(r"\s+", "", g["title"]); g.pop("ledger", None)
    hit = [z for z in zones if any(a in t and z["key"].startswith(b) for a, b in ALIAS.items())]
    if len(hit) == 1:
        z = hit[0]; z["gosi"].append({"id": g["id"], "no": g["no"], "date": g["date"], "status": g["status"]})
        g["ledger"] = {"no": z["no"], "kind": z["kind"], "name": z["name"], "dong": z["dong"], "jibun": z["jibun"], "households": z["households"], "stage": z["stage"]}
json.dump(gosi, open(gp, "w", encoding="utf-8"), ensure_ascii=False)
out = {"sources": [f1, f2], "total": len(zones), "with_stage": sum(1 for z in zones if z["stage"]), "with_gosi": sum(1 for z in zones if z["gosi"]),
       "gosi_linked": sum(1 for g in gosi if g.get("ledger")), "zones": zones}
json.dump(out, open(os.path.join(ROOT, "web", "data", "namgu", "zones_ledger.json"), "w", encoding="utf-8"), ensure_ascii=False)
print({k: v for k, v in out.items() if k != "zones"})
for z in zones:
    if z["gosi"] or z["stage"]: print(z["no"], z["name"], z["stage"], len(z["gosi"]))
