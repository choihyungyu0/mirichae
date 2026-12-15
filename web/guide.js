/*
 * 미리채 · 지침 근거 검색 (화면 web/gosi.html 과 node collect/eval_guide.js 가 같이 쓴다)
 *
 *   색인: data/namgu/guide_index.json (collect/build_guide_index.py, 보고서·별지서식·조례 문단)
 *   단어 일치 BM25: 글자 2~3개 묶음(web/tfidf.js 의 grams, 기존 검색 코드와 같은 토큰)으로 k1 1.2, b 0.75
 *   rrf: 순위 목록 여럿을 합친다 (server/lib/similar.js 와 같은 식, 점수 = Σ 1/(60 + 순위))
 *   checkNumbers: 답에 나온 숫자·날짜가 근거 문단에 그대로 있는지. 없으면 그 답은 버린다 (「근거를 찾지 못함」)
 *   extract: 화면용 답. AI 를 부르지 않고 1위 문단에서 질문과 가장 많이 겹치는 문장을 그대로 보여 준다
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./tfidf.js"));
  else root.Guide = factory(root.Tfidf);
})(typeof self !== "undefined" ? self : this, function (Tfidf) {
  "use strict";
  var K1 = 1.2, B = 0.75, RRF_K = 60;
  var NOT_FOUND = "근거를 찾지 못함";

  function buildBm25(paras) {
    var df = new Map(), docs = [], len = 0;
    paras.forEach(function (p) {
      var c = Tfidf.grams(p.text), n = 0;
      c.forEach(function (v, g) { n += v; df.set(g, (df.get(g) || 0) + 1); });
      docs.push({ id: p.id, c: c, n: n });
      len += n;
    });
    return { docs: docs, df: df, N: docs.length, avg: len / Math.max(1, docs.length) };
  }
  function bm25(ix, q, k) {
    var qg = Tfidf.grams(q), out = [];
    ix.docs.forEach(function (d) {
      var s = 0;
      qg.forEach(function (_, g) {
        var f = d.c.get(g);
        if (!f) return;
        var n = ix.df.get(g), idf = Math.log(1 + (ix.N - n + 0.5) / (n + 0.5));
        s += idf * (f * (K1 + 1)) / (f + K1 * (1 - B + B * d.n / ix.avg));
      });
      if (s > 0) out.push({ id: d.id, score: s });
    });
    out.sort(function (a, b) { return b.score - a.score || a.id - b.id; });
    return k ? out.slice(0, k) : out;
  }
  function rrf(lists, k) {
    var m = new Map();
    lists.forEach(function (L) { L.forEach(function (x, i) { m.set(x.id, (m.get(x.id) || 0) + 1 / (RRF_K + i + 1)); }); });
    var out = []; m.forEach(function (s, id) { out.push({ id: id, score: s }); });
    out.sort(function (a, b) { return b.score - a.score || a.id - b.id; });
    return k ? out.slice(0, k) : out;
  }
  // 숫자 묶음: 1.5, 2024.7.10, 3,000 처럼 붙은 것은 하나로. 쉼표는 뗀다
  function numbersIn(text) {
    return (String(text || "").match(/\d+(?:[.,]\d+)*/g) || []).map(function (s) { return s.replace(/,/g, ""); });
  }
  function checkNumbers(answer, evid) {
    var ev = evid.map(function (t) { return String(t).replace(/,/g, ""); }).join(" \n ");
    var have = new Set(numbersIn(ev));
    var bad = numbersIn(answer).filter(function (n) { return !have.has(n) && ev.indexOf(n) < 0; });
    return { ok: bad.length === 0, bad: bad };
  }
  function extract(q, para) {
    var qg = Tfidf.grams(q), best = null;
    String(para.text).split(/(?<=[.다])\s+|\s(?=· )/).forEach(function (s) {
      var g = Tfidf.grams(s), hit = 0;
      qg.forEach(function (_, k) { if (g.has(k)) hit++; });
      if (!best || hit > best.hit) best = { s: s.trim(), hit: hit };
    });
    return best ? best.s : para.text;
  }
  return { buildBm25: buildBm25, bm25: bm25, rrf: rrf, numbersIn: numbersIn, checkNumbers: checkNumbers, extract: extract, NOT_FOUND: NOT_FOUND, RRF_K: RRF_K };
});
