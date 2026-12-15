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
  // 접함 반영 (collect/apply_cnflc.py): gosi_judge.csv 에 cnflc·group·other_in, 이웃 필지는 zone_neighbors.csv, 이전 판정은 gosi_judge_before_cnflc.csv
  const neighP = path.join(DATA, "zone_neighbors.csv"), beforeP = path.join(DATA, "gosi_judge_before_cnflc.csv");
  const neighbors = fs.existsSync(neighP) ? uniqueRows(readCsv(neighP)) : [];
  const insideP = path.join(DATA, "zone_touch_inside.csv");
  const touchIn = fs.existsSync(insideP) ? uniqueRows(readCsv(insideP)) : [];
  const before = fs.existsSync(beforeP) ? uniqueRows(readCsv(beforeP)) : null;
  // 지목·이전 원인 (collect/mismatch_cause.py, 접함 반영 전 불일치 91필지)
  const causeP = path.join(DATA, "gosi_mismatch_cause.csv");
  const cause = fs.existsSync(causeP) ? Object.fromEntries(readCsv(causeP).map((c) => [c.pilot_zone + "|" + c.pnu, c])) : {};
  const splitIn = (v) => String(v || "").split(";").filter(Boolean);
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
        shape_date: r.zone_gosi_date, gosi: gl, parcels: 0, both: 0, attr_only: [], shape_only: [], unqueried: 0, buildings: [], bldg_total: 0,
        bldg_target: 0, neighbors: [], touch_in: [] });
    }
    const z = zones[zi[name]];
    const k = name + "|" + r.pnu;
    if (seen.has(k)) return;
    seen.add(k);
    z.parcels++;
    const shp = r.shape_hit === "True", att = r.attr_hit === "True" ? true : r.attr_hit === "False" ? false : null;
    const dong = EMD[r.pnu.slice(0, 10)];
    const bs = bld[r.pnu] || [];
    if (shp && att) { z.both++; z.bldg_target += bs.length; }
    else {
      const m = mism.find((x) => x.pilot_zone === name && x.pnu === r.pnu) || {};
      const rec = { dong, jibun: r.jibun, pnu: r.pnu, overlap: r.overlap_ratio === "" ? null : Number(r.overlap_ratio), bldg: bs.length,
        reason: m.reason || "", note: m.note || "" };
      rec.group = r.group || ""; rec.cnflc = r.cnflc || ""; rec.regist_dt = r.regist_dt || ""; rec.other_in = splitIn(r.other_in);
      rec.jimok = (cause[k] || {}).jimok || "";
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
  neighbors.forEach((r) => {
    const z = zones[zi[r.pilot_zone]];
    if (!z) return;
    const c = cause[r.pilot_zone + "|" + r.pnu] || {};
    z.neighbors.push({ dong: EMD[r.pnu.slice(0, 10)], jibun: r.jibun, pnu: r.pnu, bldg: (bld[r.pnu] || []).length,
      overlap: r.overlap_ratio !== "" ? Number(r.overlap_ratio) : c.overlap ? Number(c.overlap) : null, jimok: c.jimok || "", regist_dt: r.regist_dt || "", other_in: splitIn(r.other_in) });
  });
  touchIn.forEach((r) => {
    const z = zones[zi[r.pilot_zone]];
    if (!z) return;
    z.touch_in.push({ dong: EMD[r.pnu.slice(0, 10)], jibun: r.jibun, pnu: r.pnu, bldg: (bld[r.pnu] || []).length,
      overlap: r.overlap_ratio !== "" ? Number(r.overlap_ratio) : null, jimok: (cause[r.pilot_zone + "|" + r.pnu] || {}).jimok || "",
      group: r.group, cnflc: r.cnflc, regist_dt: r.regist_dt || "", other_in: splitIn(r.other_in) });
  });
  if (before) zones.forEach((z) => {
    const L = before.filter((r) => r.pilot_zone === z.name);
    const both = L.filter((r) => r.shape_hit === "True" && r.attr_hit === "True");
    const nb = (A) => A.reduce((t, r) => t + (bld[r.pnu] || []).length, 0);
    z.before = { parcels: L.length, both: both.length, attr_only: L.filter((r) => r.attr_hit === "True" && r.shape_hit === "False").length, bldg_total: nb(L), bldg_target: nb(both) };
  });
  const order = (a, b) => (a.dong < b.dong ? -1 : a.dong > b.dong ? 1 : jibunKey(a.jibun) - jibunKey(b.jibun));
  zones.forEach((z) => { z.attr_only.sort(order); z.shape_only.sort(order); z.buildings.sort(order); z.neighbors.sort(order); z.touch_in.sort(order); });
  const sum = (f) => zones.reduce((s, z) => s + f(z), 0);

  // ---- 팀별 보기 자료
  const L = readJson(path.join(OUT, "zones_ledger.json"));
  const gosiArr = readJson(path.join(OUT, "gosi.json"));
  const judgedNo = new Set(zones.map((z) => z.no));
  const zonesAll = L.zones.map((z) => ({ no: z.no, kind: z.kind, name: z.name, dong: z.dong, jibun: z.jibun, households: z.households || null,
    stage: z.stage || "", gosi: z.gosi.length, judged: judgedNo.has(z.no),
    zone: judgedNo.has(z.no) ? zones.find((x) => x.no === z.no).name : "" }));
  zones.forEach((z) => {
    z.history = history(z, ledger[z.no].gosi.map((g) => gosi[g.id]).filter(Boolean));
    const des = z.history.filter((h) => h.type === "지정" && h.date).map((h) => h.date).sort()[0];
    z.designated = des || "";
    z.stage_final = stageFinal(z.stage, ledger[z.no].gosi.map((g) => gosi[g.id]).filter(Boolean));
  });
  const zoneOfPnu = {};
  uniqueRows(rows).forEach((r) => { (zoneOfPnu[r.pnu] = zoneOfPnu[r.pnu] || []).push({ zone: r.pilot_zone, judge: r.shape_hit === "True" && r.attr_hit === "True" ? "대상" : "확인 필요", jibun: r.jibun }); });
  buildingRows(zones, zoneOfPnu);
  const permits = permitRows(zones, zoneOfPnu);
  return {
    base_date: readJson(path.join(OUT, "meta.json")).base_date,
    sources: {
      zones_csv: { file: "data/extra/대구광역시 남구_재건축재개발현황_20260712.csv", rows: L.total, url: "https://www.data.go.kr/data/3072395/fileData.do" },
      struct: { file: "data/zone_struct.csv", service: "BldRgstHubService/getBrTitleInfo", fetched: "2026-12-15" },
      demolition: { file: "data/extra_demolition_남구.json", fetched: readJson(path.join(DATA, "extra_demolition_남구.json")).fetched },
      permits: permits.meta,
    },
    zones_all: zonesAll,
    permits: permits.byZone,
    generated_from: ["data/gosi_judge.csv", "data/gosi_mismatch.csv", "web/data/namgu/buildings.min.json", "web/data/namgu/zones_ledger.json", "web/data/namgu/gosi.json"],
    min_overlap: MIN_OVERLAP,
    ledger_total: readJson(path.join(OUT, "zones_ledger.json")).total,
    zones,
    totals: { zones: zones.length, parcels: sum((z) => z.parcels), attr_only: sum((z) => z.attr_only.length), shape_only: sum((z) => z.shape_only.length),
      unqueried: sum((z) => z.unqueried), bldg_rows: sum((z) => z.buildings.length), buildings: sum((z) => z.bldg_total), bldg_target: sum((z) => z.bldg_target), neighbors: sum((z) => z.neighbors.length), touch_in: sum((z) => z.touch_in.length),
      neighbor_other_in: sum((z) => z.neighbors.filter((n) => n.other_in.length).length) },
  };
}

