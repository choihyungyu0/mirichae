/*
 * 미리채 · 고시 화면 (대구시·남구 고시 39건)
 *
 * 한 화면에 한 질문: 「이 고시는 남구 건물 몇 동에 닿는가」. 결론을 맨 위에 크게, 근거는 탭과 접힘으로.
 *   왼쪽: 고시 목록 두 묶음 (구역 확인 · 구역 미확보, 둘째 묶음은 접힘)
 *   오른쪽: 결론 한 줄 + 3D 지도 정지 썸네일 → 탭 3개 (요약 / 원문 대조 / 검토서)
 *   검토서는 문장 끝 각주 번호를 누르면 그 문장의 근거가 펼쳐진다
 * 주소: ?gosi=<토지이음 seq>&tab=summary|check|draft  (#draft 도 검토서 탭)
 * 상태 배지는 셋만 쓴다: 대표 사례 · 반영 대기 · 확인 필요. 통과는 표시하지 않고 실패만 「확인 필요」로 보인다.
 * 모델 이름, 근거 번호 같은 처리 기록은 행정 화면 「데이터·한계」에 둔다.
 * 데이터: data/namgu/{gosi,drafts}.json (collect/build_namgu_web.js). 키 없이 동작한다.
 */
(function () {
  "use strict";

  var $view = document.getElementById("view");
  var D = {};
  var FIELD = { zone_name: "구역명", change_type: "변경 종류", rep_jibun: "대표 지번" };
  var SRC = { "교차 일치": "규칙·AI 일치", AI: "AI", 규칙: "규칙" };
  var TABS = [["summary", "요약"], ["check", "원문 대조"], ["draft", "검토서"]];

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmt(n) { return n == null || n === "" ? "-" : Number(n).toLocaleString("ko-KR"); }
  function getJSON(u) { return fetch(u).then(function (r) { if (!r.ok) throw new Error(u + " " + r.status); return r.json(); }); }
  function byId(id) { return D.gosi.filter(function (g) { return g.id === id; })[0]; }
  function rep() { return D.gosi.filter(function (g) { return g.role === "대표"; })[0]; }
  function label(g) { return g.no.replace("대구광역시 ", ""); }
  function badgeRep(g) { return g.role === "대표" ? ' <span class="b-rep">대표 사례</span>' : ""; }
  function badgeDone(g) { return g.completed ? ' <span class="b-done" title="' + esc(g.completed.no.replace("대구광역시 ", "") + " 준공인가 " + g.completed.date) + '">준공 ' + g.completed.date.slice(0, 7).replace("-", ".") + "</span>" : ""; }
  function badgeWait(g) { return g.pending ? ' <span class="b-wait" title="구역 도형 기준일이 이번 고시보다 이릅니다">반영 대기</span>' : ""; }
  var CHECK = ' <span class="b-check">확인 필요</span>';

  function current() {
    var m = location.search.match(/[?&]gosi=(\d+)/);
    return (m && byId(m[1])) || rep() || D.gosi[0];
  }
  function currentTab(g) {
    var m = location.search.match(/[?&]tab=(summary|check|draft)/);
    var t = m ? m[1] : location.hash === "#draft" ? "draft" : "summary";
    if (t === "draft" && !D.drafts[g.id]) t = "summary";
    return t;
  }
  function href(g, tab) { return "?gosi=" + g.id + (tab && tab !== "summary" ? "&tab=" + tab : ""); }

  // ------------------------------------------------------------ 목록 (업무 목록형: 구역 · 고시번호 · 고시일 · 대상 동수)
  function dt(d) { return String(d || "").replace(/-/g, "."); }
  function short(g) { return label(g).replace(/^고시 /, ""); }
  function item(g, sel) {
    var on = sel && g.id === sel.id;
    return '<li><a href="' + href(g) + '"' + (on ? ' aria-current="true"' : "") + '>' +
      '<span class="r1"><span class="t">' + esc(g.zone || g.title) + "</span>" +
      (g.status === "판정" ? '<span class="n">' + fmt(g.counts.대상) + "<i>동</i></span>" : '<span class="n none">-</span>') + "</span>" +
      '<span class="r2"><span>' + esc(short(g)) + "</span><span>" + esc(dt(g.date)) + "</span>" +
      (g.role === "대표" ? '<span class="tg tg-ink">대표</span>' : "") + (g.pending ? '<span class="tg tg-warn">반영 대기</span>' : "") +
      (g.status !== "판정" && g.ledger ? '<span class="tg tg-line">구역 식별 ' + esc(g.ledger.no) + "</span>" : "") + "</span></a></li>";
  }
  function listHtml(sel) {
    var done = D.gosi.filter(function (g) { return g.status === "판정"; }).sort(function (a, b) {
      return (a.role === "대표" ? -1 : 0) - (b.role === "대표" ? -1 : 0) || b.counts.대상 - a.counts.대상;
    });
    var wait = D.gosi.filter(function (g) { return g.status !== "판정"; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var open = sel && sel.status !== "판정";
    return workListHtml() + '<div class="side-head"><b>고시 목록</b><span>' + fmt(D.gosi.length) + "건 · 2025.09~</span></div>" +
      '<div class="side-cols"><span>구역 · 고시번호 · 고시일</span><span>대상</span></div>' +
      '<section class="list-group"><h3>구역 확인 <b>' + fmt(done.length) + '</b></h3><ul class="gosi-list">' + done.map(function (g) { return item(g, sel); }).join("") + "</ul></section>" +
      '<details class="list-group"' + (open ? " open" : "") + "><summary>구역 미확보 <b>" + fmt(wait.length) + '</b></summary><ul class="gosi-list">' + wait.map(function (g) { return item(g, sel); }).join("") + "</ul></details>";
  }

  // ------------------------------------------------------------ 기록 머리 (문서형): 고시번호 · 제목 · 메타 · 처리 단계 · 판정 결과
  function steps(g) {
    var done = g.status === "판정";
    var S = [["수집", true, "토지이음 " + dt(g.date)], ["AI 읽기·원문 대조", !!g.read || done, g.read ? "통과 값만 사용" : "-"],
      ["교차 판정", done, done ? "필지 속성 × 구역 도형" : "구역 미확보"], ["담당자 확정", false, "검토 대기"]];
    return '<ol class="steps">' + S.map(function (x, i) {
      return '<li class="' + (x[1] ? "ok" : i === 3 && done ? "now" : "") + '"><span class="no">' + (i + 1) + '</span><span class="lb">' + x[0] + '</span><span class="sm">' + esc(x[2]) + "</span></li>";
    }).join("") + "</ol>";
  }
  function verdictHtml(g) {
    var done = g.status === "판정";
    var h = '<header class="rec" id="gosi-verdict">' +
      '<nav class="crumb" aria-label="위치">고시 <i>/</i> ' + (done ? "구역 확인" : "구역 미확보") + " <i>/</i> <b>" + esc(g.no) + "</b></nav>" +
      '<div class="rec-top"><div class="rec-title"><p class="tags">' + (g.role === "대표" ? '<span class="tg tg-ink">대표 사례</span>' : "") +
      (g.completed ? '<span class="tg">준공 ' + esc(dt(g.completed.date).slice(0, 7)) + "</span>" : "") +
      (g.pending ? '<span class="tg tg-warn">반영 대기</span>' : "") + (done ? '<span class="tg tg-line">판정 완료</span>' : '<span class="tg tg-line">판정 보류</span>') + "</p>" +
      "<h2>" + esc(g.title) + "</h2></div>" +
      '<div class="rec-act no-print">' + (done ? '<a class="btn" href="index.html?gosi=' + g.id + '">3D 지도</a>' : "") +
      (D.drafts[g.id] ? '<a class="btn ghost" href="' + href(g, "draft") + '">검토서 초안</a>' : "") +
      '<a class="btn ghost" href="' + esc(g.link) + '" target="_blank" rel="noopener">토지이음 원문</a></div></div>' +
      '<dl class="meta"><div><dt>고시번호</dt><dd>' + esc(label(g)) + "</dd></div><div><dt>고시일</dt><dd>" + esc(dt(g.date)) + "</dd></div><div><dt>고시기관</dt><dd>" + esc(g.org) +
      "</dd></div><div><dt>구분</dt><dd>" + esc(g.kind) + " · " + esc(g.change) + "</dd></div><div><dt>구역 도형 기준일</dt><dd>" + (g.zone_gosi_date ? esc(dt(g.zone_gosi_date)) : "-") + "</dd></div>" +
      (g.ledger ? "<div><dt>구역번호(남구 대장)</dt><dd>" + esc(g.ledger.no) + " · " + esc(g.ledger.kind) + "</dd></div><div><dt>추진 단계(국토부)</dt><dd>" + esc(g.ledger.stage || "-") + "</dd></div><div><dt>계획 세대수</dt><dd>" + (g.ledger.households ? fmt(g.ledger.households) : "-") + "</dd></div>" : "") + "</dl>" +
      steps(g);
    if (done) {
      var o = g.old30 || {};
      h += '<div class="kpi" role="group" aria-label="판정 결과">' +
        '<div class="k1"><span class="k">대상 건물</span><span class="v">' + fmt(g.counts.대상) + '<i>동</i></span><span class="s">두 기준 모두 해당</span></div>' +
        '<div><span class="k">대상 필지</span><span class="v">' + fmt(g.parcels.대상) + '<i>필지</i></span><span class="s">정비구역 속성 기준</span></div>' +
        '<div><span class="k">확인 필요</span><span class="v">' + fmt(g.counts.경계선) + '<i>동</i></span><span class="s">' + (g.parcels.확인필요 ? "한쪽 기준만 해당 " + fmt(g.parcels.확인필요) + "필지" : "한쪽 기준만 해당") + "</span></div>" +
        '<div><span class="k">30년 이상</span><span class="v">' + (o.pct == null ? "-" : o.pct + "<i>%</i>") + '</span><span class="s">' + (o.pct == null ? "사용승인일 없음" : fmt(o.count) + " / " + fmt(o.known) + "동") + "</span></div>" +
        '<div class="k5"><span class="k">구역 도형</span><span class="v sm">' + (g.pending ? "반영 대기" : "최신") + '</span><span class="s">' + (g.pending ? esc(dt(g.zone_gosi_date)) + " 기준 &lt; 고시 " + esc(dt(g.date)) : "고시와 같은 시점") + "</span></div></div>";
    } else {
      h += '<div class="kpi kpi-none"><div><span class="k">판정</span><span class="v sm">보류</span><span class="s">지번 목록·구역 도형이 없어 건물 수를 세지 않음</span></div></div>';
    }
    return h + "</header>";
  }

  // ------------------------------------------------------------ 오른쪽 보조 열: 지도 · 판정 기준 · 확정
  function asideHtml(g) {
    if (g.status !== "판정") return '<aside class="g-aside"><div class="box"><h4>다음 할 일</h4><p>원문 지형도면으로 구역을 확인한 뒤 판정합니다. 대표 지번만으로는 판정하지 않습니다.</p></div></aside>';
    return '<aside class="g-aside">' +
      '<a class="thumb" href="index.html?gosi=' + g.id + '" title="3D 지도에서 보기"><img src="img/zone_' + g.id + '.jpg" alt="' + esc(g.zone) + ' 3D 지도" loading="lazy" onerror="this.style.display=\'none\'"></a>' +
      '<p class="cap">빨강 대상 ' + fmt(g.counts.대상) + '동 · 남색 구역 경계 · <a href="index.html?gosi=' + g.id + '">3D 지도</a></p>' +
      '<div class="box"><h4>판정 기준</h4><table class="mini"><tbody>' +
      "<tr><th>기준 1</th><td>토지이용계획 정비구역 속성 (UDT100)</td></tr><tr><th>기준 2</th><td>브이월드 " + esc(g.zone_kind || "정비") + "구역 도형</td></tr>" +
      "<tr><th>대상</th><td>기준 1·2 모두 해당</td></tr><tr><th>확인 필요</th><td>한쪽 기준만 해당</td></tr></tbody></table></div>" +
      '<div class="box"><h4>담당자 확정</h4><table class="mini"><tbody><tr><th>상태</th><td><span class="tg tg-warn">검토 대기</span></td></tr><tr><th>확정자</th><td class="blank">-</td></tr><tr><th>확정일</th><td class="blank">-</td></tr></tbody></table>' +
      '<p class="sm">화면의 건물 수는 건축물 데이터 기반 추정이며 확정은 담당자가 합니다.</p></div></aside>';
  }

  // ------------------------------------------------------------ 탭: 요약
  function summaryHtml(g) {
    var h = "";
    if (g.status === "판정") {
      if (g.pending) h += '<div class="callout"><b>반영 대기</b><p>구역 도형은 ' + esc(dt(g.zone_gosi_date)) + " 고시 기준이며 이번 고시(" + esc(dt(g.date)) + ")의 변경이 도형에 반영되지 않았을 수 있음. 대구시에 도형 갱신 여부 확인 필요.</p></div>";
      var c = g.counts;
      h += '<h3 class="sec-h">판정 집계</h3><table class="grid-tbl"><thead><tr><th>구분</th><th class="num">건물(동)</th><th class="num">필지</th><th>설명</th></tr></thead><tbody>' +
        '<tr><td><span class="sw sw-t"></span>대상</td><td class="num"><b>' + fmt(c.대상) + '</b></td><td class="num">' + fmt(g.parcels.대상) + "</td><td>두 기준 모두 해당</td></tr>" +
        '<tr><td><span class="sw sw-n"></span>확인 필요</td><td class="num">' + fmt(c.경계선) + '</td><td class="num">' + fmt(g.parcels.확인필요 || 0) + "</td><td>한쪽 기준만 해당, 담당자 확인</td></tr>" +
        (g.old30.pct == null ? "" : '<tr><td><span class="sw"></span>30년 이상</td><td class="num">' + fmt(g.old30.count) + '</td><td class="num">-</td><td>사용승인일 있는 ' + fmt(g.old30.known) + "동 중 " + g.old30.pct + "%</td></tr>") +
        (g.demol ? '<tr><td><span class="sw"></span>철거·멸실 신고 이력</td><td class="num">' + fmt(g.demol.count) + '건</td><td class="num">' + fmt(g.demol.parcels) + "</td><td>구역 필지 " + fmt(g.demol.zone_parcels) + "곳 대조" + (g.demol.from ? ", " + g.demol.from + "~" + g.demol.to + "년" : "") + " (건축HUB 철거멸실관리대장, 2020년까지 수록)</td></tr>" : "") +
        "</tbody></table>";
      if (g.mismatch && g.mismatch.length) {
        h += '<h3 class="sec-h">두 기준이 다른 필지 ' + fmt(g.mismatch.length) + '곳</h3><div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th>지번</th><th>이유</th><th>설명</th></tr></thead><tbody>' +
          g.mismatch.map(function (m) { return '<tr><td class="k">' + esc(m.jibun) + "</td><td>" + esc(m.reason) + '</td><td class="ev">' + esc(m.note) + "</td></tr>"; }).join("") + "</tbody></table></div>";
      }
      h += '<details class="fold"><summary>판정 방식</summary><p>고시문에는 지번조서가 없고 대표 지번만 있음. 필지별 토지이용계획의 정비구역 속성과 브이월드 구역 도형(' + esc(g.zone_kind) +
        "구역)을 각각 판정해 두 기준이 모두 맞으면 대상, 하나만 맞으면 확인 필요로 분류.</p></details>";
    } else {
      h += '<div class="callout"><b>판정 보류</b><p>대표 지번만으로는 판정하지 않음. 원문의 지형도면으로 구역을 확인해 주세요.</p></div>';
      if (g.ledger) h += '<h3 class="sec-h">남구 정비구역 대장 연결</h3><table class="grid-tbl"><tbody><tr><td class="k">구역</td><td>' + esc(g.ledger.no) + " " + esc(g.ledger.name) + '</td></tr><tr><td class="k">대표 위치</td><td>' + esc(g.ledger.dong) + " " + esc(g.ledger.jibun) + '번지 일원</td></tr><tr><td class="k">추진 단계</td><td>' + esc(g.ledger.stage || "-") + '</td></tr><tr><td class="k">계획 세대수</td><td>' + (g.ledger.households ? fmt(g.ledger.households) : "-") + '</td></tr></tbody></table><p class="note" style="margin-top:8px">출처: 대구광역시 남구 재건축재개발현황, 국토교통부 전국 도시정비사업 통합 데이터(공공데이터포털). 구역 식별까지만 됐고 건물 판정은 구역 도형 확인 후 수행.</p>';
    }
    if (g.body) h += '<details class="fold"><summary>고시 본문 (토지이음)</summary><p class="body-quote">' + esc(g.body.text) + "</p></details>";
    return h;
  }

  // ------------------------------------------------------------ 탭: 원문 대조
  function checkHtml(g) {
    var rows = [];
    if (g.read) ["zone_name", "change_type", "rep_jibun"].forEach(function (k) {
      var v = g.read.fields[k], hu = g.human && g.human[k];
      if (hu) { rows.push({ k: FIELD[k], v: hu.value, ev: hu.reason, src: "담당자 확정 " + dt(hu.decided), ok: true }); return; }
      rows.push(v ? { k: FIELD[k], v: v.value, ev: v.evidence, src: SRC[v.source] || v.source, ok: true } : { k: FIELD[k], v: "원문에서 찾지 못함", ev: "", src: "", ok: true });
    });
    (g.extract || []).filter(function (e) { return e.field === "이전 고시" || e.field === "근거 법령" || e.field === "구역 면적(㎡)"; })
      .forEach(function (e) { rows.push({ k: e.field, v: e.value, ev: e.evidence, src: "규칙", ok: e.check }); });
    if (!rows.length) return '<p class="note">이 고시는 원문에서 읽은 값이 없습니다.</p>';
    var h = '<p class="note">고시 글에서 읽은 값입니다. 근거 문구가 원문에 그대로 있는 값만 남겼습니다' +
      (g.read && g.read.rejected ? " (원문과 맞지 않아 뺀 값 " + fmt(g.read.rejected) + "개)" : "") + ".</p>";
    h += '<div class="tbl-scroll"><table class="grid-tbl" id="check-table"><thead><tr><th>항목</th><th>읽은 값</th><th>근거 문구 (원문)</th><th>읽은 방법</th></tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr><td class="k">' + esc(r.k) + "</td><td>" + esc(r.v) + (r.ok ? "" : CHECK) + '</td><td class="ev">' + esc(r.ev) + '</td><td class="src">' + esc(r.src) + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    return h;
  }

  // ------------------------------------------------------------ 탭: 검토서 (각주)
  function draftHtml(g) {
    var d = D.drafts[g.id];
    if (!d) return '<p class="note">이 고시는 판정 전이라 검토서 초안이 없습니다.</p>';
    var inputs = [g.source.text, g.no, g.date];
    var fnNo = 0;
    var h = '<div id="draft"><h3 class="draft-title">' + esc(d.title) + "</h3>";
    var allOk = true;
    var body = '<div class="draft-body">';
    var open = false;
    d.sentences.forEach(function (s, k) {
      var c = NamguCheck.compare(s.text, inputs.concat(s.evidence.map(function (e) { return e.text; })));
      if (!c.pass) allOk = false;
      if (s.h) { if (open) body += "</ul>"; body += '<p class="h">' + esc(s.h) + "</p><ul>"; open = true; }
      else if (!open) { body += "<ul>"; open = true; }
      var fns = s.evidence.map(function () { fnNo++; return fnNo; });
      body += '<li class="' + (c.pass ? "" : "fail") + '">' + esc(s.text) + (c.pass ? "" : CHECK) +
        (fns.length ? ' <button type="button" class="fn" aria-expanded="false" aria-controls="fn-' + k + '" title="근거 보기">' + fns.join(",") + "</button>" : "") +
        '<div class="fn-body" id="fn-' + k + '" hidden>' + s.evidence.map(function (e, n) {
          return '<p><span class="kind">' + fns[n] + ". " + esc(({ 계산: "계산 근거", 원문: "원문 근거" })[e.kind] || e.kind) + "</span>" + esc(e.text) + "</p>";
        }).join("") + "</div></li>";
    });
    if (open) body += "</ul>";
    body += "</div>";
    h += '<p class="draft-meta">' + (d.status === "AI 초안" ? "AI 초안" : "기본 문장 초안") + (d.generated_at ? " · 초안 생성일 " + esc(d.generated_at) : "") +
      (allOk ? "" : CHECK) + " · 문장 끝 번호를 누르면 근거가 펼쳐집니다</p>";
    h += body + '<p class="draft-foot">' + esc(d.footer.replace(/AI가 쓴 초안이며/, "AI가 쓴 초안이며")) + "</p>";
    h += '<div class="actions no-print" id="draft-tools"><button class="btn" type="button" id="btn-hwpx">한글(HWPX) 내려받기</button><button class="btn ghost" type="button" id="btn-print">인쇄</button></div></div>';
    return h;
  }

  // ------------------------------------------------------------ 담당자 업무 (?work=mismatch|lookup|notice)
  // 자료: data/namgu/officer.json (collect/build_officer.js), 필지 색인은 data/namgu/resident.json. 화면에서 지어낸 숫자는 없다.
  var WORKS = [["mismatch", "고시·등재 불일치 점검표"], ["lookup", "접수 필지 정비구역 저촉 확인"], ["notice", "공람·통지 대상 건물 목록"]];
  var LAW = {
    mismatch: "토지이용규제 기본법 제8조 제9항",
    lookup: "도시 및 주거환경정비법 제19조",
    notice: "도시 및 주거환경정비법 제15조",
  };
  var ART19 = "정비구역에서 건축물의 건축, 공작물의 설치, 토지의 형질변경, 토석의 채취, 토지분할, 물건을 쌓아 놓는 행위 등을 하려면 시장·군수등의 허가를 받아야 하며, 허가받은 사항을 변경할 때도 같습니다(도시 및 주거환경정비법 제19조 제1항). 허가가 필요한 행위의 세부와 예외는 같은 법 시행령과 원문으로 확인해 주세요.";
  function currentWork() {
    var m = location.search.match(/[?&]work=(mismatch|lookup|notice)/);
    return m ? m[1] : "";
  }
  function qget(k) { return new URLSearchParams(location.search).get(k) || ""; }
  function workListHtml() {
    var w = currentWork(), O = D.off;
    var sub = O ? { mismatch: fmt(O.totals.attr_only + O.totals.shape_only) + "필지", lookup: fmt(O.zones.length) + "구역", notice: fmt(O.totals.buildings) + "동" } : {};
    return '<section class="list-group"><h3>담당자 업무 <b>' + WORKS.length + '</b></h3><ul class="gosi-list">' + WORKS.map(function (x) {
      return '<li><a href="?work=' + x[0] + '"' + (w === x[0] ? ' aria-current="true"' : "") + '><span class="r1"><span class="t">' + esc(x[1]) + '</span><span class="n">' + esc(sub[x[0]] || "") + "</span></span>" +
        '<span class="r2"><span>근거 ' + esc(LAW[x[0]]) + "</span></span></a></li>";
    }).join("") + "</ul></section>";
  }
  function workHead(w, metaRows, acts, kpis) {
    var name = WORKS.filter(function (x) { return x[0] === w; })[0][1];
    return '<header class="rec"><nav class="crumb" aria-label="위치">담당자 업무 <i>/</i> <b>' + esc(name) + "</b></nav>" +
      '<div class="rec-top"><div class="rec-title"><p class="tags"><span class="tg tg-line">근거 ' + esc(LAW[w]) + "</span></p><h2>" + esc(name) + "</h2></div>" +
      '<div class="rec-act no-print">' + (acts || "") + "</div></div>" +
      '<dl class="meta">' + metaRows.map(function (r) { return "<div><dt>" + esc(r[0]) + "</dt><dd>" + r[1] + "</dd></div>"; }).join("") + "</dl>" +
      (kpis ? '<div class="kpi" role="group" aria-label="집계">' + kpis.map(function (k, i) {
        return "<div" + (i === 0 ? ' class="k1"' : "") + '><span class="k">' + esc(k[0]) + '</span><span class="v">' + k[1] + '</span><span class="s">' + esc(k[2]) + "</span></div>";
      }).join("") + "</div>" : "") + "</header>";
  }
  function zoneByName(n) { return D.off.zones.filter(function (z) { return z.name === n; })[0]; }
  function pct(v) { return v == null ? "-" : (Math.round(v * 1000) / 10) + "%"; }
  function download(name, blob) {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
  }
  function hwpxButton(btn, paras, title, file) {
    btn.disabled = true; btn.textContent = "만드는 중…";
    Hwpx.build(paras, title).then(function (blob) { download(file, blob); })
      .catch(function (e) { alert("한글 파일을 만들지 못했습니다: " + e.message); })
      .then(function () { btn.disabled = false; btn.textContent = "한글(HWPX) 내려받기"; });
  }

  // 1. 고시·등재 불일치 점검표
  var KIND_A = "필지 속성엔 있는데 구역 도형 밖", KIND_S = "도형 안인데 속성 없음";
  function mismatchRows() {
    var out = [];
    D.off.zones.forEach(function (z) {
      [[KIND_A, z.attr_only], [KIND_S, z.shape_only]].forEach(function (k) {
        k[1].forEach(function (p) { out.push({ z: z, kind: k[0], p: p }); });
      });
    });
    return out;
  }
  function mismatchHtml() {
    var O = D.off, t = O.totals;
    var h = workHead("mismatch", [["점검 범위", "판정을 마친 정비구역 " + fmt(t.zones) + "곳 · 필지 " + fmt(t.parcels) + "곳"], ["기준 1", "토지이용계획 정비구역 속성 (필지별 등재)"],
      ["기준 2", "브이월드 구역 도형 (고시 지형도면), 필지 면적의 " + Math.round(O.min_overlap * 100) + "% 이상 겹치면 도형 안"], ["근거", esc(LAW.mismatch)]],
      '<button class="btn" type="button" id="btn-csv">CSV 내려받기</button><button class="btn ghost" type="button" id="btn-hwpx-w">한글(HWPX) 내려받기</button>',
      [["불일치 필지", fmt(t.attr_only + t.shape_only) + "<i>필지</i>", "두 기준이 어긋남"], ["속성엔 있는데 도형 밖", fmt(t.attr_only) + "<i>필지</i>", "등재는 있고 도형 밖"],
        ["도형 안인데 속성 없음", fmt(t.shape_only) + "<i>필지</i>", "도형 안, 등재 없음"], ["점검 필지", fmt(t.parcels) + "<i>필지</i>", "구역 " + fmt(t.zones) + "곳"],
        ["속성 미조회", fmt(t.unqueried) + "<i>필지</i>", "속성을 조회하지 못한 필지"]]);
    h += '<div class="g-body"><div id="tab-panel">';
    h += '<h3 class="sec-h">구역별 건수</h3><div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th>구역</th><th>구역번호</th><th>도형 기준일</th><th class="num">점검 필지</th><th class="num">속성엔 있는데 도형 밖</th><th class="num">도형 안인데 속성 없음</th></tr></thead><tbody>' +
      O.zones.map(function (z) {
        return '<tr><td class="k">' + esc(z.name) + "</td><td>" + esc(z.no) + "</td><td>" + esc(dt(z.shape_date)) + '</td><td class="num">' + fmt(z.parcels) + '</td><td class="num"><b>' + fmt(z.attr_only.length) + '</b></td><td class="num">' + fmt(z.shape_only.length) + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    O.zones.forEach(function (z) {
      [[KIND_A, z.attr_only], [KIND_S, z.shape_only]].forEach(function (k) {
        h += '<h3 class="sec-h">' + esc(z.name) + " · " + esc(k[0]) + " " + fmt(k[1].length) + "필지</h3>";
        if (!k[1].length) { h += '<p class="note">해당 필지 없음.</p>'; return; }
        h += '<div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th>지번</th><th class="num">도형 겹침</th><th class="num">건물</th><th>이유</th><th>설명</th></tr></thead><tbody>' +
          k[1].map(function (p) {
            return '<tr><td class="k">' + esc(p.dong + " " + p.jibun) + '</td><td class="num">' + pct(p.overlap) + '</td><td class="num">' + fmt(p.bldg) + "</td><td>" + esc(p.reason || "이유 미분석") + '</td><td class="ev">' + esc(p.note) + "</td></tr>";
          }).join("") + "</tbody></table></div>";
      });
    });
    h += '<p class="note">「이유」는 구역 도형 고시일과 필지별 정비구역 등록일을 비교해 붙였습니다(서봉덕·대명3동 뉴타운 8필지만 분석). 불일치 여부의 확정은 담당자가 지형도면 원본으로 합니다.</p>';
    return h + "</div>" + '<aside class="g-aside"><div class="box"><h4>점검 기준</h4><table class="mini"><tbody><tr><th>속성만</th><td>' + esc(KIND_A) + "</td></tr><tr><th>도형만</th><td>" + esc(KIND_S) +
      "</td></tr><tr><th>근거</th><td>" + esc(LAW.mismatch) + '</td></tr></tbody></table><p class="sm">건축물 데이터 기반 추정, 확정은 담당자</p></div></aside></div>';
  }
  function csvCell(v) { v = String(v == null ? "" : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function bindMismatch() {
    var rows = mismatchRows();
    document.getElementById("btn-csv").onclick = function () {
      var lines = [["구역", "구역번호", "구분", "법정동", "지번", "PNU", "도형 겹침 비율", "건물 동수", "이유", "설명", "근거"].join(",")];
      rows.forEach(function (r) {
        lines.push([r.z.name, r.z.no, r.kind, r.p.dong, r.p.jibun, r.p.pnu, r.p.overlap == null ? "" : r.p.overlap, r.p.bldg, r.p.reason || "이유 미분석", r.p.note, LAW.mismatch].map(csvCell).join(","));
      });
      download("고시등재_불일치_점검표.csv", new Blob(["﻿" + lines.join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" }));
    };
    document.getElementById("btn-hwpx-w").onclick = function () {
      var O = D.off, t = O.totals;
      var paras = [{ text: "고시·등재 불일치 점검표", style: "title" },
        { text: "근거: " + LAW.mismatch + " · 판정을 마친 정비구역 " + t.zones + "곳, 필지 " + fmt(t.parcels) + "곳 · 건축물 데이터 기반 추정, 확정은 담당자", style: "small" },
        { text: "필지 속성엔 있는데 구역 도형 밖 " + fmt(t.attr_only) + "필지, 도형 안인데 속성 없음 " + fmt(t.shape_only) + "필지." }];
      O.zones.forEach(function (z) {
        paras.push({ text: z.name + " (" + z.no + ", 도형 기준일 " + dt(z.shape_date) + ")", style: "head" });
        [[KIND_A, z.attr_only], [KIND_S, z.shape_only]].forEach(function (k) {
          paras.push({ text: k[0] + " " + fmt(k[1].length) + "필지" + (k[1].length ? "" : ": 해당 없음") });
          k[1].forEach(function (p, i) {
            paras.push({ text: (i + 1) + ". " + p.dong + " " + p.jibun + " · 도형 겹침 " + pct(p.overlap) + " · 건물 " + p.bldg + "동 · " + (p.reason || "이유 미분석") + (p.note ? " (" + p.note + ")" : ""), style: "small" });
          });
        });
      });
      hwpxButton(this, paras, "고시·등재 불일치 점검표", "고시등재_불일치_점검표.hwpx");
    };
  }

  // 2. 접수 필지 정비구역 저촉 확인
  function normJibun(v) {
    v = String(v || "").replace(/\s+/g, "").replace(/번지$/, "");
    var san = /^산/.test(v); v = v.replace(/^산/, "");
    var m = v.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) return null;
    return (san ? "산" : "") + (m[2] && m[2] !== "0" ? m[1] + "-" + String(Number(m[2])) : String(Number(m[1])));
  }
  function lookupResult(dong, raw) {
    var j = normJibun(raw);
    if (!raw) return "";
    if (!j) return '<div class="callout"><b>입력 확인</b><p>지번은 숫자로 적어 주세요. 예: 2301-2</p></div>';
    var hits = (D.res.parcels[dong] || {})[j];
    if (!hits) {
      return '<div class="callout"><b>판정 범위 밖, 토지이음 확인</b><p>' + esc(dong + " " + j) + "번지는 판정을 마친 정비구역 " + fmt(D.off.zones.length) + "곳에 없습니다. 남구 정비구역 " + fmt(D.off.ledger_total) +
        "곳 가운데 나머지 구역은 판정 전이라 해당 여부를 추정하지 않습니다. 토지이음(eum.go.kr) 토지이용계획에서 확인해 주세요.</p></div>";
    }
    return hits.map(function (hh) {
      var z = zoneByName(D.res.zones[hh[0]].name), g = z.gosi[0], ok = hh[1] === 1;
      var attrOnly = z.attr_only.some(function (p) { return p.dong === dong && p.jibun === j; });
      return '<h3 class="sec-h">' + esc(dong + " " + j) + "번지 · " + esc(z.name) + "</h3>" +
        '<table class="grid-tbl"><tbody>' +
        '<tr><td class="k">정비구역 여부</td><td><b>' + (ok ? "정비구역 안" : "확인 필요") + "</b> " + (ok ? '<span class="tg tg-line">두 기준 모두 해당</span>' : '<span class="tg tg-warn">' + (attrOnly ? "필지 속성엔 있는데 구역 도형 밖" : "한쪽 기준만 해당") + "</span>") + "</td></tr>" +
        '<tr><td class="k">구역명</td><td>' + esc(z.name) + " (" + esc(z.no) + " · " + esc(z.ledger_name) + ")</td></tr>" +
        '<tr><td class="k">최근 고시</td><td>' + esc(g.no) + " (" + esc(dt(g.date)) + ")" + (g.status === "판정" ? ' · <a href="?gosi=' + esc(g.id) + '">고시 보기</a>' : "") + "</td></tr>" +
        '<tr><td class="k">변경 종류</td><td>' + esc(g.change || "-") + "</td></tr>" +
        '<tr><td class="k">사업 단계</td><td>' + esc(z.stage || "공개 자료 없음") + "</td></tr>" +
        '<tr><td class="k">이 필지 건물</td><td>' + (hh[2] ? fmt(hh[2]) + "동" : "건축물 자료 없음") + "</td></tr>" +
        '<tr><td class="k">구역 도형 기준일</td><td>' + esc(dt(z.shape_date)) + "</td></tr></tbody></table>" +
        '<div class="callout" style="margin-top:12px"><b>행위제한 안내 (' + esc(LAW.lookup) + ")</b><p>" + esc(ART19) +
        (ok ? "" : " 이 필지는 두 기준 중 한쪽만 해당하므로 지형도면 원본으로 구역 포함 여부를 먼저 확인해 주세요.") + "</p></div>";
    }).join("");
  }
  function lookupHtml() {
    var dong = qget("d") || "대명동", jb = qget("j");
    var h = workHead("lookup", [["판정 범위", "판정을 마친 정비구역 " + fmt(D.off.zones.length) + "곳 (남구 정비구역 " + fmt(D.off.ledger_total) + "곳 중)"], ["판정 필지", fmt(D.res.total) + "곳"],
      ["범위 밖", "추정하지 않고 「판정 범위 밖, 토지이음 확인」으로 표시"], ["근거", esc(LAW.lookup)]]);
    h += '<div class="g-body"><div id="tab-panel">' +
      '<form class="toolbar" id="lk-form" autocomplete="off"><label>법정동 <select id="lk-dong">' + ["대명동", "봉덕동", "이천동"].map(function (d) {
        return '<option value="' + d + '"' + (d === dong ? " selected" : "") + ">" + d + "</option>";
      }).join("") + '</select></label><label>지번 <input type="search" id="lk-jibun" placeholder="예: 2301-2" value="' + esc(jb) + '"></label><button class="btn" type="submit">확인</button></form>' +
      '<div id="lk-out">' + lookupResult(dong, jb) + "</div>" +
      '<p class="note">입력한 동·지번은 저장하거나 보내지 않습니다. 화면 결과는 공개 자료로 계산한 추정이며 확정은 담당자가 합니다.</p></div>' +
      '<aside class="g-aside"><div class="box"><h4>판정을 마친 구역</h4><table class="mini"><tbody>' + D.off.zones.map(function (z) {
        return "<tr><th>" + esc(z.no) + "</th><td>" + esc(z.name) + "</td></tr>";
      }).join("") + "</tbody></table></div></aside></div>";
    return h;
  }
  function bindLookup() {
    document.getElementById("lk-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var d = document.getElementById("lk-dong").value, j = document.getElementById("lk-jibun").value.trim();
      history.replaceState(null, "", "?work=lookup&d=" + encodeURIComponent(d) + "&j=" + encodeURIComponent(j));
      document.getElementById("lk-out").innerHTML = lookupResult(d, j);
    });
  }

  // 3. 공람·통지 대상 건물 목록
  function yearsText(b) {
    var y = b.years, s = !y.length ? "" : y.length <= 3 ? y.join("·") : y[0] + "~" + y[y.length - 1] + " (" + y.length + "개 연도)";
    return (s || "") + (b.no_year ? (s ? ", " : "") + "미상 " + b.no_year + "동" : "");
  }
  function usesText(b) { return b.uses.map(function (u) { return u[0] + " " + u[1]; }).join(", "); }
  function noticeHtml() {
    var zs = D.off.zones, z = zoneByName(qget("z")) || zs[0];
    var tgt = z.buildings.filter(function (b) { return b.judge === "대상"; });
    var sumN = function (a) { return a.reduce(function (s, b) { return s + b.n; }, 0); };
    var h = workHead("notice", [["구역", esc(z.name) + " (" + esc(z.no) + ")"], ["사업 단계", esc(z.stage || "공개 자료 없음")], ["담는 항목", "주소(지번), 동수, 사용승인연도, 주용도"], ["개인정보", "소유자 이름 등은 넣지 않음"], ["근거", esc(LAW.notice)]],
      '<button class="btn" type="button" id="btn-hwpx-w">한글(HWPX) 내려받기</button>',
      [["건물", fmt(z.bldg_total) + "<i>동</i>", "구역 필지 위 건물"], ["필지(주소)", fmt(z.buildings.length) + "<i>곳</i>", "건물이 있는 필지"], ["대상", fmt(sumN(tgt)) + "<i>동</i>", "두 기준 모두 해당"],
        ["확인 필요", fmt(z.bldg_total - sumN(tgt)) + "<i>동</i>", "한쪽 기준만 해당"], ["구역 필지", fmt(z.parcels) + "<i>필지</i>", "도형 기준일 " + dt(z.shape_date)]]);
    h += '<div class="g-body"><div id="tab-panel"><form class="toolbar" id="nt-form"><label>구역 <select id="nt-zone">' + zs.map(function (x) {
      return '<option value="' + esc(x.name) + '"' + (x === z ? " selected" : "") + ">" + esc(x.name) + " (" + fmt(x.bldg_total) + "동)</option>";
    }).join("") + "</select></label></form>" +
      '<div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th class="num">번호</th><th>주소</th><th class="num">동수</th><th>사용승인연도</th><th>주용도</th><th>판정</th></tr></thead><tbody>' +
      z.buildings.map(function (b, i) {
        return '<tr><td class="num">' + (i + 1) + "</td><td>" + esc(b.addr) + '</td><td class="num">' + fmt(b.n) + "</td><td>" + esc(yearsText(b)) + "</td><td>" + esc(usesText(b)) + "</td><td>" + (b.judge === "대상" ? "대상" : '<span class="tg tg-warn">확인 필요</span>') + "</td></tr>";
      }).join("") + "</tbody></table></div>" +
      '<p class="note">건축물 데이터 기반 목록입니다. 통지 대상의 확정은 담당자가 토지·건축물 대장으로 합니다.</p></div>' +
      '<aside class="g-aside"><div class="box"><h4>목록 기준</h4><table class="mini"><tbody><tr><th>대상</th><td>필지 속성·구역 도형 모두 해당</td></tr><tr><th>확인 필요</th><td>한쪽 기준만 해당</td></tr><tr><th>근거</th><td>' + esc(LAW.notice) + "</td></tr></tbody></table></div></aside></div>";
    return h;
  }
  function bindNotice() {
    document.getElementById("nt-zone").addEventListener("change", function () {
      history.replaceState(null, "", "?work=notice&z=" + encodeURIComponent(this.value));
      render();
    });
    document.getElementById("btn-hwpx-w").onclick = function () {
      var z = zoneByName(qget("z")) || D.off.zones[0];
      var paras = [{ text: z.name + " 공람·통지 대상 건물 목록", style: "title" },
        { text: "근거: " + LAW.notice + " · " + z.no + " " + z.ledger_name + " · 사업 단계 " + (z.stage || "공개 자료 없음") + " · 건축물 데이터 기반 추정, 확정은 담당자", style: "small" },
        { text: "건물 " + fmt(z.bldg_total) + "동, 필지(주소) " + fmt(z.buildings.length) + "곳. 소유자 이름 등 개인정보는 넣지 않았습니다." },
        { text: "번호 · 주소 · 동수 · 사용승인연도 · 주용도 · 판정", style: "head" }];
      z.buildings.forEach(function (b, i) {
        paras.push({ text: (i + 1) + ". " + b.addr + " · " + b.n + "동 · " + (yearsText(b) || "미상") + " · " + usesText(b) + " · " + b.judge });
      });
      hwpxButton(this, paras, z.name + " 공람·통지 대상 건물 목록", z.no + "_" + z.name.replace(/\s+/g, "_") + "_공람통지_건물목록.hwpx");
    };
  }

  function renderWork(w) {
    var body = w === "mismatch" ? mismatchHtml() : w === "lookup" ? lookupHtml() : noticeHtml();
    $view.innerHTML = '<div class="gosi-grid"><aside class="gosi-side" aria-label="고시 목록">' + listHtml(null) + '</aside><section class="gosi-detail">' + body + "</section></div>";
    if (w === "mismatch") bindMismatch(); else if (w === "lookup") bindLookup(); else bindNotice();
  }

  // ------------------------------------------------------------ 그리기
  function render() {
    var w = currentWork();
    if (w && D.off && D.res) { renderWork(w); return; }
    var sel = current(), tab = currentTab(sel);
    var tabs = TABS.filter(function (t) { return t[0] !== "draft" || D.drafts[sel.id]; });
    var h = '<div class="gosi-grid"><aside class="gosi-side" aria-label="고시 목록">' + listHtml(sel) + "</aside>" +
      '<section class="gosi-detail">' + verdictHtml(sel) +
      '<div class="tabs-bar" role="tablist" id="tabs-bar">' + tabs.map(function (t) {
        return '<button type="button" role="tab" data-tab="' + t[0] + '" aria-selected="' + (t[0] === tab) + '" aria-controls="tab-panel">' + t[1] + "</button>";
      }).join("") + "</div>" +
      '<div class="g-body"><div id="tab-panel" role="tabpanel">' + (tab === "check" ? checkHtml(sel) : tab === "draft" ? draftHtml(sel) : summaryHtml(sel)) + "</div>" + asideHtml(sel) + "</div></section></div>";
    $view.innerHTML = h;
    bind(sel);
  }

  function showTab(t) {
    var g = current();
    history.replaceState(null, "", href(g, t));
    render();
  }

  function bind(g) {
    $view.querySelectorAll("#tabs-bar [data-tab]").forEach(function (b) {
      b.addEventListener("click", function () { showTab(b.getAttribute("data-tab")); });
      b.addEventListener("keydown", function (e) {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        var all = Array.prototype.slice.call($view.querySelectorAll("#tabs-bar [data-tab]"));
        var i = all.indexOf(b) + (e.key === "ArrowRight" ? 1 : -1);
        var next = all[(i + all.length) % all.length];
        showTab(next.getAttribute("data-tab"));
        var nb = $view.querySelector('#tabs-bar [data-tab="' + next.getAttribute("data-tab") + '"]');
        if (nb) nb.focus();
      });
    });
    $view.querySelectorAll(".fn").forEach(function (b) {
      b.addEventListener("click", function () {
        var box = document.getElementById(b.getAttribute("aria-controls"));
        var open = box.hidden;
        box.hidden = !open;
        b.setAttribute("aria-expanded", String(open));
      });
    });
    var pb = document.getElementById("btn-print");
    if (pb) pb.onclick = function () { window.print(); };
    var hb = document.getElementById("btn-hwpx");
    if (!hb) return;
    hb.onclick = function () {
      var d = D.drafts[g.id];
      hb.disabled = true; hb.textContent = "만드는 중…";
      var paras = [{ text: d.title, style: "title" }, { text: "건축물 데이터 기반 추정, 확정은 담당자 · 기준일 " + d.base_date + (d.generated_at ? " · 초안 생성일 " + d.generated_at : ""), style: "small" }];
      d.sentences.forEach(function (s) { if (s.h) paras.push({ text: s.h, style: "head" }); paras.push({ text: s.text }); });
      paras.push({ text: d.footer, style: "small" });
      Hwpx.build(paras, d.title).then(function (blob) {
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = d.no.replace(/\s+/g, "_") + "_남구영향검토서_초안.hwpx";
        document.body.appendChild(a); a.click(); a.remove();
      }).catch(function (e) { alert("한글 파일을 만들지 못했습니다: " + e.message); })
        .then(function () { hb.disabled = false; hb.textContent = "한글(HWPX) 내려받기"; });
    };
  }

  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href^='?gosi='], a[href^='?work=']");
    if (!a || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    history.pushState(null, "", a.getAttribute("href"));
    render();
    window.scrollTo(0, 0);
  });
  window.addEventListener("popstate", render);

  // 둘러보기(tour.js)가 탭을 바꿀 때 쓴다
  window.MirichaeGosi = { showTab: function (t) { if (D.gosi) showTab(t); }, ready: null };
  window.MirichaeGosi.ready = Promise.all([getJSON("data/namgu/gosi.json"), getJSON("data/namgu/drafts.json"),
    getJSON("data/namgu/officer.json"), getJSON("data/namgu/resident.json")]).then(function (r) {
    D.gosi = r[0]; D.drafts = r[1]; D.off = r[2]; D.res = r[3];
    document.getElementById("hdr-gosi").textContent = fmt(D.gosi.length);
    render();
  }).catch(function (e) { $view.innerHTML = "<p>자료를 불러오지 못했습니다: " + esc(e.message) + "</p>"; });
})();
