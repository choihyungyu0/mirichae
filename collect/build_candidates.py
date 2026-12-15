"""E. 요건 충족 후보 묶음 탐색 (담당자 내부용, 공개 금지)

블록: 도로로 둘러싸인 블록 자료가 없어 필지 인접 그래프로 대신한다. 도로·구거·하천·철도·제방(선형 지목) 필지를 빼고
      서로 맞닿은(공유 경계 1m 이상, web/data/namgu/boundary.json) 필지끼리 이은 덩어리 하나를 블록 하나로 본다.
블록 값: 면적 = 필지 면적 합 (prescreen.json, 도형 면적), 노후도(동수) = 조례 제3조 제2항 노후 주건축물 / 판정된 주건축물 (미상 제외).
이웃 블록: 같은 선형 필지(도로 등)에 맞닿고 블록 중심이 200m 안인 블록.
묶음: 노후도 높은 블록부터 씨앗으로 삼아, 붙였을 때 노후도가 가장 높아지는 이웃 블록을 하나씩 붙인다(최대 12블록).
      노후도 60% 이상이면서 면적 1만㎡ 이상이 되면 묶음 하나로 세고 그 블록들은 다시 쓰지 않는다.
제외: 기존 정비구역 42곳과 겹치는 블록.
      - 필지 목록이 있는 5곳: 그 필지가 들어 있는 블록
      - 토지이용계획에 정비구역으로 등록된 필지(boundary.json reg, 포함·저촉)가 들어 있는 블록
      - 나머지 37곳은 경계 자료가 없어 대표 지번 필지가 들어 있는 블록과, 중심이 그 필지에서 200m 안인 블록 (근사)
출력: web/data/namgu/candidates.json (블록 단위 도형과 묶음, 필지 단위 도형 없음), data/candidates_summary.json (묶음 수, 동별 개수)
사용: python collect/build_candidates.py
"""
import json
import math
import os
import re
import subprocess
import sys
from collections import Counter, defaultdict

from shapely.geometry import mapping, shape
from shapely.ops import unary_union

for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8")
    except Exception:
        pass
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB = os.path.join(ROOT, "web", "data", "namgu")
LIN = set("도구천철제")
NEAR_M, MAX_BLOCKS, LINE, MIN_AREA = 200.0, 12, 60.0, 10000.0
DONG = {"2720010100": "이천동", "2720010200": "봉덕동", "2720010300": "대명동"}

pre = json.load(open(os.path.join(WEB, "prescreen.json"), encoding="utf-8"))
B = json.load(open(os.path.join(WEB, "boundary.json"), encoding="utf-8"))
off = json.load(open(os.path.join(WEB, "officer.json"), encoding="utf-8"))
status = json.loads(subprocess.check_output(["node", "-e", (
    "const P=require('./web/prescreen.js');const p=require('./web/data/namgu/prescreen.json');"
    "console.log(JSON.stringify(p.bldgs.map(b=>P.oldOf(b,p.base_date).status)))")], cwd=ROOT))
area = {r[0]: r[1] for r in pre["parcels"]}
P = B["parcels"]
n = len(P)
mx, my = 111320.0 * math.cos(math.radians(35.84)), 110540.0
lin = [p[1] in LIN for p in P]

# 블록 = 선형 필지를 뺀 인접 그래프의 덩어리
par = list(range(n))


def f(x):
    while par[x] != x:
        par[x] = par[par[x]]
        x = par[x]
    return x


road_nb = defaultdict(set)  # 선형 필지 → 맞닿은 일반 필지
for i, j, _ in B["adj"]:
    if lin[i] and not lin[j]:
        road_nb[i].add(j)
    elif lin[j] and not lin[i]:
        road_nb[j].add(i)
    elif not lin[i] and not lin[j]:
        par[f(i)] = f(j)
blk_of = {}
members = defaultdict(list)
for i in range(n):
    if not lin[i]:
        r = f(i)
        members[r].append(i)
roots = sorted(members, key=lambda r: P[min(members[r])][0])
bid = {r: k for k, r in enumerate(roots)}
for r, ms in members.items():
    for i in ms:
        blk_of[i] = bid[r]
NB = len(roots)
idx_of = {p[0]: i for i, p in enumerate(P)}

# 블록 값
st_by_pnu = defaultdict(lambda: [0, 0, 0])  # 주건축물, 노후, 판정
house_by_pnu = Counter()  # 주용도 단독주택(01000, 다가구·다중주택 포함) 주건축물
for b, s in zip(pre["bldgs"], status):
    if b[2] != 1:
        continue
    c = st_by_pnu[b[0]]
    c[0] += 1
    if str(b[3]) == "01000":
        house_by_pnu[b[0]] += 1
    if s != "미상":
        c[2] += 1
        if s == "노후":
            c[1] += 1
