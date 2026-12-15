#!/usr/bin/env node
/*
 * 고시 39건 · 규칙만 vs 규칙+AI 원문 대조 재계산 → data/gosi_extract.json
 *
 *   node collect/gosi_ai_compare.js
 *
 * API를 부르지 않는다. 저장된 AI 답(data/gosi_ai.json 의 fields·rejected)을 같은 원문 대조(gosi_rules.verify)로 다시 검사한다.
 * 입력: data/gosi.json (목록·고시번호·고시일), data/gosi_bodies.json (본문), data/gosi_ai.json (AI 답)
 * 필드
 *   고시번호·고시일 : 목록 값. AI는 읽지 않으므로 규칙만 = 규칙+AI. 고시번호는 원문에 그대로, 고시일은 날짜 토큰이 원문에 있으면 통과
 *   구역명·변경 종류·대표 지번 : 규칙(gosi_rules.extract / changeTypeEv) 과 AI 답을 각각 verify
 *   규칙+AI 최종값 = AI 값이 통과하면 AI, 아니면 통과한 규칙 값 (ai_read_gosi.js 와 같은 순서)
 * 출력: 고시별 참고값(최종값)·규칙값·통과 여부, 필드별 집계표. 정답표(gosi_gold.csv)와 OCR 대조가 이 파일을 쓴다.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const Check = require(path.join(__dirname, "..", "web", "namgu", "check.js"));
const { changeTypeEv, extract, verify, norm } = require(path.join(__dirname, "gosi_rules.js"));

const ROOT = path.resolve(__dirname, "..");
const rd = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8"));
const gosi = rd("data/gosi.json");
const bodies = rd("data/gosi_bodies.json");
const ai = rd("data/gosi_ai.json");

const AI_FIELDS = ["zone_name", "change_type", "rep_jibun"];
const ALL = ["gosi_no", "zone_name", "change_type", "rep_jibun", "gosi_date"];
const LABEL = { gosi_no: "고시번호", zone_name: "구역명", change_type: "변경 종류", rep_jibun: "대표 지번", gosi_date: "고시일" };

function ruleValues(g, body) {
  const rx = extract(body);
  const pick = (f) => rx.find((e) => e.field === f) || null;
  const z = pick("구역명"), j = pick("대표 지번"), ct = changeTypeEv(g.title, body);
  return {
    gosi_no: { value: g.no, evidence: g.no },
    zone_name: z ? { value: z.value, evidence: z.evidence } : null,
    change_type: ct.value !== "확인 필요" ? { value: ct.value, evidence: ct.evidence } : null,
    rep_jibun: j ? { value: j.value, evidence: j.evidence } : null,
    gosi_date: { value: g.date, evidence: g.date },
  };
}

function check(field, v, src) {
  if (!v || !v.value) return { ok: false, why: "값 없음" };
  if (field === "gosi_no") return Check.contains(src, v.value) ? { ok: true } : { ok: false, why: "고시번호가 원문에 없음" };
  if (field === "gosi_date") {
    const c = Check.compare(v.value, [src]);
    return c.pass ? { ok: true } : { ok: false, why: "고시일이 원문에 없음" };
  }
  return verify(field, v, src);
}

const items = [];
const tally = {};
ALL.forEach((f) => { tally[f] = { rule_value: 0, rule_pass: 0, ai_proposed: 0, ai_pass: 0, ai_rejected: 0, cross: 0, ai_only: 0, final_pass: 0 }; });

for (const g of gosi) {
  const body = (bodies[g.seq] || {}).body || "";
  const src = g.title + "\n" + body;
  const rule = ruleValues(g, body);
  const it = ai.items[g.seq] || { fields: {}, rejected: {} };
  const row = { seq: g.seq, no: g.no, title: g.title, fields: {} };
  for (const f of ALL) {
    const t = tally[f];
    const r = rule[f];
    const rc = check(f, r, src);
    if (r) t.rule_value++;
    if (rc.ok) t.rule_pass++;
    let aiv = null, ac = { ok: false };
    if (AI_FIELDS.includes(f)) {
      const kept = it.fields[f];
      if (kept && !kept.source.startsWith("규칙")) aiv = { value: kept.value, evidence: kept.evidence };
      else if (it.rejected[f]) aiv = { value: it.rejected[f].value, evidence: it.rejected[f].evidence };
      if (aiv && aiv.value) {
        t.ai_proposed++;
        ac = check(f, aiv, src);
        if (ac.ok) {
          t.ai_pass++;
          if (rc.ok && norm(r.value) === norm(aiv.value)) t.cross++; else t.ai_only++;
        } else t.ai_rejected++;
      }
    }
    const listed = f === "gosi_no" || f === "gosi_date";
    // 정정 우선 (ai_read_gosi.js 와 같음): 규칙이 정정이면 AI 값보다 먼저
    const corr = f === "change_type" && rc.ok && r.value === "정정" && !(ac.ok && aiv.value === "정정");
    const fin = corr ? { value: r.value, evidence: r.evidence, by: "규칙(정정 우선)" } : ac.ok ? { value: aiv.value, evidence: aiv.evidence, by: rc.ok && norm(r.value) === norm(aiv.value) ? "교차 일치" : "AI" }
      : rc.ok ? { value: r.value, evidence: r.evidence, by: listed ? "목록" : "규칙" } : null;
    if (fin) t.final_pass++;
    // 고시번호·고시일은 본문에 없어도 목록 값을 화면에 쓴다 (대조 통과는 아님)
    const shown = fin || (listed && r ? { value: r.value, evidence: "", by: "목록" } : null);
    row.fields[f] = {
      final: shown ? shown.value : "", final_by: shown ? shown.by : "", evidence: shown ? shown.evidence : "", pass: !!fin,
      rule: r ? r.value : "", rule_pass: rc.ok,
      ai: aiv ? aiv.value : "", ai_pass: !!ac.ok, ai_why: aiv && !ac.ok ? ac.why : "",
    };
  }
  items.push(row);
}

const sum = (k) => ALL.reduce((a, f) => a + tally[f][k], 0);
const sumAI = (k) => AI_FIELDS.reduce((a, f) => a + tally[f][k], 0);
const out = {
  generated_at: new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10),
  method: "저장된 AI 답 재검사 (API 호출 없음) · gosi_rules.verify",
  model: ai.model,
  gosi: items.length,
  tally,
  totals: {
    all_fields: { rule_pass: sum("rule_pass"), final_pass: sum("final_pass") },
    ai_fields: {
      rule_pass: sumAI("rule_pass"), final_pass: sumAI("final_pass"),
      ai_proposed: sumAI("ai_proposed"), ai_pass: sumAI("ai_pass"), ai_rejected: sumAI("ai_rejected"),
      cross: sumAI("cross"), ai_only: sumAI("ai_only"),
    },
  },
  stored_summary: ai.summary,
  items,
};
fs.writeFileSync(path.join(ROOT, "data", "gosi_extract.json"), JSON.stringify(out, null, 1));

console.log("고시 " + items.length + "건 · 모델 " + ai.model);
console.log("| 필드 | 규칙 값 | 규칙만 통과 | AI 제안 | AI 통과 | AI 거부 | 교차 일치 | AI만 | 규칙+AI 통과 |");
console.log("|---|---|---|---|---|---|---|---|---|");
for (const f of ALL) {
  const t = tally[f];
  const a = AI_FIELDS.includes(f);
  console.log("| " + LABEL[f] + " | " + t.rule_value + " | " + t.rule_pass + " | " + (a ? t.ai_proposed : "-") + " | " + (a ? t.ai_pass : "-") + " | " +
    (a ? t.ai_rejected : "-") + " | " + (a ? t.cross : "-") + " | " + (a ? t.ai_only : "-") + " | " + t.final_pass + " |");
}
const A = out.totals.ai_fields;
console.log("AI 읽는 3필드 합계: 규칙만 " + A.rule_pass + " → 규칙+AI " + A.final_pass + " · AI 제안 " + A.ai_proposed + " / 통과 " + A.ai_pass + " / 거부 " + A.ai_rejected + " / 교차 " + A.cross + " / AI만 " + A.ai_only);
console.log("5필드 합계: 규칙만 " + out.totals.all_fields.rule_pass + " → 규칙+AI " + out.totals.all_fields.final_pass + " (최대 " + items.length * ALL.length + ")");
const old = { ai_proposed: 94, ai_pass: 86, cross: 51, ai_only: 35 };   // 2026-11-30 첫 판독 수치
const diff = Object.keys(old).filter((k) => A[k] !== old[k]);
console.log(diff.length ? "2026-11-30 수치(94·86·51·35)와 다름: " + diff.map((k) => k + " " + old[k] + "→" + A[k]).join(", ") : "기존 수치(94·86·51·35)와 같음");
console.log("저장 data/gosi_extract.json");