// ---- 사업 단계 하나로: 고시 원문(제목·본문)의 단계 문구 → 국토부 통합 데이터 → 「확인 필요」
// 고시 원문 단계가 국토부 자료보다 같거나 뒤면 원문을 쓴다 (국토부 자료는 2026-05-18 판이라 늦게 반영될 수 있음)
const STAGE_ORDER = ["추진위구성", "조합설립인가", "사업시행인가", "관리처분인가", "착공", "준공"];
const STAGE_RE = [["준공", /준공\s*인가/], ["관리처분인가", /관리처분\s*계획?\s*(?:변경\s*)?인가/], ["사업시행인가", /사업시행\s*계획?\s*(?:변경\s*)?인가/], ["조합설립인가", /조합\s*설립\s*(?:변경\s*)?인가/]];
const LEDGER_SRC = "국토교통부 전국 도시정비사업 통합 데이터 (2026.05.18)";
function stageFinal(ledgerStage, gosiItems) {
  let best = null, partial = null;
  gosiItems.slice().sort((a, b) => (a.date < b.date ? 1 : -1)).forEach((g) => {
    const text = g.title + " " + ((g.body && g.body.text) || "");
    if (/부분\s*준공/.test(text)) { if (!partial) partial = { no: g.no, date: g.date, evidence: text.match(/부분\s*준공\s*인가/)[0] }; return; }
    for (const [st, re] of STAGE_RE) {
      const m = text.match(re);
      if (m && (!best || STAGE_ORDER.indexOf(st) > STAGE_ORDER.indexOf(best.value))) best = { value: st, no: g.no, date: g.date, evidence: m[0] };
      if (m) break;
    }
  });
  const lr = STAGE_ORDER.indexOf(ledgerStage);
  if (best && (lr < 0 || STAGE_ORDER.indexOf(best.value) >= lr)) {
    return { value: best.value, source: best.no + " (" + best.date + ") 원문", evidence: best.evidence, ledger: ledgerStage || "", partial };
  }
  if (ledgerStage) return { value: ledgerStage, source: LEDGER_SRC, evidence: "", ledger: ledgerStage, partial };
  return { value: "확인 필요", source: "고시 원문·국토부 자료에 단계 없음", evidence: "", ledger: "", partial };
}

