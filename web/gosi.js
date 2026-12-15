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
      ["교차 판정", done, done ? "필지 속성 × 구역 도형" : "구역 미확보"], ["팀 확인", false, "검토 대기"]];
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

  // ------------------------------------------------------------ 오른쪽 보조 열: 지도 · 판정 기준 · 팀 확인
  function asideHtml(g) {
    if (g.status !== "판정") return '<aside class="g-aside"><div class="box"><h4>다음 할 일</h4><p>원문 지형도면으로 구역을 확인한 뒤 판정합니다. 대표 지번만으로는 판정하지 않습니다.</p></div></aside>';
    return '<aside class="g-aside">' +
      '<a class="thumb" href="index.html?gosi=' + g.id + '" title="3D 지도에서 보기"><img src="img/zone_' + g.id + '.jpg" alt="' + esc(g.zone) + ' 3D 지도" loading="lazy" onerror="this.style.display=\'none\'"></a>' +
      '<p class="cap">빨강 대상 ' + fmt(g.counts.대상) + '동 · 남색 구역 경계 · <a href="index.html?gosi=' + g.id + '">3D 지도</a></p>' +
      '<div class="box"><h4>판정 기준</h4><table class="mini"><tbody>' +
      "<tr><th>기준 1</th><td>토지이용계획 정비구역 속성 (UDT100)</td></tr><tr><th>기준 2</th><td>브이월드 " + esc(g.zone_kind || "정비") + "구역 도형</td></tr>" +
      "<tr><th>대상</th><td>기준 1·2 모두 해당</td></tr><tr><th>확인 필요</th><td>한쪽 기준만 해당</td></tr></tbody></table></div>" +
      '<div class="box"><h4>팀 확인</h4><table class="mini"><tbody><tr><th>상태</th><td><span class="tg tg-warn">검토 대기</span></td></tr><tr><th>확인자</th><td class="blank">-</td></tr><tr><th>확인일</th><td class="blank">-</td></tr></tbody></table>' +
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
      if (hu) { rows.push({ k: FIELD[k], v: hu.value, ev: hu.reason, src: "팀 확인 " + dt(hu.decided), ok: true }); return; }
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

  // ------------------------------------------------------------ 팀별 보기 (?work=zones|lookup|history|mismatch|notice|safety|regna|permits)
  // 자료: data/namgu/officer.json (collect/build_officer.js), 필지 색인은 data/namgu/resident.json. 화면에서 지어낸 숫자는 없다.
  // 모든 결과에 「참고 자료, 확정은 담당자」와 판정 기준일을 보인다.
  var WORKS = [
    ["zones", "정비구역 전체 목록", "공통"],
    ["lookup", "정비구역 저촉 확인", "건축팀"],
    ["history", "구역별 고시 연혁", "주거정비팀"],
    ["mismatch", "고시·등재 불일치 점검표", "주거정비팀"],
    ["notice", "건축안전팀 건물 목록", "건축안전팀"],
    ["safety", "구역 내 건물 목록", "건축안전팀"],
    ["regna", "구역 내 대장 미결합 건물", "건축행정팀"],
    ["permits", "공개 인허가 자료 점검", "공통"],
  ];
  var LAW = {
    mismatch: "토지이용규제 기본법 제8조 제9항",
    history: "토지이용규제 기본법 제8조 제9항",
    lookup: "도시 및 주거환경정비법 제19조",
  };
  var REF = "참고 자료, 확정은 담당자";
  var ART19 = "정비구역에서 건축물의 건축, 공작물의 설치, 토지의 형질변경, 토석의 채취, 토지분할, 물건을 쌓아 놓는 행위 등을 하려면 시장·군수등의 허가를 받아야 하며, 허가받은 사항을 변경할 때도 같습니다(도시 및 주거환경정비법 제19조 제1항). 허가가 필요한 행위의 세부와 예외는 같은 법 시행령과 원문으로 확인해 주세요.";
  // 사업 단계: 고시 원문 → 국토부 통합 데이터 → 확인 필요 중 하나 (collect/build_officer.js stageFinal)
  function stageOf(z) { return (z.stage_final && z.stage_final.value) || z.stage || "확인 필요"; }
  function stageSrc(z) { var f = z.stage_final; return f ? f.source + (f.evidence ? " 「" + f.evidence + "」" : "") + (f.ledger && f.ledger !== f.value ? " · 국토부 자료는 " + f.ledger : "") + (f.partial ? " · " + f.partial.no + " 「" + f.partial.evidence + "」" : "") : ""; }
  function currentWork() {
    var m = location.search.match(/[?&]work=(zones|lookup|history|mismatch|notice|safety|regna|permits)/);
    return m ? m[1] : "";
  }
  function qget(k) { return new URLSearchParams(location.search).get(k) || ""; }
  function sumZ(f) { return D.off.zones.reduce(function (s, z) { return s + f(z); }, 0); }
  function isNA(b) { return b.reg === "REG_NA"; }
  function workSub(k) {
    var O = D.off;
    if (!O) return "";
    var pm = O.sources.permits;
    return {
      zones: fmt(O.zones_all.length) + "곳",
      lookup: fmt(O.zones.length) + "구역",
      history: fmt(sumZ(function (z) { return z.history.length; })) + "건",
      mismatch: fmt(O.totals.attr_only + O.totals.shape_only) + "필지",
      notice: fmt(O.totals.buildings) + "동",
      safety: fmt(sumZ(function (z) { return z.bldgs.length; })) + "동",
      regna: fmt(sumZ(function (z) { return z.bldgs.filter(isNA).length; })) + "동",
      permits: pm && pm.available ? fmt(sumZ(function (z) { return (O.permits[z.name] || {}).count || 0; })) + "건" : "자료 없음",
    }[k];
  }
  function workListHtml() {
    var w = currentWork();
    return '<section class="list-group"><h3>팀별 보기 <b>' + WORKS.length + '</b></h3><ul class="gosi-list">' + WORKS.map(function (x) {
      return '<li><a href="?work=' + x[0] + '"' + (w === x[0] ? ' aria-current="true"' : "") + '><span class="r1"><span class="t">' + esc(x[1]) + '</span><span class="n">' + esc(workSub(x[0])) + "</span></span>" +
        '<span class="r2"><span>' + esc(x[2]) + "</span>" + (LAW[x[0]] ? "<span>근거 " + esc(LAW[x[0]]) + "</span>" : "") + "</span></a></li>";
    }).join("") + "</ul></section>";
  }
  function refLine() { return REF + " · 판정 기준일 " + dt(D.off.base_date); }
  function workHead(w, metaRows, acts, kpis) {
    var x = WORKS.filter(function (v) { return v[0] === w; })[0];
    metaRows = [["판정 기준일", esc(dt(D.off.base_date))]].concat(metaRows);
    return '<header class="rec"><nav class="crumb" aria-label="위치">팀별 보기 <i>/</i> ' + esc(x[2]) + " <i>/</i> <b>" + esc(x[1]) + "</b></nav>" +
      '<div class="rec-top"><div class="rec-title"><p class="tags"><span class="tg tg-warn">' + REF + "</span>" + (LAW[w] ? '<span class="tg tg-line">근거 ' + esc(LAW[w]) + "</span>" : "") + "</p><h2>" + esc(x[1]) + "</h2></div>" +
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
  var JIMOK = { 대: "대지", 도: "도로", 구: "구거", 천: "하천", 공: "공원", 차: "주차장", 학: "학교용지" };
  function jimokName(j) { return j ? (JIMOK[j] || j) : "-"; }
  function reasonText(p) { return p.reason || (p.cause === "라" ? "이유 미분석" : ""); }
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
    h += '<h3 class="sec-h">구역별 건수</h3><div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th>구역</th><th>구역번호</th><th>도형 기준일</th><th class="num">점검 필지</th><th class="num">속성엔 있는데 도형 밖</th><th class="num">(가) 겹침 0%</th><th class="num">(나) 0~5% 걸침</th><th class="num">(다) 도로·구거·하천</th><th class="num">(라) 그 밖</th><th class="num">도형 안인데 속성 없음</th></tr></thead><tbody>' +
      O.zones.map(function (z) {
        return '<tr><td class="k">' + esc(z.name) + "</td><td>" + esc(z.no) + "</td><td>" + esc(dt(z.shape_date)) + '</td><td class="num">' + fmt(z.parcels) + '</td><td class="num"><b>' + fmt(z.attr_only.length) + "</b></td>" + "가나다라".split("").map(function (c) { return '<td class="num">' + fmt(z.attr_only.filter(function (p) { return p.cause === c; }).length) + "</td>"; }).join("") + '<td class="num">' + fmt(z.shape_only.length) + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    O.zones.forEach(function (z) {
      [[KIND_A, z.attr_only], [KIND_S, z.shape_only]].forEach(function (k) {
        h += '<h3 class="sec-h">' + esc(z.name) + " · " + esc(k[0]) + " " + fmt(k[1].length) + "필지</h3>";
        if (!k[1].length) { h += '<p class="note">해당 필지 없음.</p>'; return; }
        h += '<div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th>지번</th><th>지목</th><th class="num">도형 겹침</th><th class="num">건물</th><th>원인</th><th>이유</th><th>설명</th></tr></thead><tbody>' +
          k[1].map(function (p) {
            return '<tr><td class="k">' + esc(p.dong + " " + p.jibun) + '</td><td>' + esc(jimokName(p.jimok)) + '</td><td class="num">' + pct(p.overlap) + '</td><td class="num">' + fmt(p.bldg) + "</td><td>" + esc(p.cause_label || "-") + "</td><td>" + esc(reasonText(p)) + '</td><td class="ev">' + esc(p.note) + "</td></tr>";
          }).join("") + "</tbody></table></div>";
      });
    });
    h += '<p class="note">「원인」은 지목이 도로·구거·하천이면 (다), 아니면 구역 도형과 겹친 비율로 (가) 0%·(나) 0% 초과 5% 미만, 어느 것도 아니면 (라)입니다. 「이유」는 구역 도형 고시일과 필지별 정비구역 등록일을 비교한 결과(서봉덕·대명3동 뉴타운 8필지)이고, 원인을 알 수 없는 (라)만 「이유 미분석」으로 둡니다. 불일치 여부의 확정은 담당자가 지형도면 원본으로 합니다.</p>';
    return h + "</div>" + '<aside class="g-aside"><div class="box"><h4>점검 기준</h4><table class="mini"><tbody><tr><th>속성만</th><td>' + esc(KIND_A) + "</td></tr><tr><th>도형만</th><td>" + esc(KIND_S) +
      "</td></tr><tr><th>근거</th><td>" + esc(LAW.mismatch) + '</td></tr></tbody></table><p class="sm">' + esc(refLine()) + '</p></div></aside></div>';
  }
  var BOM = String.fromCharCode(0xFEFF);
  function csvDownload(name, head, rows) {
    var lines = [head.map(csvCell).join(",")].concat(rows.map(function (r) { return r.map(csvCell).join(","); }));
    lines.push(csvCell(refLine()));
    download(name, new Blob([BOM + lines.join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" }));
  }
  function csvCell(v) { v = String(v == null ? "" : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function bindMismatch() {
    var rows = mismatchRows();
    document.getElementById("btn-csv").onclick = function () {
      var lines = [["구역", "구역번호", "구분", "법정동", "지번", "PNU", "지목", "도형 겹침 비율", "건물 동수", "원인", "이유", "설명", "근거"].join(",")];
      rows.forEach(function (r) {
        lines.push([r.z.name, r.z.no, r.kind, r.p.dong, r.p.jibun, r.p.pnu, jimokName(r.p.jimok), r.p.overlap == null ? "" : r.p.overlap, r.p.bldg, r.p.cause_label || "", reasonText(r.p), r.p.note, LAW.mismatch].map(csvCell).join(","));
      });
      lines.push(csvCell(refLine()));
      download("고시등재_불일치_점검표.csv", new Blob([BOM + lines.join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" }));
    };
    document.getElementById("btn-hwpx-w").onclick = function () {
      var O = D.off, t = O.totals;
      var paras = [{ text: "고시·등재 불일치 점검표", style: "title" },
        { text: "근거: " + LAW.mismatch + " · 판정을 마친 정비구역 " + t.zones + "곳, 필지 " + fmt(t.parcels) + "곳 · " + refLine(), style: "small" },
        { text: "필지 속성엔 있는데 구역 도형 밖 " + fmt(t.attr_only) + "필지, 도형 안인데 속성 없음 " + fmt(t.shape_only) + "필지." }];
      O.zones.forEach(function (z) {
        paras.push({ text: z.name + " (" + z.no + ", 도형 기준일 " + dt(z.shape_date) + ")", style: "head" });
        [[KIND_A, z.attr_only], [KIND_S, z.shape_only]].forEach(function (k) {
          paras.push({ text: k[0] + " " + fmt(k[1].length) + "필지" + (k[1].length ? "" : ": 해당 없음") });
          k[1].forEach(function (p, i) {
            paras.push({ text: (i + 1) + ". " + p.dong + " " + p.jibun + " · 도형 겹침 " + pct(p.overlap) + " · 건물 " + p.bldg + "동 · " + (p.cause_label || "") + (reasonText(p) ? " · " + reasonText(p) : "") + (p.note ? " (" + p.note + ")" : ""), style: "small" });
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
        '<tr><td class="k">사업 단계</td><td><b>' + esc(stageOf(z)) + '</b> <span class="sm">' + esc(stageSrc(z)) + "</span></td></tr>" +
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
      '<h3 class="sec-h">여러 건 한꺼번에</h3><p class="note">한 줄에 한 건씩 붙여 넣으세요. 「대명동 2301-2」처럼 법정동을 앞에 적거나(대명3동 같은 행정동도 됨), 지번만 적으면 위에서 고른 법정동으로 봅니다.</p>' +
      '<form id="lk-many-form" autocomplete="off"><textarea id="lk-many" rows="6" aria-label="지번 목록" placeholder="대명동 2301-2&#10;봉덕동 536-3&#10;1097-1" style="width:100%;font:inherit;font-size:13px;padding:8px 10px;border:1px solid var(--line-2);border-radius:var(--r-md);box-sizing:border-box"></textarea>' +
      '<div class="toolbar" style="margin-top:8px"><button class="btn" type="submit">한꺼번에 확인</button><button class="btn ghost" type="button" id="btn-lk-csv" disabled>CSV 내려받기</button></div></form>' +
      '<div id="lk-many-out"></div>' +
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
    var last = [];
    document.getElementById("lk-many-form").addEventListener("submit", function (e) {
      e.preventDefault();
      last = batchLookup(document.getElementById("lk-many").value, document.getElementById("lk-dong").value);
      var cnt = {};
      last.forEach(function (r) { cnt[r[3]] = (cnt[r[3]] || 0) + 1; });
      document.getElementById("lk-many-out").innerHTML = !last.length ? '<p class="note">확인할 줄이 없습니다.</p>' :
        '<p class="note">' + fmt(last.length) + "건 · " + Object.keys(cnt).map(function (k) { return k + " " + fmt(cnt[k]); }).join(" · ") + " · " + esc(refLine()) + "</p>" +
        '<div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th>입력</th><th>법정동</th><th>지번</th><th>결과</th><th>구역명</th><th>최근 고시</th><th>변경 종류</th><th>사업 단계</th></tr></thead><tbody>' +
        last.map(function (r) {
          return "<tr><td>" + esc(r[0]) + "</td><td>" + esc(r[1]) + '</td><td class="k">' + esc(r[2]) + "</td><td>" + (r[3] === "정비구역 안" ? "<b>정비구역 안</b>" : r[3] === "확인 필요" ? '<span class="tg tg-warn">확인 필요</span>' : esc(r[3])) +
            "</td><td>" + esc(r[4]) + "</td><td>" + esc(r[6] ? r[6] + " (" + dt(r[7]) + ")" : "") + "</td><td>" + esc(r[8]) + "</td><td>" + esc(r[9]) + "</td></tr>";
        }).join("") + "</tbody></table></div>" +
        (last.some(function (r) { return r[3] === "정비구역 안" || r[3] === "확인 필요"; }) ? '<div class="callout" style="margin-top:12px"><b>행위제한 안내 (' + esc(LAW.lookup) + ")</b><p>" + esc(ART19) + "</p></div>" : "");
      document.getElementById("btn-lk-csv").disabled = !last.length;
    });
    document.getElementById("btn-lk-csv").onclick = function () {
      csvDownload("정비구역_저촉확인_" + last.length + "건.csv", ["입력", "법정동", "지번", "결과", "구역명", "구역번호", "최근 고시", "고시일", "변경 종류", "사업 단계", "이 필지 건물(동)", "안내"],
        last.map(function (r) { return r.concat([r[3] === "판정 범위 밖, 토지이음 확인" || r[3] === "입력 확인" ? "" : LAW.lookup + " 행위제한 확인"]); }));
    };
  }
  // 여러 줄 → [입력, 법정동, 지번, 결과, 구역명, 구역번호, 최근 고시, 고시일, 변경 종류, 사업 단계, 건물 동수]
  var DONG_RE = /^(대명|봉덕|이천)\d*동\s*/;
  function batchLookup(text, defDong) {
    var out = [];
    String(text || "").split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean).slice(0, 2000).forEach(function (line) {
      var m = line.replace(/^대구(광역시)?\s*/, "").replace(/^남구\s*/, "").match(DONG_RE);
      var dong = m ? m[1] + "동" : defDong, rest = m ? line.replace(/^.*?(대명|봉덕|이천)\d*동\s*/, "") : line;
      var j = normJibun(rest);
      if (!j) { out.push([line, dong, rest, "입력 확인", "", "", "", "", "", "", ""]); return; }
      var hits = (D.res.parcels[dong] || {})[j];
      if (!hits) { out.push([line, dong, j, "판정 범위 밖, 토지이음 확인", "", "", "", "", "", "", ""]); return; }
      hits.forEach(function (hh) {
        var z = zoneByName(D.res.zones[hh[0]].name), g = z.gosi[0];
        out.push([line, dong, j, hh[1] === 1 ? "정비구역 안" : "확인 필요", z.name, z.no, g.no, g.date, g.change || "", stageOf(z), hh[2] || 0]);
      });
    });
    return out;
  }

  // 3. 건축안전팀 건물 목록 (구역별 필지·건물 동수)
  function yearsText(b) {
    var y = b.years, s = !y.length ? "" : y.length <= 3 ? y.join("·") : y[0] + "~" + y[y.length - 1] + " (" + y.length + "개 연도)";
    return (s || "") + (b.no_year ? (s ? ", " : "") + "미상 " + b.no_year + "동" : "");
  }
  function usesText(b) { return b.uses.map(function (u) { return u[0] + " " + u[1]; }).join(", "); }
  function noticeHtml() {
    var zs = D.off.zones, z = zoneByName(qget("z")) || zs[0];
    var tgt = z.buildings.filter(function (b) { return b.judge === "대상"; });
    var sumN = function (a) { return a.reduce(function (s, b) { return s + b.n; }, 0); };
    var h = workHead("notice", [["구역", esc(z.name) + " (" + esc(z.no) + ")"], ["사업 단계", esc(stageOf(z))], ["담는 항목", "주소(지번), 동수, 사용승인연도, 주용도"], ["개인정보", "소유자 이름 등은 넣지 않음"]],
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
      '<p class="note">건축물 데이터 기반 목록입니다. 목록의 확정은 담당자가 토지·건축물 대장으로 합니다.</p></div>' +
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
      var paras = [{ text: z.name + " 건축안전팀 건물 목록", style: "title" },
        { text: z.no + " " + z.ledger_name + " · 사업 단계 " + stageOf(z) + " · " + refLine(), style: "small" },
        { text: "건물 " + fmt(z.bldg_total) + "동, 필지(주소) " + fmt(z.buildings.length) + "곳. 소유자 이름 등 개인정보는 넣지 않았습니다." },
        { text: "번호 · 주소 · 동수 · 사용승인연도 · 주용도 · 판정", style: "head" }];
      z.buildings.forEach(function (b, i) {
        paras.push({ text: (i + 1) + ". " + b.addr + " · " + b.n + "동 · " + (yearsText(b) || "미상") + " · " + usesText(b) + " · " + b.judge });
      });
      hwpxButton(this, paras, z.name + " 건축안전팀 건물 목록", z.no + "_" + z.name.replace(/\s+/g, "_") + "_건축안전팀_건물목록.hwpx");
    };
  }

  function asideRef(rows) {
    return '<aside class="g-aside"><div class="box"><h4>자료 기준</h4><table class="mini"><tbody>' + rows.map(function (r) { return "<tr><th>" + esc(r[0]) + "</th><td>" + esc(r[1]) + "</td></tr>"; }).join("") +
      '</tbody></table><p class="sm">' + esc(refLine()) + "</p></div></aside>";
  }
  function zoneSelect(id, z, label) {
    return '<label>' + (label || "구역") + ' <select id="' + id + '">' + D.off.zones.map(function (x) {
      return '<option value="' + esc(x.name) + '"' + (x === z ? " selected" : "") + ">" + esc(x.name) + "</option>";
    }).join("") + "</select></label>";
  }

  // 0. 정비구역 전체 목록 (남구 재건축재개발현황 CSV)
  function zonesHtml() {
    var O = D.off, all = O.zones_all, done = all.filter(function (z) { return z.judged; }), src = O.sources.zones_csv;
    var h = workHead("zones", [["원자료", "공공데이터포털 「대구광역시 남구_재건축재개발현황」 (" + esc(src.file.split("_").pop().replace(".csv", "")) + ", " + fmt(src.rows) + "행)"], ["추진 단계", "국토교통부 전국 도시정비사업 통합 데이터로 보탬 (있는 구역만)"]],
      '<a class="btn ghost" href="' + esc(src.url) + '" target="_blank" rel="noopener">공공데이터포털 원본</a>',
      [["정비구역", fmt(all.length) + "<i>곳</i>", "남구 재건축·재개발"], ["판정 마침", fmt(done.length) + "<i>곳</i>", "건물·필지 판정까지 한 구역"], ["아직", fmt(all.length - done.length) + "<i>곳</i>", "구역 자료 확보 전"],
        ["단계 자료 있음", fmt(all.filter(function (z) { return z.stage; }).length) + "<i>곳</i>", "국토부 통합 데이터"], ["고시 연결", fmt(all.filter(function (z) { return z.gosi; }).length) + "<i>곳</i>", "토지이음 고시 39건과 연결"]]);
    var tbl = function (list) {
      return '<div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th>구역번호</th><th>구분</th><th>구역명</th><th>대표 위치</th><th class="num">세대수</th><th>추진 단계</th><th class="num">고시</th></tr></thead><tbody>' +
        list.map(function (z) {
          return '<tr><td class="k">' + esc(z.no) + "</td><td>" + esc(z.kind) + "</td><td>" + esc(z.name) + (z.judged ? ' <span class="tg tg-line">판정 마침</span>' : "") + "</td><td>" + esc(z.dong + " " + z.jibun) +
            '</td><td class="num">' + (z.households ? fmt(z.households) : "-") + "</td><td>" + esc(z.judged ? stageOf(zoneByName(z.zone)) : (z.stage || "-")) + '</td><td class="num">' + fmt(z.gosi) + "</td></tr>";
        }).join("") + "</tbody></table></div>";
    };
    h += '<div class="g-body"><div id="tab-panel"><h3 class="sec-h">판정을 마친 구역 ' + fmt(done.length) + "곳</h3>" + tbl(done) +
      '<h3 class="sec-h">아직 판정 전 ' + fmt(all.length - done.length) + "곳</h3>" + tbl(all.filter(function (z) { return !z.judged; })) +
      '<p class="note">판정 전 구역은 구역 도형·필지 속성을 아직 맞춰 보지 않아 건물 수를 세지 않습니다. 구역번호가 같은 줄이 둘인 것은 원자료 그대로입니다.</p></div>' +
      asideRef([["원자료", "남구 재건축재개발현황 " + src.rows + "행"], ["판정 마침", done.map(function (z) { return z.no; }).join(", ")]]) + "</div>";
    return h;
  }

  // 2. 주거정비팀: 구역별 고시 연혁
  function historyHtml() {
    var O = D.off;
    var h = workHead("history", [["뽑은 곳", "토지이음 고시 본문에 적힌 앞선 고시번호와 날짜 + 구역에 연결된 고시"], ["날짜", "원문에 없는 날짜는 비움"]], "",
      [["구역", fmt(O.zones.length) + "<i>곳</i>", "판정 마침"], ["연혁", fmt(sumZ(function (z) { return z.history.length; })) + "<i>건</i>", "고시 수"],
        ["본문에서 뽑음", fmt(sumZ(function (z) { return z.history.filter(function (e) { return e.cited; }).length; })) + "<i>건</i>", "앞선 고시 인용"],
        ["날짜 없음", fmt(sumZ(function (z) { return z.history.filter(function (e) { return !e.date; }).length; })) + "<i>건</i>", "원문에 날짜 없음"],
        ["불일치 필지", fmt(O.totals.attr_only + O.totals.shape_only) + "<i>필지</i>", "점검표로 이동"]]);
    h += '<div class="g-body"><div id="tab-panel">';
    O.zones.forEach(function (z) {
      h += '<h3 class="sec-h">' + esc(z.name) + " (" + esc(z.no) + ") · " + fmt(z.history.length) + "건</h3>" +
        '<p class="note"><b>' + z.history.map(function (e) { return (e.date ? dt(e.date) : "날짜 없음") + " " + esc(e.type || "종류 미상"); }).join(" → ") + "</b></p>" +
        '<div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th>고시일</th><th>종류</th><th>고시번호</th><th>근거 문구 (원문)</th><th>출처</th></tr></thead><tbody>' +
        z.history.map(function (e) {
          return "<tr><td>" + esc(e.date ? dt(e.date) : "") + "</td><td>" + esc(e.type) + '</td><td class="k">' + (e.id ? '<a href="?gosi=' + esc(e.id) + '">' + esc(e.no) + "</a>" : esc(e.no)) + '</td><td class="ev">' + esc(e.evidence) + '</td><td class="src">' + esc(e.cited ? e.from + " 본문" : e.from) + "</td></tr>";
        }).join("") + "</tbody></table></div>" +
        '<table class="grid-tbl" style="margin-top:8px"><tbody><tr><td class="k">불일치 필지</td><td>속성엔 있는데 도형 밖 <b>' + fmt(z.attr_only.length) + "</b> · 도형 안인데 속성 없음 <b>" + fmt(z.shape_only.length) + '</b> · <a href="?work=mismatch">점검표 보기</a></td></tr></tbody></table>';
    });
    h += '<p class="note">종류는 인용 구절의 낱말(지정·변경·정정·해제)로 정했습니다. 「제A호(날짜), 제B호(날짜)로 변경지정」처럼 묶인 인용은 뒤의 종류를 따릅니다.</p></div>' +
      asideRef([["순서", "고시일 순 (지정 → 변경 → 정정)"], ["근거", LAW.history]]) + "</div>";
    return h;
  }

  // 3. 건축안전팀: 구역 내 건물 목록
  function safetyPick() {
    var z = zoneByName(qget("z")) || D.off.zones[0];
    var dongs = z.bldgs.reduce(function (a, b) { if (a.indexOf(b.dong) < 0) a.push(b.dong); return a; }, []);
    var dong = dongs.indexOf(qget("dong")) >= 0 ? qget("dong") : "";
    var list = z.bldgs.filter(function (b) { return !dong || b.dong === dong; });
    return { z: z, dongs: dongs, dong: dong, list: list };
  }
  function demolText(z, b) { return (z.demol[b.pnu] || []).map(function (d) { return d.gb + (d.day ? " " + dt(d.day.slice(0, 4) + "-" + d.day.slice(4, 6) + "-" + d.day.slice(6)) : "") + (d.use ? " " + d.use : ""); }).join(", "); }
  function structText(b) { return b.struct ? b.struct + (b.struct_note ? " (" + b.struct_note + ")" : "") : b.reg === "REG_NA" ? "대장 없음" : b.struct_note || "-"; }
  function safetyHtml() {
    var s = safetyPick(), z = s.z, L = s.list, O = D.off;
    var nDem = L.filter(function (b) { return b.demol; }).length;
    var h = workHead("safety", [["구역", esc(z.name) + " (" + esc(z.no) + ")"], ["법정동", esc(s.dong || "전체 " + s.dongs.join("·"))], ["구조", "건축물대장 표제부 (건축HUB, " + esc(O.sources.struct.fetched) + " 받음)"],
      ["철거·멸실", "건축HUB 철거멸실관리대장 (" + esc(O.sources.demolition.fetched) + " 받음, 2020년까지 수록)"]],
      '<button class="btn" type="button" id="btn-csv">CSV 내려받기</button><button class="btn ghost" type="button" id="btn-hwpx-w">한글(HWPX) 내려받기</button>',
      [["건물", fmt(L.length) + "<i>동</i>", "고른 구역·동"], ["구조 확인", fmt(L.filter(function (b) { return b.struct; }).length) + "<i>동</i>", "대장 표제부"],
        ["철거·멸실 이력", fmt(nDem) + "<i>동</i>", "같은 필지에 대장 기록"], ["대장 없음", fmt(L.filter(isNA).length) + "<i>동</i>", "REG_NA"],
        ["30년 이상", fmt(L.filter(function (b) { return b.year && b.year <= "1996"; }).length) + "<i>동</i>", "사용승인 1996년 이전"]]);
    h += '<div class="g-body"><div id="tab-panel"><form class="toolbar" id="sf-form">' + zoneSelect("sf-zone", z) + '<label>법정동 <select id="sf-dong"><option value="">전체</option>' +
      s.dongs.map(function (d) { return '<option value="' + d + '"' + (d === s.dong ? " selected" : "") + ">" + d + "</option>"; }).join("") + "</select></label></form>" +
      '<div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th class="num">번호</th><th>주소</th><th>주용도</th><th>사용승인</th><th>구조</th><th>철거·멸실 대장</th><th>판정</th></tr></thead><tbody>' +
      L.map(function (b, i) {
        return '<tr><td class="num">' + (i + 1) + "</td><td>" + esc(b.addr) + "</td><td>" + esc(b.use || "-") + "</td><td>" + esc(b.year || "-") + "</td><td>" + esc(structText(b)) + "</td><td>" +
          (b.demol ? '<span class="tg tg-warn">이력 있음</span> <span class="small">' + esc(demolText(z, b)) + "</span>" : "") + "</td><td>" + (b.judge === "대상" ? "대상" : '<span class="tg tg-warn">확인 필요</span>') + "</td></tr>";
      }).join("") + "</tbody></table></div>" +
      '<p class="note">「철거·멸실 대장」은 같은 필지에 철거·멸실 신고 기록이 있다는 뜻이며, 이 건물이 그 기록의 건물인지는 현장·대장으로 확인해야 합니다. 「필지 대표값」은 필지의 주건축물 구조를 그 필지 건물에 함께 붙인 것입니다.</p></div>' +
      asideRef([["건물", "지도 건물 (브이월드)"], ["구조", "건축물대장 표제부"], ["철거·멸실", "철거멸실관리대장"]]) + "</div>";
    return h;
  }
  function bindSafety() {
    var go2 = function () {
      history.replaceState(null, "", "?work=safety&z=" + encodeURIComponent(document.getElementById("sf-zone").value) + "&dong=" + encodeURIComponent(this.id === "sf-zone" ? "" : document.getElementById("sf-dong").value));
      render();
    };
    document.getElementById("sf-zone").addEventListener("change", go2);
    document.getElementById("sf-dong").addEventListener("change", go2);
    var s = safetyPick(), tag = s.z.no + "_" + s.z.name.replace(/\s+/g, "_") + (s.dong ? "_" + s.dong : "");
    document.getElementById("btn-csv").onclick = function () {
      csvDownload(tag + "_구역내_건물목록.csv", ["번호", "구역", "주소", "법정동", "지번", "주용도", "사용승인연도", "구조", "철거·멸실 대장", "대장", "판정"],
        s.list.map(function (b, i) { return [i + 1, s.z.name, b.addr, b.dong, b.jibun, b.use, b.year, structText(b), demolText(s.z, b), b.reg || "", b.judge]; }));
    };
    document.getElementById("btn-hwpx-w").onclick = function () {
      var paras = [{ text: s.z.name + (s.dong ? " " + s.dong : "") + " 구역 내 건물 목록", style: "title" },
        { text: refLine() + " · 건물 " + fmt(s.list.length) + "동, 철거·멸실 이력 " + fmt(s.list.filter(function (b) { return b.demol; }).length) + "동", style: "small" },
        { text: "번호 · 주소 · 주용도 · 사용승인연도 · 구조 · 철거·멸실 대장", style: "head" }];
      s.list.forEach(function (b, i) { paras.push({ text: (i + 1) + ". " + b.addr + " · " + (b.use || "-") + " · " + (b.year || "-") + " · " + structText(b) + (b.demol ? " · 철거·멸실 이력: " + demolText(s.z, b) : "") }); });
      hwpxButton(this, paras, s.z.name + " 구역 내 건물 목록", tag + "_구역내_건물목록.hwpx");
    };
  }

  // 4. 건축행정팀: 구역 내 대장 미결합 건물 (REG_NA)
  function regnaHtml() {
    var O = D.off, z = zoneByName(qget("z")), zs = z ? [z] : O.zones;
    var all = []; zs.forEach(function (x) { x.bldgs.filter(isNA).forEach(function (b) { all.push({ z: x, b: b }); }); });
    var h = workHead("regna", [["범위", z ? esc(z.name) : "판정을 마친 정비구역 " + fmt(O.zones.length) + "곳"], ["대장 미결합", "지도 건물이 있는 필지에 건축물대장 표제부가 없음 (REG_NA)"], ["표시", "<b>무허가 여부는 판정하지 않음, 확인 대상 후보</b>"]],
      '<button class="btn" type="button" id="btn-csv">CSV 내려받기</button>',
      [["대장 미결합", fmt(all.length) + "<i>동</i>", "확인 대상 후보"], ["구역 건물", fmt(zs.reduce(function (s, x) { return s + x.bldgs.length; }, 0)) + "<i>동</i>", "지도 건물"],
        ["철거·멸실 이력", fmt(all.filter(function (r) { return r.b.demol; }).length) + "<i>동</i>", "미결합 중 같은 필지 기록"], ["대상 필지 위", fmt(all.filter(function (r) { return r.b.judge === "대상"; }).length) + "<i>동</i>", "두 기준 모두 해당"],
        ["구역", fmt(zs.length) + "<i>곳</i>", z ? "고른 구역" : "전체"]]);
    h += '<div class="g-body"><div id="tab-panel"><div class="callout"><b>무허가 여부는 판정하지 않음, 확인 대상 후보</b><p>대장이 결합되지 않은 까닭은 공사 중, 철거 후 지도 미갱신, 지번 불일치, 대장 미등재 등 여러 가지입니다. 이 목록은 현장·대장 확인 순서를 정하는 데만 씁니다.</p></div>' +
      '<form class="toolbar" id="rn-form"><label>구역 <select id="rn-zone"><option value="">전체</option>' + O.zones.map(function (x) {
        return '<option value="' + esc(x.name) + '"' + (x === z ? " selected" : "") + ">" + esc(x.name) + " (" + fmt(x.bldgs.filter(isNA).length) + "동)</option>";
      }).join("") + "</select></label></form>" +
      '<div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th class="num">번호</th><th>구역</th><th>주소</th><th>철거·멸실 대장</th><th>판정</th><th>표시</th></tr></thead><tbody>' +
      all.map(function (r, i) {
        return '<tr><td class="num">' + (i + 1) + "</td><td>" + esc(r.z.name) + "</td><td>" + esc(r.b.addr) + "</td><td>" + (r.b.demol ? '<span class="small">' + esc(demolText(r.z, r.b)) + "</span>" : "") + "</td><td>" + esc(r.b.judge) +
          '</td><td><span class="tg">확인 대상 후보</span></td></tr>';
      }).join("") + "</tbody></table></div></div>" +
      asideRef([["REG_NA", "건축물대장 없음 (collect/merge_register_namgu.py)"], ["판정", "무허가 여부 판정 안 함"]]) + "</div>";
    return h;
  }
  function bindRegna() {
    document.getElementById("rn-zone").addEventListener("change", function () { history.replaceState(null, "", "?work=regna" + (this.value ? "&z=" + encodeURIComponent(this.value) : "")); render(); });
    document.getElementById("btn-csv").onclick = function () {
      var z = zoneByName(qget("z")), zs = z ? [z] : D.off.zones, rows = [];
      zs.forEach(function (x) { x.bldgs.filter(isNA).forEach(function (b) { rows.push([rows.length + 1, x.name, b.addr, b.dong, b.jibun, demolText(x, b), b.judge, "무허가 여부는 판정하지 않음, 확인 대상 후보"]); }); });
      csvDownload("구역내_대장미결합_건물_" + rows.length + "동.csv", ["번호", "구역", "주소", "법정동", "지번", "철거·멸실 대장", "판정", "표시"], rows);
    };
  }

  // 5. 공개 인허가 자료 점검 (건축HUB 건축인허가 기본개요, 최근 2년)
  function permitsHtml() {
    var O = D.off, pm = O.sources.permits;
    if (!pm || !pm.available) {
      return workHead("permits", [["상태", "자료 없음: " + esc((pm && pm.reason) || "")]]) + '<div class="g-body"><div id="tab-panel"><p class="note">API 키가 없거나 막혀 부르지 않았습니다.</p></div></div>';
    }
    var tot = sumZ(function (z) { return (O.permits[z.name] || {}).count || 0; }), aft = sumZ(function (z) { return (O.permits[z.name] || {}).after || 0; });
    var per = function (s) { return s.slice(0, 4) + "." + s.slice(4, 6) + "." + s.slice(6); };
    var h = workHead("permits", [["자료", "건축HUB 건축인허가 기본개요 (" + esc(pm.service) + ", " + esc(pm.fetched) + " 받음)"], ["기간", "허가일 " + per(pm.start) + " ~ " + per(pm.end)],
      ["남구 전체", fmt(pm.recent) + "건 (받은 " + fmt(pm.received) + "건 중 허가일이 기간 안)"], ["표시", "<b>확인 대상</b> (위반 여부를 판정하지 않음)"]], "",
      [["구역 안 인허가", fmt(tot) + "<i>건</i>", "판정한 5개 구역 필지"], ["지정일 이후", fmt(aft) + "<i>건</i>", "구역 지정 고시일 이후"], ["남구 전체", fmt(pm.recent) + "<i>건</i>", "최근 2년 허가일"],
        ["구역", fmt(O.zones.length) + "<i>곳</i>", "판정 마침"], ["API 호출", fmt(pm.calls) + "<i>회</i>", "빠짐없음 " + (pm.complete ? "예" : "아니오")]]);
    h += '<div class="g-body"><div id="tab-panel"><div class="callout"><b>확인 대상</b><p>구역 지정 이후의 허가·신고라도 행위허가를 받았거나 정비사업 자체의 인허가일 수 있습니다. 이 목록은 확인 순서를 정하는 참고 자료입니다.</p></div>' +
      '<table class="grid-tbl"><thead><tr><th>구역</th><th>지정일 (원문)</th><th class="num">구역 안 인허가</th><th class="num">지정일 이후</th></tr></thead><tbody>' +
      O.zones.map(function (z) { var p = O.permits[z.name] || { count: 0, after: 0 }; return '<tr><td class="k">' + esc(z.name) + "</td><td>" + esc(z.designated ? dt(z.designated) : "원문에 없음") + '</td><td class="num">' + fmt(p.count) + '</td><td class="num"><b>' + fmt(p.after) + "</b></td></tr>"; }).join("") +
      "</tbody></table>";
    O.zones.forEach(function (z) {
      var p = O.permits[z.name] || { items: [] };
      h += '<h3 class="sec-h">' + esc(z.name) + " · " + fmt(p.items.length) + "건</h3>" + (!p.items.length ? '<p class="note">0건.</p>' :
        '<div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th>허가일</th><th>대지위치</th><th>건축 구분</th><th>주용도</th><th class="num">연면적(㎡)</th><th>지정일 이후</th><th>표시</th></tr></thead><tbody>' +
        p.items.map(function (x) {
          return "<tr><td>" + esc(per(x.day)) + "</td><td>" + esc(x.addr) + "</td><td>" + esc(x.gb) + "</td><td>" + esc(x.use || "-") + '</td><td class="num">' + (x.area ? fmt(Math.round(Number(x.area) * 100) / 100) : "-") + "</td><td>" + (x.after ? "예" : "아니오") + '</td><td><span class="tg">확인 대상</span></td></tr>';
        }).join("") + "</tbody></table></div>");
    });
    h += '<p class="note">' + esc(pm.note) + ". 건축주 등 개인정보는 받지도 싣지도 않았습니다.</p></div>" + asideRef([["자료", "건축HUB 건축인허가"], ["표시", "확인 대상"]]) + "</div>";
    return h;
  }

  function renderWork(w) {
    var V = { zones: zonesHtml, lookup: lookupHtml, history: historyHtml, mismatch: mismatchHtml, notice: noticeHtml, safety: safetyHtml, regna: regnaHtml, permits: permitsHtml };
    var B = { lookup: bindLookup, mismatch: bindMismatch, notice: bindNotice, safety: bindSafety, regna: bindRegna };
    $view.innerHTML = '<div class="gosi-grid"><aside class="gosi-side" aria-label="고시 목록">' + listHtml(null) + '</aside><section class="gosi-detail">' + V[w]() + "</section></div>";
    if (B[w]) B[w]();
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
