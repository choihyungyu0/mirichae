/* 주거정비지수 사전 검증 계산 (담당자 화면과 collect/build_prescreen.js 가 같이 쓴다)
 * 서식: 2030 대구광역시 도시·주거환경정비기본계획(변경) 사전타당성검토 가이드라인 별지서식
 *       「주거정비지수 체크리스트」 산정식, 「주거정비지수 배점표」 배점
 * 노후 연한: 대구광역시 도시 및 주거환경정비 조례(제6552호, 2026.10.30) 제3조 제2항
 * 사전 검토용 집계이며 법정 판정이 아니다. 머신러닝 추정값은 쓰지 않는다. 확정은 담당자.
 *
 * 건물 한 줄(b): [pnu, 주소, 주부속(1 주건축물·0 부속), 주용도코드, 주용도, 구조코드, 구조, 사용승인일(YYYYMMDD), 연면적, 용적률산정연면적, 지상층, 지하층, 세대수, 대장 관리번호]
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Prescreen = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var ORD = "대구광역시 도시 및 주거환경정비 조례(제6552호, 2026.10.30) 제3조 제2항";
  var FORM = "2030 대구광역시 도시·주거환경정비기본계획(변경) 사전타당성검토 가이드라인 별지서식 (주거정비지수 체크리스트·배점표)";
  var REF = "사전 검토용 집계, 법정 판정 아님, 확정은 담당자";
  var I = { pnu: 0, addr: 1, main: 2, purpsCd: 3, purps: 4, strctCd: 5, strct: 6, useapr: 7, tot: 8, vl: 9, grnd: 10, ugrnd: 11, hhld: 12, pk: 13 };

  // 철근콘크리트(21)·철골콘크리트(41)·철골철근콘크리트(42)·강구조(31 일반철골, 32 경량철골, 33 강파이프, 36 트러스, 39 기타강구조) → 30년
  var RC30 = { "21": 1, "41": 1, "42": 1 };
  function isRc(cd) { cd = String(cd || ""); return !!RC30[cd] || /^3\d$/.test(cd); }
  function isApt(b) { return String(b[I.purpsCd]) === "02000"; }
  function parseDay(s) {
    s = String(s || "").trim();
    if (!/^\d{8}$/.test(s)) return null;
    var y = +s.slice(0, 4), m = +s.slice(4, 6), d = +s.slice(6, 8);
    if (y < 1900 || m < 1 || m > 12 || d < 1 || d > 31) return null;
    return { y: y, m: m, d: d, s: s };
  }
  function addYears(p, n) { return String(p.y + n) + s2(p.m) + s2(p.d); }
  function s2(n) { return (n < 10 ? "0" : "") + n; }
  function baseStr(base) { return String(base).replace(/-/g, ""); }

  // 조례 연한: { years, rule } 또는 미상 사유
  function limitOf(b) {
    var p = parseDay(b[I.useapr]);
    if (isApt(b)) {
      if (!p) return { unknown: "사용승인일 없음" };
      if (p.y >= 1994) return { years: 30, rule: "공동주택 1994년 이후 준공 30년" };
      if (p.y >= 1985) return { years: 21 + (p.y - 1985), rule: "공동주택 1985~1993년 준공 21년+(" + p.y + "-1985)" };
      return { years: 20, rule: "공동주택 1984년 이전 준공 20년" };
    }
    if (!b[I.strctCd] && !b[I.strct]) return { unknown: "구조 없음" };
    if (!p) return { unknown: "사용승인일 없음" };
    return isRc(b[I.strctCd]) ? { years: 30, rule: "그 외 건축물 " + b[I.strct] + " 30년" } : { years: 20, rule: "그 외 건축물 " + b[I.strct] + " (그 밖의 구조) 20년" };
  }
  // 노후 판정: 사용승인일 + 연한 ≤ 기준일
  function oldOf(b, base) {
    var L = limitOf(b);
    if (L.unknown) return { status: "미상", reason: L.unknown, years: null, rule: "" };
    var p = parseDay(b[I.useapr]);
    return { status: addYears(p, L.years) <= baseStr(base) ? "노후" : "노후 아님", years: L.years, rule: L.rule, reason: "" };
  }
  function old30Of(b, base) {
    var p = parseDay(b[I.useapr]);
    if (!p) return "미상";
    return addYears(p, 30) <= baseStr(base) ? "노후" : "노후 아님";
  }
  function ageYears(b, base) {
    var p = parseDay(b[I.useapr]);
    if (!p) return null;
    var B = baseStr(base), y = +B.slice(0, 4) - p.y;
    if (B.slice(4) < p.s.slice(4)) y -= 1;
    return y;
  }
  // 용적률산정연면적(지하 제외). 없으면 지하층이 0일 때만 연면적을 쓴다
  function aboveArea(b) {
    var vl = +b[I.vl] || 0, tot = +b[I.tot] || 0, ug = +b[I.ugrnd] || 0;
    if (vl > 0) return { area: vl, src: "용적률산정연면적" };
    if (tot > 0 && ug === 0 && String(b[I.ugrnd]) !== "") return { area: tot, src: "연면적 (지하층 없음)" };
    return { area: null, src: "미상" };
  }

  // 배점표 (하한 이상 ~ 다음 하한 미만)
  var SCORE = {
    old_cnt: { cuts: [60, 65, 70, 75, 80], pts: [null, 20, 25, 30, 35, 40], unit: "%" },
    old_area: { cuts: [60, 65, 70, 75, 80], pts: [0, 2, 4, 6, 8, 10], unit: "%" },
    area: { cuts: [10000, 15000, 20000, 25000, 30000], pts: [0, 2, 4, 6, 8, 10], unit: "㎡" },
    density: { cuts: [50, 55, 60, 65, 70], pts: [0, 1, 2, 3, 4, 5], unit: "호/ha" },
    newb: { cuts: [5, 10, 15, 20, 25], pts: [0, -1, -2, -3, -4, -5], unit: "%" },
    road: { cuts: [10, 20, 30, 40, 50], pts: [0, 2, 4, 6, 8, 10], unit: "%" }, // 서식: 10% 미만 「-」
  };
  // 도로 4m 미만 점유율 (도형으로 추정한 폭, 확인 필요). R = road.json 의 road {pnu: [이어 붙인 뒤 폭 하한, 필지 단독 폭, 필지 단독 길이, 이어 붙인 뒤 길이]}
  //   이어 붙인 뒤 깎기: 4m 미만 = 폭 하한 < 4, 길이 = 이어 붙인 뒤 길이 / 필지 단독: 4m 미만 = 필지 단독 폭 < 4, 길이 = 필지 단독 길이
  var ROAD_NOTE = "도형으로 추정한 폭, 확인 필요";
  var GEO_NOTE = "도형으로 추정, 확인 필요"; // 도로 두 줄(점유율·접도율)에 늘 붙는 표시
  // 4m 이상 주택 접도율 (도형으로 추정, 확인 필요). A = road.json 의 access {pnu: 1 접함 / 0 안 접함} (analysis/road_width/access.py, 허용 0.5m)
  //   주건축물이 선 필지가 폭 4m 이상 도로 면에서 0.5m 안에 있으면 접함. 건축법상 접도와 다름. A 에 없는 필지의 건물은 미상으로 뺀다
  function accessShare(rows, A) {
    var n = 0, wide = 0, unk = 0;
    rows.forEach(function (r) {
      var v = A ? A[r.b[I.pnu]] : undefined;
      if (v == null) { unk++; return; }
      n++; if (v) wide++;
    });
    var pc = ratio(wide, n);
    return { n: n, wide: wide, unknown: unk, pct: pc, score: accessScore(pc) };
  }
  // 서식 배점: 40% 이하 10, 40% 초과~50% 이하 8, 50~60 6, 60~70 4, 70~80 2, 80% 초과 「-」
  function accessScore(v) {
    if (v == null || isNaN(v)) return null;
    var cuts = [40, 50, 60, 70, 80], pts = [10, 8, 6, 4, 2];
    for (var i = 0; i < cuts.length; i++) if (v <= cuts[i]) return pts[i];
    return null;
  }
  //   W: 일부만 넣는 필지 {pnu: 비율} 이면 그 필지 길이에 비율을 곱한다 (가상 구역의 도로 필지)
  function roadShare(pnus, R, W) {
    var n = 0, unk = 0, m = [0, 0], s = [0, 0];
    pnus.forEach(function (p) {
      var v = R && R[p];
      if (!v) return;
      n++;
      if (v[1] == null || !v[2] || v[0] == null || !v[3]) { unk++; return; }
      var f = W && W[p] != null ? W[p] : 1;
      m[1] += v[3] * f; if (v[0] < 4) m[0] += v[3] * f;
      s[1] += v[2] * f; if (v[1] < 4) s[0] += v[2] * f;
    });
    var pm = ratio(m[0], m[1]), ps = ratio(s[0], s[1]);
    return { n: n, unknown: unk, merged: { pct: pm, score: scoreOf("road", pm), len: m[1], narrow: m[0] }, parcel: { pct: ps, score: scoreOf("road", ps), len: s[1], narrow: s[0] } };
  }
  function scoreOf(key, v) {
    if (v == null || isNaN(v)) return null;
    var t = SCORE[key], i = 0;
    while (i < t.cuts.length && v >= t.cuts[i]) i++;
    return t.pts[i];
  }
  function ratio(a, b) { return b > 0 ? (a / b) * 100 : null; }

  // 건물 목록 + 필지 면적 합 → 항목별 산정값
  function compute(bldgs, areaSum, base, opt) {
    opt = opt || {};
    var mains = bldgs.filter(function (b) { return +b[I.main] === 1; });
    var rows = mains.map(function (b) {
      var o = oldOf(b, base), a = aboveArea(b), ag = ageYears(b, base);
      return { b: b, old: o, old30: old30Of(b, base), area: a, age: ag, isNew: ag == null ? null : ag <= 10 };
    });
    var n = rows.length, nOld = 0, nUnk = 0, nOld30 = 0, nUnk30 = 0, aOld = 0, aAll = 0, aUnkN = 0, nNew = 0, nNoDay = 0, ho = 0, aptHh = 0, aptN = 0, aptZero = 0;
    rows.forEach(function (r) {
      if (r.old.status === "노후") nOld++;
      else if (r.old.status === "미상") nUnk++;
      if (r.old30 === "노후") nOld30++;
      else if (r.old30 === "미상") nUnk30++;
      if (r.old.status !== "미상" && r.area.area != null) { aAll += r.area.area; if (r.old.status === "노후") aOld += r.area.area; }
      else aUnkN++;
      if (r.isNew == null) nNoDay++;
      else if (r.isNew) nNew++;
      if (isApt(r.b)) { aptN++; var h = +r.b[I.hhld] || 0; aptHh += h; ho += h; if (!h) aptZero++; }
      else ho += 1;
    });
    var known = n - nUnk;
    var acc = opt.access ? accessShare(rows, opt.access) : null;
    var oc = ratio(nOld, known), ocLo = ratio(nOld, n), ocHi = ratio(nOld + nUnk, n);
    var oa = ratio(aOld, aAll), nb = ratio(nNew, n - nNoDay), ha = areaSum > 0 ? areaSum / 10000 : 0, dens = ha > 0 ? ho / ha : null;
    var items = [
      { key: "consent", name: "주민동의", formula: "동의자수 ÷ 토지등소유자수", value: null, score: null, pending: true },
      { key: "old_cnt", name: "노후도(동수)", formula: "노후·불량건축물 동수 ÷ 전체 건축물 동수", value: oc, unit: "%", score: scoreOf("old_cnt", oc),
        detail: "노후 " + nOld + "동 / 판정 " + known + "동 (전체 " + n + "동, 미상 " + nUnk + "동)", range: [ocLo, ocHi],
        rangeScore: [scoreOf("old_cnt", ocLo), scoreOf("old_cnt", ocHi)], blocked: oc != null && oc < 60 },
      { key: "old_area", name: "노후도(연면적)", formula: "노후·불량건축물 연면적 ÷ 전체 건축물 연면적 (용적률산정용 연면적, 지하 제외)", value: oa, unit: "%", score: scoreOf("old_area", oa),
        detail: "노후 " + round1(aOld) + "㎡ / " + round1(aAll) + "㎡ (미상·면적 없음 " + aUnkN + "동 제외)" },
      opt.road && opt.road.n ? { key: "road", name: "도로 · 4m 미만 도로 점유율 (택1)", formula: "4m 미만 도로 총길이 ÷ 전체 도로 길이", value: opt.road.merged.pct, unit: "%",
        score: opt.road.merged.score, estimated: true, road: opt.road,
        detail: ROAD_NOTE + ". 구역 안 도로 필지 " + opt.road.n + "곳, 4m 미만 " + round1(opt.road.merged.narrow) + "m / " + round1(opt.road.merged.len) + "m (이어 붙인 뒤 깎기)" + (opt.road.unknown ? ", 폭 미상 " + opt.road.unknown + "곳 제외" : "") }
      : { key: "road", name: "도로 · 4m 미만 도로 점유율 (택1)", formula: "4m 미만 도로 총길이 ÷ 전체 도로 길이", value: null, score: null, pending: true,
        detail: opt.road ? "입력한 필지에 도로(지목 도) 필지 없음" : "" },
      acc && acc.n ? { key: "access", name: "도로 · 4m 이상 주택 접도율 (택1)", formula: "4m 이상 도로와 접한 건축물 동수 ÷ 전체 건축물 동수", value: acc.pct, unit: "%", score: acc.score, estimated: true, access: acc,
        detail: GEO_NOTE + ". 4m 이상 도로 접함 " + acc.wide + "동 / " + acc.n + "동 (주건축물이 선 필지가 폭 4m 이상 도로 면에서 0.5m 안)" + (acc.unknown ? ", 필지 도형 없음 " + acc.unknown + "동 제외" : "") + ". 서식은 둘 중 하나를 고르며 두 배점을 합하지 않음" }
      : { key: "access", name: "도로 · 4m 이상 주택 접도율 (택1)", formula: "4m 이상 도로와 접한 건축물 동수 ÷ 전체 건축물 동수", value: null, score: null, pending: true, detail: opt.access ? "건물이 선 필지의 도형 없음" : "" },
      { key: "area", name: "구역면적", formula: "신청구역 면적 (입력한 필지 면적 합)", value: areaSum, unit: "㎡", score: scoreOf("area", areaSum), detail: (opt.parcels || 0).toLocaleString("ko-KR") + "필지 면적 합" + (opt.noArea ? ", 면적 없는 필지 " + opt.noArea + "곳" : "") },
      { key: "density", name: "호수밀도", formula: "기준층 세대수 ÷ 신청구역면적(ha), 공동주택 외 건축물은 1동 = 1호", value: dens, unit: "호/ha", score: scoreOf("density", dens),
        detail: ho.toLocaleString("ko-KR") + "호 (공동주택 " + aptN + "동 세대수 " + aptHh.toLocaleString("ko-KR") + ", 그 외 " + (n - aptN).toLocaleString("ko-KR") + "동) ÷ " + round2(ha) + "ha" + (aptZero ? ", 세대수 없는 공동주택 " + aptZero + "동" : "") },
      { key: "newb", name: "신축건축물", formula: "사용승인 10년 이하 건축물 동수 ÷ 전체 건축물 동수", value: nb, unit: "%", score: scoreOf("newb", nb),
        detail: "10년 이하 " + nNew + "동 / " + (n - nNoDay) + "동 (사용승인일 없음 " + nNoDay + "동 제외)" },
      { key: "urgency", name: "사업시급성", formula: "관리유도 / 정비유도 / 정비촉진 (대가구 정비방향 참조)", value: null, score: null, pending: true },
    ];
    var sub = items.reduce(function (s, it) { return s + (it.pending || it.estimated || it.score == null ? 0 : it.score); }, 0);
    return {
      items: items, subtotal: sub, blocked: oc != null && oc < 60, rows: rows,
      counts: { main: n, atch: bldgs.length - n, old: nOld, unknown: nUnk, old30: nOld30, unknown30: nUnk30, newb: nNew, ho: ho, apt: aptN, aptHh: aptHh },
      base: base, area: areaSum,
    };
  }
  function round1(v) { return (Math.round(v * 10) / 10).toLocaleString("ko-KR"); }
  function round2(v) { return (Math.round(v * 100) / 100).toLocaleString("ko-KR"); }

  // 건축안전팀 현황표 묶음
  function structGroup(cd) {
    cd = String(cd || "");
    if (!cd) return "미상";
    if (isRc(cd)) return "철근·철골콘크리트 또는 강구조";
    if (/^1\d$/.test(cd)) return "조적조";
    if (/^5\d$/.test(cd)) return "목조";
    return "기타 구조";
  }
  var STRUCT_GROUPS = ["철근·철골콘크리트 또는 강구조", "조적조", "목조", "기타 구조", "미상"];
  var AGE_BANDS = ["10년 미만", "10~19년", "20~29년", "30~39년", "40년 이상", "미상"];
  function ageBand(a) { return a == null ? "미상" : a < 10 ? AGE_BANDS[0] : a < 20 ? AGE_BANDS[1] : a < 30 ? AGE_BANDS[2] : a < 40 ? AGE_BANDS[3] : AGE_BANDS[4]; }
  function status(bldgs, base) {
    var mains = bldgs.filter(function (b) { return +b[I.main] === 1; });
    var st = {}, ag = {}, hh = 0, small = 0;
    STRUCT_GROUPS.forEach(function (k) { st[k] = 0; });
    AGE_BANDS.forEach(function (k) { ag[k] = 0; });
    mains.forEach(function (b) {
      st[structGroup(b[I.strctCd])]++;
      var a = ageYears(b, base);
      ag[ageBand(a)]++;
      hh += +b[I.hhld] || 0;
      var g = +b[I.grnd], t = +b[I.tot];
      if (String(b[I.grnd]) !== "" && g <= 3 && t > 0 && t <= 1000 && a != null && a >= 30) small++;
    });
    return { main: mains.length, struct: st, age: ag, hhld: hh, small_old: small };
  }

  return { I: I, ORD: ORD, FORM: FORM, REF: REF, SCORE: SCORE, limitOf: limitOf, oldOf: oldOf, roadShare: roadShare, ROAD_NOTE: ROAD_NOTE, GEO_NOTE: GEO_NOTE, accessShare: accessShare, accessScore: accessScore, old30Of: old30Of, ageYears: ageYears, aboveArea: aboveArea,
    scoreOf: scoreOf, compute: compute, status: status, structGroup: structGroup, STRUCT_GROUPS: STRUCT_GROUPS, AGE_BANDS: AGE_BANDS, isApt: isApt };
});