function uniqueRows(rows) {
  const seen = new Set();
  return rows.filter((r) => { const k = r.pilot_zone + "|" + r.pnu; if (seen.has(k)) return false; seen.add(k); return true; });
}

// ---- 고시 연혁: 고시 본문(토지이음)에 적힌 앞선 고시번호·날짜 + 구역에 연결된 고시 자체
const CITE = /대구광역시\s*(남구\s*)?고시\s*제\s*(\d{4})\s*-\s*(\d+)\s*호\s*(?:\(\s*(\d{4})\s*\.\s*(\d{1,2})\s*\.\s*(\d{1,2})\s*\.?\s*\))?/g;
function noKey(ng, y, n) { return (ng ? "남구 " : "") + y + "-" + Number(n); }
function noLabel(ng, y, n) { return "대구광역시 " + (ng ? "남구 " : "") + "고시 제" + y + "-" + Number(n) + "호"; }
function eventType(seg) {
  if (/정정/.test(seg)) return "정정";
  if (/해제/.test(seg)) return "해제·연장";
  if (/변경/.test(seg)) return "변경";
  if (/지정|결정/.test(seg)) return "지정";
  return "";
}
function citations(text, selfKey) {
  const out = [];
  const ms = [...String(text || "").matchAll(CITE)];
  ms.forEach((m, i) => {
    const key = noKey(m[1], m[2], m[3]);
    if (key === selfKey) return;
    const end = i + 1 < ms.length ? ms[i + 1].index : m.index + m[0].length + 60;
    const seg = text.slice(m.index + m[0].length, Math.min(end, m.index + m[0].length + 60));
    out.push({ key, no: noLabel(m[1], m[2], m[3]), date: m[4] ? m[4] + "-" + String(m[5]).padStart(2, "0") + "-" + String(m[6]).padStart(2, "0") : "",
      seg, evidence: text.slice(m.index, m.index + m[0].length + Math.min(seg.length, 40)).replace(/\s+/g, " ").trim() });
  });
  // 「제A호(날짜), 제B호(날짜)로 변경지정」처럼 뒤 고시와 동사를 나눠 쓰면 뒤 것의 종류를 따른다
  for (let i = out.length - 1; i >= 0; i--) {
    const t = /^[\s,，]*$/.test(out[i].seg.split(/대구광역시/)[0]) && i + 1 < out.length ? out[i + 1].type : eventType(out[i].seg.split(/고시(?!\s*제)/)[0] + "고시");
    out[i].type = t || "";
  }
  return out;
}
function history(z, gosiItems) {
  const ev = {};
  gosiItems.forEach((g) => {
    const m = g.no.match(/(남구\s*)?고시\s*제(\d{4})-(\d+)호/);
    const self = m ? noKey(m[1], m[2], m[3]) : "";
    const body = (g.body && g.body.text) || "";
    citations(body, self).forEach((c) => {
      if (!ev[c.key]) ev[c.key] = { no: c.no, date: c.date, type: c.type, from: g.no, evidence: c.evidence, cited: true };
      else if (!ev[c.key].date && c.date) ev[c.key].date = c.date;
    });
    ev[self] = { no: g.no, date: g.date, type: g.change, from: "고시 목록 (토지이음)", evidence: g.title, cited: false, id: g.id };
  });
  return Object.values(ev).sort((a, b) => (a.date || "9999") < (b.date || "9999") ? -1 : (a.date || "9999") > (b.date || "9999") ? 1 : 0);
}

