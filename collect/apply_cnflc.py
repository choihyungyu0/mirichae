"""토지이용계획의 포함·저촉·접함 구분을 판정에 반영한다 (gosi_judge.csv 를 고쳐 쓰고 이웃 필지를 따로 둔다)

    python collect/landuse_cnflc.py query      # 먼저: data/zone_landuse_cnflc.csv (판정 필지 전체 재조회)
    python collect/apply_cnflc.py

속성 기준을 「구역 대표 관리번호로 포함·저촉 등록」으로 좁힌다 (전에는 접함 줄도 속성 있음으로 셌다).
필지 넷:
  일치          : 포함·저촉 등록 + 도형 안 (겹침 5% 이상)          → 대상
  포함·도형 밖  : 포함·저촉 등록 + 도형 밖                          → 확인 필요 (불일치)
  접함·도형 안  : 대표 관리번호 줄이 접함뿐 + 도형 안               → 구역 필지에서 빼고 확인 필요로 data/zone_touch_inside.csv 로 (「등록은 접함, 도형은 구역 안」)
  이웃 필지     : 대표 관리번호 줄이 접함뿐 + 도형 밖               → 구역 필지에서 빼고 data/zone_neighbors.csv 로
대표 관리번호 줄이 아예 없고 도형 안이면 전처럼 「도형만」(확인 필요).
다른 정비구역 관리번호로 포함·저촉 등록된 필지는 other_in 열에 그 관리번호를 적는다.

이전 판정 파일(접함 반영 전)은 data/gosi_judge_before_cnflc.csv 로 한 번만 남기고, 다시 돌리면 그 파일에서 다시 만든다 (몇 번 돌려도 같은 결과).
"""
import csv
import os
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from mismatch_landuse import rep_manage_nos  # noqa: E402

for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(HERE)
DATA = os.path.join(ROOT, "data")
JUDGE = os.path.join(DATA, "gosi_judge.csv")
BEFORE = os.path.join(DATA, "gosi_judge_before_cnflc.csv")
NEIGH = os.path.join(DATA, "zone_neighbors.csv")
INSIDE = os.path.join(DATA, "zone_touch_inside.csv")
IN_NM = ("포함", "저촉")


def main():
    if not os.path.exists(BEFORE):
        shutil.copyfile(JUDGE, BEFORE)
    rows = list(csv.DictReader(open(BEFORE, encoding="utf-8-sig")))
    lu = {}
    for r in csv.DictReader(open(os.path.join(DATA, "zone_landuse_cnflc.csv"), encoding="utf-8-sig")):
        lu.setdefault(r["pnu"], []).append(r)
    ok = {r["pnu"] for r in csv.DictReader(open(os.path.join(DATA, "zone_landuse_cnflc_log.csv"), encoding="utf-8-sig")) if r["status"] == "ok"}
    miss = sorted({r["pnu"] for r in rows} - ok)
    if miss:
        raise SystemExit(f"재조회 안 된 필지 {len(miss)}곳: landuse_cnflc.py query 를 먼저 끝내야 함")
    rep = rep_manage_nos()
    keep, neigh, inside = [], [], []
    for r in rows:
        z, pnu = r["pilot_zone"], r["pnu"]
        mine = [x for x in lu.get(pnu, []) if x["manage_no"] in rep[z]]
        other_in = [x["manage_no"] for x in lu.get(pnu, []) if x["manage_no"] not in rep[z] and x["cnflc_nm"] in IN_NM]
        inc = any(x["cnflc_nm"] in IN_NM for x in mine)
        touch = bool(mine) and not inc
        shp = r["shape_hit"] == "True"
        cn = "포함·저촉" if inc else ("접함만" if touch else "없음")
        if shp and inc:
            grp = "일치"
        elif inc:
            grp = "포함·도형 밖"
        elif touch and shp:
            grp = "접함·도형 안"
        elif touch:
            grp = "이웃 필지"
        elif shp:
            grp = "도형만"
        else:
            grp = "해당 없음"
        out = dict(r)
        out.update({"attr_hit": str(inc), "cnflc": cn, "group": grp, "other_in": ";".join(other_in),
                    "regist_dt": min((x["regist_dt"] for x in mine if x["regist_dt"]), default="")})
        if grp in ("이웃 필지", "해당 없음"):
            neigh.append(out)
            continue
        if grp == "접함·도형 안":
            out["judge"], out["judge_label"] = "확인 필요", "확인 필요"
            inside.append(out)
            continue
        out["judge"] = "대상" if grp == "일치" else "확인 필요"
        out["judge_label"] = out["judge"] + (f" · {r['pending']}" if r.get("pending") else "")
        keep.append(out)
    for path, data in ((JUDGE, keep), (NEIGH, neigh), (INSIDE, inside)):
        with open(path, "w", encoding="utf-8-sig", newline="") as f:
            w = csv.DictWriter(f, fieldnames=list(keep[0].keys()))
            w.writeheader()
            w.writerows(data)

    def uniq(L):
        s, o = set(), []
        for r in L:
            if (r["pilot_zone"], r["pnu"]) not in s:
                s.add((r["pilot_zone"], r["pnu"]))
                o.append(r)
        return o
    u_before, u_keep, u_neigh, u_in = uniq(rows), uniq(keep), uniq(neigh), uniq(inside)
    zs = list(dict.fromkeys(r["pilot_zone"] for r in u_before))
    G = ["일치", "포함·도형 밖", "접함·도형 안", "이웃 필지", "도형만", "해당 없음"]
    print("| 구역 | 이전 필지 | " + " | ".join(G) + " | 다른 구역에 포함 |")
    print("|---|---|" + "---|" * len(G) + "---|")
    allu = u_keep + u_neigh + u_in
    for zn in zs + ["합계"]:
        L = [r for r in allu if zn == "합계" or r["pilot_zone"] == zn]
        print(f"| {zn} | {len(L):,} | " + " | ".join(f"{sum(r['group'] == g for r in L):,}" for g in G) + f" | {sum(1 for r in L if r['other_in']):,} |")
    print(f"저장 data/gosi_judge.csv {len(keep)}줄 (필지 {len(u_keep)}), data/zone_neighbors.csv {len(neigh)}줄 (필지 {len(u_neigh)}), data/zone_touch_inside.csv {len(inside)}줄 (필지 {len(u_in)}), "
          f"이전 판정 data/gosi_judge_before_cnflc.csv {len(rows)}줄")


if __name__ == "__main__":
    main()
