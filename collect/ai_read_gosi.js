#!/usr/bin/env node
/*
 * 고시 39건을 AI로 읽기 (구역명·변경 종류·대표 지번) → data/gosi_ai.json
 *
 *   node collect/ai_read_gosi.js            모두 새로 읽음
 *   node collect/ai_read_gosi.js --keep     이미 읽은 고시는 건너뜀
 *
 * 입력: data/gosi.json (목록), data/gosi_bodies.json (토지이음 상세 본문, seq 키)
 * 모델: OpenAI chat/completions (빼곡 서버와 같은 환경변수 OPENAI_API_KEY, OPENAI_MODEL, 기본 gpt-4o-mini)
 *       키는 환경변수가 먼저, 없으면 저장소 .env 에서 읽는다. 키와 요청 내용은 찍지 않는다.
 * 원문 대조 (BR-A1): AI가 낸 값마다 근거 문구가 제목·본문에 그대로 있어야 하고, 값의 숫자·지번·날짜가 근거에 있어야 한다.
 *       통과한 값만 저장한다. 실패한 값은 rejected 에 이유와 함께 남긴다 (화면에는 쓰지 않음).
 * 출처: 규칙 읽기(collect/gosi_rules.js)와 같은 값이면 「교차 일치」, AI만 있으면 「AI」, 규칙만 있으면 「규칙」.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const Check = require(path.join(__dirname, "..", "web", "namgu", "check.js"));
const { changeType, extract } = require(path.join(__dirname, "gosi_rules.js"));

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "data", "gosi_ai.json");
const KEEP = process.argv.includes("--keep");
const TYPES = ["지정", "변경", "해제·연장", "인가", "준공", "확인 필요"];

function envKey(name) {
  if (process.env[name]) return process.env[name].trim();
  const p = path.join(ROOT, ".env");
  if (!fs.existsSync(p)) return "";
  const line = fs.readFileSync(p, "utf8").split(/\n/).map((l) => l.trim()).find((l) => l.startsWith(name + "="));
  return line ? line.slice(name.length + 1).trim().replace(/^["']|["']$/g, "") : "";
}
const KEY = envKey("OPENAI_API_KEY");
const MODEL = envKey("OPENAI_MODEL") || "gpt-4o-mini";
if (!KEY) { console.error("OPENAI_API_KEY 없음: 멈춤"); process.exit(2); }

async function chat(messages) {
  for (let n = 0; n < 3; n++) {
    const r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + KEY },
      body: JSON.stringify({ model: MODEL, temperature: 0, response_format: { type: "json_object" }, messages }),
    });
    if (r.ok) { const j = await r.json(); return { text: j.choices[0].message.content, model: j.model }; }
    const body = (await r.text()).replace(KEY, "***").slice(0, 200);
    if (r.status === 401 || r.status === 403) throw new Error("키 오류 " + r.status + ": " + body);
    await new Promise((res) => setTimeout(res, 2000 * (n + 1)));
    if (n === 2) throw new Error("응답 실패 " + r.status + ": " + body);
  }
}

const SYS = [
  "너는 대구광역시·남구 고시문을 읽는 도우미다. 주어진 제목과 본문에서만 값을 뽑는다. 추측하지 않는다.",
  "JSON 하나만 답한다: {\"zone_name\":{\"value\":\"\",\"evidence\":\"\"},\"change_type\":{\"value\":\"\",\"evidence\":\"\"},\"rep_jibun\":{\"value\":\"\",\"evidence\":\"\"}}",
  "zone_name: 사업·구역·시설의 이름 (예: 대명6동 44구역 재건축구역). 「」『』 안 이름이 있으면 그것.",
  "change_type: 지정, 변경, 해제·연장, 인가, 준공, 확인 필요 중 하나. 정정·변경결정·변경지정은 변경, 사업시행·조합설립·실시계획 인가는 인가, 준공인가·사용검사는 준공.",
  "rep_jibun: 고시가 가리키는 대표 지번 (예: 대명동 1111번지). 동 이름과 번지를 함께. 없으면 빈 문자열.",
  "evidence: 그 값을 뒷받침하는, 제목이나 본문에 글자 그대로 있는 짧은 문구(60자 이내). 고쳐 쓰지 말 것. 값이 없으면 둘 다 빈 문자열.",
].join("\n");

function norm(v) { return Check.squash(String(v || "")).replace(/[「」『』()]/g, ""); }

function verify(field, v, src) {
  if (!v || !v.value) return { ok: false, why: "값 없음" };
  if (!v.evidence || !Check.contains(src, v.evidence)) return { ok: false, why: "근거 문구가 원문에 없음" };
  const cmp = Check.compare(v.value, [v.evidence]);
  if (!cmp.pass) return { ok: false, why: "값의 숫자·지번이 근거에 없음: " + cmp.missing.join(",") };
  if (field === "change_type" && TYPES.indexOf(v.value) < 0) return { ok: false, why: "변경 종류 목록 밖 값" };
  if (field === "zone_name" && !Check.contains(src, v.value.replace(/[「」『』]/g, ""))) return { ok: false, why: "구역명이 원문에 그대로 없음" };
  return { ok: true };
}

async function main() {
  const gosi = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "gosi.json"), "utf8"));
  const bodies = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "gosi_bodies.json"), "utf8"));
  const prev = KEEP && fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : { items: {} };
  const out = { model: MODEL, generated_at: "", method: "AI 읽기 + 원문 대조(BR-A1) + 규칙 비교", items: prev.items || {} };
  let pass = 0, fail = 0, cross = 0, calls = 0;
  for (const g of gosi) {
    if (KEEP && out.items[g.seq]) continue;
    const body = (bodies[g.seq] || {}).body || "";
    const src = g.title + "\n" + body;
    const res = await chat([{ role: "system", content: SYS }, { role: "user", content: "제목: " + g.title + "\n고시번호: " + g.no + "\n본문:\n" + body }]);
    calls++;
    out.model = res.model || MODEL;
    let ai = {};
    try { ai = JSON.parse(res.text); } catch (e) { ai = {}; }
    // 규칙 읽기
    const rx = extract(body);
    const rule = {
      zone_name: (rx.find((e) => e.field === "구역명") || {}).value || "",
      change_type: changeType(g.title),
      rep_jibun: (rx.find((e) => e.field === "대표 지번") || {}).value || "",
    };
    const fields = {}, rejected = {};
    ["zone_name", "change_type", "rep_jibun"].forEach((k) => {
      const v = ai[k] || {};
      const chk = verify(k, v, src);
      const r = rule[k] && rule[k] !== "확인 필요" ? rule[k] : "";
      if (chk.ok) {
        const same = r && norm(r) === norm(v.value);
        fields[k] = { value: v.value, evidence: v.evidence, source: same ? "교차 일치" : "AI", rule: r || "" };
        pass++;
        if (same) cross++;
      } else {
        if (v.value) { rejected[k] = { value: v.value, evidence: v.evidence || "", why: chk.why }; fail++; }
        if (r) fields[k] = { value: r, evidence: k === "change_type" ? g.title : ((rx.find((e) => e.field === (k === "zone_name" ? "구역명" : "대표 지번")) || {}).evidence || ""), source: "규칙", rule: r };
      }
    });
    out.items[g.seq] = { no: g.no, title: g.title, fields, rejected, read_at: new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16).replace("T", " ") };
    process.stdout.write(".");
  }
  out.generated_at = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  out.summary = { gosi: Object.keys(out.items).length, ai_pass: pass, ai_rejected: fail, cross_match: cross, calls };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
  console.log("\n저장 data/gosi_ai.json: " + JSON.stringify(out.summary) + " · 모델 " + out.model);
}
main().catch((e) => { console.error("실패: " + String(e.message).replace(KEY, "***")); process.exit(1); });
