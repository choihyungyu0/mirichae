#!/usr/bin/env node
/*
 * 사전타당성검토 자치구 검토 의견(초안) 한글(HWPX) 만들기
 *
 *   node collect/build_review_opinion.js            → docs/review_opinion_draft_demo.hwpx, data/review_opinion_check.json
 *
 * 대상: 사전 검증 화면 첫 예시인 시연용 가상 구역 (web/data/namgu/demo_zone.json, 실제 신청 아님)
 * 구성: 2030 대구광역시 도시·주거환경정비기본계획(변경) 보고서 237쪽 [2단계] 「대상여부 판단 및 평가」의 세 줄 그대로
 *   1. 정비구역 지정요건 적합성 평가  2. 정비구역 경계설정 적정성 검토  3. 사전타당성 검토 가이드라인 적합여부 검토
 * 숫자: 사전 검증 화면과 같은 함수(web/prescreen.js compute, web/boundary.js check)로 계산한 값만 넣는다.
 *       계산하지 않은 항목(주민동의, 사업시급성)은 빈칸으로 두고 「주민 제출값 확인 필요」라고 적는다.
 * 판단 문장은 쓰지 않는다. 각 절은 「확인 대상」 목록만 둔다.
 * 원문 대조 (검토서 초안과 같은 검사, web/namgu/check.js compare): 줄마다 근거(F 번호)를 달고,
 *   줄의 숫자·지번·날짜가 모두 그 근거 글에 있어야 한다. 하나라도 어기면 파일을 만들지 않는다.
 *   그 밖에 대시(—, –)·금지어·판정 낱말이 없어야 한다.
 * 문서 꾸밈은 web/hwpx.js(화면 HWPX 내려받기와 같은 머리·문단 모양)를 그대로 쓰고, 압축만 여기서 한다(무압축 zip).
 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const zlib = require("zlib");

const ROOT = path.resolve(__dirname, "..");
const W = (p) => path.join(ROOT, "web", p);
const Prescreen = require(W("prescreen.js"));
const Boundary = require(W("boundary.js"));
const Check = require(W("namgu/check.js"));
const J = (p) => JSON.parse(fs.readFileSync(p, "utf8"));

const OUT = path.join(ROOT, "docs", "review_opinion_draft_demo.hwpx");
const LOG = path.join(ROOT, "data", "review_opinion_check.json");
const FORBIDDEN = ["위법", "불법 건축물", "불법건축물", "강제", "철거 대상", "위반", "빼곡", "수업", "과제"];
// 판정으로 읽히는 끝맺음. 보고서 문구를 옮긴 절 제목(「적합성 평가」「적정성 검토」「적합여부 검토」)은 허용
const JUDGE = /적합함|부적합|적정함|부적정|타당함|타당하지|가능함|불가함|문제\s*없|충족함|미충족/;
const fmt = (n) => Number(n).toLocaleString("ko-KR");

function main() {
  const pre = J(W("data/namgu/prescreen.json"));
  const B = J(W("data/namgu/boundary.json"));
  const road = J(W("data/namgu/road.json"));
  const demo = J(W("data/namgu/demo_zone.json"));
  const G = J(path.join(ROOT, "data", "guide_index.json"));
  const paras = G.items || G.paras;
  const stage2 = paras.filter((p) => /237쪽/.test(p.loc) && /\[2단계\]|대상여부 판단 및 평가/.test(p.text));
  if (stage2.length < 2) throw new Error("보고서 237쪽 2단계 문단을 찾지 못함");

  // 화면 preIndex / preRun 과 같은 계산
  const area = {}, by = {};
  pre.parcels.forEach((r) => { area[r[0]] = r[1]; });
  pre.bldgs.forEach((b) => { (by[b[0]] = by[b[0]] || []).push(b); });
  const pnus = demo.pnus;
  const part = demo.road_part || {}; // 도로 필지는 구역 경계에서 6m 안쪽 비율만 (화면과 같음)
  let sum = 0, noArea = 0;
  const bs = [];
  pnus.forEach((p) => { (by[p] || []).forEach((b) => bs.push(b)); if (area[p] == null) noArea++; else sum += area[p] * (part[p] != null ? part[p] : 1); });
  const r = Prescreen.compute(bs, Math.round(sum * 10) / 10, pre.base_date, { parcels: pnus.length, noArea, road: Prescreen.roadShare(pnus, road.road, part), access: road.access });
  const bnd = Boundary.check(pnus.filter((p) => part[p] == null), B, by, pre.base_date); // 일부만 넣은 도로 필지는 경계 점검에서 뺌 (화면과 같음)

  // 근거 목록 (F 번호). 계산 결과는 값을 그대로 글로 옮긴 것
  const F = [];
  const addF = (label, text) => { F.push({ id: "F" + (F.length + 1), label, text: String(text) }); return F[F.length - 1].id; };
  const fStage = addF("보고서 237쪽 [2단계]", stage2.map((p) => p.loc + " " + p.text).join(" "));
  const line60 = paras.filter((p) => /460쪽/.test(p.loc) && /노후도\s*\(동수\)|60%미만 입안불가/.test(p.text)).slice(0, 2);
  const fLine = addF("보고서 460쪽 주거정비지수 배점표 노후도(동수)", line60.map((p) => p.loc + " " + p.text).join(" "));
  const fZone = addF("시연용 가상 구역 (demo_zone.json)", demo.name + " · 필지 " + pnus.length + " · 기준일 " + pre.base_date + " · " + demo.rule + " · 도로 필지 " + Object.keys(part).length + " · " + (demo.road_part_rule || ""));
  const it = {};
  r.items.forEach((x) => { it[x.key] = x; });
  const val = (x) => (x.value == null ? "" : x.unit === "㎡" ? fmt(x.value) + "㎡" : Math.round(x.value * 10) / 10 + x.unit);
  const fItem = {};
  r.items.forEach((x) => { fItem[x.key] = addF("사전 검증 계산 · " + x.name, JSON.stringify({ name: x.name, value: x.value, shown: val(x), score: x.score, detail: x.detail || "", formula: x.formula })); });
  const fCount = addF("사전 검증 계산 · 동수", JSON.stringify(r.counts) + " 소계 " + r.subtotal);
  const n1 = bnd.adjOut.length, n1new = bnd.adjOut.filter((x) => x.hasNew).length;
  const fBnd = addF("경계설정 점검 (web/boundary.js)", JSON.stringify({ adjOut: n1, adjNew: n1new, straddle: bnd.straddle.length, otherZone: bnd.otherZone.length, residual: bnd.residual.length, sens: bnd.sens.length, newYears: Boundary.RULE.newYears, straddlePct: Boundary.RULE.straddle * 100, line: Boundary.RULE.line }) + " " + Boundary.SRC);

  const L = [];
  const add = (text, refs, style) => L.push({ text, refs: refs || [], style });
  add("초안, 확정은 담당자", [], "head");
  add("사전타당성검토 자치구 검토 의견(초안)", [], "title");
  add("[가상] " + demo.name + " · 필지 " + fmt(pnus.length) + "곳 · 기준일 " + pre.base_date, [fZone], "small");
  add("구성: 보고서 237쪽 [2단계] 대상여부 판단 및 평가. 판단은 적지 않고 확인 대상만 적음. 숫자는 사전 검증 계산 결과임.", [fStage], "small");

  add("1. 정비구역 지정요건 적합성 평가", [fStage], "head");
  add("확인 대상", [], undefined);
  ["old_cnt", "old_area", "density", "area"].forEach((k) => {
    const x = it[k];
    add("- " + x.name + ": " + val(x) + (x.detail ? " (" + x.detail + ")" : ""), [fItem[k]]);
  });
  const oc = it.old_cnt;
  if (r.counts.unknown) add("- 노후 여부 미상 건축물 " + fmt(r.counts.unknown) + "동: 현장·대장 확인 필요", [fCount]);
  ["road", "access"].forEach((k) => {
    const rd = it[k];
    add("- " + rd.name + ": " + (rd.value == null ? "(빈칸) 자료 대기" : val(rd)) + (rd.detail ? " (" + rd.detail + ")" : ""), [fItem[k]]);
  });
  add("- 주민동의: (빈칸) 주민 제출값 확인 필요", []);

  add("2. 정비구역 경계설정 적정성 검토", [fStage], "head");
  add("확인 대상 (적정 여부는 적지 않음)", [], undefined);
  add("- 구역에 접한 제외 필지 " + fmt(n1) + "곳 (사용승인 " + Boundary.RULE.newYears + "년 이하 신축 있는 필지 " + fmt(n1new) + "곳)", [fBnd]);
  add("- 경계선이 걸리는 건물 " + fmt(bnd.straddle.length) + "동 (지도 건물이 구역 안·밖에 각각 " + Boundary.RULE.straddle * 100 + "% 이상)", [fBnd]);
  add("- 다른 정비구역에 포함된 필지 " + fmt(bnd.otherZone.length) + "곳", [fBnd]);
  add("- 블록 안 잔여 필지 " + fmt(bnd.residual.length) + "곳", [fBnd]);
  add("- 60% 선 민감 필지 " + fmt(bnd.sens.length) + "곳", [fBnd]);
  add("- 필지별 목록은 사전 검증 화면 「경계설정 적정성 점검」 CSV 참조", []);

  add("3. 사전타당성 검토 가이드라인 적합여부 검토", [fStage], "head");
  add("확인 대상 (주거정비지수 체크리스트 항목별 산정값과 배점)", [], undefined);
  r.items.forEach((x) => {
    if (x.pending && (x.key === "road" || x.key === "access")) add("- " + x.name + ": (빈칸) 자료 대기 (" + (x.detail || "") + ")", [fItem[x.key]]);
    else if (x.pending) add("- " + x.name + ": (빈칸) 주민 제출값 확인 필요", []);
    else add("- " + x.name + ": 산정값 " + (x.value == null ? "없음" : val(x)) + " · 배점 " + (x.estimated || x.score == null ? "소계 제외" : x.score), [fItem[x.key]]);
  });
  add("- 계산한 항목 소계 " + r.subtotal + "점 (주민동의·사업시급성 빈칸, 도로 두 줄은 도형으로 추정한 값이라 소계 제외, 둘을 합하지 않음, 합계 점수 없음)", [fCount]);
  add("- 노후도(동수) 산정값이 60% 미만이면 입안 불가 구간: 산정값 " + val(oc) + ", 미상 포함 여부에 따라 달라지는지 확인", [fItem.old_cnt, fLine]);
  add("자료: 건축물대장 표제부, 연속지적도, 남구 도로 도형 (기준일 " + pre.base_date + "). 이 문서는 시연용 가상 구역으로 만든 초안이며 실제 신청이 아님.", [fZone], "small");

  // 검사
  const fails = [];
  L.forEach((ln, i) => {
    const src = ln.refs.map((id) => F.find((f) => f.id === id).text);
    const c = Check.compare(ln.text.replace(/^\d\.\s/, ""), src);
    if (!c.pass) fails.push({ line: i, text: ln.text, missing: c.missing, refs: ln.refs });
    if (/[—–]/.test(ln.text)) fails.push({ line: i, text: ln.text, dash: true });
    FORBIDDEN.forEach((w) => { if (ln.text.indexOf(w) >= 0) fails.push({ line: i, text: ln.text, forbidden: w }); });
    if (JUDGE.test(ln.text)) fails.push({ line: i, text: ln.text, judge: ln.text.match(JUDGE)[0] });
  });
  const log = { note: "사전타당성검토 자치구 검토 의견(초안) 원문 대조 기록", zone: demo.name, base_date: pre.base_date, lines: L.length,
    lines_with_numbers: L.filter((l) => Check.tokens(l.text).length).length, pass: fails.length === 0, fails, evidence: F, text: L };
  fs.writeFileSync(LOG, JSON.stringify(log, null, 1));
  if (fails.length) { console.error("원문 대조 실패 " + fails.length + "줄: 파일을 만들지 않음"); fails.forEach((f) => console.error(JSON.stringify(f))); process.exit(1); }

  // web/hwpx.js 의 build 를 그대로 돌리고, JSZip 자리에 파일만 모으는 대역을 넣는다
  const files = [];
  function Zip() {}
  Zip.prototype.file = function (name, content, opt) { files.push({ name, data: Buffer.from(content, "utf8"), store: true }); };
  Zip.prototype.generateAsync = function () { return Promise.resolve(files); };
  const ctx = { JSZip: Zip, Promise, String, Array, Object };
  ctx.window = ctx;
  vm.runInNewContext(fs.readFileSync(W("hwpx.js"), "utf8"), ctx);
  return ctx.Hwpx.build(L.map((l) => ({ text: l.text, style: l.style })), "사전타당성검토 자치구 검토 의견(초안)").then(() => {
    fs.writeFileSync(OUT, storeZip(files));
    console.log("저장", path.relative(ROOT, OUT), fs.statSync(OUT).size, "바이트 · 줄", L.length, "· 숫자 든 줄", log.lines_with_numbers, "· 원문 대조 통과");
  });
}

// 무압축 zip (mimetype 이 맨 앞)
function storeZip(files) {
  const parts = [], central = [];
  let off = 0;
  files.forEach((f) => {
    const name = Buffer.from(f.name, "utf8"), crc = zlib.crc32(f.data) >>> 0, n = f.data.length;
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(0, 8);
    h.writeUInt16LE(0, 10); h.writeUInt16LE(0x21, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(n, 18); h.writeUInt32LE(n, 22);
    h.writeUInt16LE(name.length, 26); h.writeUInt16LE(0, 28);
    parts.push(h, name, f.data);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(0, 10);
    c.writeUInt16LE(0, 12); c.writeUInt16LE(0x21, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(n, 20); c.writeUInt32LE(n, 24);
    c.writeUInt16LE(name.length, 28); c.writeUInt32LE(off, 42);
    central.push(c, name);
    off += 30 + name.length + n;
  });
  const cd = Buffer.concat(central), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10);
  e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat(parts.concat([cd, e]));
}

Promise.resolve().then(main).catch((e) => { console.error(e.message); process.exit(1); });
