"""고시문 PDF 3건 OCR 판독 경로 → data/gosi_ocr.json, 기존 추출값 근거 문구 대조.

    python collect/gosi_ocr.py               OCR 실행 + 대조 (Tesseract kor 필요)
    python collect/gosi_ocr.py --text-layer  OCR 없이 PDF 글자층으로 같은 대조만 (참고용, 파일 저장 안 함)

입력: data/gosi_raw/{2025-184,2026-25,2026-169}.pdf (저장소에 올리지 않는 원본), data/gosi_sources.json (고시번호 → seq),
      data/gosi_extract.json (node collect/gosi_ai_compare.js 결과: 고시별 참고값과 근거 문구)
렌더링: 200dpi. PyMuPDF(fitz)를 먼저 쓰고, 불러오지 못하면(예: Windows 애플리케이션 제어가 DLL 차단) pypdfium2.
OCR: Tesseract 한국어(kor), --psm 6. 실행 파일은 PATH 또는 C:\\Program Files\\Tesseract-OCR.
     pytesseract 대신 직접 실행한다 (한글 경로에서 pytesseract 가 실패, Tess 클래스 설명).
     kor 학습 데이터는 기본 tessdata, TESSDATA_PREFIX, %LOCALAPPDATA%\\tessdata 순서로 찾는다.
표: pdfplumber 로 찾은 표 영역은 OCR이 깨지므로 이미지에서 흰색으로 지우고 「표 미지원」으로 센다.
    근거 문구가 PDF 글자층에서 표 안에서만 나오면 그 값은 「표 미지원」으로 대조에서 뺀다.
대조: 공백을 모두 지운 뒤 근거 문구가 OCR 글에 그대로 있으면 「일치」, 근거는 없고 값만 있으면 「값만 일치」, 둘 다 없으면 「불일치」.
      고시일은 2026-09-21 / 2026년 9월 21일 / 2026. 9. 21. 처럼 표기만 다른 것도 같은 날로 본다.
"""
import argparse
import datetime
import json
import os
import re
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "gosi_raw")
OUT = os.path.join(ROOT, "data", "gosi_ocr.json")
DPI = 200
PSM = 6
TARGETS = ["2025-184", "2026-25", "2026-169"]
FIELDS = [("gosi_no", "고시번호"), ("zone_name", "구역명"), ("change_type", "변경 종류"), ("rep_jibun", "대표 지번"), ("gosi_date", "고시일")]
TABLE = "표 미지원"
INSTALL = """Tesseract 또는 한국어 학습 데이터(kor)가 없습니다. 설치 방법:
  1) winget install -e --id UB-Mannheim.TesseractOCR
  2) 관리자 PowerShell: Invoke-WebRequest https://github.com/tesseract-ocr/tessdata/raw/main/kor.traineddata -OutFile "C:\\Program Files\\Tesseract-OCR\\tessdata\\kor.traineddata"
     (관리자 권한이 없으면 -OutFile "$env:LOCALAPPDATA\\tessdata\\kor.traineddata", 폴더를 먼저 만든다)
  확인: & "C:\\Program Files\\Tesseract-OCR\\tesseract.exe" --list-langs  (kor 가 보이면 됨)"""

for _s in (sys.stdout, sys.stderr):
    try:
        _s.reconfigure(encoding="utf-8")
    except Exception:
        pass


# ---------------------------------------------------------------- 대조 함수 (tests/test_gosi_ocr.py)
def squash(s):
    return re.sub(r"\s+", "", str(s or ""))


def contains(text, quote):
    """공백을 무시하고 text 안에 quote 가 그대로 있는가"""
    q = squash(quote)
    return bool(q) and q in squash(text)


def date_in(text, ymd):
    """ymd(YYYY-MM-DD) 날짜가 표기만 달리해 text 에 있는가 (0 채움·년월일·점·하이픈 허용)"""
    m = re.fullmatch(r"(\d{4})-(\d{1,2})-(\d{1,2})", str(ymd or "").strip())
    if not m:
        return False
    y, mo, d = m.group(1), int(m.group(2)), int(m.group(3))
    sep = r"\s*(?:[-./]|년|월)\s*"
    pat = y + sep + r"0?" + str(mo) + sep + r"0?" + str(d) + r"(?!\d)"
    return re.search(pat, str(text or "")) is not None


def match_value(field, value, evidence, text):
    """한 값의 대조 결과: 일치 / 값만 일치 / 불일치 / 값 없음"""
    if not value:
        return "값 없음"
    if field == "gosi_date":
        return "일치" if date_in(text, value) else "불일치"
    if evidence and contains(text, evidence):
        return "일치"
    if contains(text, value):
        return "일치" if not evidence or field == "gosi_no" else "값만 일치"
    return "불일치"


