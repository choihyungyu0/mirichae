// 건축물조서 대조 검증: 대명4동 표제부로 「시험용 조서」를 만들고 오류를 정해진 개수만큼 심은 뒤 잡는지 센다
//   시험용 조서는 실제 제출 조서가 아니다. 건축물대장 표제부(공개 자료)를 옮겨 적고 일부러 틀리게 만든 파일이다.
//   오류: 구조 바꾸기 20 · 사용승인연도 바꾸기 20 · 건물 빼기 15 · 없는 건물 넣기 15 (난수 씨앗 2026 고정)
//   파일: data/josuh_test/시험용_조서_대명4동.{csv,xlsx,hwpx} (보통 열 이름), 시험용_조서_대명4동_낯선열.csv (규칙으로 못 읽는 열 이름 → AI 판독)
//   결과: data/josuh_eval.json
// 사용: node collect/eval_josuh.js [--ai]   (--ai 면 낯선 열 파일을 collect/ai_read_josuh.js 로 판독, OPENAI_API_KEY 필요)
"use strict";
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const J = require("../web/josuh.js");
const P = require("../web/prescreen.js");

const ROOT = path.join(__dirname, "..");
const DIR = path.join(ROOT, "data", "josuh_test");
const N = { struct: 20, year: 20, remove: 15, add: 15 };
fs.mkdirSync(DIR, { recursive: true });

