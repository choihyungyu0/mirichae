// 지침 근거 검색 평가
//   검색: 단어 일치 BM25 (web/guide.js) / TF-IDF (web/tfidf.js, 빼곡 비슷한 법안 검색과 같은 방식, 기준선) /
//         문장 임베딩 (collect/embed_guide.py, MiniLM) / BM25 + 임베딩 결합 (RRF)
//         시험 질문 30개 중 답이 문서에 있는 24개로 정답 문단이 상위 1개, 3개 안에 든 비율
//   답: 가장 나은 검색 방식의 상위 3문단을 gpt-4o-mini 에 주고 답과 근거 문단 번호를 받는다.
//       답에 근거 문단에 없는 숫자·날짜가 있으면 버리고 「근거를 찾지 못함」 (Guide.checkNumbers).
//       기준선: AI 없이 1위 문단에서 질문과 가장 많이 겹치는 문장 (화면이 쓰는 방식, 거절하지 않음)
//   결과: data/guide_eval.json
// 사용: node collect/eval_guide.js [--no-ai]
"use strict";
const fs = require("fs");
const path = require("path");
const Tfidf = require("../web/tfidf.js");
const G = require("../web/guide.js");
const { envKey, chat } = require("./ai_read_josuh.js");

const ROOT = path.join(__dirname, "..");
const IX = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "guide_index.json"), "utf8"));
const Q = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "guide_questions.json"), "utf8")).questions;
const E = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "guide_emb.json"), "utf8"));
const P = IX.paras;
const norm = (s) => String(s || "").replace(/\s+/g, "");

// 검색 방식
const bmIx = G.buildBm25(P);
const byBm25 = (qi) => G.bm25(bmIx, Q[qi].q, 50);
const byTfidf = (qi) => {
  const ix = Tfidf.buildIndex(P.map((p) => ({ no: p.id, text: p.text })).concat([{ no: -1, text: Q[qi].q }]));
  return Tfidf.neighbors(ix, -1, 50).map((x) => ({ id: x.no, score: x.score }));
};
const byEmb = (qi) => {
  const q = E.questions[qi];
  return E.paras.map((v, id) => ({ id, score: v.reduce((s, x, i) => s + x * q[i], 0) })).sort((a, b) => b.score - a.score || a.id - b.id).slice(0, 50);
};
const byHybrid = (qi) => G.rrf([byBm25(qi).slice(0, 20), byEmb(qi).slice(0, 20)], 50);
const METHODS = { "단어 일치 BM25": byBm25, "TF-IDF (기준선)": byTfidf, "문장 임베딩": byEmb, "BM25 + 임베딩 결합 (RRF)": byHybrid };

const answerable = Q.map((q, i) => i).filter((i) => Q[i].gold.length);
const retrieval = {};
const ranks = {};
for (const [name, f] of Object.entries(METHODS)) {
  let h1 = 0, h3 = 0;
  ranks[name] = Q.map((_, i) => f(i));
  answerable.forEach((i) => {
    const top = ranks[name][i].map((x) => x.id);
    if (Q[i].gold.includes(top[0])) h1++;
    if (top.slice(0, 3).some((id) => Q[i].gold.includes(id))) h3++;
  });
  retrieval[name] = { n: answerable.length, top1: h1, top3: h3, top1_rate: +(h1 / answerable.length).toFixed(3), top3_rate: +(h3 / answerable.length).toFixed(3) };
}
const best = Object.keys(retrieval).sort((a, b) => retrieval[b].top3 - retrieval[a].top3 || retrieval[b].top1 - retrieval[a].top1)[0];

function scoreAnswers(rows) {
  const s = { answerable: answerable.length, unanswerable: Q.length - answerable.length, correct: 0, cited_right: 0, refused: 0, refused_answerable: 0, refused_unanswerable: 0, wrong_answer_on_unanswerable: 0, dropped_by_number_check: 0 };
  rows.forEach((r, i) => {
    const q = Q[i], ok = q.gold.length > 0, refused = r.answer === G.NOT_FOUND;
    if (r.dropped) s.dropped_by_number_check++;
    if (refused) { s.refused++; if (ok) s.refused_answerable++; else s.refused_unanswerable++; return; }
    if (!ok) { s.wrong_answer_on_unanswerable++; return; }
    if ([q.key].concat(q.alt || []).some((k) => norm(r.answer).includes(norm(k)))) s.correct++;
    if ((r.cite || []).some((id) => q.gold.includes(id))) s.cited_right++;
  });
  return s;
}