// ---- 건물 목록 (건축안전팀·건축행정팀): 구역 필지 위 건물 하나하나
function buildingRows(zones, zoneOfPnu) {
  const bcsv = readCsv(path.join(DATA, "buildings_남구.csv"));
  const struct = {};
  readCsv(path.join(DATA, "zone_struct.csv")).forEach((r) => { (struct[r.pnu] = struct[r.pnu] || []).push(r); });
  const demol = {};
  const dj = readJson(path.join(DATA, "extra_demolition_남구.json"));
  dj.items.forEach((x) => {
    const p = String(x.sigunguCd) + String(x.bjdongCd) + String(Number(x.platGbCd || 0) + 1) + String(x.bun).trim().padStart(4, "0") + String(x.ji).trim().padStart(4, "0");
    const day = [x.demolExtngDay, x.demolEndDay, x.demolStrtDay].map((v) => String(v || "").trim()).find((v) => /^\d{8}$/.test(v)) || "";
    (demol[p] = demol[p] || []).push({ gb: String(x.demolExtngGbCdNm || "").trim(), day, use: String(x.mainPurpsCdNm || "").trim(), area: x.totArea });
  });
  const near = (a, b) => a !== "" && b !== "" && Math.abs(Number(a) - Number(b)) < 0.01;
  zones.forEach((z) => { z.bldgs = []; z.demol = {}; });
  const zi = Object.fromEntries(zones.map((z) => [z.name, z]));
  bcsv.forEach((b) => {
    (zoneOfPnu[b.pnu] || []).forEach((hit) => {
      const z = zi[hit.zone];
      const rs = struct[b.pnu] || [];
      let st = "", note = "";
      if (b.match === "1:1" || b.match === "층수대응") {
        const r = rs.find((x) => near(x.totarea, b.totarea) && String(Number(x.grnd_flr)) === String(Number(b.grnd_flr))) || (rs.length === 1 ? rs[0] : null);
        if (r) st = r.strct_nm; else note = "대장 대조 안 됨";
      } else if (b.match === "주건축물") {
        const r = rs.slice().sort((a, c) => Number(c.totarea || 0) - Number(a.totarea || 0))[0];
        if (r) { st = r.strct_nm; note = "필지 대표값"; }
      }
      const dong = EMD[b.pnu.slice(0, 10)];
      if (demol[b.pnu]) z.demol[b.pnu] = demol[b.pnu];
      z.bldgs.push({ id: b.id, addr: "대구광역시 남구 " + dong + " " + hit.jibun, dong, jibun: hit.jibun, pnu: b.pnu,
        use: b.main_purps_cd ? Judge.useName(b.main_purps_cd) : "", year: /^\d{4}/.test(b.useapr_day) ? b.useapr_day.slice(0, 4) : "",
        struct: st, struct_note: note, reg: b.reg_flag || "", judge: hit.judge, demol: demol[b.pnu] ? demol[b.pnu].length : 0 });
    });
  });
  const ord = (a, c) => (a.dong < c.dong ? -1 : a.dong > c.dong ? 1 : jibunKey(a.jibun) - jibunKey(c.jibun) || (a.id < c.id ? -1 : 1));
  zones.forEach((z) => z.bldgs.sort(ord));
}