function rng(seed) { return function () { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rand = rng(2026);
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

const pre = JSON.parse(fs.readFileSync(path.join(ROOT, "web", "data", "namgu", "prescreen.json"), "utf8"));
const zone = pre.zones.find((z) => z.name === "대명4동 재개발구역");
const byPnu = {};
pre.bldgs.forEach((b) => { (byPnu[b[0]] = byPnu[b[0]] || []).push(b); });
const mains = [];
zone.pnus.forEach((p) => (byPnu[p] || []).forEach((b) => { if (+b[P.I.main] === 1) mains.push(b); }));

// 오류 심기 (서로 다른 건물에)
const pick = shuffle(mains.map((_, i) => i).filter((i) => /^\d{8}$/.test(mains[i][P.I.useapr]) && mains[i][P.I.strct]));
const plant = { struct: new Set(pick.slice(0, N.struct)), year: new Set(pick.slice(N.struct, N.struct + N.year)), remove: new Set(pick.slice(N.struct + N.year, N.struct + N.year + N.remove)) };
const SWAP = { 벽돌구조: "철근콘크리트구조", 철근콘크리트구조: "벽돌구조", 블록구조: "경량철골구조", 일반목구조: "벽돌구조" };
const fmtDay = (d) => (/^\d{8}$/.test(d || "") ? d.slice(0, 4) + "." + d.slice(4, 6) + "." + d.slice(6) : d || ""); // 대장에 연도만 있으면 그대로
const head = ["연번", "소재지", "주용도", "구조", "연면적(㎡)", "사용승인일", "허가유무"];
const rows = [], truth = [];
mains.forEach((b, i) => {
  if (plant.remove.has(i)) { truth.push({ kind: "remove", b }); return; }
  let st = b[P.I.strct], day = b[P.I.useapr];
  if (plant.struct.has(i)) { st = SWAP[st] || "벽돌구조"; truth.push({ kind: "struct", b, row: rows.length }); }
  if (plant.year.has(i)) { const dy = (1 + Math.floor(rand() * 15)) * (rand() < 0.5 ? -1 : 1); day = String(+day.slice(0, 4) + dy) + day.slice(4); truth.push({ kind: "year", b, row: rows.length }); }
  rows.push([rows.length + 1, "대구광역시 남구 " + b[P.I.addr], b[P.I.purps], st, b[P.I.tot], fmtDay(day), "허가"]);
});
const emptyLots = shuffle(zone.pnus.filter((p) => !(byPnu[p] || []).some((b) => +b[P.I.main] === 1)));
for (let k = 0; k < N.add; k++) {
  const p = emptyLots[k], addr = { "2720010300": "대명동" }[p.slice(0, 10)] + " " + (+p.slice(11, 15)) + (+p.slice(15) ? "-" + (+p.slice(15)) : "") + "번지";
  truth.push({ kind: "add", pnu: p, row: rows.length });
  rows.push([rows.length + 1, "대구광역시 남구 " + addr, "단독주택", "벽돌구조", (60 + Math.floor(rand() * 140)).toFixed(2), "1980.05.01", "무허가"]);
}

// 파일 쓰기
const csvCell = (v) => { v = String(v == null ? "" : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
const toCsv = (h, rs) => "﻿" + [h].concat(rs).map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
const CRC = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(files) { // 압축 없이 저장(method 0)
  const parts = [], cen = []; let off = 0;
  Object.entries(files).forEach(([name, text]) => {
    const nb = Buffer.from(name, "utf8"), db = Buffer.from(text, "utf8"), crc = crc32(db);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(db.length, 18); lh.writeUInt32LE(db.length, 22); lh.writeUInt16LE(nb.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(db.length, 20); ch.writeUInt32LE(db.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
    parts.push(lh, nb, db); cen.push(ch, nb); off += 30 + nb.length + db.length;
  });
  const cd = Buffer.concat(cen), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(cen.length / 2, 8); end.writeUInt16LE(cen.length / 2, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat(parts.concat([cd, end]));
}
const x = (v) => String(v == null ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function xlsx(h, rs) {
  const col = (i) => String.fromCharCode(65 + i);
  const sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
    [h].concat(rs).map((r, ri) => `<row r="${ri + 1}">` + r.map((v, ci) => `<c r="${col(ci)}${ri + 1}" t="inlineStr"><is><t>${x(v)}</t></is></c>`).join("") + "</row>").join("") + "</sheetData></worksheet>";
  return zip({
    "[Content_Types].xml": '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    "_rels/.rels": '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    "xl/workbook.xml": '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="건축물조서" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": sheet,
  });
}
function hwpx(h, rs) { // 표 읽기 시험용 최소 구조 (한글 프로그램에서 여는지는 확인하지 않음)
  const tc = (v) => `<hp:tc><hp:subList><hp:p><hp:run><hp:t>${x(v)}</hp:t></hp:run></hp:p></hp:subList></hp:tc>`;
  const sec = '<?xml version="1.0" encoding="UTF-8"?><hs:sec xmlns:hs="http://www.hancom.co.kr/hwpml/2011/section" xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph"><hp:p><hp:run><hp:t>시험용 건축물조서 (실제 제출 조서 아님)</hp:t></hp:run></hp:p><hp:p><hp:run><hp:tbl>' +
    [h].concat(rs).map((r) => "<hp:tr>" + r.map(tc).join("") + "</hp:tr>").join("") + "</hp:tbl></hp:run></hp:p></hs:sec>";
  return zip({ mimetype: "application/hwp+zip", "Contents/section0.xml": sec });
}
const base = path.join(DIR, "시험용_조서_대명4동");
fs.writeFileSync(base + ".csv", toCsv(head, rows));
fs.writeFileSync(base + ".xlsx", xlsx(head, rows));
fs.writeFileSync(base + ".hwpx", hwpx(head, rows));
const oddHead = ["번호", "건물 소재", "쓰임새", "골조", "바닥면적 합계", "준공 일자", "허가 여부"];
fs.writeFileSync(base + "_낯선열.csv", toCsv(oddHead, rows));

function score(out) {
  const res = { planted: { ...N }, caught: { struct: 0, year: 0, remove: 0, add: 0 }, false_pos: 0, classes: {} };
  out.forEach((o) => { res.classes[o.cls] = (res.classes[o.cls] || 0) + 1; });
  const used = new Set();
  truth.forEach((t) => {
    let hit = null;
    if (t.kind === "struct" || t.kind === "year") hit = out.find((o) => o.row === t.row && o.cls === "값 다름" && o.b === t.b && o.diff.some((d) => d[0] === (t.kind === "struct" ? "구조" : "사용승인일")));
    if (t.kind === "remove") hit = out.find((o) => o.cls === "대장에만 있음" && o.b === t.b);
    if (t.kind === "add") hit = out.find((o) => o.cls === "조서에만 있음" && o.row === t.row);
    if (hit) { res.caught[t.kind]++; used.add(hit); }
  });
  res.false_list = [];
  out.forEach((o) => { if (o.cls !== "일치" && !used.has(o)) { res.false_pos++; res.false_list.push({ cls: o.cls, pnu: o.pnu, row: o.r ? o.r.slice(1, 6) : null, diff: o.diff || null, reason: o.reason || "" }); } });
  res.missed = Object.fromEntries(Object.keys(N).map((k) => [k, N[k] - res.caught[k]]));
  return res;
}
async function run(file, aiMap) {
  const rs = await J.readTable(file, fs.readFileSync(file), (d) => zlib.inflateRawSync(Buffer.from(d)));
  const prep = J.prepare(rs, aiMap);
  const ok = J.FIELDS.filter((f) => prep.map && prep.map[f] != null);
  if (prep.map == null || prep.map.addr == null) return { file: path.basename(file), mapped: ok, report: prep.report || prep.error, result: null };
  return { file: path.basename(file), rows: prep.body.length, mapped: ok, report: prep.report, result: score(J.compare(prep.body, prep.map, byPnu, zone.pnus)) };
}
(async () => {
  const out = { note: "시험용 조서: 건축물대장 표제부(대명4동 재개발구역 일치 필지 주건축물)를 옮겨 적고 오류를 일부러 심은 파일. 실제 제출 조서가 아님", seed: 2026, buildings: mains.length, planted: N, runs: [] };
  for (const ext of ["csv", "xlsx", "hwpx"]) out.runs.push(await run(base + "." + ext));
  const odd = base + "_낯선열.csv";
  const ruleOnly = await run(odd);
  ruleOnly.mode = "규칙만";
  out.runs.push(ruleOnly);
  if (process.argv.includes("--ai")) {
    const { readMap } = require("./ai_read_josuh.js");
    const m = await readMap(odd);
    fs.writeFileSync(odd + ".map.json", JSON.stringify(m, null, 1));
    const r = await run(odd, { header_row: m.header_row, columns: m.columns });
    r.mode = "규칙 → AI 판독 → 원문 대조";
    r.ai_model = m.ai && m.ai.model;
    out.runs.push(r);
  }
  fs.writeFileSync(path.join(ROOT, "data", "josuh_eval.json"), JSON.stringify(out, null, 1));
  console.log("시험용 조서 건물", mains.length, "→ 조서 줄", rows.length, "· 심은 오류", JSON.stringify(N));
  out.runs.forEach((r) => {
    console.log(r.file, r.mode || "", "· 찾은 열", r.mapped.join(","));
    if (r.result) console.log("  잡음", JSON.stringify(r.result.caught), "놓침", JSON.stringify(r.result.missed), "잘못 잡음", r.result.false_pos, "분류", JSON.stringify(r.result.classes));
    else console.log("  주소 열을 못 찾아 대조 못 함");
  });
})().catch((e) => { console.error(e); process.exit(1); });