(async () => {
  const out = { note: "지침 근거 검색 평가. 시험 질문 30개(문서에 없는 질문 6개)", paras: P.length, docs: IX.docs, emb_model: E.model, retrieval, best_method: best, answers: {} };
  // 기준선 답: AI 없이 1위 문단의 문장
  const base = Q.map((q, i) => { const p = P[ranks[best][i][0].id]; return { answer: G.extract(q.q, p), cite: [p.id] }; });
  out.answers["기준선: 1위 문단 문장 (AI 없음)"] = scoreAnswers(base);
  out.answer_rows = { baseline: base };
  const key = envKey("OPENAI_API_KEY"), model = envKey("OPENAI_MODEL") || "gpt-4o-mini";
  if (!process.argv.includes("--no-ai") && key) {
    const rows = [], t0 = Date.now(); let usage = { prompt_tokens: 0, completion_tokens: 0 }, used = "";
    for (let i = 0; i < Q.length; i++) {
      const top = ranks[best][i].slice(0, 3).map((x) => P[x.id]);
      const ctx = top.map((p) => `[${p.id}] (${p.doc}, ${p.loc}) ${p.text}`).join("\n");
      const r = await chat(key, model, [
        { role: "system", content: "대구 정비사업 지침 근거 문단만 보고 답한다. 문단에 답이 없으면 answer 를 \"근거를 찾지 못함\" 으로 한다. 문단에 없는 숫자·날짜를 만들지 않는다. JSON {\"answer\": 한두 문장, \"cite\": [근거 문단 번호]}" },
        { role: "user", content: "질문: " + Q[i].q + "\n\n근거 문단:\n" + ctx },
      ]);
      used = r.model;
      if (r.usage) { usage.prompt_tokens += r.usage.prompt_tokens; usage.completion_tokens += r.usage.completion_tokens; }
      let j = {}; try { j = JSON.parse(r.text); } catch (e) { j = { answer: G.NOT_FOUND, cite: [] }; }
      let ans = String(j.answer || "").trim() || G.NOT_FOUND, cite = (j.cite || []).map(Number).filter((x) => top.some((p) => p.id === x)), dropped = false, bad = [];
      if (ans.includes("근거를 찾지 못")) ans = G.NOT_FOUND;
      if (ans !== G.NOT_FOUND) {
        const ev = (cite.length ? cite.map((id) => P[id]) : top).map((p) => p.text);
        const c = G.checkNumbers(ans, ev);
        if (!c.ok) { dropped = true; bad = c.bad; ans = G.NOT_FOUND; }
      }
      rows.push({ q: Q[i].q, answer: ans, cite, dropped, bad, raw: j.answer || "" });
    }
    out.answers["gpt-4o-mini + 숫자 근거 확인"] = scoreAnswers(rows);
    out.answer_rows.ai = rows;
    out.ai = { model: used, seconds: Math.round((Date.now() - t0) / 1000), usage };
  } else out.ai = { skipped: key ? "--no-ai" : "OPENAI_API_KEY 없음" };
  fs.writeFileSync(path.join(ROOT, "data", "guide_eval.json"), JSON.stringify(out, null, 1));
  console.log("문단", P.length, "· 답할 수 있는 질문", answerable.length, "/ 30");
  Object.entries(retrieval).forEach(([k, v]) => console.log(" ", k.padEnd(22), "상위1", v.top1 + "/" + v.n, "상위3", v.top3 + "/" + v.n));
  console.log("가장 나은 검색:", best);
  Object.entries(out.answers).forEach(([k, v]) => console.log(" ", k, JSON.stringify(v)));
  console.log("AI", JSON.stringify(out.ai));
})().catch((e) => { console.error(String(e.message || e)); process.exit(1); });
