"""지침 근거 검색용 문단 색인

원문:
  - Downloads/2030 대구광역시 도시·주거환경정비기본계획(변경) 보고서.pdf  인쇄 쪽 231~239, 453~466, 484 (PDF 쪽 = 인쇄 쪽 + 20)
  - Downloads/사전타당섬검토_가이드라인_별지서식.hwp  (HWP 5 본문 문단)
  - 대구광역시 도시 및 주거환경정비 조례 제3조·제5조, 대구광역시 남구 건축물관리 조례 제6조
    (국가법령정보센터 자치법규 원문 HTML, data/guide_src/ 에 받아 둠. ordinSeq 2181439, 1789197)
문단: PDF 는 글 덩어리(block) 단위로 나누고, 머리말·쪽 번호를 빼고, 40자 미만 조각(표 칸 이름 등)은 다음 덩어리에 붙인다.
      HWP 는 문단 단위로 읽어 80자가 될 때까지 붙인다. 조례는 항(①②…) 단위, 호는 그 항에 붙인다. 600자가 넘으면 문장 끝에서 자른다.
출력: data/guide_index.json, web/data/namgu/guide_index.json (같은 내용: id, doc, loc, text)
사용: python collect/build_guide_index.py [보고서 PDF] [별지서식 HWP]
"""
import html
import json
import os
import re
import struct
import sys
import zlib

import fitz
import olefile

sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DL = os.path.join(os.path.expanduser("~"), "Downloads")
PDF = sys.argv[1] if len(sys.argv) > 1 else os.path.join(DL, "2030 대구광역시 도시·주거환경정비기본계획(변경) 보고서.pdf")
HWP = sys.argv[2] if len(sys.argv) > 2 else os.path.join(DL, "사전타당섬검토_가이드라인_별지서식.hwp")
PAGES = list(range(231, 240)) + list(range(453, 467)) + [484]
OFFSET = 20
DOC_PDF = "2030 대구광역시 도시·주거환경정비기본계획(변경) 보고서"
DOC_HWP = "사전타당성검토 가이드라인 별지서식"
ORDS = [("daegu_jeongbi_ordin.html", "대구광역시 도시 및 주거환경정비 조례", ["3", "5"]),
        ("namgu_bldg_ordin.html", "대구광역시 남구 건축물관리 조례", ["6"])]
HEAD = re.compile(r"^(제\d장 .*|도시·주거환경정비기본계획\(변경\)|부록|2030 대구광역시|\d{3})$")
MIN, MAX = 40, 600


def clean(t):
    t = t.replace("\x07", " ").replace("•", "· ")
    return re.sub(r"\s+", " ", t).strip()


def split_long(t):
    if len(t) <= MAX:
        return [t]
    out, cur = [], ""
    for s in re.split(r"(?<=[.다])\s+", t):
        if cur and len(cur) + len(s) > MAX:
            out.append(cur)
            cur = ""
        cur = (cur + " " + s).strip()
    if cur:
        out.append(cur)
    return out


paras = []


def add(doc, loc, text):
    for t in split_long(clean(text)):
        if len(t) >= 2:
            paras.append({"id": len(paras), "doc": doc, "loc": loc, "text": t})


# 1. 보고서 PDF
d = fitz.open(PDF)
for pr in PAGES:
    page = d[pr + OFFSET - 1]
    if not re.search(r"^\s*%d\s*$" % pr, page.get_text(), re.M):
        print("경고: 인쇄 쪽 번호", pr, "를 PDF", pr + OFFSET, "쪽에서 못 찾음")
    buf = ""
    for b in page.get_text("blocks"):
        if b[6] != 0:
            continue
        lines = [l for l in b[4].split("\n") if l.strip() and not HEAD.match(l.strip())]
        t = clean(" ".join(lines))
        if not t:
            continue
        buf = (buf + " " + t).strip()
        if len(buf) >= MIN:
            add(DOC_PDF, "%d쪽" % pr, buf)
            buf = ""
    if buf:
        add(DOC_PDF, "%d쪽" % pr, buf)

# 2. 별지서식 HWP (HWP 5 본문)
ole = olefile.OleFileIO(HWP)
compressed = bool(ole.openstream("FileHeader").read()[36] & 1)
secs = sorted([e for e in ole.listdir() if e[0] == "BodyText"], key=lambda e: int(e[1].replace("Section", "")))
hw = []
for e in secs:
    data = ole.openstream(e).read()
    if compressed:
        data = zlib.decompress(data, -15)
    i = 0
    while i < len(data):
        h = struct.unpack_from("<I", data, i)[0]
        tag, size = h & 0x3FF, (h >> 20) & 0xFFF
        i += 4
        if size == 0xFFF:
            size = struct.unpack_from("<I", data, i)[0]
            i += 4
        if tag == 67:
            raw, chars, j = data[i:i + size], [], 0
            while j < len(raw):
                c = struct.unpack_from("<H", raw, j)[0]
                if c < 32:
                    if c in (9, 10, 13):
                        chars.append(" ")
                        j += 2
                    else:
                        j += 16  # 확장·인라인 제어 문자
                    continue
                chars.append(chr(c))
                j += 2
            hw.append("".join(chars).strip())
        i += size
buf = ""
for t in hw:
    if not t:
        continue
    buf = (buf + " " + t).strip()
    if len(buf) >= 80:
        add(DOC_HWP, "별지서식 문단", buf)
        buf = ""
if buf:
    add(DOC_HWP, "별지서식 문단", buf)

# 3. 조례 (국가법령정보센터 원문)
for fn, doc, arts in ORDS:
    s = open(os.path.join(ROOT, "data", "guide_src", fn), encoding="utf-8").read()
    t = re.sub(r"<script.*?</script>|<style.*?</style>", "", s, flags=re.S)
    t = re.sub(r"<br\s*/?>|</p>|</div>|</li>", "\n", t)
    t = html.unescape(re.sub(r"<[^>]+>", "", t))
    t = re.sub(r"[ \t\xa0]+", " ", t)
    for a in arts:
        m = re.search(r"제%s조\((.*?)\)(.*?)(?=\n\s*제%d조\(|\n\s*부칙|$)" % (a, int(a) + 1), t, re.S)
        if not m:
            print("경고:", doc, "제%s조 못 찾음" % a)
            continue
        title, body = m.group(1), m.group(2)
        parts = re.split(r"(?=[①②③④⑤⑥⑦⑧⑨⑩])", body)
        parts = [p for p in parts if p.strip()]
        for k, p in enumerate(parts):
            mark = re.match(r"[①②③④⑤⑥⑦⑧⑨⑩]", p.strip())
            loc = "제%s조(%s)%s" % (a, title, (" " + mark.group(0) + "항") if mark else "")
            add(doc, loc, ("제%s조(%s) " % (a, title) if k == 0 or mark else "") + p)

out = {"note": "지침 근거 검색 문단 색인. 원문 문단 그대로이며 판단하지 않는다", "docs": {}, "paras": paras}
for p in paras:
    out["docs"][p["doc"]] = out["docs"].get(p["doc"], 0) + 1
for f in (os.path.join(ROOT, "data", "guide_index.json"), os.path.join(ROOT, "web", "data", "namgu", "guide_index.json")):
    json.dump(out, open(f, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("문단", len(paras), out["docs"])
