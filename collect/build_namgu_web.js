#!/usr/bin/env node
/*
 * 빼곡 남구판 화면 데이터 만들기 + 빌드 검사
 *
 *   node collect/build_namgu_web.js          화면 데이터 생성 + 검사 (하나라도 실패하면 종료 코드 1)
 *   node collect/build_namgu_web.js --check  생성 없이 검사만
 *
 * 입력 (모두 저장소 안 파일. 외부 호출 없음)
 *   data/namgu_numbers.json      남구 요약 숫자 (collect/build_namgu_numbers.py). 화면·단언의 기준
 *   data/gosi.json               고시 39건 · data/gosi_sources.json 시범 3건 원문 발췌
 *   data/gosi_judge.csv          시범 3건 필지 판정 · data/zone_summary.csv 구역 61개 · data/gosi_zone.geojson 구역 도형
 *   data/gosi_mismatch.csv       두 기준이 다른 필지 이유 · data/buildings_남구.csv 층수 출처
 *   web/data/namgu/buildings.min.json  건물 23,296동 (merge_register_namgu.py)
 *   web/data/bills.json, web/data/demo_rules.json, web/data/crosscheck.json  빼곡 법안·시범 규칙 (읽기만)
 *   web/judge.js                 빼곡 판정 규칙 그대로
 * 출력 (web/data/namgu/)
 *   numbers.json meta.json gosi.json bills.json judge.json drafts.json zones.json
 * 검사
 *   BR-V1 숫자 단언 : 화면 데이터에서 다시 센 숫자 = data/namgu_numbers.json
 *   BR-A1 원문 대조 : 고시 추출 근거 문구가 원문에 그대로 있음 + 검토서 초안의 숫자·지번·날짜가 입력 자료에 있음
 *   BR-T1 금지어    : 화면 파일(web/namgu/)과 화면 데이터에 판정 표현 금지어가 없음 (고시 원문 인용은 제외)
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DATA = path.join(ROOT, "data");
const WEB = path.join(ROOT, "web");
const OUT = path.join(WEB, "data", "namgu");
const Judge = require(path.join(WEB, "judge.js"));
const Check = require(path.join(WEB, "namgu", "check.js"));
const CHECK_ONLY = process.argv.includes("--check");

// BR-T1 금지어 (판정 표현). 이 목록은 빌드 스크립트에만 둔다 (화면 파일에 두면 검사에 걸림)
const FORBIDDEN = ["위법", "불법 건축물", "불법건축물", "강제", "철거 대상"];

// ---------------------------------------------------------------- 읽기 도우미
function readJson(p) { return JSON.parse(fs.readFileSync(p, "utf8")); }
function readCsv(p) {
  const text = fs.readFileSync(p, "utf8").replace(/^﻿/, "");
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift();
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] === undefined ? "" : r[i]])));
}
function write(name, obj) {
  fs.writeFileSync(path.join(OUT, name), JSON.stringify(obj));
}
const fmt = (n) => Number(n).toLocaleString("en-US");

const EMD = { "2720010100": "이천동", "2720010200": "봉덕동", "2720010300": "대명동" };
const EMD_ORDER = ["대명동", "봉덕동", "이천동"];
const OLD_CUTOFF = "19961130";

// ---------------------------------------------------------------- 고시 변경 종류 (GSI-04)
function changeType(title) {
  if (/준공|사용검사/.test(title)) return "준공";
  if (/해제/.test(title)) return "해제·연장";
  if (/인가/.test(title)) return "인가";
  if (/변경|정정/.test(title)) return "변경";
  if (/지정|결정/.test(title)) return "지정";
  return "확인 필요";
}

// ---------------------------------------------------------------- 고시 읽기 규칙 (GSI-02, 규칙 추출)
// 원문에서 구역명·대표 지번·이전 고시·면적을 뽑는다. 근거 문구는 원문 부분 문자열 그대로 (BR-A1 로 다시 확인)
function extract(text) {
  const flat = text.replace(/\s+/g, " ");
  const out = [];
  const zone = flat.match(/[「『]([^」』]*(?:구역|지구))[」』]/);
  if (zone) out.push({ field: "구역명", value: zone[1], evidence: zone[0] });
  const jb = flat.match(/\(?((?:대명|봉덕|이천)\d*동)\s*(\d+(?:-\d+)?)번지\)?\s*(?:일원|의)?/);
  if (jb) out.push({ field: "대표 지번", value: jb[1] + " " + jb[2] + "번지", evidence: jb[0].trim(), flag: "PARCEL_RANGE" });
  const prev = [];
  const re = /대구광역시\s?고시\s?제(\d{4}-\d+)호\s*\(([^)]*)\)/g;
  let m;
  while ((m = re.exec(flat))) prev.push({ no: m[1], date: m[2], evidence: m[0] });
  const seen = {};
  prev.forEach((p) => { if (!seen[p.no]) { seen[p.no] = 1; out.push({ field: "이전 고시", value: "제" + p.no + "호 (" + p.date.trim() + ")", evidence: p.evidence }); } });
  const law = flat.match(/「도시 및 주거환경\s?정비법」\s?제[^,]*?따라 ([^,]*?(?:지정|변경지정)[^,]*?)하고/);
  if (law) out.push({ field: "근거 법령", value: "도시 및 주거환경정비법", evidence: law[0] });
  const area = flat.match(/번지 일원 ([\d,]+\.\d)/) || flat.match(/(?:변경 )([\d,]+\.\d)/);
  if (area) out.push({ field: "구역 면적(㎡)", value: area[1], evidence: area[0] });
  return out;
}

// ---------------------------------------------------------------- 시작
const numbers = readJson(path.join(DATA, "namgu_numbers.json"));
const gosiAll = readJson(path.join(DATA, "gosi.json"));
const sources = readJson(path.join(DATA, "gosi_sources.json"));
const gj = readCsv(path.join(DATA, "gosi_judge.csv"));
const zs = readCsv(path.join(DATA, "zone_summary.csv"));
const mism = readCsv(path.join(DATA, "gosi_mismatch.csv"));
const bcsv = readCsv(path.join(DATA, "buildings_남구.csv"));
const bmin = readJson(path.join(OUT, "buildings.min.json"));
const billsSrc = readJson(path.join(WEB, "data", "bills.json"));
const demos = readJson(path.join(WEB, "data", "demo_rules.json")).demos;
const cross = readJson(path.join(WEB, "data", "crosscheck.json"));

const feats = bmin.features;
const idxByPnu = {};
feats.forEach((f, i) => { (idxByPnu[f.properties.pnu] = idxByPnu[f.properties.pnu] || []).push(i); });
const emdOf = (i) => EMD[feats[i].properties.pnu.slice(0, 10)] || "?";
// 상태별 건물 순번 목록 → 법정동별 건수 { 대명동: {대상, 경계선, 판정불가}, ... }
function byEmd(lists) {
  const out = {};
  EMD_ORDER.forEach((e) => { out[e] = { 대상: 0, 경계선: 0, 판정불가: 0 }; });
  Object.keys(lists).forEach((st) => lists[st].forEach((i) => { const e = emdOf(i); if (out[e]) out[e][st]++; }));
  return out;
}
const flrVworld = new Set(bcsv.filter((r) => r.grnd_flr_src === "vworld").map((r) => r.id));

let failures = [];
const warn = [];

if (!CHECK_ONLY) {
  // ------------------------------------------------------------ 고시
  const pilotNos = numbers.cases.map((c) => c.gosi);
  const judgeG = {};
  const gosi = gosiAll.map((g) => {
    const item = {
      id: g.seq, no: g.no, date: g.date, title: g.title, org: g.no.includes("남구") ? "대구광역시 남구" : "대구광역시",
      kind: g.no.includes("남구") ? "남구 고시" : "대구시 고시", change: changeType(g.title),
      link: "https://www.eum.go.kr/web/gs/gv/gvGosiDet.jsp?seq=" + g.seq,
      role: g.case_role || "", status: "구역 미확보", counts: null,
    };
    if (pilotNos.includes(g.no)) {
      const c = numbers.cases.find((x) => x.gosi === g.no);
      const rows = gj.filter((r) => r.pilot_gosi === g.no);
      const tgt = [], near = [], reasons = {};
      rows.forEach((r) => {
        (idxByPnu[r.pnu] || []).forEach((i) => {
          if (r.judge === "대상") { tgt.push(i); reasons[i] = "토지이용계획 정비구역 + 구역 도형 모두 해당"; }
          else { near.push(i); reasons[i] = r.attr_hit === "True" ? "토지이용계획에만 해당 (도형 밖) · 확인 필요" : "구역 도형에만 해당 · 확인 필요"; }
        });
      });
      judgeG[g.seq] = { 대상: tgt, 경계선: near, 판정불가: [], reasons };
      item.by_emd = byEmd({ 대상: tgt, 경계선: near, 판정불가: [] });
      const src = sources[g.no];
      const ext = extract(src.text);
      ext.forEach((e) => { e.check = Check.contains(src.text, e.evidence); });
      const z = zs.find((r) => r.pilot === g.no);
      Object.assign(item, {
        status: "판정", zone: c.zone, zone_id: c.zone_id, pending: c.pending,
        zone_gosi_date: c.zone_gosi_date, zone_area: c.zone_area_m2,
        counts: { 대상: tgt.length, 경계선: near.length, 판정불가: 0 },
        parcels: { 대상: c.parcels_target, 확인필요: c.parcels_check },
        old30: { count: c.bldg_target_old30, known: c.bldg_target_useapr_known, pct: c.bldg_target_old30_pct },
        source: { label: src.source, text: src.text },
        extract: ext, extract_pass: ext.every((e) => e.check),
        mismatch: mism.filter((r) => r.pilot_gosi === g.no).map((r) => ({ jibun: r.jibun, reason: r.reason, note: r.note })),
        zone_kind: z ? z.kind : "",
      });
    }
    return item;
  });

  // ------------------------------------------------------------ 법안 (빼곡 시범 규칙 27건을 남구 건물에 그대로 적용)
  const props = feats.map((f) => {
    const p = f.properties;
    return { usability: p.main_purps_cd, totalarea: p.totarea, grnd_flr: p.grnd_flr, useapr_day: p.useapr_day, hhld_cnt: p.hhld_cnt };
  });
  const billInfo = Object.fromEntries(billsSrc.bills.map((b) => [b.no, b]));
  const judgeB = {};
  const bills = demos.map((d) => {
    // 건물 순서대로 한 글자: T 대상, B 경계선, X 판정불가, . 비대상 (사유는 화면이 judge.js 로 다시 계산)
    const lists = { 대상: [], 경계선: [], 판정불가: [] };
    const CODE = { 대상: "T", 경계선: "B", 판정불가: "X", 비대상: "." };
    let codes = "";
    props.forEach((p, i) => {
      const r = Judge.judge(p, d.rule);
      codes += CODE[r.status];
      if (lists[r.status]) lists[r.status].push(i);
    });
    judgeB[d.bill_no] = codes;
    const emdCounts = byEmd(lists);
    const b = billInfo[d.bill_no] || {};
    const cx = (cross.bills || {})[d.bill_no];
    const statuses = cx ? cx.items.map((it) => it.status) : [];
    return {
      id: d.bill_no, title: d.title, name: b.name || "", committee: b.committee || "", date: b.date || "",
      stage: b.stage || "", in_progress: b.in_progress, link: b.link || "", added: b.added || "",
      rule: d.rule, rule_note: d.rule_note || "", source_text: d.source_text || "",
      method: d.method || "", delegated: !!(d.rule.위임 && d.rule.위임.length),
      cross: statuses.includes("교차 확인됨") ? "교차 확인됨" : statuses.length ? statuses[0] : "",
      counts: { 대상: lists.대상.length, 경계선: lists.경계선.length, 판정불가: lists.판정불가.length,
        비대상: feats.length - lists.대상.length - lists.경계선.length - lists.판정불가.length },
      by_emd: emdCounts,
    };
  });
  const recentBills = billsSrc.bills.filter((b) => b.added).map((b) => ({ id: b.no, name: b.name, added: b.added, stage: b.stage, link: b.link }));

  // ------------------------------------------------------------ 구역 도형 (남구 구역만, 좌표 줄임)
  const zoneGeo = readJson(path.join(DATA, "gosi_zone.geojson"));
  const rnd = (c) => (typeof c === "number" ? Math.round(c * 1e6) / 1e6 : c.map(rnd));
  const zones = {
    type: "FeatureCollection",
    features: zoneGeo.features.map((f, i) => {
      const id = "Z" + String(i + 1).padStart(2, "0");
      const z = zs.find((r) => r.zone_id === id);
      if (!z || z.namgu !== "남구") return null;
      return { type: "Feature", geometry: { type: f.geometry.type, coordinates: rnd(f.geometry.coordinates) },
        properties: { id, kind: z.kind, date: z.gosi_date || z.gosi_no, pilot: z.pilot, bldg: Number(z.bldg_cnt), old30: Number(z.old30_cnt) } };
    }).filter(Boolean),
  };

  // ------------------------------------------------------------ 검토서 초안 (사전 생성, 규칙 문장) DRF-01~03
  function draftFor(g) {
    const c = numbers.cases.find((x) => x.gosi === g.no);
    const src = g.source.text;
    const jb = g.extract.find((e) => e.field === "대표 지번");
    const zoneQuote = g.extract.find((e) => e.field === "구역명");
    const byEmd = {};
    (judgeG[g.id].대상).forEach((i) => { const e = emdOf(i); byEmd[e] = (byEmd[e] || 0) + 1; });
    const emdTable = EMD_ORDER.map((e) => ({ emd: e, 대상: byEmd[e] || 0 }));
    const calc = (f, v) => ({ kind: "계산", text: f + " = " + v });
    const quote = (q) => ({ kind: "원문", text: q });
    const S = [];
    S.push({ h: "1. 개요", text: g.no + "(" + g.date + ")는 「" + c.zone + "」에 대한 고시입니다. 변경 종류는 「" + g.change + "」입니다.",
      evidence: [quote(zoneQuote ? zoneQuote.evidence : g.title), calc("고시 목록(data/gosi.json) 고시번호·고시일·제목", g.no + " · " + g.date + " · " + g.title)] });
    S.push({ h: "2. 영향 건수", text: "건축물 데이터 기준으로 이 구역에 해당하는 남구 건물은 " + fmt(g.counts.대상) + "동입니다. 토지이용계획 속성과 구역 도형이 모두 해당하는 필지는 " + fmt(c.parcels_target) + "필지입니다.",
      evidence: [calc("판정=대상 필지(data/gosi_judge.csv)", c.parcels_target), calc("대상 필지 위 건물(buildings.min.json PNU 결합)", g.counts.대상)] });
    if (c.bldg_target_useapr_known) {
      S.push({ h: "", text: "사용승인일이 있는 " + fmt(c.bldg_target_useapr_known) + "동 중 " + fmt(c.bldg_target_old30) + "동(" + c.bldg_target_old30_pct + "%)이 30년 이상 된 건물입니다(" + "1996-11-30 이전 사용승인).",
        evidence: [calc("사용승인일 있는 대상 건물", c.bldg_target_useapr_known), calc("30년 이상 = 기준일 2026-11-30에서 30년 전인 19961130 이하 사용승인, 그 수", c.bldg_target_old30 + " (" + c.bldg_target_old30_pct + "%)")] });
    } else {
      S.push({ h: "", text: "대상 건물에 사용승인일이 있는 건물이 없어 노후 비율은 계산하지 않았습니다.", evidence: [calc("사용승인일 있는 대상 건물", 0)] });
    }
    S.push({ h: "3. 동별 대상 건물", text: emdTable.map((r) => r.emd + " " + fmt(r.대상) + "동").join(", ") + ".",
      evidence: [calc("대상 건물의 PNU 앞 10자리(법정동)별 개수", emdTable.map((r) => r.emd + " " + r.대상).join(", "))], table: emdTable });
    S.push({ h: "4. 확인 필요 사항", text: "두 기준 중 하나만 해당하는 " + fmt(c.parcels_check) + "필지(건물 " + fmt(g.counts.경계선) + "동)는 담당자 확인이 필요합니다.",
      evidence: [calc("판정=확인 필요 필지", c.parcels_check), calc("그 필지 위 건물", g.counts.경계선)] });
    S.push({ h: "", text: "구역 도형은 " + c.zone_gosi_date + " 고시 기준이고 이번 고시는 " + g.date + "이므로, 이번 변경이 도형에 아직 반영되지 않았을 수 있습니다(반영 대기).",
      evidence: [calc("브이월드 지구단위계획구역 도형 고시일(ntfc_sn)", c.zone_gosi_date), calc("고시일", g.date)] });
    S.push({ h: "", text: "고시문에는 지번조서가 없고 대표 지번(" + (jb ? jb.value : "") + ")만 있어, 구역은 토지이용계획 속성과 구역 도형으로 확인했습니다.",
      evidence: [quote(jb ? jb.evidence : ""), calc("구역 확인 방법", "BR-G1 1순위 토지이용계획 속성 + 2순위 구역 도형")] });
    const inputs = [src, g.no, g.date, g.title, c.zone].concat(S.flatMap((s) => s.evidence.map((e) => e.text)));
    S.forEach((s) => { const r = Check.compare(s.text, inputs); s.check = r.pass; s.missing = r.missing; });
    return {
      gosi: g.id, no: g.no, title: g.no + " 남구 영향 검토서 (초안)", status: "사전 생성", method: "규칙 문장 (AI 호출 없음)",
      base_date: numbers.base_date, sentences: S, pass: S.every((s) => s.check),
      footer: "자동 생성 초안이며 건축물 데이터 기반 추정입니다. 확정은 담당자가 합니다. 출처: 토지이음 고시, 브이월드 토지이용계획·지구단위계획구역, 국토교통부 건축HUB 건축물대장. 기준일 " + numbers.base_date,
    };
  }
  const drafts = {};
  gosi.filter((g) => g.status === "판정").forEach((g) => { drafts[g.id] = draftFor(g); });

  // ------------------------------------------------------------ 메타
  const latestGosi = gosiAll.reduce((a, g) => (g.date > a ? g.date : a), "");
  const meta = {
    base_date: numbers.base_date, gosi_latest: latestGosi, gosi_collected: numbers.base_date,
    old_cutoff: OLD_CUTOFF, near_rule: "기준값 ±10%, 연도 ±1년", flr_vworld: feats.map((f, i) => (flrVworld.has(f.properties.id) ? i : -1)).filter((i) => i >= 0),
    sources: [
      ["건물 위치·도형", "국토교통부 브이월드 건물통합정보(lt_c_bldginfo)", "공식"],
      ["건물 속성", "국토교통부 건축HUB 건축물대장 표제부", "공식"],
      ["고시", "토지이음 고시정보", "공식"],
      ["정비구역 속성", "브이월드 토지이용계획 속성(getLandUseAttr)", "공식"],
      ["구역 도형", "브이월드 지구단위계획구역·주거환경개선지구·시장정비구역", "공식"],
      ["법안", "열린국회정보 (빼곡 수집분)", "공식"],
      ["판정·집계", "이 도구 계산", "계산"],
    ],
    crosscheck: cross.summary,
    recent_bills: recentBills,
    bills_total: billsSrc.bills.length,
    decisions: fs.existsSync(path.join(ROOT, "docs", "decisions.md"))
      ? fs.readFileSync(path.join(ROOT, "docs", "decisions.md"), "utf8").split(String.fromCharCode(10)).map((l) => l.trim()).filter((l) => l.startsWith("- ")).map((l) => l.slice(2))
      : [],
  };

  fs.writeFileSync(path.join(OUT, "numbers.json"), JSON.stringify(numbers));
  write("meta.json", meta);
  write("gosi.json", gosi);
  write("bills.json", bills);
  write("judge.json", { g: judgeG, b: judgeB });
  write("drafts.json", drafts);
  write("zones.json", zones);
  console.log("화면 데이터 생성: web/data/namgu/{numbers,meta,gosi,bills,judge,drafts,zones}.json");
}

// ================================================================ 검사
const W = (n) => readJson(path.join(OUT, n));
const gosiW = W("gosi.json"), draftsW = W("drafts.json"), numW = W("numbers.json"), judgeW = W("judge.json");

// ---- BR-V1 숫자 단언: 화면 데이터에서 다시 센 값 = data/namgu_numbers.json
function eq(name, got, want) {
  if (JSON.stringify(got) !== JSON.stringify(want)) failures.push(`BR-V1 ${name}: 화면 데이터 ${JSON.stringify(got)} ≠ 기준 ${JSON.stringify(want)}`);
}
eq("numbers.json 사본", numW, numbers);
eq("건물 수", feats.length, numbers.buildings.total);
EMD_ORDER.forEach((e) => eq("건물 수 " + e, feats.filter((f, i) => emdOf(i) === e).length, numbers.buildings.by_emd[e]));
eq("필지 수", new Set(feats.map((f) => f.properties.pnu)).size, numbers.buildings.parcels);
eq("대장 없음(REG_NA)", feats.filter((f) => f.properties.reg_flag === "REG_NA").length, numbers.register.bldg_reg_na);
eq("필지 대표값(REG_PARCEL)", feats.filter((f) => f.properties.reg_flag === "REG_PARCEL").length, numbers.register.bldg_reg_parcel);
const known = feats.filter((f) => f.properties.useapr_day);
const old = known.filter((f) => f.properties.useapr_day <= OLD_CUTOFF);
eq("사용승인일 있음", known.length, numbers.old30.useapr_known);
eq("30년 이상", old.length, numbers.old30.count);
eq("30년 이상 비율", Math.round(1000 * old.length / known.length) / 10, numbers.old30.pct_of_known);
eq("고시 수", gosiW.length, numbers.gosi.total);
numbers.cases.forEach((c) => {
  const g = gosiW.find((x) => x.no === c.gosi);
  if (!g) { failures.push("BR-V1 시범 고시 없음: " + c.gosi); return; }
  eq(c.zone + " 대상 건물", g.counts.대상, c.bldg_target);
  eq(c.zone + " 대상 필지", g.parcels.대상, c.parcels_target);
  eq(c.zone + " 판정 목록 길이", judgeW.g[g.id].대상.length, c.bldg_target);
});
const rep = gosiW.find((g) => g.role === "대표");
eq("대표 사례", rep && rep.no, numbers.representative.gosi);

// ---- BR-A1 원문 대조
gosiW.filter((g) => g.extract).forEach((g) => {
  g.extract.forEach((e) => {
    if (!Check.contains(g.source.text, e.evidence)) failures.push(`BR-A1 ${g.no} 추출 「${e.field}」 근거가 원문에 없음: ${e.evidence}`);
  });
});
Object.values(draftsW).forEach((d) => {
  d.sentences.forEach((s) => {
    const inputs = [gosiW.find((g) => g.id === d.gosi).source.text, d.no].concat(s.evidence.map((e) => e.text));
    const r = Check.compare(s.text, inputs.concat(d.sentences.flatMap((x) => x.evidence.map((e) => e.text))));
    if (!r.pass) failures.push(`BR-A1 ${d.no} 초안 문장에 입력에 없는 값 ${r.missing.join(",")}: ${s.text}`);
    s.evidence.filter((e) => e.kind === "원문").forEach((e) => {
      if (!Check.contains(gosiW.find((g) => g.id === d.gosi).source.text, e.text)) failures.push(`BR-A1 ${d.no} 원문 근거가 원문에 없음: ${e.text}`);
    });
  });
});

// ---- BR-T1 금지어: 화면 파일과 화면 데이터 (고시 원문 인용 source.text·evidence 는 제외)
function scan(label, text) {
  text = text.replace(/이행강제금/g, "");   // 법령 용어(법안 제목 인용)는 판정 표현이 아님 (docs/decisions.md)
  FORBIDDEN.forEach((w) => { if (text.includes(w)) failures.push(`BR-T1 금지어 「${w}」: ${label}`); });
}
fs.readdirSync(path.join(WEB, "namgu")).filter((f) => /\.(html|js|css)$/.test(f)).forEach((f) => scan("web/namgu/" + f, fs.readFileSync(path.join(WEB, "namgu", f), "utf8")));
gosiW.forEach((g) => scan("gosi " + g.no, JSON.stringify(Object.assign({}, g, { source: null, extract: (g.extract || []).map((e) => Object.assign({}, e, { evidence: "" })) }))));
Object.values(draftsW).forEach((d) => scan("초안 " + d.no, JSON.stringify(d.sentences.map((s) => ({ h: s.h, text: s.text })).concat([d.footer]))));
scan("meta.json", JSON.stringify(W("meta.json")));
scan("bills.json", JSON.stringify(W("bills.json").map((b) => ({ title: b.title, rule_note: b.rule_note }))));

console.log(`검사: BR-V1 숫자 단언 · BR-A1 원문 대조 · BR-T1 금지어 → ${failures.length ? "실패 " + failures.length + "건" : "모두 통과"}`);
failures.forEach((f) => console.log("  - " + f));
warn.forEach((w) => console.log("  (경고) " + w));
process.exit(failures.length ? 1 : 0);
