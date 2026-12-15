// F. 남구 전체 노후도 대조: 표제부 주건축물로 「30년 이상 비율」과 「조례 연한 기준 노후도」를 계산해 보고서 484쪽 남구 노후도 72.6% 와 나란히 둔다
//   30년 이상: 사용승인일 + 30년 ≤ 기준일 (web/prescreen.js old30Of, 사용승인일 없으면 미상)
//   조례 연한: 대구광역시 도시 및 주거환경정비 조례(제6552호, 2026.10.30) 제3조 제2항 (web/prescreen.js oldOf, 사용승인일·구조 없으면 미상)
//   미상은 분모에서 뺀다. 결과 data/namgu_oldrate.json
// 사용: node collect/namgu_oldrate.js
"use strict";
const fs = require("fs");
const path = require("path");
const P = require("../web/prescreen.js");
const ROOT = path.join(__dirname, "..");
const pre = JSON.parse(fs.readFileSync(path.join(ROOT, "web", "data", "namgu", "prescreen.json"), "utf8"));
const DONG = { 2720010100: "이천동", 2720010200: "봉덕동", 2720010300: "대명동" };
const REPORT = { page: 484, pct: 72.6, note: "2030 대구광역시 도시·주거환경정비기본계획(변경) 보고서 484쪽 표의 남구 노후도" };

function count(list) {
  const c = { n: list.length, y30: { old: 0, unknown: 0 }, ord: { old: 0, unknown: 0 } };
  list.forEach((b) => {
    const a = P.old30Of(b, pre.base_date), o = P.oldOf(b, pre.base_date).status;
    if (a === "노후") c.y30.old++; else if (a === "미상") c.y30.unknown++;
    if (o === "노후") c.ord.old++; else if (o === "미상") c.ord.unknown++;
  });
  ["y30", "ord"].forEach((k) => { const d = c.n - c[k].unknown; c[k].known = d; c[k].pct = d ? Math.round(c[k].old / d * 1000) / 10 : null; });
  return c;
}
const mains = pre.bldgs.filter((b) => +b[P.I.main] === 1);
const out = { base_date: pre.base_date, source: "남구 건축물대장 표제부 (data/namgu_title.csv)", report: REPORT,
  main: count(mains), all: count(pre.bldgs), by_dong: {} };
Object.keys(DONG).forEach((cd) => { out.by_dong[DONG[cd]] = count(mains.filter((b) => b[0].startsWith(cd))); });
fs.writeFileSync(path.join(ROOT, "data", "namgu_oldrate.json"), JSON.stringify(out, null, 1));
const line = (nm, c) => console.log(nm.padEnd(8), "건물", c.n, "· 30년 이상", c.y30.old + "/" + c.y30.known, c.y30.pct + "% (미상 " + c.y30.unknown + ")", "· 조례 연한", c.ord.old + "/" + c.ord.known, c.ord.pct + "% (미상 " + c.ord.unknown + ")");
console.log("기준일", pre.base_date, "· 보고서 " + REPORT.page + "쪽 남구 노후도", REPORT.pct + "%");
line("주건축물", out.main);
line("전체 동", out.all);
Object.entries(out.by_dong).forEach(([k, c]) => line(k, c));
