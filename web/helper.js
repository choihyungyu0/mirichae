/*
 * 미리채 · 질문 도우미의 찾기·근거 평가 (이 파일은 외부 AI 를 부르지 않는다. 브라우저 안에서만 돈다)
 *   근거가 충분하다고 나온 지침 질문만 화면(web/gosi.js)이 /api/write 로 보내 생성형 AI 가 문장을 쓴다. 거절은 여기서 끝난다
 *
 *   화면 web/gosi.html (?work=guide) 과 node collect/eval_helper.js 가 같이 쓴다.
 *   하는 일: 질문 분류(규칙) → 도구 고르기 → 근거 평가(코드) → 부족하면 다시 찾기(최대 2번) → 그래도 부족하면 거절
 *   도구 3개
 *     용어 사전   data/namgu/glossary.json (쉬운 말 풀이는 팀 작성. 근거 문단을 함께 보임)
 *     남구 집계   data/namgu/old_small.json, numbers.json 의 숫자를 그대로 (계산하지 않음)
 *     지침 검색   data/namgu/guide_index.json 문단. 1차 TF-IDF, 2차 용어를 넓혀 TF-IDF + BM25 결합(RRF), 3차 핵심 낱말만 BM25
 *   근거 평가: 질문의 핵심 낱말이 (1) 지침 문단 전체에 있는지 (2) 찾은 상위 3문단에 얼마나 들어 있는지를 센다.
 *     문서에 없는 낱말이 있거나 덮인 비율이 COVER_MIN 보다 낮으면 「근거를 찾지 못함」. 모델이 정하지 않는다.
 *   답: 문단의 문장을 원문 그대로. 새 문장을 지어내지 않는다.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./tfidf.js"), require("./guide.js"));
  else root.Helper = factory(root.Tfidf, root.Guide);
})(typeof self !== "undefined" ? self : this, function (Tfidf, Guide) {
  "use strict";
  var COVER_MIN = 0.6, MAX_RETRY = 2;
  var STOP = new Set(("무엇 무엇인가요 무엇을 뭐야 뭐예요 뭔가요 뭐 어떻게 얼마 얼마나 얼마인가요 몇 언제 어디 어디서 누가 누구 누구인가요 어떤 어느 경우 관련 대해 대한 그리고 또는 " +
    "알려줘 알려 설명 설명해 의미 쉬운 말로 무슨 말이야 있어 있나요 되나요 하나요 인가요 이상 이하 미만 모두 정도 기준 때 수 것 줘 해 돼 이야 다시 나서 안 못 점").split(" "));
  var PART = /(으로부터|에서는|으로는|이라는|이었던|이란|에서|으로|에게|까지|부터|이야|인가요|이면|이나|은|는|이|가|을|를|의|에|로|과|와|도|만|란|나)$/;
  var VERB = /(나요|가요|까요|어요|아요|해요|돼요|세요|니다|니까|아야|어야|해야|하면|으면|되면|하는|되는|있는|없는|하고|되고|해도|어도|아도|려면|는지|인지|아서|어서|쳐서|해서|지|야|해|돼|봐|겨|줘)$/;
  var ENDCH = /[할될받은는을를이가도면고서나며해돼한된로의에와과만]$/;
  var UNIT = [[/퍼센트|프로/g, "%"], [/미터/g, "m"], [/제곱m|제곱미터|평방미터/g, "㎡"]];
  function fmt(n) { return Number(n).toLocaleString("ko-KR"); }
  function esc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

  function create(opt) {
    var P = opt.paras, terms = (opt.glossary && opt.glossary.terms) || [], facts = buildFacts(opt.oldSmall, opt.numbers);
    var all = P.map(function (p) { return p.text; }).join("\n");
    var bmIx = Guide.buildBm25(P);
    var dfCache = new Map();
    function df(w) {
      if (!dfCache.has(w)) { var n = 0; P.forEach(function (p) { if (p.text.indexOf(w) >= 0) n++; }); dfCache.set(w, n); }
      return dfCache.get(w);
    }
    // 용어 이름과 다른 이름을 긴 것부터
    var names = [];
    terms.forEach(function (t) { [t.term].concat(t.alias || []).forEach(function (a) { names.push([a, t]); }); });
    names.sort(function (a, b) { return b[0].length - a[0].length; });

    // 질문의 핵심 낱말. 문서에 그대로 있으면 그 낱말, 없으면 조사를 떼어 다시 본다. 그래도 없고 동사 꼴이면 버린다
    function keyTerms(q) {
      var out = [], seen = new Set();
      (String(q).match(/[가-힣A-Za-z0-9%㎡]{2,}/g) || []).forEach(function (w) {
        if (STOP.has(w)) return;
        // 후보: 조사를 뗀 꼴(두 번까지) → 원래 꼴 → 끝 한 글자(어미·조사 글자)를 뗀 꼴. 문서에 있는 첫 후보를 쓴다
        var s1 = w.replace(PART, ""), s2 = s1.replace(PART, "");
        var cands = [s2, s1, w];
        if (ENDCH.test(s1)) cands.push(s1.slice(0, -1));
        var c = null;
        for (var i = 0; i < cands.length; i++) if (cands[i].length >= 2 && !STOP.has(cands[i]) && all.indexOf(cands[i]) >= 0) { c = cands[i]; break; }
        if (c) { if (!seen.has(c)) { seen.add(c); out.push({ w: c, inDoc: true }); } return; }
        // 문서에 없는 말: 숫자, 짧은 말, 동사 꼴은 버리고 이름씨로 보이는 것만 「문서에 없는 말」로 센다
        if (/^[0-9]/.test(w) || STOP.has(s1) || s1.length < 3 || VERB.test(w) || VERB.test(s1) || (ENDCH.test(s1) && s1.length <= 3)) return;
        var shown = w.replace(/(에서는|으로는|이라는|이란|에서|으로|에게|까지|부터|은|는|을|를|의|에|로|과|와|도|만|란)$/, "");
        if (shown.length < 3) shown = w;
        if (!seen.has(shown)) { seen.add(shown); out.push({ w: shown, inDoc: false }); }
      });
      return out;
    }
    function tfidf(q, k) {
      var ix = Tfidf.buildIndex(P.map(function (p) { return { no: p.id, text: p.text }; }).concat([{ no: -1, text: q }]));
      return Tfidf.neighbors(ix, -1, k).filter(function (x) { return x.score > 0; }).map(function (x) { return { id: x.no, score: x.score }; });
    }
    // 근거 평가 (코드): 문서에 없는 낱말, 상위 3문단이 핵심 낱말을 덮은 비율(드문 낱말일수록 무겁게)
    function evaluate(q, hits) {
      var ks = keyTerms(q), top = hits.slice(0, 3).map(function (h) { return P[h.id].text; }).join("\n");
      var missing = ks.filter(function (k) { return !k.inDoc; }).map(function (k) { return k.w; });
      var tot = 0, got = 0, uncovered = [];
      ks.forEach(function (k) {
        if (!k.inDoc) return;
        var wgt = Math.log(1 + P.length / Math.max(1, df(k.w)));
        tot += wgt;
        if (top.indexOf(k.w) >= 0) got += wgt; else uncovered.push(k.w);
      });
      var cover = tot ? got / tot : 0;
      var ok = hits.length > 0 && !missing.length && cover >= COVER_MIN;
      return { ok: ok, cover: Math.round(cover * 100) / 100, missing: missing, uncovered: uncovered, keys: ks.map(function (k) { return k.w; }) };
    }
    function expand(q) {
      var s = String(q), added = [];
      UNIT.forEach(function (u) { s = s.replace(u[0], u[1]); });
      names.forEach(function (n) { if (s.indexOf(n[0]) >= 0 && s.indexOf(n[1].term) < 0) { s += " " + n[1].term; added.push(n[1].term); } });
      return { q: s, added: added, changed: s !== String(q) };
    }
    function findTerm(q) {
      for (var i = 0; i < names.length; i++) {
        var a = names[i][0];
        var re = new RegExp(esc(a) + "\\s*(이란|란|이|가|은|는|의)?\\s*(뭐|무엇|무슨\\s*(말|뜻)|뜻|의미|쉬운\\s*말|풀이|\\?|$)");
        if (re.test(String(q).trim())) return names[i][1];
      }
      return null;
    }
    function findFact(q) {
      if (!/(몇|얼마|수는|수 |수\?|개수|알려|동이야|동\?)/.test(q + " ")) return null;
      var best = null;
      facts.forEach(function (f) {
        f.match.forEach(function (groups) {
          var okAll = groups.every(function (alts) { return alts.some(function (a) { return q.indexOf(a) >= 0; }); });
          if (okAll && (!best || groups.length > best.n)) best = { f: f, n: groups.length };
        });
      });
      return best && best.f;
    }
    function paraOf(h) { return { p: P[h.id], score: Math.round(h.score * 100) / 100 }; }

    function ask(q) {
      q = String(q || "").trim();
      var steps = [], res = { q: q, steps: steps, evid: [] };
      var t = findTerm(q), f = t ? null : findFact(q);
      res.kind = t ? "term" : f ? "fact" : "guide";
      steps.push({ tool: "질문 분류", auto: true, text: t ? "용어 풀이 질문 → 용어 사전" : f ? "남구 숫자 질문 → 남구 집계" : "지침 내용 질문 → 지침 검색" });
      if (t) {
        steps.push({ tool: "용어 사전", text: "「" + t.term + "」 찾음" });
        var hs = tfidf(t.term, 20).filter(function (h) { return P[h.id].text.indexOf(t.term) >= 0; }).slice(0, 3);
        steps.push({ tool: "지침 검색", text: hs.length ? "「" + t.term + "」가 나오는 문단 " + hs.length + "개" : "지침 문단에는 이 말이 없음" });
        res.term = t; res.answer = t.easy; res.evid = hs.map(paraOf);
        return res;
      }
      if (f) {
        steps.push({ tool: "남구 집계", text: f.label + " " + f.value });
        res.fact = f; res.answer = f.label + ": " + f.value;
        return res;
      }
      var tries = [
        function () { return { name: "1차: 글자 묶음 일치(TF-IDF)", hits: tfidf(q, 3), q: q }; },
        function () { var e = expand(q); return { name: "2차: 용어·단위를 넓혀 TF-IDF + BM25 결합" + (e.added.length ? " (더한 말: " + e.added.join(", ") + ")" : ""), hits: Guide.rrf([tfidf(e.q, 20), Guide.bm25(bmIx, e.q, 20)], 3), q: e.q }; },
        function () { var e = expand(q), ks = keyTerms(e.q).filter(function (k) { return k.inDoc; }).map(function (k) { return k.w; }).join(" "); return { name: "3차: 핵심 낱말만 BM25", hits: Guide.bm25(bmIx, ks || e.q, 3), q: e.q }; },
      ];
      var last = null;
      for (var i = 0; i <= MAX_RETRY; i++) {
        var r = tries[i](), ev = evaluate(r.q, r.hits);
        steps.push({ tool: "지침 검색", text: r.name + " → 문단 " + r.hits.length + "개" });
        steps.push({ tool: "근거 평가", auto: true, ok: ev.ok, text: ev.missing.length ? "문서에 없는 말: " + ev.missing.join(", ") : "핵심 낱말 덮인 비율 " + Math.round(ev.cover * 100) + "%" + (ev.ok ? " → 충분" : " (기준 " + COVER_MIN * 100 + "%) → 부족" + (ev.uncovered.length ? ", 빠진 말: " + ev.uncovered.join(", ") : "")) });
        last = { r: r, ev: ev };
        if (ev.ok || ev.missing.length) break; // 문서에 없는 말이면 다시 찾아도 같다
      }
      res.eval = last.ev; res.tries = steps.filter(function (s) { return s.tool === "지침 검색"; }).length;
      if (!last.ev.ok) {
        res.refused = true;
        res.answer = Guide.NOT_FOUND;
        res.reason = last.ev.missing.length ? "질문의 「" + last.ev.missing.join("」, 「") + "」은(는) 실린 문서에 나오지 않습니다." : "질문의 핵심 낱말을 함께 담은 문단이 없습니다.";
        steps.push({ tool: "거절", auto: true, text: res.reason });
        return res;
      }
      res.evid = last.r.hits.map(paraOf);
      // 답 문장: 상위 3문단의 문장 가운데 핵심 낱말(드문 낱말일수록 무겁게)을 가장 많이 담은 문장을 원문 그대로
      var ks = keyTerms(last.r.q).filter(function (k) { return k.inDoc; }), qg = Tfidf.grams(last.r.q), best = null;
      res.evid.forEach(function (e, rank) {
        String(e.p.text).split(/(?<=[.다])\s+|\s(?=· )/).forEach(function (sen) {
          var sc = 0, g = Tfidf.grams(sen), hit = 0;
          ks.forEach(function (k) { if (sen.indexOf(k.w) >= 0) sc += Math.log(1 + P.length / Math.max(1, df(k.w))); });
          qg.forEach(function (_, k) { if (g.has(k)) hit++; });
          sc += hit * 0.01 - rank * 0.001;
          if (!best || sc > best.sc) best = { sc: sc, s: sen.trim(), e: e };
        });
      });
      res.answer = best.s; res.from = best.e;
      return res;
    }
    return { ask: ask, evaluate: evaluate, keyTerms: keyTerms, facts: facts, terms: terms };
  }

  // 남구 집계 숫자. 파일 값을 그대로 옮긴다
  function buildFacts(O, N) {
    var out = [];
    if (O && O.counts) {
      var c = O.counts, src = "노후 건축물 후보 (기준일 " + O.base_date + ")", rule = O.rule;
      out.push({ label: "점검이 필요한 소규모 노후 건축물 후보", value: fmt(c.candidates) + "동", src: src, note: rule + ". 후보 목록이며 점검 대상 확정은 건축안전팀", match: [[["후보"]], [["30년"], ["작은", "소규모"]], [["점검"], ["대상", "후보"]]] });
      out.push({ label: "사용승인 30년 이상 건물 (규모와 상관없이)", value: fmt(c.over30) + "동", src: src, note: "기준일 " + O.cut_date + " 이전 사용승인", match: [[["30년"], ["넘은", "이상", "지난"]]] });
      out.push({ label: "사용승인일이 없어 나이를 모르는 건물", value: fmt(c.no_useapr) + "동", src: src, note: "후보에 넣지 않고 따로 표시", match: [[["사용승인"], ["없는", "없음", "모르", "빠진", "비어"]]] });
      out.push({ label: "30년이 넘었지만 규모가 커서 후보에서 뺀 건물", value: fmt(c.over30_too_big) + "동", src: src, note: "지상 3층 초과 또는 연면적 1,000㎡ 초과", match: [[["규모", "커서", "큰 "], ["빠진", "뺀", "제외", "초과"], ["후보", "건물"]]] });
      out.push({ label: "판정을 마친 정비구역 5곳 안이라 후보에서 뺀 건물", value: fmt(c.in_zone5) + "동", src: src, note: O.exclude, match: [[["정비구역"], ["빠진", "뺀", "제외"], ["후보", "건물"]]] });
    }
    if (N && N.buildings) {
      out.push({ label: "남구 지도 건물 전체", value: fmt(N.buildings.total) + "동", src: "지도 건물 자료 (기준일 " + N.base_date + ")", note: Object.keys(N.buildings.by_emd).map(function (k) { return k + " " + fmt(N.buildings.by_emd[k]) + "동"; }).join(", "), match: [[["남구"], ["건물", "건축물"], ["모두", "전체", "총"]]] });
    }
    return out;
  }
  return { create: create, COVER_MIN: COVER_MIN, MAX_RETRY: MAX_RETRY };
});
