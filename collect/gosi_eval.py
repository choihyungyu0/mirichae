"""고시 판독 정답표(data/gosi_gold.csv) 양식 만들기와 정밀도·재현율 평가.

    python collect/gosi_eval.py --template   정답표 양식 만들기 (정답 칸이 하나라도 채워져 있으면 덮어쓰지 않음)
    python collect/gosi_eval.py              정답이 채워진 칸으로 평가 → data/gosi_eval.json

입력: data/gosi_extract.json (node collect/gosi_ai_compare.js 결과: 고시별 참고값과 원문 대조 통과 여부)
정답표 칸: 필드마다 「<필드>_참고」(현재 화면 값), 「<필드>_출처」(AI·규칙·목록), 「<필드>_대조」(원문 대조 통과 O/X), 「<필드>_정답」(사람이 채움)
정답 칸 규칙: 비워 두면 아직 안 본 칸(평가 제외). 고시에 그 값이 없으면 「없음」.
평가 (필드별)
  예측 = 참고값이 있는 칸. 정답과 같으면 맞음, 다르면(정답 「없음」 포함) 틀림
  정밀도 = 맞음 / 예측한 칸, 재현율 = 맞음 / 정답이 「없음」이 아닌 칸
  같다의 기준: same() (공백·괄호·낫표·「번지」·날짜 구분자 차이는 무시)
원문 대조를 통과했는데 정답과 다른 값은 따로 모아 유형을 붙인다 (error_type).
"""
import argparse
import csv
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXTRACT = os.path.join(ROOT, "data", "gosi_extract.json")
GOLD = os.path.join(ROOT, "data", "gosi_gold.csv")
OUT = os.path.join(ROOT, "data", "gosi_eval.json")
FIELDS = [("gosi_no", "고시번호"), ("zone_name", "구역명"), ("change_type", "변경종류"), ("rep_jibun", "대표지번"), ("gosi_date", "고시일")]
NONE = "없음"

for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8")
    except Exception:
        pass


def canon(v):
    """비교용 정규형: 공백·괄호·낫표·가운뎃점 제거, 끝의 「번지」·「일원」 제거, 날짜는 YYYYMMDD"""
    s = str(v or "").strip()
    m = re.fullmatch(r"\s*(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*[.일]?\s*", s)
    if m:
        return "%s%02d%02d" % (m.group(1), int(m.group(2)), int(m.group(3)))
    s = re.sub(r"[\s「」『』()\[\]·ㆍ]", "", s)
    s = re.sub(r"(번지)?(일원)?$", "", s)
    return s


def same(a, b):
    return canon(a) == canon(b) and canon(a) != ""


def error_type(pred, gold):
    """원문 대조 통과 · 정답과 다른 값의 유형"""
    if canon(gold) == canon(NONE):
        return "정답은 값 없음 (원문의 다른 대상을 뽑음)"
    p, g = canon(pred), canon(gold)
    if p and g and (p in g or g in p):
        return "범위 차이 (한쪽이 다른 쪽을 포함)"
    pd, gd = re.findall(r"\d+(?:-\d+)?", p), re.findall(r"\d+(?:-\d+)?", g)
    if pd and gd and pd != gd:
        return "숫자·지번이 다름"
    return "다른 값"


def load_extract():
    with open(EXTRACT, encoding="utf-8") as f:
        return json.load(f)


