/* 경계설정 적정성 점검 (2030 대구광역시 도시·주거환경정비기본계획(변경) 보고서 455쪽 「사전타당성검토 검토기준」을 규칙으로)
 * 판정하지 않고 「확인 대상」 목록만 낸다. 담당자 화면과 collect/build_boundary_check.js 가 같이 쓴다.
 *  1. 구역에 접한 제외 필지 (도로변 일부 필지 제외 불허, 제외 필지의 건물규모·신축년도 고려). 도로·구거 등 선형 필지를 통한 맞닿음은 뺀다
 *  2. 경계선이 건물에 걸리는 곳 (경계선이 건축물에 저촉되지 않도록)
 *  3. 인접 정비구역 (인접 지역이 정비구역 등으로 지정돼 있으면 그 경계를 따름)
 *  4. 블록 안 잔여 필지 (가구 단위 설정, 소규모 잔여지가 생기지 않도록)
 *  5. 노후도(동수) 60% 선 민감도
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./prescreen.js"));
  else root.Boundary = factory(root.Prescreen);
})(typeof self !== "undefined" ? self : this, function (P) {
  "use strict";
  var SRC = "2030 대구광역시 도시·주거환경정비기본계획(변경) 보고서 455쪽 사전타당성검토 검토기준";
  var RULE = { straddle: 0.1, residual: 0.75, newYears: 10, line: 60, linear: ["도", "구", "천", "철", "제"] };
  // 도로·구거·하천·철도·제방 필지는 구역 밖으로 길게 이어져 멀리 있는 필지와도 맞닿으므로, 이 필지를 통한 맞닿음은 세지 않는다

  function index(B) {
    if (B._i) return B._i;
    var at = {}, nb = {};
    B.parcels.forEach(function (r, i) { at[r[0]] = i; });
    B.adj.forEach(function (e) { (nb[e[0]] = nb[e[0]] || []).push([e[1], e[2]]); (nb[e[1]] = nb[e[1]] || []).push([e[0], e[2]]); });
    B._i = { at: at, nb: nb };
    return B._i;
  }
  function ageOf(day, base) {
    day = String(day || "");
    if (!/^\d{8}$/.test(day)) return null;
    var b = String(base).replace(/-/g, ""), y = +b.slice(0, 4) - +day.slice(0, 4);
    if (b.slice(4) < day.slice(4)) y -= 1;
    return y;
  }
  // 필지별 노후·판정 동수 (조례 연한, 표제부 주건축물)
  function parcelOld(pnus, byPnu, base) {
    var m = {};
    pnus.forEach(function (p) {
      var o = 0, k = 0;
      (byPnu[p] || []).forEach(function (b) {
        if (+b[P.I.main] !== 1) return;
        var r = P.oldOf(b, base);
        if (r.status === "미상") return;
        k++; if (r.status === "노후") o++;
      });
      m[p] = [o, k];
    });
    return m;
  }

  // pnus: 입력 구역 필지, byPnu: 표제부 (prescreen.json), B: boundary.json
  function check(pnus, B, byPnu, base) {
    var X = index(B), inSet = {}, ids = [];
    pnus.forEach(function (p) { var i = X.at[p]; if (i != null) { inSet[i] = 1; ids.push(i); } });
    var pnuOf = function (i) { return B.parcels[i][0]; };
    // 1. 맞닿은 제외 필지
    var touch = {};
    var linear = function (i) { return RULE.linear.indexOf(B.parcels[i][1]) >= 0; };
    ids.forEach(function (i) { if (linear(i)) return; (X.nb[i] || []).forEach(function (e) { if (!inSet[e[0]]) touch[e[0]] = (touch[e[0]] || 0) + e[1]; }); });
    var adjOut = Object.keys(touch).map(Number).map(function (j) {
      var bs = (B.bpn[j] || []).map(function (b) { var a = ageOf(b[0], base); return { day: b[0], flr: b[1], use: b[2], age: a, isNew: a != null && a <= RULE.newYears }; });
      var per = B.parcels[j][2];
      return { i: j, pnu: pnuOf(j), jimok: B.parcels[j][1], shared: Math.round(touch[j] * 10) / 10, ratio: per > 0 ? touch[j] / per : 0, bldgs: bs, hasNew: bs.some(function (b) { return b.isNew; }) };
    }).sort(function (a, b) { return b.shared - a.shared; });
    // 2. 경계선이 걸리는 건물: 구역 안·밖 모두 건물 면적의 10% 이상
    var straddle = [];
    B.bmulti.forEach(function (b) {
      var sIn = 0, sOut = 0, ins = [], outs = [];
      b[3].forEach(function (pt) { if (inSet[pt[0]]) { sIn += pt[1]; ins.push(pnuOf(pt[0])); } else { sOut += pt[1]; outs.push(pnuOf(pt[0])); } });
      if (sIn >= RULE.straddle && sOut >= RULE.straddle) straddle.push({ id: b[0], day: b[1], flr: b[2], inShare: sIn, outShare: sOut, inPnus: ins, outPnus: outs });
    });
    // 3. 정비구역 등록: 입력 필지 중 포함·저촉으로 등록된 관리번호. 가장 많은 관리번호를 대표로 보고 나머지는 「다른 정비구역」
    var cnt = {}, regd = [], noData = 0;
    ids.forEach(function (i) {
      var r = B.reg[i];
      if (!r) { noData++; return; }
      var inc = r.filter(function (x) { return x[1] === "포함" || x[1] === "저촉"; });
      inc.forEach(function (x) { cnt[x[0]] = (cnt[x[0]] || 0) + 1; });
      if (inc.length) regd.push({ pnu: pnuOf(i), manage: inc.map(function (x) { return x[0]; }) });
    });
    var main = Object.keys(cnt).sort(function (a, b) { return cnt[b] - cnt[a]; })[0] || "";
    var otherZone = regd.filter(function (r) { return r.manage.some(function (m) { return m !== main; }); })
      .map(function (r) { return { pnu: r.pnu, manage: r.manage.filter(function (m) { return m !== main; }), alsoMain: r.manage.indexOf(main) >= 0 }; });
    // 4. 잔여 필지: 둘레의 75% 이상이 구역 필지와 맞닿은 제외 필지
    var residual = adjOut.filter(function (x) { return x.ratio >= RULE.residual; });
    // 5. 민감도: 필지 하나 빼기(구역 필지) / 더하기(맞닿은 제외 필지)로 60% 선을 넘나드는 필지
    var po = parcelOld(pnus.concat(adjOut.map(function (x) { return x.pnu; })), byPnu, base), O = 0, K = 0;
    pnus.forEach(function (p) { O += po[p][0]; K += po[p][1]; });
    var pctOf = function (o, k) { return k > 0 ? (o / k) * 100 : null; }, basePct = pctOf(O, K), side = function (v) { return v != null && v >= RULE.line; };
    var sens = [];
    if (basePct != null) pnus.forEach(function (p) { var s = po[p]; if (!s[1]) return; var v = pctOf(O - s[0], K - s[1]); if (side(v) !== side(basePct)) sens.push({ pnu: p, act: "빼기", old: s[0], known: s[1], pct: v }); });
    if (basePct != null) adjOut.forEach(function (x) { var s = po[x.pnu]; if (!s[1]) return; var v = pctOf(O + s[0], K + s[1]); if (side(v) !== side(basePct)) sens.push({ pnu: x.pnu, act: "더하기", old: s[0], known: s[1], pct: v }); });
    return {
      src: SRC, rule: RULE, base: base, parcels: ids.length, missing: pnus.length - ids.length,
      adjOut: adjOut, straddle: straddle, main: main, mainCount: cnt[main] || 0, otherZone: otherZone, regNoData: noData, residual: residual,
      oldPct: basePct, old: O, known: K, sens: sens,
    };
  }
  return { SRC: SRC, RULE: RULE, check: check, index: index };
});
