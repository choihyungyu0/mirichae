# -*- coding: utf-8 -*-
"""건축HUB 추가 자료(철거멸실관리대장·총괄표제부)를 화면용으로 요약: web/data/namgu/extra.json, gosi.json 의 demol 칸
PNU = 시군구5 + 법정동5 + (platGbCd+1) + 번4 + 지4. 철거 날짜는 철거시작일, 없으면 종료일·멸실일."""
import collections, csv, json, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = lambda *p: os.path.join(ROOT, *p)
def pnu(x): return str(x["sigunguCd"]) + str(x["bjdongCd"]) + str(int(x.get("platGbCd") or 0) + 1) + str(x["bun"]).zfill(4) + str(x["ji"]).zfill(4)
def year(x):
    for k in ("demolStrtDay", "demolEndDay", "demolExtngDay"):
        v = str(x.get(k) or "").strip()
        if len(v) >= 4 and v[:4].isdigit() and 1990 <= int(v[:4]) <= 2026: return int(v[:4])
    return None
dem = json.load(open(D("data", "extra_demolition_남구.json"), encoding="utf-8"))["items"]
rec = json.load(open(D("data", "extra_recap_남구.json"), encoding="utf-8"))["items"]
bld = list(csv.DictReader(open(D("data", "buildings_남구.csv"), encoding="utf-8-sig")))
by = collections.defaultdict(list)
for x in dem: by[pnu(x)].append(x)
bp = collections.Counter(b["pnu"] for b in bld)
rp = {pnu(x) for x in rec}
yr = collections.Counter(year(x) for x in dem if year(x))
zp = collections.defaultdict(set)
for r in csv.DictReader(open(D("data", "gosi_zone_parcels.csv"), encoding="utf-8-sig")): zp[r["pilot_gosi"]].add(r["pnu"])
gp = D("web", "data", "namgu", "gosi.json"); gosi = json.load(open(gp, encoding="utf-8")); zones = {}
for g in gosi:
    g.pop("demol", None)
    if g["no"] in zp:
        hit = [x for p in zp[g["no"]] for x in by.get(p, [])]; ys = sorted(y for y in map(year, hit) if y)
        g["demol"] = {"count": len(hit), "parcels": sum(1 for p in zp[g["no"]] if p in by), "zone_parcels": len(zp[g["no"]]), "from": ys[0] if ys else None, "to": ys[-1] if ys else None}
        zones[g["no"]] = g["demol"]
json.dump(gosi, open(gp, "w", encoding="utf-8"), ensure_ascii=False)
out = {"demolition": {"rows": len(dem), "parcels": len(by), "parcels_with_building": sum(1 for p in by if p in bp),
                      "year_from": min(yr), "year_to": max(yr), "by_period": {"2002~2009": sum(v for y, v in yr.items() if y <= 2009), "2010~2014": sum(v for y, v in yr.items() if 2010 <= y <= 2014), "2015~": sum(v for y, v in yr.items() if y >= 2015)}, "zones": zones},
       "recap": {"rows": len(rec), "parcels": len(rp), "parcels_in_buildings": sum(1 for p in rp if p in bp), "buildings_on_recap": sum(bp[p] for p in rp if p in bp),
                 "unmatched_dong_on_recap": sum(1 for b in bld if b["pnu"] in rp and b.get("reg_flag") == "REG_PARCEL")},
       "mtnchk": {"rows": 0, "note": "활용 신청 미승인(HTTP 403)"}}
json.dump(out, open(D("web", "data", "namgu", "extra.json"), "w", encoding="utf-8"), ensure_ascii=False)
print(json.dumps(out, ensure_ascii=False))
