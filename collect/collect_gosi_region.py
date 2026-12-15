# -*- coding: utf-8 -*-
"""토지이음 고시 목록·본문 모으기 (자체 고시 분류기 학습 자료) → data/gosi_region.json

목록: https://www.eum.go.kr/web/gs/gv/gvGosiList.jsp  selSggCd=27(대구) 또는 47(경북), 고시일 기간, 50건씩
      목록 행: 고시일, 고시번호, 제목(앞의 [변경]·[신규] 같은 표시는 토지이음이 붙인 것이라 따로 tag 로 둔다), 기관, seq
본문: 상세 화면에서 첨부 목록 뒤부터 「목록으로」 앞까지 (collect/fetch_gosi_bodies.py 와 같은 방식)
키가 필요 없는 공개 화면이고 한 번 부를 때마다 0.5초 쉰다. 이미 받은 seq 는 다시 받지 않는다.
사용: python collect/collect_gosi_region.py 27 2023-12-17 2026-12-16 [47 ...]
"""
import html
import json
import os
import re
import sys
import time

import requests

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fetch_gosi_bodies import page_text  # noqa: E402

for _s in (sys.stdout, sys.stderr):
    if hasattr(_s, "reconfigure"):
        _s.reconfigure(encoding="utf-8")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "gosi_region.json")
LIST = "https://www.eum.go.kr/web/gs/gv/gvGosiList.jsp"
DET = "https://www.eum.go.kr/web/gs/gv/gvGosiDet.jsp"
SIDO = {"27": ("대구광역시", "2700000000"), "47": ("경상북도", "4700000000")}
ROW = re.compile(r'<td class="mb">(\d{4}-\d{2}-\d{2})</td>\s*<td class="left mb" title="([^"]*)">.*?gvGosiDet\.jsp\?seq=(\d+)[^>]*title=\'([^\']*)\'\s*>\s*(?:\[([^\]]*)\])?.*?<td class="left mb" title="([^"]*)">', re.S)


def body_of(raw):
    text = page_text(raw)
    start = text.find("첨부파일")
    end = text.find("목록으로", start if start >= 0 else 0)
    seg = text[start:end] if start >= 0 and end > start else ""
    lines = [l.strip() for l in seg.split("\n")[1:] if l.strip()]
    att = [l for l in lines if re.search(r"\.(pdf|hwp|hwpx|jpg|png|zip)\s*\(", l, re.I)]
    cut = max([i for i, l in enumerate(lines) if l in ("-->", "일괄 다운로드", "더보기") or l in att] + [-1])
    return "\n".join(l for l in lines[cut + 1:] if not l.startswith("외 ")), att


def main(sido, start, end):
    db = json.load(open(OUT, encoding="utf-8")) if os.path.exists(OUT) else {"note": __doc__.strip().split("\n")[0], "items": {}}
    s = requests.Session()
    s.headers["User-Agent"] = "Mozilla/5.0 (law-impact-map gosi reader)"
    name, code = SIDO[sido]
    page, rows = 1, []
    while True:
        r = s.get(LIST, params={"pageNo": page, "selSggCd": sido, "select2": code, "startdt": start, "enddt": end, "listSize": 50}, timeout=60)
        got = [(d, html.unescape(no).strip(), seq, html.unescape(t).strip(), tag or "", html.unescape(org).strip()) for d, no, seq, t, tag, org in ROW.findall(r.text)]
        if not got:
            break
        rows += got
        print(f"  목록 {page}쪽 {len(got)}건 (마지막 고시일 {got[-1][0]})", flush=True)
        if len(got) < 50:
            break
        page += 1
        time.sleep(0.5)
    print(f"{name} {start}~{end} 목록 {len(rows)}건")
    new = 0
    for d, no, seq, t, tag, org in rows:
        it = db["items"].get(seq)
        if it and it.get("body") is not None:
            continue
        try:
            body, att = body_of(s.get(DET, params={"seq": seq}, timeout=60).text)
        except requests.RequestException as e:
            print(f"  {seq}: 받지 못함 ({type(e).__name__})")
            continue
        db["items"][seq] = {"seq": seq, "sido": name, "date": d, "no": no, "title": t, "tag": tag, "org": org, "body": body, "attachments": att}
        new += 1
        if new % 50 == 0:
            print(f"  본문 {new}건", flush=True)
            json.dump(db, open(OUT, "w", encoding="utf-8"), ensure_ascii=False)
        time.sleep(0.5)
    json.dump(db, open(OUT, "w", encoding="utf-8"), ensure_ascii=False)
    print(f"저장 data/gosi_region.json: 전체 {len(db['items'])}건 (이번에 본문 {new}건)")


if __name__ == "__main__":
    a = sys.argv[1:]
    for i in range(0, len(a), 3):
        main(a[i], a[i + 1], a[i + 2])
