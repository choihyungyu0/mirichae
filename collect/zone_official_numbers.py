"""남구 정비구역 5곳 지정·변경 고시(본문·첨부 PDF)에서 공식 수치 문장 찾기 → data/zone_official.json

입력: data/zone_attach.json, data/gosi_raw/zone_attach/ (python collect/fetch_zone_attach.py 로 받은 PDF, 저장소에 올리지 않음)
읽기: PDF 글자층 (PyMuPDF). 17개 PDF 모두 글자층이 있어 OCR(collect/gosi_ocr.py 경로)은 쓰지 않았다. 도면(결정도) PDF 는 건너뛴다
찾는 문단 (글자 그대로, 공백만 한 칸으로):
  area   「정비구역의 위치 및 면적」 표
  bldg   「건축물의 정비·개량에 관한 계획」 표 (계·존치·개수·철거 후 신축·철거 이주 동수)
  hhld   「주택수급에 관한 사항」 표 (현재 세대수·계획 세대수) 또는 「기존 : n세대」
  old    「노후」가 든 문장
  dens   「호수밀도」가 든 문장
사용: python collect/zone_official_numbers.py
"""
import json
import os
import re
import sys

import fitz

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.stdout.reconfigure(encoding="utf-8")
PAT = {
    "area": re.compile(r"정비구역의\s*위치\s*및\s*면적.{0,260}"),
    "bldg": re.compile(r"정\s*비\s*개\s*량\s*계\s*획.{0,330}"),
    "hhld": re.compile(r"(?:현재\s*세대수.{0,200}|기존\s*:\s*[\d,]+\s*세대)"),
    "old": re.compile(r".{0,80}노후.{0,80}"),
    "dens": re.compile(r".{0,80}호수\s*밀도.{0,80}"),
}


def main():
    A = json.load(open(os.path.join(ROOT, "data", "zone_attach.json"), encoding="utf-8"))
    out = {}
    for no, r in A.items():
        rec = {"zone": r["zone"], "zone_no": r["zone_no"], "date": r["date"], "type": r["type"], "seq": r["seq"], "files": [f["name"] for f in r["files"]], "found": []}
        srcs = [("본문", 0, r.get("body") or "")]
        for f in r["files"]:
            if "결정도" in f["name"]:
                continue
            for i, p in enumerate(fitz.open(os.path.join(ROOT, f["path"]))):
                srcs.append((f["name"], i + 1, p.get_text()))
        for name, page, text in srcs:
            t = re.sub(r"\s+", " ", text)
            for k, pat in PAT.items():
                for m in pat.finditer(t):
                    rec["found"].append({"kind": k, "file": name, "page": page, "text": m.group(0).strip()})
        out[no] = rec
    json.dump(out, open(os.path.join(ROOT, "data", "zone_official.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    for no, r in out.items():
        c = {k: sum(1 for x in r["found"] if x["kind"] == k) for k in PAT}
        print(r["zone_no"], no, r["type"], c)


if __name__ == "__main__":
    main()
