# -*- coding: utf-8 -*-
"""고시 39건 본문 받기 (키는 토지이음 seq: 같은 고시번호가 두 건 있음) (토지이음 고시 상세 화면의 본문) → data/gosi_bodies.json

입력: data/gosi.json (seq). 주소 https://www.eum.go.kr/web/gs/gv/gvGosiDet.jsp?seq=<seq>
상세 화면에서 「첨부파일」 목록 뒤부터 「목록으로」 앞까지의 글을 본문으로 남긴다 (첨부 파일 이름은 따로 attachments).
첨부 PDF·도면은 받지 않는다. 키가 필요 없는 공개 화면이고, 한 건마다 0.5초 쉰다.
"""
import html
import json
import os
import re
import sys
import time
from datetime import datetime, timezone, timedelta

import requests

for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data", "gosi.json")
OUT = os.path.join(ROOT, "data", "gosi_bodies.json")
URL = "https://www.eum.go.kr/web/gs/gv/gvGosiDet.jsp"
KST = timezone(timedelta(hours=9))


def page_text(raw):
    t = re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>", " ", raw)
    t = re.sub(r"(?i)<br\s*/?>|</p>|</div>|</li>|</tr>|</h\d>", "\n", t)
    t = re.sub(r"<[^>]+>", " ", t)
    t = html.unescape(t)
    t = re.sub(r"[ \t ]+", " ", t)
    return re.sub(r"\n\s*\n+", "\n", t).strip()


def main():
    gosi = json.load(open(SRC, encoding="utf-8"))
    out = json.load(open(OUT, encoding="utf-8")) if os.path.exists(OUT) else {}
    s = requests.Session()
    s.headers["User-Agent"] = "Mozilla/5.0 (law-impact-map gosi reader)"
    ok = 0
    for g in gosi:
        if g["seq"] in out and out[g["seq"]].get("body"):
            ok += 1
            continue
        try:
            r = s.get(URL, params={"seq": g["seq"]}, timeout=30)
            r.encoding = r.apparent_encoding if not r.encoding or r.encoding.lower() == "iso-8859-1" else r.encoding
            text = page_text(r.text)
        except requests.RequestException as e:
            print(f"  {g['no']}: 받지 못함 ({type(e).__name__})")
            continue
        start = text.find("첨부파일")
        end = text.find("목록으로", start if start >= 0 else 0)
        seg = text[start:end] if start >= 0 and end > start else ""
        lines = [l.strip() for l in seg.split("\n")[1:] if l.strip()]
        att = [l for l in lines if re.search(r"\.(pdf|hwp|hwpx|jpg|png|zip)\s*\(", l, re.I)]
        # 상세 표(고시번호·담당기관…)와 첨부 목록이 끝나는 곳 다음부터가 본문
        cut = max([i for i, l in enumerate(lines) if l in ("-->", "일괄 다운로드", "더보기") or l in att] + [-1])
        body = "\n".join(l for l in lines[cut + 1:] if not l.startswith("외 "))
        out[g["seq"]] = {"no": g["no"], "seq": g["seq"], "title": g["title"], "body": body, "attachments": att,
                        "fetched_at": datetime.now(KST).strftime("%Y-%m-%d %H:%M"), "source": URL + "?seq=" + g["seq"]}
        ok += bool(body)
        print(f"  {g['no']}: 본문 {len(body)}자, 첨부 {len(att)}개")
        time.sleep(0.5)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print(f"저장 data/gosi_bodies.json: {len(out)}건 중 본문 있음 {ok}건")
    return 0


if __name__ == "__main__":
    sys.exit(main())
