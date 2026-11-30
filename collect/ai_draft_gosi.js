#!/usr/bin/env node
/*
 * 시범 고시 3건 검토서 초안을 AI로 미리 만들기 → data/gosi_drafts_ai.json
 *
 *   node collect/ai_draft_gosi.js
 *
 * 입력: web/data/namgu/gosi.json (빌드 결과: 원문·추출·건수), data/namgu_numbers.json (시범 사례 숫자)
 * AI에는 번호를 붙인 근거 목록(F1, F2 …: 원문 문구 또는 계산 결과)만 주고, 줄마다 쓴 근거 번호를 적게 한다.
 * 검사 (하나라도 어기면 다시 쓰게 하고, 5번 모두 실패하면 저장하지 않음 → 화면은 규칙 문장 기본 초안)
 *   - 개조식: 큰 항목은 「○ 」로 시작, 세부 줄은 「- 」로 시작, 세부 줄 끝은 ~함 / ~임
 *   - 대시(—, –) 금지, 판정 표현 금지어 금지
 *   - 원문 대조(BR-A1): 줄의 숫자·지번·날짜가 그 줄이 든 근거와 원문에 모두 있음
 * 키: 환경변수 또는 저장소 .env 의 OPENAI_API_KEY (빼곡 서버와 같은 이름). 값은 찍지 않는다.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const Check = require(path.join(__dirname, "..", "web", "namgu", "check.js"));

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "data", "gosi_drafts_ai.json");
const FORBIDDEN = ["위법", "불법 건축물", "불법건축물", "강제", "철거 대상"];
const fmt = (n) => Number(n).toLocaleString("en-US");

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
  const r = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + KEY },
    body: JSON.stringify({ model: MODEL, temperature: 0.2, response_format: { type: "json_object" }, messages }),
  });
  if (!r.ok) {
    const body = (await r.text()).replace(KEY, "***").slice(0, 200);
    throw new Error((r.status === 401 || r.status === 403 ? "키 오류 " : "응답 실패 ") + r.status + ": " + body);
  }
  const j = await r.json();
  return { text: j.choices[0].message.content, model: j.model };
}

/** 고시 하나의 근거 목록 */
function factsOf(g, c) {
  const F = [];
  const add = (kind, text) => { F.push({ id: "F" + (F.length + 1), kind, text }); };
  const ex = (f) => (g.extract || []).filter((e) => e.field === f);
  add("계산", "고시 목록: " + g.no + " · 고시일 " + g.date + " · 제목 " + g.title + " · 변경 종류 " + g.change);
  ex("구역명").forEach((e) => add("원문", e.evidence));
  ex("대표 지번").forEach((e) => add("원문", e.evidence));
  ex("이전 고시").forEach((e) => add("원문", e.evidence));
  ex("근거 법령").forEach((e) => add("원문", e.evidence));
  add("계산", "토지이용계획 정비구역 속성과 구역 도형이 모두 해당하는 대상 필지 " + c.parcels_target + "필지");
  add("계산", "대상 필지 위 남구 건물 " + g.counts.대상 + "동");
  add("계산", "대상 건물 중 사용승인일이 있는 건물 " + c.bldg_target_useapr_known + "동");
  if (c.bldg_target_useapr_known) add("계산", "그중 30년 이상(기준일 2026-11-30, 사용승인 1996-11-30 이전) " + c.bldg_target_old30 + "동, 비율 " + c.bldg_target_old30_pct + "%");
  add("계산", "법정동별 대상 건물: " + ["대명동", "봉덕동", "이천동"].map((e) => e + " " + g.by_emd[e].대상 + "동").join(", "));
  add("계산", "두 기준 중 하나만 해당하는 확인 필요 필지 " + c.parcels_check + "필지, 그 위 건물 " + g.counts.경계선 + "동");
  add("계산", "브이월드 구역 도형 고시일 " + c.zone_gosi_date + ", 이번 고시일 " + g.date + " → 도형 반영 대기");
  if (c.zone_area_m2) add("계산", "구역 도형 면적 " + fmt(c.zone_area_m2) + "㎡");
  add("계산", "고시문에 지번조서 없음. 구역은 필지별 토지이용계획 속성과 브이월드 구역 도형으로 확인");
  (g.mismatch || []).forEach((m) => add("계산", "두 기준이 다른 필지 " + m.jibun + ": " + m.reason));
  return F;
}

