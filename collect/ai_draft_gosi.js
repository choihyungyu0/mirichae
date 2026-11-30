#!/usr/bin/env node
/*
 * 시범 고시 3건 검토서 초안을 AI로 미리 만들기 → data/gosi_drafts_ai.json
 *
 *   node collect/ai_draft_gosi.js
 *
 * 입력: web/data/namgu/gosi.json (빌드 결과: 원문·추출·건수), data/namgu_numbers.json (시범 사례 숫자)
 * AI에는 번호를 붙인 근거 목록(F1, F2 …: 원문 문구 또는 계산 결과)만 주고, 줄마다 쓴 근거 번호를 적게 한다.
 * 검사 (하나라도 어기면 다시 쓰게 하고, 8번 모두 실패하면 저장하지 않음 → 화면은 규칙 문장 기본 초안)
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

/** 고시 하나의 근거 목록. 0인 항목은 넣지 않는다. 「제안 근거」는 담당자 검토 제안에만 쓰는 데이터 사실 */
function factsOf(g, c, nums) {
  const F = [];
  const add = (kind, text) => { F.push({ id: "F" + (F.length + 1), kind, text }); };
  const ex = (f) => (g.extract || []).filter((e) => e.field === f);
  const pf = g.profile || {};
  add("계산", "고시 목록: " + g.no + " · 고시일 " + g.date + " · 제목 " + g.title + " · 변경 종류 " + g.change);
  ex("구역명").forEach((e) => add("원문", e.evidence));
  ex("대표 지번").forEach((e) => add("원문", e.evidence));
  ex("근거 법령").forEach((e) => add("원문", e.evidence));
  const prev = ex("이전 고시");
  if (prev.length) add("원문", "이전 고시 이력: " + prev.map((e) => e.evidence).join(", "));
  if (c.parcels_target) add("계산", "토지이용계획 정비구역 속성과 구역 도형이 모두 해당하는 대상 필지 " + c.parcels_target + "필지");
  if (g.counts.대상) add("계산", "대상 필지 위 남구 건물 " + g.counts.대상 + "동");
  if (pf.use_top && pf.use_top.length) add("계산", "대상 건물 주용도 상위: " + pf.use_top.map((u) => u.name + " " + u.count + "동").join(", "));
  if (pf.decades && pf.decades.length) add("계산", "대상 건물 사용승인 연대별: " + pf.decades.map((d) => d.decade + " " + d.count + "동").join(", "));
  if (c.bldg_target_useapr_known) add("계산", "대상 건물 중 사용승인일이 있는 건물 " + c.bldg_target_useapr_known + "동");
  if (c.bldg_target_old30) add("계산", "그중 30년 이상(기준일 2026-11-30, 사용승인 1996-11-30 이전) " + c.bldg_target_old30 + "동, 비율 " + c.bldg_target_old30_pct + "%");
  const emd = ["대명동", "봉덕동", "이천동"].filter((e) => g.by_emd[e].대상);
  if (emd.length) add("계산", "법정동별 대상 건물: " + emd.map((e) => e + " " + g.by_emd[e].대상 + "동").join(", "));
  if (c.parcels_check) add("계산", "두 기준 중 하나만 해당하는 확인 필요 필지 " + c.parcels_check + "필지" + (g.counts.경계선 ? ", 그 위 건물 " + g.counts.경계선 + "동" : ""));
  if (c.zone_area_m2) add("계산", "구역 도형 면적 " + fmt(c.zone_area_m2) + "㎡");
  add("계산", "고시문에 지번조서 없음. 구역은 필지별 토지이용계획 속성과 브이월드 구역 도형으로 확인");
  // 담당자 검토 제안의 근거: 데이터에서 나온 구체적 사실만
  if (g.pending) add("제안 근거", "구역 도형이 기준일 " + c.zone_gosi_date + " 이후 갱신되지 않아(이번 고시일 " + g.date + ") 대구시에 도형 갱신 여부 확인이 필요함");
  if (c.bldg_target_old30_pct != null && c.bldg_target_old30_pct > nums.old30.pct_of_known)
    add("제안 근거", "대상 건물 30년 이상 비율 " + c.bldg_target_old30_pct + "%가 남구 평균 " + nums.old30.pct_of_known + "%보다 높아 노후 건물 안전 점검 우선 검토가 필요함");
  if (c.bldg_target_useapr_known && g.counts.대상 > c.bldg_target_useapr_known)
    add("제안 근거", "대상 건물 " + g.counts.대상 + "동 중 사용승인일이 없는 " + (g.counts.대상 - c.bldg_target_useapr_known) + "동은 노후 비율에서 빠져 건축물대장 확인이 필요함");
  if (g.counts.대상 && !c.bldg_target_useapr_known)
    add("제안 근거", "대상 건물 " + g.counts.대상 + "동 모두 사용승인일이 없어 건축물대장으로 노후 여부 확인이 필요함");
  if (c.parcels_check) add("제안 근거", "두 기준 중 하나만 해당하는 확인 필요 필지 " + c.parcels_check + "필지는 결정도와 맞춰 경계 확인이 필요함");
  if ((g.mismatch || []).length) {
    const byWhy = {};
    g.mismatch.forEach((m) => { (byWhy[m.reason] = byWhy[m.reason] || []).push(m.jibun); });
    add("제안 근거", "두 기준이 다른 필지 " + g.mismatch.length + "곳(" + Object.keys(byWhy).map((w) => w + " " + byWhy[w].join("·")).join(", ") + ")은 현장·결정도 확인이 필요함");
  }
  return F;
}

