/*
 * 미리채 남구판 — 원문 대조 검사 (BR-A1)
 *
 * 글에서 숫자·지번·날짜를 뽑아, 입력 자료(고시 원문·계산 근거) 어디에도 없는 값이 하나라도 있으면 실패.
 * 빌드(collect/build_namgu_web.js)와 화면(검토서 배지)이 같은 함수를 쓴다.
 *
 *   NamguCheck.tokens("2025-10-20 고시, 77동") → ["20251020", "77"]
 *   NamguCheck.compare(text, [근거 글, ...]) → { pass, missing: [...] }
 *   NamguCheck.contains(원문, 문구) → 공백을 무시하고 원문에 그대로 있는가
 */
(function (global) {
  "use strict";

  function squash(s) { return String(s == null ? "" : s).replace(/\s+/g, ""); }

  function pad2(n) { return (n.length < 2 ? "0" : "") + n; }

  /** 날짜(YYYYMMDD) · 지번/번호(앞-뒤) · 수(쉼표 없앰) 순서로 뽑는다. 뽑은 자리는 지워 두 번 세지 않는다 */
  function tokens(text) {
    var s = String(text == null ? "" : text);
    var out = [];
    // 날짜: 2025-10-20, 2025.10.20., 2025. 10. 20., 2025년 10월 20일
    s = s.replace(/(19|20)(\d{2})\s*(?:[-.]|년)\s*(\d{1,2})\s*(?:[-.]|월)\s*(\d{1,2})\s*(?:일|\.)?/g,
      function (m, c, y, mo, d) { out.push(c + y + pad2(mo) + pad2(d)); return " "; });
    // 지번·고시번호: 1111-2, 2025-184 (앞뒤 모두 숫자)
    s = s.replace(/(\d+)\s*-\s*(\d+)/g, function (m, a, b) { out.push(a + "-" + b); return " "; });
    // 수: 23,296 / 87.3 / 77
    s.replace(/\d[\d,]*(?:\.\d+)?/g, function (m) {
      var v = m.replace(/,/g, "");
      if (/\.\d+$/.test(v)) v = String(Number(v));
      out.push(v);
      return m;
    });
    return out;
  }

  /** text 의 모든 토큰이 sources 의 토큰 안에 있는가 */
  function compare(text, sources) {
    var have = {};
    (sources || []).forEach(function (src) { tokens(src).forEach(function (t) { have[t] = true; }); });
    var missing = [];
    tokens(text).forEach(function (t) { if (!have[t] && missing.indexOf(t) < 0) missing.push(t); });
    return { pass: missing.length === 0, missing: missing };
  }

  function contains(source, quote) {
    var q = squash(quote);
    return q.length > 0 && squash(source).indexOf(q) >= 0;
  }

  var api = { tokens: tokens, compare: compare, contains: contains, squash: squash };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else global.NamguCheck = api;
})(this);