const SYS = [
  "너는 대구광역시 남구 건축과 담당자를 돕는 검토서 초안 작성자다. 주어진 근거 목록(F1, F2 …)에 있는 사실만 쓴다.",
  "개조식으로 쓴다. 큰 항목 제목은 「○ 」로 시작, 세부 줄은 「- 」로 시작하고 반드시 「~함」 또는 「~임」 글자로 끝낸다. 「~됨」「~없음」「~있음」으로 끝내지 말고 「81필지임」「77동임」「지번조서가 없는 상태임」「확인이 필요함」처럼 짧게 쓴다. 「~인 것임」「~된 것임」처럼 늘여 쓰지 않는다.",
  "근거에 없는 숫자·날짜·지번은 절대 쓰지 않는다. 숫자를 새로 계산하거나 반올림하지 않는다.",
  "대시 문자(—, –)를 쓰지 않는다. 「위법」「불법」「강제」「철거 대상」 같은 판정 표현을 쓰지 않는다. 법률 판단을 하지 않는다.",
  "항목: ○ 개요, ○ 영향 건수, ○ 법정동별 대상 건물, ○ 확인 필요 사항, ○ 담당자 검토 제안. 항목마다 세부 줄 1~4개.",
  "JSON 하나만 답한다: {\"sections\":[{\"title\":\"○ 개요\",\"lines\":[{\"text\":\"- …함\",\"facts\":[\"F1\"]}]}]}",
].join("\n");

function lint(d, F, src, g) {
  const errs = [];
  const byId = Object.fromEntries(F.map((f) => [f.id, f]));
  if (!d || !Array.isArray(d.sections) || !d.sections.length) return ["sections 없음"];
  d.sections.forEach((s) => {
    if (!/^○ /.test(s.title || "")) errs.push("큰 항목이 ○ 로 시작하지 않음: " + s.title);
    (s.lines || []).forEach((l) => {
      const t = String(l.text || "");
      if (!/^- /.test(t)) errs.push("세부 줄이 - 로 시작하지 않음: " + t);
      if (!/(함|임)\.?$/.test(t.trim())) errs.push("~함/~임으로 끝나지 않음: " + t);
      if (/[—–]/.test(t + s.title)) errs.push("대시 사용: " + t);
      FORBIDDEN.forEach((w) => { if ((t + s.title).includes(w)) errs.push("금지어 " + w + ": " + t); });
      const cited = (l.facts || []).map((id) => byId[id]).filter(Boolean);
      if (!cited.length) errs.push("근거 번호 없음: " + t);
      const r = Check.compare(t, cited.map((f) => f.text).concat([src, g.no, g.date]));
      if (!r.pass) errs.push("근거에 없는 값 " + r.missing.join(",") + ": " + t);
    });
    if (!(s.lines || []).length) errs.push("세부 줄 없음: " + s.title);
  });
  return errs;
}

async function main() {
  const gosi = JSON.parse(fs.readFileSync(path.join(ROOT, "web", "data", "namgu", "gosi.json"), "utf8"));
  const nums = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "namgu_numbers.json"), "utf8"));
  const out = { model: MODEL, generated_at: new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10), drafts: {}, failed: {} };
  for (const c of nums.cases) {
    const g = gosi.find((x) => x.no === c.gosi);
    const F = factsOf(g, c);
    const src = g.source.text;
    const user = "고시: " + g.no + " (" + g.zone + ")\n근거 목록:\n" + F.map((f) => f.id + " [" + f.kind + "] " + f.text).join("\n");
    const msgs = [{ role: "system", content: SYS }, { role: "user", content: user }];
    let done = null, last = [];
    for (let n = 1; n <= 5 && !done; n++) {
      const res = await chat(msgs);
      out.model = res.model || MODEL;
      let d = null;
      try { d = JSON.parse(res.text); } catch (e) { d = null; }
      const errs = lint(d, F, src, g);
      if (!errs.length) done = { d, tries: n };
      else {
        last = errs;
        msgs.push({ role: "assistant", content: res.text }, { role: "user", content: "다음을 고쳐 JSON 전체를 다시 답하라:\n" + errs.slice(0, 12).join("\n") });
      }
    }
    if (done) {
      out.drafts[g.id] = { no: g.no, zone: g.zone, facts: F, sections: done.d.sections, tries: done.tries };
      console.log(g.zone + ": 통과 (" + done.tries + "번째)");
    } else {
      out.failed[g.id] = { no: g.no, errors: last.slice(0, 20) };
      console.log(g.zone + ": 5번 모두 검사 탈락 → 기본 문장 사용 (" + last.length + "개 문제)");
    }
  }
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
  console.log("저장 data/gosi_drafts_ai.json · 모델 " + out.model);
}
main().catch((e) => { console.error("실패: " + String(e.message).replace(KEY, "***")); process.exit(1); });