blk = []
for k, r in enumerate(roots):
    ms = members[r]
    a = sum(area.get(P[i][0], 0) for i in ms)
    cx = sum(P[i][3] * max(area.get(P[i][0], 1), 1) for i in ms) / sum(max(area.get(P[i][0], 1), 1) for i in ms)
    cy = sum(P[i][4] * max(area.get(P[i][0], 1), 1) for i in ms) / sum(max(area.get(P[i][0], 1), 1) for i in ms)
    nb, old, known = (sum(st_by_pnu[P[i][0]][t] for i in ms) for t in range(3))
    dong = Counter(DONG.get(P[i][0][:10], "") for i in ms).most_common(1)[0][0]
    blk.append({"id": k, "parcels": len(ms), "area": a, "x": cx, "y": cy, "bldg": nb, "old": old, "known": known, "dong": dong,
                "house": sum(house_by_pnu[P[i][0]] for i in ms)})

# 이웃 블록
nbr = defaultdict(set)
for rd, ps in road_nb.items():
    bs = {blk_of[i] for i in ps}
    for a in bs:
        for b in bs:
            if a < b and math.hypot((blk[a]["x"] - blk[b]["x"]) * mx, (blk[a]["y"] - blk[b]["y"]) * my) <= NEAR_M:
                nbr[a].add(b)
                nbr[b].add(a)

# 기존 정비구역 42곳 제외
excl = {}
for z in pre["zones"]:
    for p in z["pnus"]:
        if p in idx_of and not lin[idx_of[p]]:
            excl.setdefault(blk_of[idx_of[p]], "정비구역 필지 (" + z["name"] + ")")
for si, regs in B["reg"].items():
    i = int(si)
    if not lin[i] and any(r[1] in ("포함", "저촉") for r in regs):
        excl.setdefault(blk_of[i], "토지이용계획 정비구역 등록 필지")
DONG_CD = {"대명": "2720010300", "봉덕": "2720010200", "이천": "2720010100"}
rep_found, rep_missing, rep_bonbun = 0, [], []
judged = {z["name"] for z in pre["zones"]}
for z in off["zones_all"]:
    if z.get("zone") in judged:
        continue
    m = re.match(r"(산)?(\d+)(?:-(\d+))?", (z.get("jibun") or "").strip())
    cd = next((v for k, v in DONG_CD.items() if (z.get("dong") or "").startswith(k)), None)
    if not m or not cd:
        rep_missing.append(z["no"])
        continue
    pnu = cd + ("2" if m.group(1) else "1") + "%04d%04d" % (int(m.group(2)), int(m.group(3) or 0))
    if pnu not in idx_of:  # 정비 뒤 합병 등으로 지번이 없어졌으면 같은 본번 필지 중 부번이 가장 작은 것
        same = sorted(q for q in idx_of if q[:15] == pnu[:15])
        if not same:
            rep_missing.append(z["no"] + " " + z["dong"] + " " + z["jibun"])
            continue
        pnu = same[0]
        rep_bonbun.append(z["no"])
    rep_found += 1
    i = idx_of[pnu]
    rx, ry = P[i][3], P[i][4]
    if not lin[i]:
        excl.setdefault(blk_of[i], "정비구역 대표 지번 (" + z["no"] + ")")
    for b in blk:
        if math.hypot((b["x"] - rx) * mx, (b["y"] - ry) * my) <= NEAR_M:
            excl.setdefault(b["id"], "정비구역 대표 지번 200m 안 (" + z["no"] + ")")

# 묶음 탐색
pct = lambda o, k: o / k * 100 if k else -1
used = set(excl)
order = sorted((b for b in blk if b["id"] not in used and b["known"] > 0), key=lambda b: (-pct(b["old"], b["known"]), -b["area"]))
groups = []
for s in order:
    if s["id"] in used or pct(s["old"], s["known"]) < LINE:
        continue
    g, a, o, k = [s["id"]], s["area"], s["old"], s["known"]
    while not (a >= MIN_AREA and pct(o, k) >= LINE) and len(g) < MAX_BLOCKS:
        cand = {c for x in g for c in nbr[x]} - set(g) - used
        if not cand:
            break
        c = max(cand, key=lambda c: (pct(o + blk[c]["old"], k + blk[c]["known"]), blk[c]["area"]))
        g.append(c)
        a, o, k = a + blk[c]["area"], o + blk[c]["old"], k + blk[c]["known"]
    if a >= MIN_AREA and pct(o, k) >= LINE:
        used.update(g)
        dong = Counter(blk[x]["dong"] for x in g for _ in range(1)).most_common(1)[0][0]
        groups.append({"id": len(groups) + 1, "blocks": g, "area": round(a), "old": o, "known": k, "pct": round(o / k * 100, 1),
                       "bldg": sum(blk[x]["bldg"] for x in g), "house": sum(blk[x]["house"] for x in g), "dong": dong})

