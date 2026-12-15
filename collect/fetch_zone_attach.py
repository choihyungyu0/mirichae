# -*- coding: utf-8 -*-
"""남구 정비구역 5곳의 지정·변경 고시 첨부 받기 → data/gosi_raw/zone_attach/<고시번호>/ (저장소에 올리지 않음)

고시 목록: web/data/namgu/officer.json 구역 연혁 중 지정·변경·정정·해제·연장 고시 (인가·준공 제외)
찾기: 토지이음 고시 목록을 고시번호(gosino)로 검색해 고시번호가 같은 행의 seq. 못 찾으면 「토지이음 목록에 없음」
받기: 상세 화면의 첨부 중 PDF·HWP 만 (도면 jpg 는 받지 않음). POST /web/FileDownload.do file=<경로>&gosi=Y&seq=<seq>,
      폼 값은 EUC-KR 로 보내야 한다 (UTF-8 이면 오류 화면이 옴). PDF 머리(%PDF)가 아니면 저장하지 않는다. 한 번에 0.5초 쉰다
결과: data/zone_attach.json {고시번호: {zone, date, type, seq, body, files:[{name, path, bytes}], note}}
사용: python collect/fetch_zone_attach.py
"""
import html
import json
import os
import re
import sys
import time
import urllib.parse

import requests

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from collect_gosi_region import ROW, body_of  # noqa: E402

sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "gosi_raw", "zone_attach")
LIST = "https://www.eum.go.kr/web/gs/gv/gvGosiList.jsp"
DET = "https://www.eum.go.kr/web/gs/gv/gvGosiDet.jsp"
DOWN = "https://www.eum.go.kr/web/FileDownload.do"
ATT = re.compile(r"download\('/web/FileDownload\.do',\s*'([^']+)'\)")


def norm(no):
    return re.sub(r"\s+", "", no)


def main():
    O = json.load(open(os.path.join(ROOT, "web", "data", "namgu", "officer.json"), encoding="utf-8"))
    s = requests.Session()
    s.headers["User-Agent"] = "Mozilla/5.0 (law-impact-map gosi reader)"
    out = {}
    for z in O["zones"]:
        for e in z["history"]:
            if e.get("type") not in ("지정", "변경", "정정", "해제·연장"):
                continue
            no = e["no"]
            rec = {"zone": z["name"], "zone_no": z["no"], "date": e.get("date"), "type": e.get("type"), "seq": e.get("id"), "files": [], "note": ""}
            if not rec["seq"]:
                m = re.search(r"제\s*(\d{4}-\d+)호", no)
                r = s.get(LIST, params={"pageNo": 1, "selSggCd": "27", "select2": "2700000000", "gosino": m.group(1) if m else no, "listSize": 50}, timeout=60)
                hit = [seq for d, gno, seq, t, tag, org in ROW.findall(r.text) if norm(html.unescape(gno)) == norm(no)]
                rec["seq"] = hit[0] if hit else None
                time.sleep(0.5)
            if not rec["seq"]:
                rec["note"] = "토지이음 목록에 없음"
                out[no] = rec
                print(" ", z["no"], no, "목록에 없음")
                continue
            raw = s.get(DET, params={"seq": rec["seq"]}, timeout=60).text
            rec["body"], _ = body_of(raw)
            paths = [html.unescape(p) for p in ATT.findall(raw)]
            d = os.path.join(RAW, re.sub(r"[^0-9A-Za-z가-힣_-]", "_", no))
            for p in paths:
                name = p.rsplit("/", 1)[-1]
                if not re.search(r"\.(pdf|hwp|hwpx)$", name, re.I):
                    continue
                os.makedirs(d, exist_ok=True)
                fp = os.path.join(d, name)
                if os.path.exists(fp) and open(fp, "rb").read(4) not in (b"%PDF", b"\xd0\xcf\x11\xe0", b"PK\x03\x04"):
                    os.remove(fp)   # 앞서 받은 오류 화면
                if not os.path.exists(fp):
                    body = urllib.parse.urlencode({"file": p, "gosi": "Y", "seq": rec["seq"], "mobile_yn": ""}, encoding="euc-kr")
                    resp = s.post(DOWN, data=body, headers={"Content-Type": "application/x-www-form-urlencoded", "Referer": DET + "?seq=" + rec["seq"]}, timeout=120)
                    time.sleep(0.5)
                    if resp.content[:4] not in (b"%PDF", b"\xd0\xcf\x11\xe0", b"PK\x03\x04"):
                        rec["note"] += "받기 실패: " + name + " "
                        continue
                    open(fp, "wb").write(resp.content)
                rec["files"].append({"name": name, "path": os.path.relpath(fp, ROOT).replace("\\", "/"), "bytes": os.path.getsize(fp)})
            rec["attachments_all"] = [p.rsplit("/", 1)[-1] for p in paths]
            out[no] = rec
            print(" ", z["no"], no, "seq", rec["seq"], "첨부", len(paths), "· 받은 PDF·HWP", len(rec["files"]))
            time.sleep(0.5)
    json.dump(out, open(os.path.join(ROOT, "data", "zone_attach.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("고시", len(out), "· 토지이음에서 찾음", sum(1 for r in out.values() if r["seq"]), "· 받은 파일", sum(len(r["files"]) for r in out.values()))


if __name__ == "__main__":
    main()
