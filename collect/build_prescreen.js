// 주거정비지수 사전 검증 자료 만들기
//   입력: data/namgu_title.csv (collect_prescreen.py title), data/namgu_parcel_area.csv (collect_prescreen.py parcels),
//         data/gosi_judge.csv (일치 필지 = 구역 필지), web/data/namgu/officer.json (구역 이름·번호)
//   출력: web/data/namgu/prescreen.json (담당자 화면), data/prescreen_zones.json (5개 구역 결과, 문서·시험용)
//   계산은 web/prescreen.js 하나로 한다 (화면과 같은 식). 숫자는 모두 이 실행 결과에서 나온다.
"use strict";
const fs = require("fs");
const path = require("path");
const P = require("../web/prescreen.js");

const ROOT = path.join(__dirname, "..");
const DATA = path.join(ROOT, "data");
const WEB = path.join(ROOT, "web", "data", "namgu");
const EMD = { "2720010100": "이천동", "2720010200": "봉덕동", "2720010300": "대명동" };

function parseCsv(text) {
  text = text.replace(/^﻿/, "");
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift();
  return rows.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}
const read = (f) => parseCsv(fs.readFileSync(path.join(DATA, f), "utf8"));
function jibunOf(pnu) { return (pnu[10] === "2" ? "산" : "") + String(+pnu.slice(11, 15)) + (+pnu.slice(15) ? "-" + (+pnu.slice(15)) : ""); }
function ymd(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }

const titleFile = path.join(DATA, "namgu_title.csv");
const BASE = ymd(fs.statSync(titleFile).mtime); // 표제부를 받은 날 = 기준일
const title = read("namgu_title.csv");
const areas = read("namgu_parcel_area.csv");
const judge = read("gosi_judge.csv");
const off = JSON.parse(fs.readFileSync(path.join(WEB, "officer.json"), "utf8"));

const bldgs = title.map((r) => [r.pnu, (r.plat_plc || "").replace(/^대구광역시\s*남구\s*/, "") + (r.dong_nm ? " " + r.dong_nm : ""), r.main_atch === "주건축물" ? 1 : 0,
  r.main_purps_cd, r.main_purps_nm, r.strct_cd, r.strct_nm, r.useapr_day, r.tot_area === "" ? "" : +r.tot_area, r.vl_rat_area === "" ? "" : +r.vl_rat_area,
  r.grnd_flr === "" ? "" : +r.grnd_flr, r.ugrnd_flr === "" ? "" : +r.ugrnd_flr, r.hhld_cnt === "" ? "" : +r.hhld_cnt, r.mgm_bldrgst_pk]);
const byPnu = {};
bldgs.forEach((b) => { (byPnu[b[0]] = byPnu[b[0]] || []).push(b); });
const areaOf = {};
areas.forEach((r) => { areaOf[r.pnu] = +r.area_m2; });

const zonePnus = {};
judge.filter((r) => r.judge === "대상").forEach((r) => { (zonePnus[r.pilot_zone] = zonePnus[r.pilot_zone] || new Set()).add(r.pnu); });

function run(pnus) {
  const bs = [], noArea = [];
  let sum = 0;
  pnus.forEach((p) => { (byPnu[p] || []).forEach((b) => bs.push(b)); if (areaOf[p] == null) noArea.push(p); else sum += areaOf[p]; });
  return { res: P.compute(bs, Math.round(sum * 10) / 10, BASE, { parcels: pnus.length, noArea: noArea.length }), bldgs: bs };
}

const zones = off.zones.map((z) => {
  const pnus = [...(zonePnus[z.name] || [])].sort();
  const { res, bldgs: bs } = run(pnus);
  const st = P.status(bs, BASE);
  const it = Object.fromEntries(res.items.map((x) => [x.key, x]));
  return {
    name: z.name, no: z.no, parcels: pnus.length, pnus,
    summary: {
      area_m2: res.area, main: res.counts.main, atch: res.counts.atch, old: res.counts.old, unknown: res.counts.unknown, old30: res.counts.old30, unknown30: res.counts.unknown30,
      old_cnt_pct: it.old_cnt.value, old_cnt_range: it.old_cnt.range, old_cnt_score: it.old_cnt.score, blocked: res.blocked,
      old_area_pct: it.old_area.value, old_area_score: it.old_area.score, area_score: it.area.score,
      density: it.density.value, density_score: it.density.score, ho: res.counts.ho, newb_pct: it.newb.value, newb_score: it.newb.score, subtotal: res.subtotal,
    },
    status: st,
  };
});

// 화면 자료: 남구 필지(지번·면적)와 표제부. 개인정보 칸은 받지도 싣지도 않는다
const out = {
  base_date: BASE, ref: P.REF, ordinance: P.ORD, form: P.FORM,
  sources: {
    title: "건축HUB 건축물대장 표제부 (BldRgstHubService/getBrTitleInfo, 남구 법정동 3곳 전체 " + title.length.toLocaleString("ko-KR") + "줄, " + BASE + " 받음)",
    area: "브이월드 연속지적도 (LP_PA_CBND_BUBUN) 도형 면적, 남구 " + areas.length.toLocaleString("ko-KR") + "필지. 토지대장 면적과 다를 수 있음",
    zones: "판정을 마친 5개 구역의 일치 필지 (data/gosi_judge.csv)",
  },
  parcels: areas.map((r) => [r.pnu, +r.area_m2]),
  bldgs,
  zones: zones.map((z) => ({ name: z.name, no: z.no, pnus: z.pnus, status: z.status })),
};
fs.writeFileSync(path.join(WEB, "prescreen.json"), JSON.stringify(out));
fs.writeFileSync(path.join(DATA, "prescreen_zones.json"), JSON.stringify({ base_date: BASE, zones: zones.map((z) => { const c = { ...z }; delete c.pnus; return c; }) }, null, 1));

const f1 = (v) => (v == null ? "-" : (Math.round(v * 10) / 10).toFixed(1));
console.log("기준일", BASE, "· 표제부", title.length, "줄 · 필지 면적", areas.length, "곳");
console.log("| 구역 | 필지 | 구역면적(㎡) | 주건축물 | 노후(조례) | 미상 | 노후(30년 일괄) | 미상(30년) | 차이 | 노후도 동수 | 점수 | 노후도 연면적 | 점수 | 면적 점수 | 호수밀도 | 점수 | 신축 | 점수 | 소계 | 입안 불가 구간 |");
zones.forEach((z) => {
  const s = z.summary;
  console.log(`| ${z.name} | ${z.parcels} | ${s.area_m2} | ${s.main} | ${s.old} | ${s.unknown} | ${s.old30} | ${s.unknown30} | ${s.old - s.old30} | ${f1(s.old_cnt_pct)}% (${f1(s.old_cnt_range[0])}~${f1(s.old_cnt_range[1])}) | ${s.old_cnt_score == null ? "-" : s.old_cnt_score} | ${f1(s.old_area_pct)}% | ${s.old_area_score} | ${s.area_score} | ${f1(s.density)} | ${s.density_score} | ${f1(s.newb_pct)}% | ${s.newb_score} | ${s.subtotal} | ${s.blocked ? "예" : "아니오"} |`);
});
console.log("현황표");
zones.forEach((z) => console.log(z.name, JSON.stringify(z.status)));
console.log("저장 web/data/namgu/prescreen.json", fs.statSync(path.join(WEB, "prescreen.json")).size, "바이트");
