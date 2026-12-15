/* 건축물조서 대조: CSV·XLSX·HWPX 표 읽기 → 열 찾기(규칙, 또는 AI 판독 결과) → 원문 대조 → 건축물대장 표제부와 건물별 맞추기
 * 담당자 화면, collect/ai_read_josuh.js, tests 가 같이 쓴다. 판정하지 않고 「일치 / 값 다름 / 조서에만 있음 / 대장에만 있음」으로 나눈다.
 * 압축 풀기는 바깥에서 넣는다: 브라우저는 DecompressionStream("deflate-raw"), node 는 zlib.inflateRawSync.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./prescreen.js"));
  else root.Josuh = factory(root.Prescreen);
})(typeof self !== "undefined" ? self : this, function (P) {
  "use strict";
  var FIELDS = ["addr", "use", "struct", "area", "day", "permit"];
  var LABEL = { addr: "주소", use: "용도", struct: "구조", area: "연면적", day: "사용승인일", permit: "허가유무" };
  // 열 이름 규칙 (공백·괄호 뺀 뒤 비교). 앞에 있을수록 우선
  var SYN = {
    addr: ["대지위치", "소재지번", "소재지", "주소", "위치", "지번"],
    use: ["주용도", "건축물용도", "용도"],
    struct: ["주구조", "구조"],
    area: ["연면적", "건축연면적", "연면적㎡", "연면적m2"],
    day: ["사용승인일", "사용승인일자", "사용승인", "준공일", "준공년도", "준공연도", "건축년도", "사용승인년도"],
    permit: ["허가유무", "허가여부", "허가구분", "무허가여부"],
  };
  function norm(s) { return String(s == null ? "" : s).replace(/\s+/g, "").replace(/[()（）\[\]]/g, ""); }

  // ---- 표 읽기
  function parseCsv(text) {
    text = String(text).replace(/^﻿/, "");
    var rows = [], row = [], cell = "", q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === ",") { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (v) { return String(v).trim(); }); });
  }
  function u8(buf) { return buf instanceof Uint8Array ? buf : new Uint8Array(buf); }
  function utf8(b) { return typeof TextDecoder !== "undefined" ? new TextDecoder("utf-8").decode(b) : Buffer.from(b).toString("utf8"); }
  // zip 안 파일들: { 이름: Uint8Array }
  function unzip(buf, inflateRaw) {
    var b = u8(buf), dv = new DataView(b.buffer, b.byteOffset, b.byteLength), eocd = -1;
    for (var i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) return Promise.reject(new Error("zip 형식이 아님"));
    var n = dv.getUint16(eocd + 10, true), off = dv.getUint32(eocd + 16, true), jobs = [], out = {};
    for (var k = 0; k < n; k++) {
      var method = dv.getUint16(off + 10, true), csize = dv.getUint32(off + 20, true), nlen = dv.getUint16(off + 28, true),
        xlen = dv.getUint16(off + 30, true), clen = dv.getUint16(off + 32, true), loff = dv.getUint32(off + 42, true);
      var name = utf8(b.subarray(off + 46, off + 46 + nlen));
      var start = loff + 30 + dv.getUint16(loff + 26, true) + dv.getUint16(loff + 28, true), data = b.subarray(start, start + csize);
      (function (name, method, data) {
        jobs.push(Promise.resolve(method === 0 ? data : inflateRaw(data)).then(function (d) { out[name] = u8(d); }));
      })(name, method, data);
      off += 46 + nlen + xlen + clen;
    }
    return Promise.all(jobs).then(function () { return out; });
  }
  function xmlText(s) { return s.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&"); }
  function colIdx(ref) { var m = /^([A-Z]+)/.exec(ref), n = 0; for (var i = 0; i < m[1].length; i++) n = n * 26 + (m[1].charCodeAt(i) - 64); return n - 1; }
  function parseXlsx(files) {
    var ss = [], sx = files["xl/sharedStrings.xml"];
    if (sx) (utf8(sx).match(/<si>[\s\S]*?<\/si>/g) || []).forEach(function (si) { ss.push((si.match(/<t[^>]*>[\s\S]*?<\/t>/g) || []).map(xmlText).join("")); });
    var sheet = Object.keys(files).filter(function (k) { return /^xl\/worksheets\/sheet\d+\.xml$/.test(k); }).sort()[0];
    if (!sheet) throw new Error("시트 없음");
    var rows = [];
    (utf8(files[sheet]).match(/<row[^>]*>[\s\S]*?<\/row>/g) || []).forEach(function (rw) {
      var r = [];
      (rw.match(/<c [^>]*?(\/>|>[\s\S]*?<\/c>)/g) || []).forEach(function (c) {
        var ref = /r="([A-Z]+\d+)"/.exec(c), t = /t="(\w+)"/.exec(c), v = /<v>([\s\S]*?)<\/v>/.exec(c), is = /<is>([\s\S]*?)<\/is>/.exec(c);
        var val = t && t[1] === "s" && v ? ss[+v[1]] : t && t[1] === "inlineStr" && is ? xmlText(is[1]) : v ? xmlText(v[1]) : "";
        r[ref ? colIdx(ref[1]) : r.length] = val;
      });
      for (var i = 0; i < r.length; i++) if (r[i] == null) r[i] = "";
      if (r.some(function (x) { return String(x).trim(); })) rows.push(r);
    });
    return rows;
  }
  // HWPX: 가장 큰 표 하나
  function parseHwpx(files) {
    var best = [];
    Object.keys(files).filter(function (k) { return /^Contents\/section\d+\.xml$/.test(k); }).sort().forEach(function (k) {
      (utf8(files[k]).match(/<hp:tbl[\s\S]*?<\/hp:tbl>/g) || []).forEach(function (tb) {
        var rows = (tb.match(/<hp:tr[\s\S]*?<\/hp:tr>/g) || []).map(function (tr) {
          return (tr.match(/<hp:tc[\s\S]*?<\/hp:tc>/g) || []).map(function (tc) { return (tc.match(/<hp:t>[\s\S]*?<\/hp:t>|<hp:t\/>/g) || []).map(xmlText).join(""); });
        });
        if (rows.length > best.length) best = rows;
      });
    });
    if (!best.length) throw new Error("표 없음");
    return best;
  }
  function readTable(name, buf, inflateRaw) {
    var ext = String(name).toLowerCase().split(".").pop();
    if (ext === "csv") return Promise.resolve(parseCsv(utf8(u8(buf))));
    if (ext === "xlsx") return unzip(buf, inflateRaw).then(parseXlsx);
    if (ext === "hwpx") return unzip(buf, inflateRaw).then(parseHwpx);
    return Promise.reject(new Error("CSV·XLSX·HWPX 만 읽습니다"));
  }

  // ---- 열 찾기와 원문 대조
  var USES = ["주택", "시설", "건축물", "창고", "공장", "근린", "주차장"];
  var CHECK = {
    addr: function (v) { return /(대명|봉덕|이천)\d*동/.test(v) || /^\s*산?\d+(-\d+)?(번지)?\s*$/.test(v); },
    use: function (v) { return USES.some(function (u) { return v.indexOf(u) >= 0; }); },
    struct: function (v) { return /조$|구조/.test(v.replace(/\s+/g, "")); },
    area: function (v) { return /^\d+(\.\d+)?$/.test(v.replace(/[,㎡\s]/g, "")); },
    day: function (v) { return /^(19|20)\d{2}([.\-/]?\d{1,2}([.\-/]?\d{1,2})?)?$/.test(v.replace(/\s+/g, "").replace(/년|월/g, ".").replace(/일$/, "")); },
    permit: function (v) { return /^(허가|무허가|신고|유|무|o|x|예|아니오|있음|없음)$/i.test(v.replace(/\s+/g, "")); },
  };
  function findHeader(rows) {
    var best = -1, bs = 0;
    rows.slice(0, 15).forEach(function (r, i) {
      var s = 0;
      FIELDS.forEach(function (f) { if (r.some(function (c) { return SYN[f].indexOf(norm(c)) >= 0; })) s++; });
      if (s > bs) { bs = s; best = i; }
    });
    return best;
  }
  function ruleMap(head) {
    var m = {}, used = {};
    FIELDS.forEach(function (f) {
      for (var k = 0; k < SYN[f].length; k++) {
        var i = head.findIndex(function (c, j) { return !used[j] && norm(c) === SYN[f][k]; });
        if (i >= 0) { m[f] = i; used[i] = 1; return; }
      }
    });
    return m;
  }
  // 원문 대조: 열 이름이 원문 머리줄에 그대로 있고, 그 열 값의 80% 이상이 형식에 맞아야 통과
  function verify(map, head, body, src) {
    var ok = {}, report = [];
    FIELDS.forEach(function (f) {
      var c = map[f];
      if (c == null) { report.push({ field: f, label: LABEL[f], status: "못 찾음" }); return; }
      var name = typeof c === "object" ? c.header : head[c], idx = typeof c === "object" ? head.indexOf(c.header) : c;
      if (idx < 0) { report.push({ field: f, label: LABEL[f], header: name, status: "원문 머리줄에 없음" }); return; }
      var vals = body.map(function (r) { return String(r[idx] == null ? "" : r[idx]).trim(); }).filter(Boolean);
      var pass = vals.filter(CHECK[f]).length, rate = vals.length ? pass / vals.length : 0;
      var st = vals.length && rate >= 0.8 ? "통과" : "값 형식 불일치";
      if (st === "통과") ok[f] = idx;
      report.push({ field: f, label: LABEL[f], header: head[idx], status: st, rate: rate, n: vals.length, src: src || "규칙" });
    });
    return { map: ok, report: report };
  }
  function prepare(rows, aiMap) {
    var hi = findHeader(rows);
    if (hi < 0 && !aiMap) return { error: "머리줄을 찾지 못함", rows: rows };
    if (hi < 0) hi = aiMap.header_row || 0;
    var head = rows[hi].map(function (c) { return String(c).trim(); }), body = rows.slice(hi + 1);
    var rm = ruleMap(head), v = verify(rm, head, body, "규칙");
    if (aiMap) {
      var miss = FIELDS.filter(function (f) { return v.map[f] == null && aiMap.columns && aiMap.columns[f]; }), am = {};
      miss.forEach(function (f) { am[f] = { header: aiMap.columns[f] }; });
      var va = verify(am, head, body, "AI 판독");
      miss.forEach(function (f) {
        var r = va.report.filter(function (x) { return x.field === f; })[0];
        v.report = v.report.map(function (x) { return x.field === f ? r : x; });
        if (va.map[f] != null) v.map[f] = va.map[f];
      });
    }
    return { headerRow: hi, head: head, body: body, map: v.map, report: v.report };
  }

  // ---- 대장과 맞추기
  var DN = { "이천동": "2720010100", "봉덕동": "2720010200", "대명동": "2720010300" };
  function addrKey(s) {
    s = String(s || "").replace(/^대구(광역시)?\s*/, "").replace(/^남구\s*/, "");
    var m = /(대명|봉덕|이천)\d*동\s*(산)?\s*(\d+)(?:-(\d+))?/.exec(s);
    if (!m) return null;
    return DN[m[1] + "동"] + (m[2] ? "2" : "1") + ("000" + m[3]).slice(-4) + ("000" + (m[4] || "0")).slice(-4);
  }
  function structKey(s) { return String(s || "").replace(/\s+/g, "").replace(/구조$|조$/, ""); }
  function dayOf(v) {
    var s = String(v || "").replace(/\s+/g, "").replace(/년|월/g, ".").replace(/일$/, "");
    var m = /^((?:19|20)\d{2})(?:[.\-/]?(\d{1,2})(?:[.\-/]?(\d{1,2}))?)?$/.exec(s);
    if (!m) return null;
    return { y: m[1], full: m[2] && m[3] ? m[1] + ("0" + m[2]).slice(-2) + ("0" + m[3]).slice(-2) : null };
  }
  function num(v) { var x = parseFloat(String(v || "").replace(/[,㎡\s]/g, "")); return isNaN(x) ? null : x; }
  function diffs(row, map, b) {
    var d = [];
    if (map.struct != null && structKey(row[map.struct]) !== structKey(b[P.I.strct])) d.push(["구조", row[map.struct], b[P.I.strct]]);
    if (map.day != null) {
      var j = dayOf(row[map.day]), bd = String(b[P.I.useapr] || "").trim();
      if (!(String(row[map.day] || "").trim() === "" && bd === "") && (!j || (j.full ? j.full !== bd : j.y !== bd.slice(0, 4)))) d.push(["사용승인일", row[map.day], bd]);
    }
    if (map.area != null) { var a = num(row[map.area]), t = b[P.I.tot] === "" ? null : +b[P.I.tot]; if (!(a == null && t == null) && (a == null || t == null || Math.abs(a - t) > Math.max(1, t * 0.01))) d.push(["연면적", row[map.area], t]); }
    if (map.use != null && String(row[map.use]).replace(/\s+/g, "") !== String(b[P.I.purps]).replace(/\s+/g, "")) d.push(["용도", row[map.use], b[P.I.purps]]);
    return d;
  }
  // rows: 조서 본문, map: 통과한 열, byPnu: 표제부, scope: 대장 쪽 비교 범위(pnu 목록, 없으면 조서에 나온 필지)
  function compare(body, map, byPnu, scope) {
    var out = [], byP = {};
    body.forEach(function (r, i) {
      var k = addrKey(r[map.addr]);
      if (!k) { out.push({ cls: "조서에만 있음", row: i, reason: "주소를 읽지 못함", r: r }); return; }
      (byP[k] = byP[k] || []).push(i);
    });
    var pnus = scope || Object.keys(byP), seen = {};
    pnus.forEach(function (p) {
      if (seen[p]) return; seen[p] = 1;
      var bs = (byPnu[p] || []).filter(function (b) { return +b[P.I.main] === 1; }), rs = (byP[p] || []).slice(), pairs = [];
      // 차이 수가 적은 짝부터 (같으면 연면적이 가까운 짝)
      rs.forEach(function (ri) { bs.forEach(function (b, bi) { var d = diffs(body[ri], map, b); pairs.push([d.length, Math.abs((num(body[ri][map.area]) || 0) - (+b[P.I.tot] || 0)), ri, bi, d]); }); });
      pairs.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
      var ur = {}, ub = {};
      pairs.forEach(function (x) {
        if (ur[x[2]] || ub[x[3]]) return;
        ur[x[2]] = ub[x[3]] = 1;
        out.push({ cls: x[4].length ? "값 다름" : "일치", row: x[2], pnu: p, b: bs[x[3]], diff: x[4], r: body[x[2]] });
      });
      rs.forEach(function (ri) { if (!ur[ri]) out.push({ cls: "조서에만 있음", row: ri, pnu: p, reason: bs.length ? "같은 필지 대장 건물보다 조서 건물이 많음" : "이 필지에 대장 표제부 없음", r: body[ri] }); });
      bs.forEach(function (b, bi) { if (!ub[bi]) out.push({ cls: "대장에만 있음", pnu: p, b: b }); });
    });
    Object.keys(byP).forEach(function (p) { if (!seen[p]) byP[p].forEach(function (ri) { out.push({ cls: "조서에만 있음", row: ri, pnu: p, reason: "비교 범위 밖 필지", r: body[ri] }); }); });
    return out;
  }
  return { FIELDS: FIELDS, LABEL: LABEL, SYN: SYN, CHECK: CHECK, parseCsv: parseCsv, unzip: unzip, parseXlsx: parseXlsx, parseHwpx: parseHwpx, readTable: readTable,
    findHeader: findHeader, ruleMap: ruleMap, verify: verify, prepare: prepare, addrKey: addrKey, compare: compare };
});
