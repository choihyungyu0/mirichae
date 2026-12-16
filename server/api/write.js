/*
 * 미리채 — 질문 도우미의 「문장 쓰기」 단계 (Vercel 서버리스 함수 /api/write)
 *
 * 질문 도우미(web/helper.js)는 질문 분류 → 도구 고르기 → 지침 검색 → 근거 평가까지 브라우저 안에서 코드로 한다.
 * 근거가 충분하다고 나온 질문만 이 함수로 온다. 여기서는 생성형 AI 가 근거 문단만 보고 2~3문장 답을 쓴다.
 *
 * 받는 것: { q: 질문, ids: [근거 문단 번호, 최대 3개] }
 *   문단 글은 받지 않는다. 번호로 공개 자료 data/namgu/guide_index.json 에서 직접 꺼낸다 (아무 글이나 보내 쓰게 하는 것을 막음)
 * 생성형 AI 에 보내는 것: 질문과 그 문단 글(공개 지침·조례 원문)뿐
 * 답 검증(코드): (1) 근거 번호 [n] 이 붙었는지 (2) 답에 나온 숫자가 근거·질문에 있는지 (3) 「근거를 찾지 못함」 문구가 아닌지
 *   하나라도 어긋나면 ok:false 로 돌려주고, 화면은 원문 문장만 보인다.
 * 키는 Vercel 환경변수 OPENAI_API_KEY 에만 있다.
 */
const { DATA_BASE, cors, createLimiter, clientIp, readBody, PII, PII_ANSWER, numbersNotInContext, maskKey } = require("../lib/common");

const MODEL = process.env.OPENAI_MODEL || "gpt-4o-mini";
const NOT_FOUND = "실린 문서에서 근거를 찾지 못했습니다";
const MAX_PARA = 3, MAX_CHARS = 1400;
const limited = createLimiter({ windowMs: 60000, max: 10 });

let cache = null; // { at, paras }
async function loadParas() {
  if (cache && Date.now() - cache.at < 10 * 60000) return cache.paras;
  const j = await fetch(DATA_BASE + "namgu/guide_index.json").then((r) => r.json());
  cache = { at: Date.now(), paras: j.paras };
  return cache.paras;
}

const SYSTEM = [
  "너는 「미리채」 질문 도우미의 문장 쓰기 단계다. 구청 건축과 담당자의 질문에 아래 [근거 문단]만 보고 답한다.",
  "규칙:",
  "1. 근거 문단에 적힌 내용만 쓴다. 근거 문단으로 답할 수 없으면 정확히 「" + NOT_FOUND + "」 한 문장만 쓴다.",
  "2. 2~3문장, 쉬운 존댓말로 쓴다. 인사말이나 머리말은 쓰지 않는다.",
  "3. 숫자와 단위는 근거 문단에 적힌 그대로 옮긴다. 계산하거나 어림하지 않는다.",
  "4. 문장마다 끝에 근거 문단 번호를 [1] 처럼 붙인다.",
  "5. 개별 건물이나 구역이 대상인지 판정하지 않는다. 법률 해석을 덧붙이지 않는다.",
].join("\n");

/** 답 검증 (코드). 통과하면 { ok:true, cites }, 아니면 { ok:false, why } */
function check(answer, ctx, q, n) {
  if (!answer) return { ok: false, why: "빈 답" };
  if (answer.indexOf(NOT_FOUND) >= 0) return { ok: false, why: "생성형 AI 가 근거 문단으로 답할 수 없다고 함" };
  const body = answer.replace(/\[\d+\]/g, " ");
  const cites = Array.from(new Set((answer.match(/\[(\d+)\]/g) || []).map((s) => Number(s.slice(1, -1)))));
  if (!cites.length) return { ok: false, why: "근거 번호가 없음" };
  if (cites.some((c) => c < 1 || c > n)) return { ok: false, why: "없는 근거 번호를 붙임" };
  const bad = numbersNotInContext(body, ctx, q);
  if (bad.length) return { ok: false, why: "근거에 없는 숫자: " + bad.join(", ") };
  return { ok: true, cites: cites.sort((a, b) => a - b) };
}

async function handler(req, res) {
  const okOrigin = cors(req, res);
  if (req.method === "OPTIONS") { res.status(204).end(); return; }
  if (req.method === "GET") { res.status(200).json({ ok: !!process.env.OPENAI_API_KEY, model: MODEL }); return; }
  if (req.method !== "POST") { res.status(405).json({ error: "POST만 받습니다" }); return; }
  if (!okOrigin) { res.status(403).json({ error: "허용하지 않은 사이트입니다" }); return; }
  if (limited(clientIp(req))) { res.status(429).json({ error: "질문이 너무 잦습니다. 1분 뒤에 다시 해 주세요." }); return; }

  const body = readBody(req);
  const q = String((body && body.q) || "").trim().slice(0, 300);
  const ids = Array.isArray(body && body.ids) ? body.ids.slice(0, MAX_PARA).map(Number) : [];
  if (!q) { res.status(400).json({ error: "질문이 비어 있습니다" }); return; }
  if (PII.test(q)) { res.status(200).json({ ok: false, why: PII_ANSWER, fixed: true }); return; }
  if (!ids.length || ids.some((i) => !Number.isInteger(i) || i < 0)) { res.status(400).json({ error: "근거 문단 번호가 없습니다" }); return; }
  if (!process.env.OPENAI_API_KEY) { res.status(503).json({ error: "AI 키가 설정되지 않았습니다" }); return; }

  try {
    const paras = await loadParas();
    const picked = ids.map((i) => paras[i]).filter(Boolean);
    if (picked.length !== ids.length) { res.status(400).json({ error: "없는 문단 번호입니다" }); return; }
    const ctx = picked.map((p, i) => "[" + (i + 1) + "] " + p.doc + " · " + p.loc + "\n" + String(p.text).slice(0, MAX_CHARS)).join("\n\n");
    const r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + String(process.env.OPENAI_API_KEY).trim() },
      body: JSON.stringify({
        model: MODEL, temperature: 0, max_tokens: 300,
        messages: [{ role: "system", content: SYSTEM }, { role: "user", content: "[근거 문단]\n" + ctx + "\n\n[질문]\n" + q }],
      }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error((j.error && j.error.message) || "OpenAI 오류 " + r.status);
    const answer = String(j.choices[0].message.content || "").trim();
    const c = check(answer, ctx, q, picked.length);
    if (!c.ok) { res.status(200).json({ ok: false, why: c.why, model: MODEL }); return; }
    res.status(200).json({ ok: true, answer, cites: c.cites, sent: { paras: picked.length, chars: ctx.length }, model: MODEL });
  } catch (e) {
    res.status(502).json({ error: "답을 만들지 못했습니다: " + maskKey(e) });
  }
}
module.exports = handler;
module.exports.check = check;
module.exports.NOT_FOUND = NOT_FOUND;
