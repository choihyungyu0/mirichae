/*
 * 담당자 업무 화면(gosi.html ?work=) 자료: web/data/namgu/officer.json
 *
 *   node collect/build_officer.js
 *
 * 판정을 마친 정비구역 5곳에 대해
 *   1. 고시·등재 불일치 점검: 필지별 토지이용계획 정비구역 속성(attr_hit)과 구역 도형(shape_hit)이 어긋난 필지
 *        속성만 : 필지 속성엔 정비구역이 있는데 구역 도형 밖 (겹침 5% 미만)
 *        도형만 : 구역 도형 안(겹침 5% 이상)인데 필지 속성에 정비구역이 없음
 *   2. 접수 필지 저촉 확인: 구역별 최근 고시·변경 종류·사업 단계 (필지 색인은 resident.json 을 같이 쓴다)
 *   3. 공람·통지 대상 건물 목록: 구역 필지 위 건물을 필지(지번 주소)별로 묶은 동수·사용승인연도·주용도
 *        개인정보(소유자 등)는 입력 자료에 없고 넣지 않는다
 * 입력: data/gosi_judge.csv, data/gosi_mismatch.csv, web/data/namgu/{buildings.min,zones_ledger,gosi}.json
 * 숫자는 모두 입력 자료에서 센다.
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const DATA = path.join(ROOT, "data");
const OUT = path.join(ROOT, "web", "data", "namgu");
const Judge = require(path.join(ROOT, "web", "judge.js"));

const EMD = { "2720010100": "이천동", "2720010200": "봉덕동", "2720010300": "대명동" };
const KEY = { "대명3동 뉴타운 재개발구역": "10-01", "대명2동 명덕지구 재개발구역": "10-05", "서봉덕 재개발구역": "10-19",
  "대명4동 재개발구역": "10-36", "대명6동 44구역 재건축구역": "10-44" };
const MIN_OVERLAP = 0.05; // collect/zone_analysis.py 와 같은 값

function readCsv(p) {
  const text = fs.readFileSync(p, "utf8").replace(/^﻿/, "");
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift();
  return rows.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] === undefined ? "" : r[i]])));
}
const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
function jibunKey(j) {
  const m = String(j).replace(/^산/, "").match(/^(\d+)(?:-(\d+))?/);
  return m ? Number(m[1]) * 100000 + Number(m[2] || 0) + (String(j).startsWith("산") ? 1e10 : 0) : 0;
}

function build() {
  const rows = readCsv(path.join(DATA, "gosi_judge.csv"));
  const mism = readCsv(path.join(DATA, "gosi_mismatch.csv"));
  const ledger = Object.fromEntries(readJson(path.join(OUT, "zones_ledger.json")).zones.map((z) => [z.no, z]));
  const gosi = Object.fromEntries(readJson(path.join(OUT, "gosi.json")).map((g) => [g.id, g]));
  const bld = {};
  readJson(path.join(OUT, "buildings.min.json")).features.forEach((f) => { (bld[f.properties.pnu] = bld[f.properties.pnu] || []).push(f.properties); });

  const zones = [], zi = {}, seen = new Set();
  rows.forEach((r) => {
    const name = r.pilot_zone;
    if (!(name in zi)) {
      const L = ledger[KEY[name]];
      const gl = L.gosi.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
        .map((g) => ({ id: g.id, no: g.no, date: g.date, change: (gosi[g.id] || {}).change || "", status: g.status }));
      zi[name] = zones.length;
      zones.push({ name, no: L.no, kind: L.kind, ledger_name: L.name, stage: L.stage || "", households: L.households || null,
        shape_date: r.zone_gosi_date, gosi: gl, parcels: 0, both: 0, attr_only: [], shape_only: [], unqueried: 0, buildings: [], bldg_total: 0 });
    }
    const z = zones[zi[name]];
    const k = name + "|" + r.pnu;
    if (seen.has(k)) return;
    seen.add(k);
    z.parcels++;
    const shp = r.shape_hit === "True", att = r.attr_hit === "True" ? true : r.attr_hit === "False" ? false : null;
    const dong = EMD[r.pnu.slice(0, 10)];
    const bs = bld[r.pnu] || [];
    if (shp && att) z.both++;
    else {
      const m = mism.find((x) => x.pilot_zone === name && x.pnu === r.pnu) || {};
      const rec = { dong, jibun: r.jibun, pnu: r.pnu, overlap: r.overlap_ratio === "" ? null : Number(r.overlap_ratio), bldg: bs.length,
        reason: m.reason || "", note: m.note || "" };
      if (att && !shp) z.attr_only.push(rec);
      else if (shp && att === false) z.shape_only.push(rec);
      else z.unqueried++;
    }
    if (bs.length) {
      const years = [...new Set(bs.map((b) => String(b.useapr_day || "").slice(0, 4)).filter((y) => /^\d{4}$/.test(y)))].sort();
      const uses = {};
      bs.forEach((b) => { const u = Judge.useName(b.main_purps_cd); uses[u] = (uses[u] || 0) + 1; });
      z.buildings.push({ addr: "대구광역시 남구 " + dong + " " + r.jibun, dong, jibun: r.jibun, n: bs.length,
        years, no_year: bs.filter((b) => !/^\d{4}/.test(String(b.useapr_day || ""))).length,
        uses: Object.entries(uses).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)), judge: shp && att ? "대상" : "확인 필요" });
      z.bldg_total += bs.length;
    }
  });
  const order = (a, b) => (a.dong < b.dong ? -1 : a.dong > b.dong ? 1 : jibunKey(a.jibun) - jibunKey(b.jibun));
  zones.forEach((z) => { z.attr_only.sort(order); z.shape_only.sort(order); z.buildings.sort(order); });
  const sum = (f) => zones.reduce((s, z) => s + f(z), 0);
  return {
    generated_from: ["data/gosi_judge.csv", "data/gosi_mismatch.csv", "web/data/namgu/buildings.min.json", "web/data/namgu/zones_ledger.json", "web/data/namgu/gosi.json"],
    min_overlap: MIN_OVERLAP,
    ledger_total: readJson(path.join(OUT, "zones_ledger.json")).total,
    zones,
    totals: { zones: zones.length, parcels: sum((z) => z.parcels), attr_only: sum((z) => z.attr_only.length), shape_only: sum((z) => z.shape_only.length),
      unqueried: sum((z) => z.unqueried), bldg_rows: sum((z) => z.buildings.length), buildings: sum((z) => z.bldg_total) },
  };
}

if (require.main === module) {
  const o = build();
  fs.writeFileSync(path.join(OUT, "officer.json"), JSON.stringify(o));
  console.log("| 구역 | 필지 | 두 기준 일치 | 속성만(도형 밖) | 도형만(속성 없음) | 속성 미조회 | 건물 목록 필지 | 건물 동수 | 최근 고시 | 변경 종류 | 단계 |");
  console.log("|---|---|---|---|---|---|---|---|---|---|---|");
  o.zones.forEach((z) => console.log(`| ${z.name} | ${z.parcels} | ${z.both} | ${z.attr_only.length} | ${z.shape_only.length} | ${z.unqueried} | ${z.buildings.length} | ${z.bldg_total} | ${z.gosi[0].no} | ${z.gosi[0].change} | ${z.stage} |`));
  const t = o.totals;
  console.log(`| 합계 | ${t.parcels} | | ${t.attr_only} | ${t.shape_only} | ${t.unqueried} | ${t.bldg_rows} | ${t.buildings} | | | |`);
  console.log("저장 web/data/namgu/officer.json " + fs.statSync(path.join(OUT, "officer.json")).size + "바이트");
}
module.exports = { build, jibunKey };
