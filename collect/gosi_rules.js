/*
 * 빼곡 남구판 — 고시 규칙 읽기 (빌드와 AI 읽기 비교가 함께 쓴다)
 *   changeType(제목, 본문) → 정정 / 준공 / 해제·연장 / 인가 / 승인 / 작성 / 변경 / 지정 / 확인 필요
 *   changeTypeEv(제목, 본문) → { value, evidence }  (근거 문구는 제목 또는 본문 부분 문자열)
 *   extract(원문) → [{field, value, evidence}] 구역명·대표 지번·이전 고시·근거 법령·구역 면적
 */
"use strict";
const Check = require(require("path").join(__dirname, "..", "web", "namgu", "check.js"));
const TYPES = ["지정", "변경", "정정", "해제·연장", "인가", "승인", "작성", "준공", "확인 필요"];
// ---------------------------------------------------------------- 고시 변경 종류 (GSI-04)
// 본문의 「…고시된」「…고시되고」처럼 앞선 고시를 가리키는 구절 (변경 종류 근거에서 뺀다)
const PRIOR = /고시\s*(?:되고|된|되었던|하였던)/;
function stripPrior(body) {
  return String(body || "").split(/(?<=[,.]|\n)/).filter((c) => !PRIOR.test(c)).join("");
}

function changeTypeEv(title, body) {
  const t = String(title || "");
  const b = stripPrior(body);
  const tail = b.replace(/\s+$/, "").slice(-80);
  // 1) 정정을 먼저 본다: 제목에 정정, 또는 본문 끝이 「정정 고시」
  if (/정정/.test(t)) return { value: "정정", evidence: t };
  const ft = tail.match(/정정\s*고시(?:합니다|함)?\.?$/);
  if (ft) return { value: "정정", evidence: ft[0] };
  if (/준공|사용검사/.test(t)) return { value: "준공", evidence: t };
  if (/해제/.test(t)) return { value: "해제·연장", evidence: t };
  if (/인가/.test(t)) return { value: "인가", evidence: t };
  if (/승인/.test(t)) return { value: "승인", evidence: t };
  // 실시계획 고시인데 인가·변경이 없으면 본문에서 「작성」 확인
  if (/실시계획/.test(t) && !/변경/.test(t)) {
    const m = b.match(/실시계획을?\s*작성[^,.\n]{0,10}/);
    if (m) return { value: "작성", evidence: m[0].trim() };
  }
  if (/변경/.test(t)) return { value: "변경", evidence: t };
  if (/지정|결정/.test(t)) return { value: "지정", evidence: t };
  return { value: "확인 필요", evidence: "" };
}
function changeType(title, body) { return changeTypeEv(title, body).value; }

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

// ---------------------------------------------------------------- 원문 대조 (BR-A1)
// AI 읽기(ai_read_gosi.js)와 규칙·AI 비교(gosi_ai_compare.js)가 같은 함수를 쓴다
function norm(v) { return Check.squash(String(v || "")).replace(/[「」『』()]/g, ""); }

function verify(field, v, src) {
  if (!v || !v.value) return { ok: false, why: "값 없음" };
  if (!v.evidence || !Check.contains(src, v.evidence)) return { ok: false, why: "근거 문구가 원문에 없음" };
  const cmp = Check.compare(v.value, [v.evidence]);
  if (!cmp.pass) return { ok: false, why: "값의 숫자·지번이 근거에 없음: " + cmp.missing.join(",") };
  if (field === "change_type" && TYPES.indexOf(v.value) < 0) return { ok: false, why: "변경 종류 목록 밖 값" };
  if (field === "change_type" && PRIOR.test(v.evidence)) return { ok: false, why: "근거가 앞선 고시를 가리키는 구절" };
  if (field === "zone_name" && !Check.contains(src, v.value.replace(/[「」『』]/g, ""))) return { ok: false, why: "구역명이 원문에 그대로 없음" };
  return { ok: true };
}

module.exports = { changeType, changeTypeEv, stripPrior, extract, verify, norm, TYPES };
