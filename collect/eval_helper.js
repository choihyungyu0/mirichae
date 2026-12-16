// 질문 도우미(web/helper.js) 평가. 외부 AI 를 부르지 않는다
//   A. 기존 지침 시험 질문 30개 (data/guide_questions.json): 거절 기준을 맞추는 데 쓴 묶음
//   B. 새 질문 34개 (data/helper_questions.json): 기준을 맞추기 전에 적어 둔 묶음
// 사용: node collect/eval_helper.js [-v]   결과: data/helper_eval.json
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const J = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8"));
const Helper = require("../web/helper.js");
const H = Helper.create({ paras: J("web/data/namgu/guide_index.json").paras, glossary: J("web/data/namgu/glossary.json"), oldSmall: J("web/data/namgu/old_small.json"), numbers: J("web/data/namgu/numbers.json") });
const V = process.argv.includes("-v");
const A = J("data/guide_questions.json").questions, B = J("data/helper_questions.json").questions;
const norm = (t) => String(t || "").replace(/\s+/g, "");
const a = { n_in: 0, in_answered: 0, in_key_in_sentence: 0, in_key_in_top3: 0, in_gold_top3: 0, n_out: 0, out_refused: 0, retried_ok: 0 };
A.forEach((x) => {
  const r = H.ask(x.q), inDoc = x.gold.length > 0;
  if (inDoc) { a.n_in++; if (!r.refused && r.kind === "guide") { a.in_answered++; if (r.evid.some((e) => x.gold.includes(e.p.id))) a.in_gold_top3++; if (r.tries > 1) a.retried_ok++; const keys = [x.key].concat(x.alt || []); if (keys.some((k) => norm(r.answer).includes(norm(k)))) a.in_key_in_sentence++; if (keys.some((k) => r.evid.some((e) => norm(e.p.text).includes(norm(k))))) a.in_key_in_top3++; } }
  else { a.n_out++; if (r.refused) a.out_refused++; }
  if (V) console.log("A", inDoc ? "IN " : "OUT", r.kind, r.refused ? "거절" : "답함", r.tries || "", r.eval ? r.eval.cover : "", r.eval ? r.eval.missing.join("/") + "|" + r.eval.uncovered.join("/") : "", x.q.slice(0, 34));
});
const b = { guide: { n: 0, answered: 0 }, out: { n: 0, refused: 0 }, term: { n: 0, ok: 0 }, fact: { n: 0, ok: 0 }, kind_ok: 0, n: B.length };
B.forEach((x) => {
  const r = H.ask(x.q);
  const kindOk = r.kind === (x.kind === "out" ? "guide" : x.kind);
  if (kindOk) b.kind_ok++;
  if (x.kind === "guide") { b.guide.n++; if (kindOk && !r.refused) b.guide.answered++; }
  if (x.kind === "out") { b.out.n++; if (r.refused) b.out.refused++; }
  if (x.kind === "term") { b.term.n++; if (r.term && r.term.term === x.term) b.term.ok++; }
  if (x.kind === "fact") { b.fact.n++; if (r.fact && r.fact.value.includes(x.has)) b.fact.ok++; }
  if (V) console.log("B", x.kind.padEnd(5), r.kind, r.refused ? "거절" : "답함", r.tries || "", r.eval ? r.eval.cover : "", r.eval ? r.eval.missing.join("/") + "|" + r.eval.uncovered.join("/") : (r.fact ? r.fact.value : r.term ? r.term.term : ""), x.q.slice(0, 34));
});
const out = { date: new Date().toISOString().slice(0, 10), cover_min: Helper.COVER_MIN, max_retry: Helper.MAX_RETRY, tuned_set_30: a, fresh_set_34: b };
fs.writeFileSync(path.join(ROOT, "data", "helper_eval.json"), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out));