# 블록 도형 (필지를 합쳐 블록 하나로, 필지 도형은 내보내지 않음)
geo = json.load(open(os.path.join(ROOT, "data", "namgu_parcels.geojson"), encoding="utf-8"))
shp = defaultdict(list)
for ft in geo["features"]:
    i = idx_of.get(ft["properties"]["pnu"])
    if i is not None and not lin[i]:
        shp[blk_of[i]].append(shape(ft["geometry"]).buffer(0))


def rnd(c):
    return [round(c[0], 5), round(c[1], 5)] if isinstance(c[0], (int, float)) else [rnd(x) for x in c]


in_group = {x: g["id"] for g in groups for x in g["blocks"]}
feats = []
for b in blk:
    if b["id"] not in shp:
        continue
    gm = unary_union(shp[b["id"]]).buffer(0.00001).buffer(-0.00001).simplify(0.00002)
    if gm.is_empty:
        continue
    mp = mapping(gm)
    feats.append({"id": b["id"], "g": in_group.get(b["id"], 0), "ex": 1 if b["id"] in excl else 0, "dong": b["dong"],
                  "area": round(b["area"]), "bldg": b["bldg"], "old": b["old"], "known": b["known"], "geom": {"type": mp["type"], "coordinates": rnd(mp["coordinates"])}})
by_dong = dict(Counter(g["dong"] for g in groups))
out = {"note": "내부 검토용, 공개 금지", "base_date": pre["base_date"],
       "rule": {"line_pct": LINE, "min_area_m2": MIN_AREA, "near_m": NEAR_M, "max_blocks": MAX_BLOCKS,
                "block": "선형 지목(도·구·천·철·제)을 뺀 필지 인접 그래프의 덩어리", "exclude": "기존 정비구역 42곳 (5곳 필지, 등록 필지, 37곳 대표 지번 200m 근사)"},
       "blocks_total": NB, "blocks_excluded": len(excl), "rep_found": rep_found, "rep_bonbun": rep_bonbun, "rep_missing": rep_missing,
       "groups": groups, "by_dong": by_dong, "blocks": feats}