const SYS = [
  "너는 대구광역시 남구 건축과 담당자를 돕는 검토서 초안 작성자다. 주어진 근거 목록(F1, F2 …)에 있는 사실만 쓴다.",
  "개조식으로 쓴다. 큰 항목 제목은 「○ 」로 시작, 세부 줄은 「- 」로 시작하고 반드시 「~함」 또는 「~임」 글자로 끝낸다. 「~됨」「~없음」「~있음」으로 끝내지 말고 「81필지임」「77동임」「지번조서가 없는 상태임」「확인이 필요함」처럼 짧게 쓴다. 「~인 것임」「~된 것임」처럼 늘여 쓰지 않는다.",
  "근거에 없는 숫자·날짜·지번은 절대 쓰지 않는다. 숫자를 새로 계산하거나 반올림하지 않는다.",
  "대시 문자(—, –)를 쓰지 않는다. 「위법」「불법」「강제」「철거 대상」 같은 판정 표현을 쓰지 않는다. 법률 판단을 하지 않는다.",
  "항목: ○ 개요, ○ 영향 건수, ○ 대상 건물 구성, ○ 확인 필요 사항, ○ 담당자 검토 제안. 항목마다 세부 줄 1~4개. 근거가 없는 항목은 빼도 된다.",
  "○ 대상 건물 구성에는 주용도 상위와 사용승인 연대별 동수, 법정동별 대상 건물, 이전 고시 이력을 쓴다.",
  "○ 담당자 검토 제안에는 [제안 근거] 사실만 한 줄에 하나씩 구체적으로 쓴다 (날짜·숫자를 넣어서). 「추가 검토가 필요함」 같은 막연한 줄은 쓰지 않는다. [제안 근거] 문장을 날짜·숫자·지번까지 거의 그대로 옮겨 쓴다.",
  "0동, 0필지처럼 0인 숫자는 쓰지 않는다.",
  "JSON 하나만 답한다: {\"sections\":[{\"title\":\"○ 개요\",\"lines\":[{\"text\":\"- …함\",\"facts\":[\"F1\"]}]}]}",
].join("\n");

function lint(d, F, src, g) {
  const isSuggest = (t) => /담당자 검토 제안/.test(t || "");
  const errs = [];
  const byId = Object.fromEntries(F.map((f) => [f.id, f]));
  if (!d || !Array.isArray(d.sections) || !d.sections.length) return ["sections 없음"];
  ["개요", "영향 건수", "확인 필요 사항", "담당자 검토 제안"].forEach((h) => { if (!d.sections.some((s) => (s.title || "").includes(h))) errs.push("필수 항목 없음: ○ " + h); });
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
      const r = Check.compare(t, cited.map((f) => f.text).concat([g.no, g.date]));
      [["주용도", "주용도"], ["연대", "연대"], ["이전 고시", "이전 고시"], ["30년", "30년"], ["법정동", "법정동"], ["면적", "면적"]].forEach((kw) => {
        if (t.includes(kw[0]) && !cited.some((f) => f.text.includes(kw[1]))) errs.push("「" + kw[0] + "」을 썼지만 그 근거를 들지 않음: " + t);
      });
      if (!r.pass) errs.push("근거에 없는 값 " + r.missing.join(",") + ": " + t);
      if (/(^|[^0-9.,])0\s*(동|필지|건|세대|%|개)/.test(t)) errs.push("0인 항목을 씀: " + t);
      if (t.includes("지번조서") && !t.includes("고시문")) errs.push("지번조서가 없는 것은 고시문임 (주어를 고시문으로): " + t);
      if (isSuggest(s.title)) {
        if (!cited.some((f) => f.kind === "제안 근거")) errs.push("담당자 검토 제안이 [제안 근거]를 쓰지 않음: " + t);
        if (!Check.tokens(t).length) errs.push("담당자 검토 제안에 날짜·숫자가 없음(막연함): " + t);
      }
    });
    if (!(s.lines || []).length) errs.push("세부 줄 없음: " + s.title);
    if ((s.lines || []).length > 4) errs.push("세부 줄이 4개를 넘음: " + s.title);
  });
  return errs;
}

async function main() {
  const gosi = JSON.parse(fs.readFileSync(path.join(ROOT, "web", "data", "namgu", "gosi.json"), "utf8"));
  const nums = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "namgu_numbers.json"), "utf8"));
  // --only=<토지이음 seq,…> : 그 고시만 다시 만들고 나머지는 앞서 만든 초안을 그대로 둔다
  const onlyArg = (process.argv.find((a) => a.startsWith("--only=")) || "").slice(7).split(",").filter(Boolean);
  const prev = onlyArg.length && fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : null;
  const out = { model: MODEL, generated_at: new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10), drafts: prev ? prev.drafts : {}, failed: {} };
  for (const c of nums.cases) {
    const g = gosi.find((x) => x.no === c.gosi);
    if (onlyArg.length && onlyArg.indexOf(g.id) < 0) continue;
    delete out.drafts[g.id];
    const F = factsOf(g, c, nums);
    const src = g.source.text;
    const user = "고시: " + g.no + " (" + g.zone + ")\n근거 목록:\n" + F.map((f) => f.id + " [" + f.kind + "] " + f.text).join("\n");
    const msgs = [{ role: "system", content: SYS }, { role: "user", content: user }];
    let done = null, last = [];
    for (let n = 1; n <= 8 && !done; n++) {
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
      console.log(g.zone + ": 8번 모두 검사 탈락 → 기본 문장 사용 (" + last.length + "개 문제)");
    }
  }
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
  console.log("저장 data/gosi_drafts_ai.json · 모델 " + out.model);
}
main().catch((e) => { console.error("실패: " + String(e.message).replace(KEY, "***")); process.exit(1); });