def template(force=False):
    ex = load_extract()
    if os.path.exists(GOLD) and not force:
        with open(GOLD, encoding="utf-8-sig") as f:
            for r in csv.DictReader(f):
                if any((r.get(lab + "_정답") or "").strip() for _, lab in FIELDS):
                    print("정답이 채워진 칸이 있어 덮어쓰지 않음: " + GOLD)
                    return 1
    cols = ["seq", "제목"]
    for _, lab in FIELDS:
        cols += [lab + "_참고", lab + "_출처", lab + "_대조", lab + "_정답"]
    cols.append("메모")
    with open(GOLD, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        for it in ex["items"]:
            row = {"seq": it["seq"], "제목": it["title"], "메모": ""}
            for key, lab in FIELDS:
                fv = it["fields"][key]
                row[lab + "_참고"] = fv["final"]
                row[lab + "_출처"] = fv["final_by"]
                row[lab + "_대조"] = "O" if fv.get("pass") else "X"
                row[lab + "_정답"] = ""
            w.writerow(row)
    print("양식 저장 %s · 고시 %d건 · 정답 칸 %d개 비어 있음" % (GOLD, len(ex["items"]), len(ex["items"]) * len(FIELDS)))
    return 0


def evaluate(rows):
    """rows: 정답표 행(dict). 필드별 집계와 틀린 값 목록을 돌려준다"""
    res, wrong, passed_wrong = {}, [], []
    for key, lab in FIELDS:
        t = {"filled": 0, "pred": 0, "correct": 0, "gold_has": 0}
        for r in rows:
            gold = (r.get(lab + "_정답") or "").strip()
            if not gold:
                continue
            t["filled"] += 1
            pred = (r.get(lab + "_참고") or "").strip()
            gold_none = canon(gold) == canon(NONE)
            if not gold_none:
                t["gold_has"] += 1
            if not pred:
                if not gold_none:
                    wrong.append({"seq": r["seq"], "field": lab, "pred": "", "gold": gold, "why": "값을 못 뽑음"})
                continue
            t["pred"] += 1
            if not gold_none and same(pred, gold):
                t["correct"] += 1
                continue
            w = {"seq": r["seq"], "field": lab, "pred": pred, "gold": gold, "source": r.get(lab + "_출처", ""), "why": "정답과 다름"}
            wrong.append(w)
            if (r.get(lab + "_대조") or "").strip() == "O":
                passed_wrong.append(dict(w, type=error_type(pred, gold)))
        t["precision"] = round(t["correct"] / t["pred"], 3) if t["pred"] else None
        t["recall"] = round(t["correct"] / t["gold_has"], 3) if t["gold_has"] else None
        res[lab] = t
    return res, wrong, passed_wrong


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--template", action="store_true")
    ap.add_argument("--force", action="store_true", help="정답이 있어도 양식을 새로 만든다")
    a = ap.parse_args()
    if a.template:
        return template(a.force)
    if not os.path.exists(GOLD):
        print("정답표 없음: 먼저 --template")
        return 1
    with open(GOLD, encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    res, wrong, passed_wrong = evaluate(rows)
    filled = sum(t["filled"] for t in res.values())
    print("정답이 채워진 칸 %d / %d" % (filled, len(rows) * len(FIELDS)))
    if not filled:
        print("정답 칸이 비어 있어 평가할 수 없음. data/gosi_gold.csv 의 「_정답」 칸을 채운 뒤 다시 실행")
    print("| 필드 | 정답 칸 | 예측 | 맞음 | 정밀도 | 재현율 |")
    print("|---|---|---|---|---|---|")
    for _, lab in FIELDS:
        t = res[lab]
        f = lambda x: "-" if x is None else "%.1f%%" % (x * 100)
        print("| %s | %d | %d | %d | %s | %s |" % (lab, t["filled"], t["pred"], t["correct"], f(t["precision"]), f(t["recall"])))
    if wrong:
        print("\n틀린 값 %d개" % len(wrong))
        for w in wrong:
            print("  %s %s: 예측 「%s」 정답 「%s」 (%s)" % (w["seq"], w["field"], w["pred"], w["gold"], w["why"]))
    if passed_wrong:
        print("\n원문 대조 통과 · 정답과 다름 %d개" % len(passed_wrong))
        for w in passed_wrong:
            print("  %s %s: 「%s」 → 「%s」 · %s · 출처 %s" % (w["seq"], w["field"], w["pred"], w["gold"], w["type"], w["source"]))
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump({"filled": filled, "fields": res, "wrong": wrong, "passed_but_wrong": passed_wrong}, f, ensure_ascii=False, indent=1)
    print("저장 " + OUT)
    return 0


if __name__ == "__main__":
    sys.exit(main())
