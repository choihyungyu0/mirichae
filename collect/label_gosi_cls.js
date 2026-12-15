// 자체 고시 분류기 정답 만들기: 규칙(collect/gosi_rules.js changeTypeEv)과 gpt-4o-mini 가 각각 변경 종류 9개 중 하나를 고른다
//   규칙: 「맨 뒤 행위어」 기준 changeTypeLast (기존 changeTypeEv 값도 rule_old 로 남겨 전후 일치율을 비교)
//   대상: data/gosi_region.json (토지이음 대구·경북 고시) + 남구 39건 (data/gosi.json, data/gosi_bodies.json)
//   AI 프롬프트의 변경 종류 정의는 collect/ai_read_gosi.js 와 같다. 본문은 앞 2,000자만 보낸다 (호출 비용을 줄이려고)
//   이미 AI 값이 있는 seq 는 다시 묻지 않는다. 동시에 6건씩 묻는다
//   결과: data/gosi_cls_labels.json {model, usage, seconds, items: {seq: {rule, rule_ev, ai, ai_ev}}}
// 사용: node collect/label_gosi_cls.js [--no-ai]
"use strict";
const fs = require("fs");
const path = require("path");
const R = require("./gosi_rules.js");
const { envKey, chat } = require("./ai_read_josuh.js");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "data", "gosi_cls_labels.json");
const TYPES = ["지정", "변경", "정정", "해제·연장", "인가", "승인", "작성", "준공", "확인 필요"];
const BODY_MAX = 2000;
const SYS = [
  "너는 대구광역시·경상북도 고시문을 읽는 도우미다. 주어진 제목과 본문에서만 판단한다. 추측하지 않는다.",
  "JSON 하나만 답한다: {\"change_type\":{\"value\":\"\",\"evidence\":\"\"}}",
  "change_type: 지정, 변경, 정정, 해제·연장, 인가, 승인, 작성, 준공, 확인 필요 중 하나. 정정 고시는 정정(정정을 먼저 본다). 변경결정·변경지정은 변경, 사업시행·조합설립·실시계획 인가는 인가, 주택건설사업계획 (변경) 승인은 승인, 인가 없이 실시계획을 작성하여 고시하면 작성, 준공인가·사용검사는 준공. 목록에 맞는 것이 없으면 확인 필요.",
  "evidence: 그 값을 뒷받침하는, 제목이나 본문에 글자 그대로 있는 짧은 문구(60자 이내). 앞선 고시를 가리키는 구절(…고시된)은 쓰지 않는다.",
].join("\n");

function docs() {
  const out = [];
  const reg = path.join(ROOT, "data", "gosi_region.json");
  if (fs.existsSync(reg)) Object.values(JSON.parse(fs.readFileSync(reg, "utf8")).items).forEach((g) => out.push({ seq: g.seq, title: g.title, no: g.no, body: g.body || "" }));
  const nam = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "gosi.json"), "utf8"));
  const bodies = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "gosi_bodies.json"), "utf8"));
  const have = new Set(out.map((d) => d.seq));
  nam.forEach((g) => { if (!have.has(g.seq)) out.push({ seq: g.seq, title: g.title, no: g.no, body: (bodies[g.seq] || {}).body || "" }); });
  return out;
}

(async () => {
  const D = docs();
  const db = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : { note: "변경 종류 정답 후보: 규칙과 gpt-4o-mini", items: {}, usage: { prompt_tokens: 0, completion_tokens: 0, calls: 0 }, seconds: 0 };
  D.forEach((d) => {
    // rule: 「맨 뒤 행위어」 기준 (changeTypeLast, 학습 정답에 씀), rule_old: 기존 규칙 (changeTypeEv, 화면 값을 만든 규칙)
    const ev = R.changeTypeLast(d.title, d.body), ov = R.changeTypeEv(d.title, d.body);
    db.items[d.seq] = Object.assign(db.items[d.seq] || {}, { rule: ev.value, rule_ev: ev.evidence, rule_old: ov.value });
  });
  const key = envKey("OPENAI_API_KEY"), model = envKey("OPENAI_MODEL") || "gpt-4o-mini";
  if (!process.argv.includes("--no-ai") && key) {
    const todo = D.filter((d) => !db.items[d.seq].ai);
    console.log("AI 물을 고시", todo.length, "건 (전체", D.length, ")");
    const t0 = Date.now();
    let i = 0, done = 0;
    async function worker() {
      while (i < todo.length) {
        const d = todo[i++];
        try {
          const r = await chat(key, model, [{ role: "system", content: SYS }, { role: "user", content: "제목: " + d.title + "\n고시번호: " + d.no + "\n본문:\n" + d.body.slice(0, BODY_MAX) }]);
          db.model = r.model;
          if (r.usage) { db.usage.prompt_tokens += r.usage.prompt_tokens; db.usage.completion_tokens += r.usage.completion_tokens; }
          db.usage.calls++;
          let j = {}; try { j = JSON.parse(r.text).change_type || {}; } catch (e) { j = {}; }
          const v = TYPES.includes(j.value) ? j.value : "확인 필요";
          Object.assign(db.items[d.seq], { ai: v, ai_ev: String(j.evidence || "").slice(0, 80), ai_raw: TYPES.includes(j.value) ? undefined : String(j.value || "") });
        } catch (e) {
          if (/키 오류/.test(e.message)) throw e;
          console.log("  실패", d.seq, e.message.slice(0, 80));
        }
        if (++done % 200 === 0) { console.log("  ", done, "건"); fs.writeFileSync(OUT, JSON.stringify(db)); }
      }
    }
    await Promise.all(Array.from({ length: 6 }, worker));
    db.seconds += Math.round((Date.now() - t0) / 1000);
  }
  fs.writeFileSync(OUT, JSON.stringify(db));
  const it = Object.values(db.items), both = it.filter((x) => x.ai);
  console.log("고시", it.length, "· AI 값", both.length, "· 규칙과 AI 일치: 기존 규칙", both.filter((x) => x.ai === x.rule_old).length, "→ 맨 뒤 행위어", both.filter((x) => x.ai === x.rule).length, "· 호출", JSON.stringify(db.usage), db.seconds + "초");
})().catch((e) => { console.error(String(e.message || e)); process.exit(1); });
