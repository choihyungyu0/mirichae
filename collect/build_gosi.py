# -*- coding: utf-8 -*-
"""대구시·남구 고시 목록 → data/gosi.json (판정 대상을 국회 법안에서 고시로 넓히기 위한 첫 단계)

기준: 빼곡남구판 기능명세서 v1.0 (DAT-03, DAT-04, BR-G2)
  입력  : 고시 목록 CSV (기본 ~/Downloads/namgu_gosi_2025-09_2026-11.csv, 첫 인자로 바꿀 수 있음)
          인코딩은 EUC-KR(cp949) 먼저, 안 되면 UTF-8
  BR-G2 : 고시번호에 '남구' OR 기관에 '남구' OR (대구광역시 고시 AND 제목에 대명·봉덕·이천·남구 중 하나)
          '중구 남산동' 같은 오탐을 막으려고 '남산'은 남구 단어로 치지 않는다
  DAT-03: 고시번호+제목이 같으면 한 건으로 (같은 고시가 seq 를 바꿔 다시 게시되는 경우)
  DAT-04: parcels / change_type / evidence 는 첨부(지번조서·도면)를 읽어 채운다. 여기서는 빈 값과
          change_type='확인 필요' 로 둔다 (BR-G1: 지번이 없으면 판정 불가)

열 이름은 목록마다 달라서 후보 이름 중 있는 것을 쓴다 (COLS). 맞는 열이 없으면 무엇이 없는지 알리고 멈춘다.
"""
import csv
import io
import json
import os
import re
import sys

for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8")

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(os.path.dirname(HERE), "data")
DEFAULT_SRC = os.path.join(os.path.expanduser("~"), "Downloads", "namgu_gosi_2025-09_2026-11.csv")
OUT = os.path.join(DATA, "gosi.json")

COLS = {
    "no": ["고시번호", "고시공고번호", "번호", "gosi_no", "no"],
    "date": ["고시일", "고시일자", "게시일", "등록일", "date"],
    "title": ["제목", "고시제목", "title"],
    "org": ["기관", "고시기관", "담당부서", "부서", "org"],
    "seq": ["토지이음seq", "seq", "게시물번호", "글번호", "nttId"],
    "url": ["url", "링크", "주소"],
    "kind": ["구분"],
}
AREA_WORDS = ("대명", "봉덕", "이천", "남구")

# 첫 사례 (사용자 지정). 목록에 같은 고시번호가 있으면 그 줄에 first_case=True 를 붙인다
FIRST_CASE_NO = "대구광역시 고시 제2026-25호"
FIRST_CASE_TITLE = "대명3동 뉴타운 재개발사업 정비기본계획 변경"


def read_rows(path):
    raw = open(path, "rb").read()
    for enc in ("cp949", "utf-8-sig"):
        try:
            text = raw.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    else:
        raise SystemExit("인코딩을 알 수 없음 (cp949·utf-8 모두 실패)")
    return list(csv.DictReader(io.StringIO(text)))


def pick(row, key):
    for c in COLS[key]:
        if c in row and str(row[c]).strip():
            return str(row[c]).strip()
    return ""


def norm_no(no):
    """'대구광역시 고시 제2026 - 25 호' → '대구광역시 고시 제2026-25호'"""
    no = re.sub(r"\s+", " ", no).strip()
    return re.sub(r"제\s*(\d{4})\s*-\s*(\d+)\s*호", r"제\1-\2호", no)


def is_namgu(g):
    """BR-G2"""
    if "남구" in g["no"] or "남구" in g["org"]:
        return True
    daegu = "대구광역시" in g["no"] or "대구광역시" in g["org"]
    return daegu and any(w in g["title"] for w in AREA_WORDS)


def main(src):
    if not os.path.exists(src):
        print(f"고시 목록 없음: {src}")
        return 1
    rows = read_rows(src)
    if not rows:
        print("고시 목록이 비어 있음")
        return 1
    missing = [k for k in ("no", "date", "title") if not any(c in rows[0] for c in COLS[k])]
    if missing:
        print(f"필요한 열을 찾지 못함: {missing}. 목록의 열: {list(rows[0])}")
        return 1

    seen, out, dropped = set(), [], 0
    for r in rows:
        g = {"no": norm_no(pick(r, "no")), "date": pick(r, "date")[:10].replace(".", "-"),
             "title": re.sub(r"\s+", " ", pick(r, "title")), "org": pick(r, "org"),
             "seq": pick(r, "seq"), "url": pick(r, "url"), "kind": pick(r, "kind")}
        key = (g["no"], g["title"])
        if key in seen:
            dropped += 1
            continue
        seen.add(key)
        if not is_namgu(g):
            continue
        g.update({"parcels": [], "change_type": "확인 필요", "evidence": "",
                  "first_case": g["no"] == FIRST_CASE_NO})
        out.append(g)
    out.sort(key=lambda g: g["date"], reverse=True)

    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print(f"목록 {len(rows)}줄, 중복 {dropped}줄 뺌, 남구 해당 {len(out)}건 → {os.path.relpath(OUT, os.path.dirname(HERE))}")
    first = [g for g in out if g["first_case"]]
    print(f"첫 사례 {FIRST_CASE_NO}: " + ("목록에 있음" if first else "목록에 없음 (번호 표기를 확인하세요)"))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else DEFAULT_SRC))