def in_boxes(x0, top, x1, bottom, boxes, pad=1.0):
    """글자 상자가 표 영역 가운데 하나 안에 있는가 (pt 좌표)"""
    cx, cy = (x0 + x1) / 2, (top + bottom) / 2
    return any(b[0] - pad <= cx <= b[2] + pad and b[1] - pad <= cy <= b[3] + pad for b in boxes)


def only_in_tables(chars_outside, chars_inside, evidence):
    """근거 문구가 표 밖 글에는 없고 표 안 글에만 있으면 True → 표 미지원"""
    return bool(evidence) and not contains(chars_outside, evidence) and contains(chars_inside, evidence)


# ---------------------------------------------------------------- PDF · OCR
def render_pages(path):
    """200dpi PIL 이미지 목록과 사용한 렌더러 이름"""
    try:
        import fitz  # PyMuPDF
        doc = fitz.open(path)
        from PIL import Image
        imgs = []
        for p in doc:
            pm = p.get_pixmap(dpi=DPI)
            imgs.append(Image.frombytes("RGB", (pm.width, pm.height), pm.samples))
        return imgs, "PyMuPDF " + fitz.VersionBind
    except Exception as e:  # DLL 차단 등
        why = type(e).__name__
    import pypdfium2 as pdfium
    doc = pdfium.PdfDocument(path)
    return [doc[i].render(scale=DPI / 72).to_pil().convert("RGB") for i in range(len(doc))], "pypdfium2 (PyMuPDF 불러오기 실패: " + why + ")"


def page_layout(path):
    """쪽별 표 영역(pt)과 글자층 글 (표 밖 / 표 안)"""
    import pdfplumber
    out = []
    with pdfplumber.open(path) as pdf:
        for pg in pdf.pages:
            boxes = [tuple(t.bbox) for t in pg.find_tables()]
            outside = pg.filter(lambda o: o.get("object_type") != "char" or not in_boxes(o["x0"], o["top"], o["x1"], o["bottom"], boxes))
            inside = pg.filter(lambda o: o.get("object_type") != "char" or in_boxes(o["x0"], o["top"], o["x1"], o["bottom"], boxes))
            out.append({"boxes": boxes, "outside": outside.extract_text() or "", "inside": inside.extract_text() or "", "width": pg.width})
    return out


def find_tesseract():
    exe = shutil.which("tesseract")
    if not exe:
        p = r"C:\Program Files\Tesseract-OCR\tesseract.exe"
        exe = p if os.path.exists(p) else None
    if not exe:
        return None, "실행 파일 없음"
    # kor 를 찾을 곳: 기본 tessdata → TESSDATA_PREFIX → %LOCALAPPDATA%\tessdata (관리자 권한 없이 받은 경우)
    dirs = [""] + [d for d in (os.environ.get("TESSDATA_PREFIX"), os.path.join(os.environ.get("LOCALAPPDATA", ""), "tessdata")) if d and os.path.isdir(d)]
    for d in dirs:
        try:
            raw = subprocess.run([exe] + (["--tessdata-dir", d] if d else []) + ["--list-langs"], capture_output=True, timeout=30).stdout
        except Exception:
            continue
        if "kor" in raw.decode("utf-8", errors="replace").split():
            ver = subprocess.run([exe, "--version"], capture_output=True, timeout=30).stdout.decode("utf-8", errors="replace").split("\n")[0].strip()
            return Tess(exe, d), ver
    return None, "kor 학습 데이터 없음"


class Tess:
    """Tesseract 를 직접 실행한다. 이미지는 표준 입력(PNG), 글은 표준 출력(UTF-8).
    pytesseract 는 Windows 에서 설정의 따옴표를 그대로 넘기고 오류 출력을 UTF-8로만 읽어, 한글이 든 경로(사용자 폴더·임시 폴더)에서 실패한다."""

    def __init__(self, exe, tessdata):
        self.exe, self.tessdata = exe, tessdata

    def image_to_string(self, img, lang="kor", psm=PSM):
        import io
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        cmd = [self.exe, "stdin", "stdout", "-l", lang, "--psm", str(psm)] + (["--tessdata-dir", self.tessdata] if self.tessdata else [])
        r = subprocess.run(cmd, input=buf.getvalue(), capture_output=True, timeout=600)
        if r.returncode != 0:
            raise RuntimeError("tesseract 실패 %d: %s" % (r.returncode, r.stderr.decode("utf-8", errors="replace")[:200]))
        return r.stdout.decode("utf-8", errors="replace")


def blank_tables(img, boxes, page_width):
    from PIL import ImageDraw
    k = img.width / page_width
    im = img.copy()
    dr = ImageDraw.Draw(im)
    for b in boxes:
        dr.rectangle([b[0] * k - 2, b[1] * k - 2, b[2] * k + 2, b[3] * k + 2], fill="white")
    return im