json.dump(out, open(os.path.join(WEB, "candidates.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
summ = {k: out[k] for k in ("note", "base_date", "rule", "blocks_total", "blocks_excluded", "rep_found", "rep_bonbun", "rep_missing", "by_dong")}
summ["groups"] = len(groups)
json.dump(summ, open(os.path.join(ROOT, "data", "candidates_summary.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("블록", NB, "· 제외", len(excl), "· 대표 지번 찾음", rep_found, "(같은 본번으로 대신", len(rep_bonbun), ") 못 찾음", len(rep_missing), rep_missing)
print("묶음", len(groups), "· 동별", by_dong, "· 묶음 블록 수", Counter(len(g["blocks"]) for g in groups))
print("저장 web/data/namgu/candidates.json", os.path.getsize(os.path.join(WEB, "candidates.json")), "바이트")

# 시연용 가상 구역 (실제 신청 아님), 2026-12-16 조건 바꿈: 대명동 묶음 중
#   구역면적(건물 필지 면적 합) 1.5만~5만㎡, 주건축물 100~300동, 단독주택(주용도 01000, 다가구 포함) 비율 70% 이상, 미상 3동 이상.
#   조건에 맞는 묶음이 없으면 어긋난 조건 수가 가장 적고, 그다음 어긋난 정도(조건 경계에서 벗어난 비율 합)가 가장 작은 묶음.
#   맞는 묶음이 여럿이면 면적이 가장 작은 것
# demo_zone.json 은 공개 화면(사전 검증)이 읽으므로 필지 목록만 넣고 후보 묶음 정보(번호·다른 묶음)는 넣지 않는다
DEMO_LABEL = "시연용 가상 구역(실제 신청 아님)"
DEMO_RULE = {"area": (15000, 50000), "bldg": (100, 300), "house_pct": (70, None), "unknown": (3, None)}


def demo_miss(g):
    v = {"area": g["area"], "bldg": g["bldg"], "house_pct": g["house"] / g["bldg"] * 100 if g["bldg"] else 0, "unknown": g["bldg"] - g["known"]}
    miss = {}
    for k, (lo, hi) in DEMO_RULE.items():
        if lo is not None and v[k] < lo:
            miss[k] = (lo - v[k]) / lo
        elif hi is not None and v[k] > hi:
            miss[k] = (v[k] - hi) / hi
    return v, miss


dm = [(g,) + demo_miss(g) for g in groups if g["dong"] == "대명동"]
ok = [x for x in dm if not x[2]]
demo = [x[0] for x in ok]
if dm:
    pick = min(ok, key=lambda x: x[0]["area"]) if ok else min(dm, key=lambda x: (len(x[2]), sum(x[2].values()), x[0]["area"]))
    d, demo_val, demo_miss_v = pick
    print("가상 구역 조건: 대명동 묶음", len(dm), "· 모두 맞는 묶음", len(ok), "· 고른 묶음 값", {k: round(v, 1) for k, v in demo_val.items()}, "· 어긋난 조건", list(demo_miss_v))
    for k in range(5):
        print("  조건", k, "개 어긋난 묶음", sum(1 for x in dm if len(x[2]) == k))
    base_idx = {i for b in d["blocks"] for i in members[roots[b]]}
    # 도로 넣기: 구역 필지와 맞닿은(공유 경계 1m 이상) 지목 「도」 필지, 그리고 이웃이 모두 구역 필지·넣은 도로인 도로 필지(둘러싸인 것)
    nb_all = defaultdict(set)
    for i, j, _ in B["adj"]:
        nb_all[i].add(j)
        nb_all[j].add(i)
    road_touch = {j for i in base_idx for j in nb_all[i] if P[j][1] == "도" and j not in base_idx}
    inside = base_idx | road_touch
    road_enclosed = set()
    while True:
        add = {j for i in inside for j in nb_all[i] if P[j][1] == "도" and j not in inside and nb_all[j] <= inside}
        if not add:
            break
        road_enclosed |= add
        inside |= add
    pnus = sorted(P[i][0] for i in inside)
    # 도로 필지는 여러 블록을 잇는 긴 필지가 많아(남구에 60만㎡ 넘는 도로 필지도 있음) 통째로 넣으면 면적이 부푼다
    # 그래서 구역 필지 경계에서 바깥으로 ROAD_CLIP m 안쪽에 드는 부분의 비율만 넣는다 (면적·도로 길이에 그 비율을 곱함, 가정)
    ROAD_CLIP = 6.0
    from shapely.affinity import scale as _scale
    kx, ky = 111320.0 * math.cos(math.radians(35.84)), 110540.0
    gm = {ft["properties"]["pnu"]: ft["geometry"] for ft in geo["features"]}
    m = lambda g: _scale(shape(g).buffer(0), xfact=kx, yfact=ky, origin=(0, 0))
    zone_m = unary_union([m(gm[P[i][0]]) for i in base_idx if P[i][0] in gm])
    reg = zone_m.buffer(ROAD_CLIP)
    road_part = {}
    for i in road_touch | road_enclosed:
        q = P[i][0]
        if q not in gm:
            continue
        rg = m(gm[q])
        road_part[q] = round(rg.intersection(reg).area / rg.area, 4) if rg.area > 0 else 0
    json.dump({"name": DEMO_LABEL, "no": "가상", "label": DEMO_LABEL, "demo": True, "base_date": pre["base_date"],
               "rule": "대명동 후보 묶음 중 구역면적(건물 필지) 1.5만~5만㎡, 주건축물 100~300동, 단독주택 비율 70% 이상, 미상 3동 이상 (기존 정비구역 42곳과 겹치지 않음)" + ("" if ok else ", 맞는 묶음이 없어 가장 가까운 묶음, 어긋난 조건: " + ", ".join({"area": "구역면적", "bldg": "주건축물 동수", "house_pct": "단독주택 비율", "unknown": "미상 동수"}[k] for k in demo_miss_v)),
               "road_rule": "구역 필지와 맞닿은(공유 경계 1m 이상) 지목 「도」 필지와, 이웃이 모두 구역 안인 지목 「도」 필지(둘러싸인 도로)를 구역에 넣음",
               "parcels_base": len(base_idx), "road_touch": len(road_touch), "road_enclosed": len(road_enclosed),
               "road_clip_m": ROAD_CLIP, "road_part_rule": "도로 필지는 구역 필지 경계에서 바깥으로 6m 안쪽 부분의 비율만 면적·도로 길이에 넣음 (가정)",
               "road_part": road_part, "pnus": pnus}, open(os.path.join(WEB, "demo_zone.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    print("가상 구역 도로 비율: 합 면적", round(sum(area.get(q, 0) * f for q, f in road_part.items()), 1), "㎡ (통째로면", round(sum(area.get(q, 0) for q in road_part), 1), ")")
    print("가상 구역 도로: 맞닿은 도로 필지", len(road_touch), "· 둘러싸인 도로 필지", len(road_enclosed), "· 필지", len(base_idx), "→", len(pnus))
    print("가상 구역: 묶음", d["id"], "주건축물", d["bldg"], "미상", d["bldg"] - d["known"], "면적", d["area"], "필지", len(pnus), "· 조건 맞는 묶음", [(g["id"], g["bldg"], g["bldg"] - g["known"], g["area"]) for g in demo])