// ---- 공개 인허가 (최근 2년 허가일): 판정한 구역 필지 안의 건
function permitRows(zones, zoneOfPnu) {
  const p = path.join(DATA, "zone_permits.json");
  if (!fs.existsSync(p)) return { meta: { available: false, reason: "data/zone_permits.json 없음" }, byZone: {} };
  const d = readJson(p);
  const start = d.start;
  const recent = d.items.filter((x) => x.arch_pms_day && x.arch_pms_day >= start);
  const byZone = {};
  zones.forEach((z) => {
    const list = recent.filter((x) => (zoneOfPnu[x.pnu] || []).some((h) => h.zone === z.name)).map((x) => {
      const h = zoneOfPnu[x.pnu].find((v) => v.zone === z.name);
      return { addr: x.plat_plc.replace(/번지$/, ""), jibun: h.jibun, judge: h.judge, gb: x.arch_gb || "구분 없음", day: x.arch_pms_day, use: x.main_purps,
        area: x.totarea, after: !!(z.designated && x.arch_pms_day >= z.designated.replace(/-/g, "")) };
    }).sort((a, b) => (a.day < b.day ? 1 : -1));
    byZone[z.name] = { count: list.length, after: list.filter((x) => x.after).length, items: list };
  });
  return { meta: { available: true, service: d.service + "/" + d.operation, fetched: d.fetched, start, end: d.end, received: d.count,
    complete: d.complete, recent: recent.length, calls: d.calls, note: "생성일 기준으로 받은 뒤 허가일(archPmsDay)이 기간 안인 건만 셈" }, byZone };
}

if (require.main === module) {
  const o = build();
  fs.writeFileSync(path.join(OUT, "officer.json"), JSON.stringify(o));
  console.log("| 구역 | 필지 | 두 기준 일치 | 속성만(도형 밖) | 도형만(속성 없음) | 속성 미조회 | 건물 목록 필지 | 건물 동수 | 최근 고시 | 변경 종류 | 단계 |");
  console.log("|---|---|---|---|---|---|---|---|---|---|---|");
  o.zones.forEach((z) => console.log(`| ${z.name} | ${z.parcels} | ${z.both} | ${z.attr_only.length} | ${z.shape_only.length} | ${z.unqueried} | ${z.buildings.length} | ${z.bldg_total} | ${z.gosi[0].no} | ${z.gosi[0].change} | ${z.stage} |`));
  const t = o.totals;
  console.log(`| 합계 | ${t.parcels} | | ${t.attr_only} | ${t.shape_only} | ${t.unqueried} | ${t.bldg_rows} | ${t.buildings} | | | |`);
  console.log("\n구역 전체 " + o.zones_all.length + "곳 · 판정 마침 " + o.zones_all.filter((z) => z.judged).length + " · 아직 " + o.zones_all.filter((z) => !z.judged).length);
  console.log("| 구역 | 지정일(원문) | 연혁 | 건물 | 구조 있음 | 필지 대표값 | 대장 대조 안 됨 | 철거·멸실 이력 필지 위 건물 | 대장 미결합(REG_NA) | 인허가 2년 | 지정일 이후 |");
  console.log("|---|---|---|---|---|---|---|---|---|---|---|");
  o.zones.forEach((z) => {
    const p = o.permits[z.name] || { count: "-", after: "-" };
    console.log(`| ${z.name} | ${z.designated || "원문에 없음"} | ${z.history.map((h) => (h.date || "날짜 없음") + " " + (h.type || "?")).join(" → ")} | ${z.bldgs.length} | ${z.bldgs.filter((b) => b.struct).length} | ${z.bldgs.filter((b) => b.struct_note === "필지 대표값").length} | ${z.bldgs.filter((b) => b.struct_note === "대장 대조 안 됨").length} | ${z.bldgs.filter((b) => b.demol).length} | ${z.bldgs.filter((b) => b.reg === "REG_NA").length} | ${p.count} | ${p.after} |`);
  });
  console.log("인허가:", JSON.stringify(o.sources.permits));
  console.log("저장 web/data/namgu/officer.json " + fs.statSync(path.join(OUT, "officer.json")).size + "바이트");
}
module.exports = { build, jibunKey, citations, stageFinal };