# ---------------------------------------------------------------- 대조
def load_targets():
    with open(os.path.join(ROOT, "data", "gosi_sources.json"), encoding="utf-8") as f:
        src = json.load(f)
    with open(os.path.join(ROOT, "data", "gosi_extract.json"), encoding="utf-8") as f:
        ex = {it["seq"]: it for it in json.load(f)["items"]}
    seq = {}
    for no, v in src.items():
        m = re.search(r"제(\d{4}-\d+)호", no)
        if m:
            seq[m.group(1)] = v["seq"]
    return seq, ex


def compare(name, item, pages_text, layout):
    """한 고시의 5개 값 대조 행"""
    outside = "\n".join(p["outside"] for p in layout)
    inside = "\n".join(p["inside"] for p in layout)
    rows = []
    for key, lab in FIELDS:
        fv = item["fields"][key]
        value, ev = fv["final"], fv["evidence"] or fv["final"]
        if key not in ("gosi_no", "gosi_date") and only_in_tables(outside, inside, ev):
            res = TABLE
        else:
            res = match_value(key, value, ev, pages_text)
        rows.append({"pdf": name, "seq": item["seq"], "field": lab, "value": value, "evidence": ev, "source": fv["final_by"], "result": res})
    return rows


def summarize(rows):
    c = {}
    for r in rows:
        c[r["result"]] = c.get(r["result"], 0) + 1
    checked = [r for r in rows if r["result"] not in (TABLE, "값 없음")]
    return {"values": len(rows), "checked": len(checked), "match": c.get("일치", 0), "value_only": c.get("값만 일치", 0),
            "mismatch": c.get("불일치", 0), "table_excluded": c.get(TABLE, 0), "no_value": c.get("값 없음", 0)}


def print_table(rows, summ, tables_total):
    print("| PDF | 필드 | 값 | 출처 | 결과 |")
    print("|---|---|---|---|---|")
    for r in rows:
        print("| %s | %s | %s | %s | %s |" % (r["pdf"], r["field"], r["value"] or "(없음)", r["source"], r["result"]))
    print("값 %(values)d개 · 대조 %(checked)d개 · 일치 %(match)d · 값만 일치 %(value_only)d · 불일치 %(mismatch)d · 표 미지원 제외 %(table_excluded)d · 값 없음 %(no_value)d" % summ)
    print("표 영역(표 미지원, OCR에서 지움) %d개" % tables_total)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--text-layer", action="store_true", help="OCR 대신 PDF 글자층(표 밖)으로 대조만, 저장 안 함")
    a = ap.parse_args()
    seq, ex = load_targets()
    missing = [n for n in TARGETS if not os.path.exists(os.path.join(RAW, n + ".pdf"))]
    if missing:
        print("PDF 없음: " + ", ".join(missing))
        return 1
    tess = None
    if not a.text_layer:
        tess, ver = find_tesseract()
        if not tess:
            print("OCR 멈춤: " + ver)
            print(INSTALL)
            return 2
    result = {"generated_at": datetime.date.today().isoformat(), "dpi": DPI, "psm": PSM, "lang": "kor", "docs": {}, "check": []}
    tables_total = 0
    for n in TARGETS:
        path = os.path.join(RAW, n + ".pdf")
        layout = page_layout(path)
        tables_total += sum(len(p["boxes"]) for p in layout)
        if a.text_layer:
            text = "\n".join(p["outside"] for p in layout)
        else:
            imgs, renderer = render_pages(path)
            pages = []
            for i, (img, lay) in enumerate(zip(imgs, layout)):
                t = tess.image_to_string(blank_tables(img, lay["boxes"], lay["width"]))
                pages.append({"page": i + 1, "text": t, "tables": len(lay["boxes"]), "table_note": TABLE if lay["boxes"] else ""})
                sys.stdout.write(".")
                sys.stdout.flush()
            result["docs"][n] = {"seq": seq.get(n, ""), "renderer": renderer, "tesseract": ver, "pages": pages}
            text = "\n".join(p["text"] for p in pages)
        if seq.get(n) not in ex:
            print("\n추출값 없음: " + n)
            continue
        result["check"] += compare(n, ex[seq[n]], text, layout)
    print()
    summ = summarize(result["check"])
    summ["tables"] = tables_total
    print_table(result["check"], summ, tables_total)
    if a.text_layer:
        print("(PDF 글자층 기준 · OCR 아님 · 저장 안 함)")
        return 0
    result["summary"] = summ
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=1)
    print("저장 " + OUT)
    return 0


if __name__ == "__main__":
    sys.exit(main())
