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
  // 2. 자체 고시 분류기 (collect/train_gosi_cls.py → data/namgu/gosi_cls.json). 기존 변경 종류를 덮어쓰지 않고 옆에 보인다
  function clsOf(g) { return D.cls && D.cls.pred ? D.cls.pred[g.id] : null; }
  function clsRow(g) {
    var c = clsOf(g);
    if (!c) return "";
    var diff = c !== (g.change || "");
    return '<span class="r2"><span>변경 종류 ' + esc(g.change || "-") + "</span><span>자체 모델 판독 " + esc(c) + "</span>" + (diff ? '<span class="tg tg-warn">다름</span>' : "") + "</span>";
  }
  function item(g, sel) {
    var on = sel && g.id === sel.id;
    return '<li><a href="' + href(g) + '"' + (on ? ' aria-current="true"' : "") + '>' +
      '<span class="r1"><span class="t">' + esc(g.zone || g.title) + "</span>" +
      (g.status === "판정" ? '<span class="n">' + fmt(g.counts.대상) + "<i>동</i></span>" : '<span class="n none">-</span>') + "</span>" +
      '<span class="r2"><span>' + esc(short(g)) + "</span><span>" + esc(dt(g.date)) + "</span>" +
      (g.role === "대표" ? '<span class="tg tg-ink">대표</span>' : "") + (g.pending ? '<span class="tg tg-warn">반영 대기</span>' : "") +
      (g.status !== "판정" && g.ledger ? '<span class="tg tg-line">구역 식별 ' + esc(g.ledger.no) + "</span>" : "") + "</span>" + clsRow(g) + "</a></li>";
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
      "</dd></div><div><dt>구분</dt><dd>" + esc(g.kind) + " · " + esc(g.change) + "</dd></div>" + (clsOf(g) ? "<div><dt>자체 모델 판독</dt><dd>" + esc(clsOf(g)) + (clsOf(g) !== (g.change || "") ? ' <span class="tg tg-warn">기존 값과 다름</span>' : "") + ' <span class="sm">' + esc(D.cls.model) + ", 남구 39건 정확도 " + Math.round(D.cls.accuracy_39 * 1000) / 10 + "%, 참고용</span></dd></div>" : "") + "<div><dt>구역 도형 기준일</dt><dd>" + (g.zone_gosi_date ? esc(dt(g.zone_gosi_date)) : "-") + "</dd></div>" +
      (g.ledger ? "<div><dt>구역번호(남구 대장)</dt><dd>" + esc(g.ledger.no) + " · " + esc(g.ledger.kind) + "</dd></div><div><dt>추진 단계(국토부)</dt><dd>" + esc(g.ledger.stage || "-") + "</dd></div><div><dt>계획 세대수</dt><dd>" + (g.ledger.households ? fmt(g.ledger.households) : "-") + "</dd></div>" : "") + "</dl>" +
      steps(g);
    if (done) {
      var o = g.old30 || {};
      h += '<div class="kpi" role="group" aria-label="판정 결과">' +
        '<div class="k1"><span class="k">대상 건물</span><span class="v">' + fmt(g.counts.대상) + '<i>동</i></span><span class="s">지도 기준 · 두 기준 모두 해당</span></div>' +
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
      h += '<h3 class="sec-h">판정 집계</h3><table class="grid-tbl"><thead><tr><th>구분</th><th class="num">지도 건물(동)</th><th class="num">필지</th><th>설명</th></tr></thead><tbody>' +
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

  // ------------------------------------------------------------ 팀별 보기 (?work=zones|lookup|history|mismatch|prescreen|safety|regna|permits, notice 는 safety 로)
  // 자료: data/namgu/officer.json (collect/build_officer.js), 필지 색인은 data/namgu/resident.json. 화면에서 지어낸 숫자는 없다.
  // 모든 결과에 「참고 자료, 확정은 담당자」와 판정 기준일을 보인다.
  var WORKS = [
    ["zones", "정비구역 전체 목록", "공통"],
    ["lookup", "정비구역 저촉 확인", "건축팀"],
    ["history", "구역별 고시 연혁", "주거정비팀"],
    ["mismatch", "고시·등재 불일치 점검표", "주거정비팀"],
    ["prescreen", "주거정비지수 사전 검증", "주거정비팀"],
    ["safety", "건축안전팀 구역별 현황", "건축안전팀"],
    ["regna", "구역 내 대장 미결합 건물", "건축행정팀"],
    ["candidates", "요건 충족 후보 묶음 (내부 검토용)", "주거정비팀"],
    ["permits", "공개 인허가 자료 점검", "공통"],
    ["guide", "질문 도우미 (에이전트)", "공통"],
  ];
  // 공개 배포에서 빼는 내부 화면. 배포 빌드(server/scripts/vercel-build.js)가 아래 줄의 false 를 true 로 바꾸고 자료 파일도 지운다
  var PUBLIC_BUILD = false;
  var INTERNAL = { candidates: 1 };
  if (PUBLIC_BUILD) WORKS = WORKS.filter(function (w) { return !INTERNAL[w[0]]; });
  var LAW = {
    mismatch: "토지이용규제 기본법 제8조 제9항",
    history: "토지이용규제 기본법 제8조 제9항",
    lookup: "도시 및 주거환경정비법 제19조",
    prescreen: "대구광역시 도시 및 주거환경정비 조례(제6552호, 2026.10.30) 제3조 제2항",
  };
  var REF = "참고 자료, 확정은 담당자";
  var ART19 = "정비구역에서 건축물의 건축, 공작물의 설치, 토지의 형질변경, 토석의 채취, 토지분할, 물건을 쌓아 놓는 행위 등을 하려면 시장·군수등의 허가를 받아야 하며, 허가받은 사항을 변경할 때도 같습니다(도시 및 주거환경정비법 제19조 제1항). 허가가 필요한 행위의 세부와 예외는 같은 법 시행령과 원문으로 확인해 주세요.";
  // 사업 단계: 고시 원문 → 국토부 통합 데이터 → 확인 필요 중 하나 (collect/build_officer.js stageFinal)
  function stageOf(z) { return (z.stage_final && z.stage_final.value) || z.stage || "확인 필요"; }
  function stageSrc(z) { var f = z.stage_final; return f ? f.source + (f.evidence ? " 「" + f.evidence + "」" : "") + (f.ledger && f.ledger !== f.value ? " · 국토부 자료는 " + f.ledger : "") + (f.partial ? " · " + f.partial.no + " 「" + f.partial.evidence + "」" : "") : ""; }
  function currentWork() {
    var m = location.search.match(/[?&]work=(zones|lookup|history|mismatch|prescreen|notice|safety|regna|candidates|permits|guide)/);
    if (m && PUBLIC_BUILD && INTERNAL[m[1]]) return "";
    return m ? (m[1] === "notice" ? "safety" : m[1]) : "";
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
      mismatch: fmt(sumZ(function (z) { return checkList(z).length; })) + "필지",
      prescreen: "구역·지번 입력",
      candidates: "내부 검토용",
      guide: "질문",
      safety: fmt(O.zones.length) + "구역",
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
  // 필지 넷 (collect/apply_cnflc.py): 일치 / 포함·도형 밖 / 접함·도형 안 / 이웃 필지(구역 필지에서 뺌). 점검표에는 둘째·셋째(와 도형만)만
  var KIND_A = "포함·저촉 등록인데 도형 밖", KIND_S = "등록은 접함, 도형은 구역 안", KIND_N = "구역에 접한 이웃 필지";
  var JIMOK = { 대: "대지", 도: "도로", 구: "구거", 천: "하천", 공: "공원", 차: "주차장", 학: "학교용지" };
  function jimokName(j) { return j ? (JIMOK[j] || j) : "-"; }
  function kindOf(p) { return p.group === "도형만" ? "도형 안인데 정비구역 등록 없음" : p.group === "접함·도형 안" ? KIND_S : KIND_A; }
  function otherInText(p) { return p.other_in && p.other_in.length ? "다른 정비구역(관리번호 " + p.other_in.join(", ") + ")에 포함" : ""; }
  // 확인 필요 = 포함·저촉인데 도형 밖(구역 필지) + 등록은 접함, 도형은 구역 안(구역 필지에서 뺌) + 도형만(구역 필지)
  function checkList(z) { return z.attr_only.concat(z.shape_only, z.touch_in || []); }
  function threeLines() {
    var O = D.off, t = O.totals;
    return "일치 " + fmt(sumZ(function (z) { return z.both; })) + " / 확인 필요 " + fmt(sumZ(function (z) { return checkList(z).length; })) + " / 구역에 접한 이웃 " + fmt(t.neighbors);
  }
  function mismatchRows() {
    var out = [];
    D.off.zones.forEach(function (z) {
      checkList(z).forEach(function (p) { out.push({ z: z, kind: kindOf(p), p: p }); });
    });
    return out;
  }
  function parcelTable(list, withKind) {
    return '<div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th>지번</th>' + (withKind ? "<th>구분</th>" : "") + '<th>지목</th><th class="num">도형 겹침</th><th class="num">건물</th><th>토지이용계획</th><th>등록일</th><th>다른 정비구역</th></tr></thead><tbody>' +
      list.map(function (p) {
        return '<tr><td class="k">' + esc(p.dong + " " + p.jibun) + "</td>" + (withKind ? "<td>" + esc(kindOf(p)) + "</td>" : "") + "<td>" + esc(jimokName(p.jimok)) + '</td><td class="num">' + pct(p.overlap) + '</td><td class="num">' + fmt(p.bldg) +
          "</td><td>" + esc(p.cnflc || "-") + "</td><td>" + esc(p.regist_dt ? dt(p.regist_dt) : "-") + "</td><td>" + esc(otherInText(p) || "-") + "</td></tr>";
      }).join("") + "</tbody></table></div>";
  }
  function mismatchHtml() {
    var O = D.off, t = O.totals;
    var nA = sumZ(function (z) { return z.attr_only.length; }), nS = sumZ(function (z) { return z.shape_only.length + (z.touch_in || []).length; });
    var h = workHead("mismatch", [["점검 범위", "판정을 마친 정비구역 " + fmt(t.zones) + "곳 · 구역 필지 " + fmt(t.parcels) + "곳"], ["필지 구분", esc(threeLines())],
      ["기준 1", "토지이용계획 정비구역 「포함·저촉」 등록 (구역 대표 관리번호)"],
      ["기준 2", "브이월드 구역 도형 (고시 지형도면), 필지 면적의 " + Math.round(O.min_overlap * 100) + "% 이상 겹치면 도형 안"], ["근거", esc(LAW.mismatch)]],
      '<button class="btn" type="button" id="btn-csv">CSV 내려받기</button><button class="btn ghost" type="button" id="btn-hwpx-w">한글(HWPX) 내려받기</button>',
      [["일치", fmt(sumZ(function (z) { return z.both; })) + "<i>필지</i>", "등록 포함·저촉, 도형 안 · 구역 필지"], ["확인 필요", fmt(nA + nS) + "<i>필지</i>", KIND_A + " " + fmt(nA) + " · " + KIND_S + " " + fmt(nS)],
        [KIND_N, fmt(t.neighbors) + "<i>필지</i>", "등록 접함, 도형 밖 · 점검표에서 뺌"], ["구역 필지", fmt(t.parcels) + "<i>필지</i>", "확인 필요·이웃 필지는 세지 않음"]]);
    h += '<div class="g-body"><div id="tab-panel">';
    h += '<h3 class="sec-h">구역별 건수</h3><div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th>구역</th><th>구역번호</th><th>도형 기준일</th><th class="num">구역 필지</th><th class="num">일치</th><th class="num">확인 필요: ' + KIND_A + '</th><th class="num">확인 필요: ' + KIND_S + '</th><th class="num">' + KIND_N + "</th></tr></thead><tbody>" +
      O.zones.map(function (z) {
        return '<tr><td class="k">' + esc(z.name) + "</td><td>" + esc(z.no) + "</td><td>" + esc(dt(z.shape_date)) + '</td><td class="num">' + fmt(z.parcels) + '</td><td class="num">' + fmt(z.both) +
          '</td><td class="num"><b>' + fmt(z.attr_only.length) + '</b></td><td class="num"><b>' + fmt(z.shape_only.length + (z.touch_in || []).length) + '</b></td><td class="num">' + fmt(z.neighbors.length) + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    O.zones.forEach(function (z) {
      var L = checkList(z);
      h += '<h3 class="sec-h">' + esc(z.name) + " · 확인 필요 " + fmt(L.length) + "필지</h3>";
      h += L.length ? parcelTable(L, true) : '<p class="note">해당 필지 없음.</p>';
    });
    h += '<h3 class="sec-h">' + KIND_N + " " + fmt(t.neighbors) + "필지 (구역 필지 수에서 뺌)</h3>" +
      '<p class="note">토지이용계획에 이 구역 관리번호로 「접함」만 등록되고 구역 도형 밖인 필지입니다. 구역 안이 아니라 경계에 닿은 필지로 보고 점검표와 구역 필지 수에서 뺐습니다. ' +
      fmt(t.neighbor_other_in) + "필지는 다른 정비구역 관리번호로 「포함」 등록돼 있어 「다른 정비구역」 칸에 적었습니다(그 구역은 판정 전).</p>";
    O.zones.forEach(function (z) {
      if (!z.neighbors.length) return;
      h += '<h3 class="sec-h">' + esc(z.name) + " · " + KIND_N + " " + fmt(z.neighbors.length) + "필지</h3>" + parcelTable(z.neighbors, false);
    });
    h += '<p class="note">「토지이용계획」「등록일」은 브이월드 토지이용계획을 판정 필지 전체에 다시 조회한 값(구역 대표 필지와 같은 관리번호 줄)입니다. 불일치 여부의 확정은 담당자가 지형도면 원본으로 합니다.</p>';
    return h + "</div>" + '<aside class="g-aside"><div class="box"><h4>점검 기준</h4><table class="mini"><tbody><tr><th>불일치 1</th><td>' + esc(KIND_A) + "</td></tr><tr><th>불일치 2</th><td>" + esc(KIND_S) +
      "</td></tr><tr><th>뺀 필지</th><td>" + esc(KIND_N) + "</td></tr><tr><th>근거</th><td>" + esc(LAW.mismatch) + '</td></tr></tbody></table><p class="sm">' + esc(refLine()) + '</p></div></aside></div>';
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
    D.off.zones.forEach(function (z) { z.neighbors.forEach(function (p) { rows.push({ z: z, kind: KIND_N, p: p }); }); });
    document.getElementById("btn-csv").onclick = function () {
      csvDownload("고시등재_불일치_점검표.csv", ["구역", "구역번호", "구분", "법정동", "지번", "PNU", "지목", "도형 겹침 비율", "건물 동수", "토지이용계획", "등록일", "다른 정비구역", "근거"],
        rows.map(function (r) {
          return [r.z.name, r.z.no, r.kind, r.p.dong, r.p.jibun, r.p.pnu, jimokName(r.p.jimok), r.p.overlap == null ? "" : r.p.overlap, r.p.bldg, r.p.cnflc || "", r.p.regist_dt || "", otherInText(r.p), LAW.mismatch];
        }));
    };
    document.getElementById("btn-hwpx-w").onclick = function () {
      var O = D.off, t = O.totals;
      var paras = [{ text: "고시·등재 불일치 점검표", style: "title" },
        { text: "근거: " + LAW.mismatch + " · 판정을 마친 정비구역 " + t.zones + "곳, 구역 필지 " + fmt(t.parcels) + "곳 · " + refLine(), style: "small" },
        { text: threeLines() + " (필지). 구역 필지는 일치 필지만 셉니다." }];
      O.zones.forEach(function (z) {
        var L = checkList(z);
        paras.push({ text: z.name + " (" + z.no + ", 도형 기준일 " + dt(z.shape_date) + ") 확인 필요 " + fmt(L.length) + "필지", style: "head" });
        L.forEach(function (p, i) {
          paras.push({ text: (i + 1) + ". " + p.dong + " " + p.jibun + " · " + kindOf(p) + " · 도형 겹침 " + pct(p.overlap) + " · 건물 " + p.bldg + "동 · 토지이용계획 " + (p.cnflc || "-") + (otherInText(p) ? " · " + otherInText(p) : ""), style: "small" });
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
  // 주거환경개선지구(UDS100) 필지: 5개 구역 판정에는 넣지 않고 따로 알린다 (resident.json uds, collect/namgu_uds.py)
  function udsText(dong, j) {
    var U = D.res.uds, ix = U && (U.parcels[dong] || {})[j];
    if (!ix) return "";
    var L = [];
    ix.forEach(function (i) { if (L.indexOf(U.labels[i]) < 0) L.push(U.labels[i]); });
    return fmt(D.off.zones.length) + "곳에는 없음. " + L.join(" · ");
  }
  function lookupResult(dong, raw) {
    var j = normJibun(raw);
    if (!raw) return "";
    if (!j) return '<div class="callout"><b>입력 확인</b><p>지번은 숫자로 적어 주세요. 예: 2301-2</p></div>';
    var hits = (D.res.parcels[dong] || {})[j], nb = neighborsOf(dong, j);
    var ti = touchInOf(dong, j);
    if (!hits && ti.length) {
      return ti.map(function (x) {
        return '<div class="callout"><b>확인 필요 · ' + esc(KIND_S) + "</b><p>" + esc(dong + " " + j) + "번지는 " + esc(x.z.name) + " 관리번호로 토지이용계획에 「접함」만 등록돼 있지만 구역 도형과 " + esc(pct(x.p.overlap)) +
          " 겹칩니다. 구역 필지 수에는 넣지 않았습니다. 지형도면 원본으로 구역 포함 여부를 확인해 주세요." + (otherInText(x.p) ? " 이 필지는 " + esc(otherInText(x.p)) + "으로도 등록돼 있습니다." : "") + "</p></div>";
      }).join("");
    }
    if (!hits && nb.length) {
      return nb.map(function (x) {
        return '<div class="callout"><b>' + esc(KIND_N) + "</b><p>" + esc(dong + " " + j) + "번지는 " + esc(x.z.name) + " 관리번호로 토지이용계획에 「접함」만 등록되고 구역 도형 밖이라 구역 필지로 보지 않습니다. 경계 부근이므로 지형도면 원본으로 확인해 주세요." +
          (otherInText(x.p) ? " 이 필지는 " + esc(otherInText(x.p)) + "으로 등록돼 있습니다. 그 구역은 판정 전이라 토지이음(eum.go.kr)에서 확인해 주세요." : "") + "</p></div>";
      }).join("");
    }
    var ut = !hits && udsText(dong, j);
    if (ut) {
      return '<div class="callout"><b>' + esc(ut) + "</b><p>" + esc(dong + " " + j) + "번지는 판정을 마친 정비구역 " + fmt(D.off.zones.length) +
        "곳에 없습니다. 토지이용계획에는 주거환경개선지구(도시저소득주민의 주거환경개선을 위한 임시조치법)로 등록돼 있습니다. 정비구역 판정과는 다른 지구라 행위제한 안내는 하지 않습니다. 건축후퇴선 등은 토지이음(eum.go.kr)과 남구청 건축과에서 확인해 주세요.</p></div>";
    }
    if (!hits) {
      return '<div class="callout"><b>판정 범위 밖, 토지이음 확인</b><p>' + esc(dong + " " + j) + "번지는 판정을 마친 정비구역 " + fmt(D.off.zones.length) + "곳에 없습니다. 남구 정비구역 " + fmt(D.off.ledger_total) +
        "곳 가운데 나머지 구역은 판정 전이라 해당 여부를 추정하지 않습니다. 토지이음(eum.go.kr) 토지이용계획에서 확인해 주세요.</p></div>";
    }
    return hits.map(function (hh) {
      var z = zoneByName(D.res.zones[hh[0]].name), g = z.gosi[0], ok = hh[1] === 1;
      var ao = checkList(z).filter(function (p) { return p.dong === dong && p.jibun === j; })[0];
      return '<h3 class="sec-h">' + esc(dong + " " + j) + "번지 · " + esc(z.name) + "</h3>" +
        '<table class="grid-tbl"><tbody>' +
        '<tr><td class="k">정비구역 여부</td><td><b>' + (ok ? "정비구역 안" : "확인 필요") + "</b> " + (ok ? '<span class="tg tg-line">두 기준 모두 해당</span>' : '<span class="tg tg-warn">' + (ao ? kindOf(ao) : "한쪽 기준만 해당") + "</span>") + "</td></tr>" +
        '<tr><td class="k">구역명</td><td>' + esc(z.name) + " (" + esc(z.no) + " · " + esc(z.ledger_name) + ")</td></tr>" +
        '<tr><td class="k">최근 고시</td><td>' + esc(g.no) + " (" + esc(dt(g.date)) + ")" + (g.status === "판정" ? ' · <a href="?gosi=' + esc(g.id) + '">고시 보기</a>' : "") + "</td></tr>" +
        '<tr><td class="k">변경 종류</td><td>' + esc(g.change || "-") + "</td></tr>" +
        '<tr><td class="k">사업 단계</td><td><b>' + esc(stageOf(z)) + '</b> <span class="sm">' + esc(stageSrc(z)) + "</span></td></tr>" +
        '<tr><td class="k">이 필지 건물</td><td>' + (hh[2] ? fmt(hh[2]) + "동" : "건축물 자료 없음") + "</td></tr>" +
        '<tr><td class="k">구역 도형 기준일</td><td>' + esc(dt(z.shape_date)) + "</td></tr></tbody></table>" +
        '<div class="callout" style="margin-top:12px"><b>행위제한 안내 (' + esc(LAW.lookup) + ")</b><p>" + esc(ART19) +
        (ok ? "" : " 이 필지는 두 기준 중 한쪽만 해당하므로 지형도면 원본으로 구역 포함 여부를 먼저 확인해 주세요." + (ao && otherInText(ao) ? " 이 필지는 " + otherInText(ao) + "으로도 등록돼 있고, 그 구역은 판정 전입니다." : "")) + "</p></div>";
    }).join("");
  }
  function lookupHtml() {
    var dong = qget("d") || "대명동", jb = qget("j");
    var h = workHead("lookup", [["판정 범위", "판정을 마친 정비구역 " + fmt(D.off.zones.length) + "곳 (남구 정비구역 " + fmt(D.off.ledger_total) + "곳 중)"], ["판정 필지", fmt(D.res.total) + "곳"],
      ["범위 밖", "추정하지 않고 「판정 범위 밖, 토지이음 확인」으로 표시"], ["주거환경개선지구", "「" + fmt(D.off.zones.length) + "곳에는 없음. 주거환경개선지구 해당」으로 따로 표시"], ["근거", esc(LAW.lookup)]]);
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
        last.map(function (r) { return r.concat([r[3] === "판정 범위 밖, 토지이음 확인" || r[3] === "입력 확인" ? "" : r[3].indexOf("주거환경개선지구 해당") >= 0 ? "토지이음(eum.go.kr) 토지이용계획 확인" : LAW.lookup + " 행위제한 확인"]); }));
    };
  }
  // 여러 줄 → [입력, 법정동, 지번, 결과, 구역명, 구역번호, 최근 고시, 고시일, 변경 종류, 사업 단계, 건물 동수]
  var DONG_RE = /^(대명|봉덕|이천)\d*동\s*/;
  function touchInOf(dong, j) {
    var out = [];
    D.off.zones.forEach(function (z) { (z.touch_in || []).forEach(function (p) { if (p.dong === dong && p.jibun === j) out.push({ z: z, p: p }); }); });
    return out;
  }
  function neighborsOf(dong, j) {
    var out = [];
    D.off.zones.forEach(function (z) { z.neighbors.forEach(function (p) { if (p.dong === dong && p.jibun === j) out.push({ z: z, p: p }); }); });
    return out;
  }
  function batchLookup(text, defDong) {
    var out = [];
    String(text || "").split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean).slice(0, 2000).forEach(function (line) {
      var m = line.replace(/^대구(광역시)?\s*/, "").replace(/^남구\s*/, "").match(DONG_RE);
      var dong = m ? m[1] + "동" : defDong, rest = m ? line.replace(/^.*?(대명|봉덕|이천)\d*동\s*/, "") : line;
      var j = normJibun(rest);
      if (!j) { out.push([line, dong, rest, "입력 확인", "", "", "", "", "", "", ""]); return; }
      var hits = (D.res.parcels[dong] || {})[j], nb = neighborsOf(dong, j);
      var ti = touchInOf(dong, j);
      if (!hits && ti.length) {
        ti.forEach(function (x) { var g = x.z.gosi[0]; out.push([line, dong, j, "확인 필요 (" + KIND_S + ")", x.z.name, x.z.no, g.no, g.date, g.change || "", stageOf(x.z), x.p.bldg]); });
        return;
      }
      if (!hits && nb.length) {
        nb.forEach(function (x) { var g = x.z.gosi[0]; out.push([line, dong, j, KIND_N + (otherInText(x.p) ? " · " + otherInText(x.p) : ""), x.z.name, x.z.no, g.no, g.date, g.change || "", stageOf(x.z), x.p.bldg]); });
        return;
      }
      var ut = !hits && udsText(dong, j);
      if (ut) { out.push([line, dong, j, ut, "", "", "", "", "", "", ""]); return; }
      if (!hits) { out.push([line, dong, j, "판정 범위 밖, 토지이음 확인", "", "", "", "", "", "", ""]); return; }
      hits.forEach(function (hh) {
        var z = zoneByName(D.res.zones[hh[0]].name), g = z.gosi[0];
        out.push([line, dong, j, hh[1] === 1 ? "정비구역 안" : "확인 필요", z.name, z.no, g.no, g.date, g.change || "", stageOf(z), hh[2] || 0]);
      });
    });
    return out;
  }

  // 오른쪽 자료 기준 상자
  function asideRef(rows) {
    return '<aside class="g-aside"><div class="box"><h4>자료 기준</h4><table class="mini"><tbody>' + rows.map(function (r) { return "<tr><th>" + esc(r[0]) + "</th><td>" + esc(r[1]) + "</td></tr>"; }).join("") +
      '</tbody></table><p class="sm">' + esc(refLine()) + "</p></div></aside>";
  }
  // demo: 시연용 가상 구역 (collect/build_candidates.py → data/namgu/demo_zone.json). 맨 앞에 두고 z 가 없으면 고른다
  function zoneSelect(id, z, label, demo) {
    return '<label>' + (label || "구역") + ' <select id="' + id + '">' + (demo ? '<option value="' + esc(demo.name) + '"' + (!z ? " selected" : "") + ">[가상] " + esc(demo.name) + "</option>" : "") + D.off.zones.map(function (x) {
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
        '<table class="grid-tbl" style="margin-top:8px"><tbody><tr><td class="k">필지 구분</td><td>일치 <b>' + fmt(z.both) + "</b> · 확인 필요 <b>" + fmt(checkList(z).length) + "</b> · 구역에 접한 이웃 <b>" + fmt(z.neighbors.length) + '</b> · <a href="?work=mismatch">점검표 보기</a></td></tr></tbody></table>';
    });
    h += '<p class="note">종류는 인용 구절의 낱말(지정·변경·정정·해제)로 정했습니다. 「제A호(날짜), 제B호(날짜)로 변경지정」처럼 묶인 인용은 뒤의 종류를 따릅니다.</p></div>' +
      asideRef([["순서", "고시일 순 (지정 → 변경 → 정정)"], ["근거", LAW.history]]) + "</div>";
    return h;
  }

  // 3. 건축안전팀: 구역별 현황표 (건축물대장 표제부, 주건축물). 자료: data/namgu/prescreen.json (collect/build_prescreen.js)
  function demolText(z, b) { return (z.demol[b.pnu] || []).map(function (d) { return d.gb + (d.day ? " " + dt(d.day.slice(0, 4) + "-" + d.day.slice(4, 6) + "-" + d.day.slice(6)) : "") + (d.use ? " " + d.use : ""); }).join(", "); }
  var SMALL_OLD = "3층 이하 · 연면적 1천㎡ 이하 · 사용승인 30년 이상";
  function safetyRows() {
    var S = Prescreen, P = D.pre;
    var head = ["구역", "주건축물"].concat(S.STRUCT_GROUPS.map(function (k) { return "구조: " + k; }), S.AGE_BANDS.map(function (k) { return "연식: " + k; }), ["세대수", SMALL_OLD]);
    var rows = P.zones.map(function (z) {
      var s = z.status;
      return [z.name, s.main].concat(S.STRUCT_GROUPS.map(function (k) { return s.struct[k]; }), S.AGE_BANDS.map(function (k) { return s.age[k]; }), [s.hhld, s.small_old]);
    });
    var tot = rows.reduce(function (a, r) { return a.map(function (v, i) { return i === 0 ? "합계" : v + r[i]; }); }, head.map(function (h, i) { return i === 0 ? "합계" : 0; }));
    return { head: head, rows: rows, tot: tot };
  }
  function safetyHtml() {
    var S = Prescreen, P = D.pre, t = safetyRows(), nS = S.STRUCT_GROUPS.length, nA = S.AGE_BANDS.length;
    var cell = function (v, i) { return '<td class="num">' + (i === t.head.length - 1 ? "<b>" + fmt(v) + "</b>" : fmt(v)) + "</td>"; };
    var h = workHead("safety", [["기준일", esc(dt(P.base_date)) + " (연식은 이 날 기준 만 나이)"], ["자료", esc(P.sources.title)], ["범위", "판정을 마친 5개 구역의 일치 필지, 주건축물만 (부속건축물·대장 없는 건물 제외)"]],
      '<button class="btn" type="button" id="btn-csv">CSV 내려받기</button><button class="btn ghost" type="button" id="btn-hwpx-w">한글(HWPX) 내려받기</button>',
      [["주건축물", fmt(t.tot[1]) + "<i>동</i>", "5개 구역 합계"], ["세대수", fmt(t.tot[2 + nS + nA]) + "<i>세대</i>", "대장 세대수 합"], [SMALL_OLD, fmt(t.tot[3 + nS + nA]) + "<i>동</i>", "구역 합계"],
        ["구역", fmt(P.zones.length) + "<i>곳</i>", "판정 마침"]]);
    h += '<div class="g-body"><div id="tab-panel"><div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th rowspan="2">구역</th><th class="num" rowspan="2">주건축물 (건축물대장 기준)</th><th colspan="' + nS + '">구조별 동수</th><th colspan="' + nA + '">연식별 동수 (사용승인 후)</th><th class="num" rowspan="2">세대수</th><th class="num" rowspan="2">' + esc(SMALL_OLD) + "</th></tr><tr>" +
      S.STRUCT_GROUPS.concat(S.AGE_BANDS).map(function (k) { return '<th class="num">' + esc(k) + "</th>"; }).join("") + "</tr></thead><tbody>" +
      t.rows.concat([t.tot]).map(function (r, ri) { return "<tr" + (ri === t.rows.length ? ' style="font-weight:600"' : "") + '><td class="k">' + esc(r[0]) + "</td>" + r.slice(1).map(function (v, i) { return cell(v, i + 1); }).join("") + "</tr>"; }).join("") +
      "</tbody></table></div>" +
      '<p class="note">구조 묶음은 서식 「노후·불량건축물 등의 현황」 구조별 칸을 따릅니다: 철근콘크리트·철골콘크리트·철골철근콘크리트·강구조 / 조적조(벽돌·블록 등) / 목조 / 기타 구조(프리캐스트콘크리트, 기타콘크리트, 조립식판넬 등). 세대수는 건축물대장 표제부의 세대수 합입니다. 사용승인일이나 구조가 없는 건물은 「미상」으로 셉니다.</p></div>' +
      asideRef([["자료", "건축물대장 표제부"], ["범위", "일치 필지 주건축물"], ["기준일", dt(P.base_date)]]) + "</div>";
    return h;
  }
  function bindSafety() {
    var t = safetyRows();
    document.getElementById("btn-csv").onclick = function () {
      csvDownload("건축안전팀_구역별_현황.csv", t.head, t.rows.concat([t.tot]).concat([["기준일 " + D.pre.base_date + " · " + D.pre.sources.title]]));
    };
    document.getElementById("btn-hwpx-w").onclick = function () {
      var paras = [{ text: "건축안전팀 구역별 현황", style: "title" }, { text: refLine() + " · 현황 기준일 " + dt(D.pre.base_date) + " · 건축물대장 표제부 주건축물", style: "small" }];
      t.rows.concat([t.tot]).forEach(function (r) {
        paras.push({ text: r[0], style: "head" });
        paras.push({ text: t.head.slice(1).map(function (k, i) { return k + " " + fmt(r[i + 1]); }).join(" · ") });
      });
      hwpxButton(this, paras, "건축안전팀 구역별 현황", "건축안전팀_구역별_현황.hwpx");
    };
  }

  // 3-1. 주거정비지수 사전 검증 (서식 체크리스트·배점표, 조례 제3조 제2항 연한). 합계 점수는 내지 않는다
  var PRE_REF = "사전 검토용 집계, 법정 판정 아님, 확정은 담당자";
  function preIndex() {
    var P = D.pre;
    if (P._idx) return P._idx;
    var area = {}, by = {}, key = {}, DN = { "2720010100": "이천동", "2720010200": "봉덕동", "2720010300": "대명동" };
    P.parcels.forEach(function (r) {
      area[r[0]] = r[1];
      var p = r[0], j = (p[10] === "2" ? "산" : "") + String(+p.slice(11, 15)) + (+p.slice(15) ? "-" + (+p.slice(15)) : "");
      key[DN[p.slice(0, 10)] + "|" + j] = p;
    });
    P.bldgs.forEach(function (b) { (by[b[0]] = by[b[0]] || []).push(b); });
    P._idx = { area: area, by: by, key: key };
    return P._idx;
  }
  // 입력 → { pnus, lines: [[입력, 법정동, 지번, 결과]] }
  function preParse(text, defDong) {
    var X = preIndex(), seen = {}, pnus = [], lines = [];
    String(text || "").split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean).slice(0, 3000).forEach(function (line) {
      var m = line.replace(/^대구(광역시)?\s*/, "").replace(/^남구\s*/, "").match(DONG_RE);
      var dong = m ? m[1] + "동" : defDong, rest = m ? line.replace(/^.*?(대명|봉덕|이천)\d*동\s*/, "") : line;
      var j = normJibun(rest);
      if (!j) { lines.push([line, dong, rest, "입력 확인"]); return; }
      var p = X.key[dong + "|" + j];
      if (!p) { lines.push([line, dong, j, "연속지적도에 없음"]); return; }
      if (seen[p]) { lines.push([line, dong, j, "중복"]); return; }
      seen[p] = 1; pnus.push(p);
      lines.push([line, dong, j, "찾음 · 건물 " + ((X.by[p] || []).length) + "동"]);
    });
    return { pnus: pnus, lines: lines };
  }
  // part: 가상 구역의 도로 필지처럼 일부만 넣는 필지 {pnu: 비율} (면적·도로 길이에 곱함)
  function preRun(pnus, label, part) {
    var X = preIndex(), bs = [], sum = 0, noArea = 0;
    pnus.forEach(function (p) { (X.by[p] || []).forEach(function (b) { bs.push(b); }); if (X.area[p] == null) noArea++; else sum += X.area[p] * (part && part[p] != null ? part[p] : 1); });
    var r = Prescreen.compute(bs, Math.round(sum * 10) / 10, D.pre.base_date, { parcels: pnus.length, noArea: noArea, road: D.road ? Prescreen.roadShare(pnus, D.road.road, part) : null, access: D.road ? D.road.access : null });
    if (part) r.part = part;
    r.label = label;
    r.pnus = pnus;
    return r;
  }
  function preVal(it) {
    if (it.pending) return "주민 제출값 확인 필요";
    if (it.value == null) return "산정 불가 (건물 없음)";
    return it.unit === "㎡" ? fmt(it.value) + "㎡" : (Math.round(it.value * 10) / 10) + it.unit;
  }
  function preScore(it) {
    if (it.pending) return "-";
    if (it.key === "road" && it.value != null && it.value < 10) return "-";
    if (it.key === "old_cnt" && it.value != null && it.value < 60) return "입안 불가 구간";
    return it.score == null ? "-" : (it.score > 0 && (it.key === "area" || it.key === "density") ? "+" : "") + it.score;
  }
  function preResultHtml(r) {
    var oc = r.items.filter(function (x) { return x.key === "old_cnt"; })[0];
    var rangeNote = oc.rangeScore[0] !== oc.rangeScore[1] && r.counts.unknown ? '<p class="note">미상 ' + fmt(r.counts.unknown) + "동을 모두 노후 아님으로 보면 " + pct(oc.range[0] / 100) + ", 모두 노후로 보면 " + pct(oc.range[1] / 100) + "로 노후도(동수) 점수가 달라집니다.</p>" : "";
    return (r.label.indexOf("[가상]") === 0 ? '<p class="tags" style="margin:0 0 8px"><span class="tg tg-warn">가상 · 시연용 가상 구역, 실제 신청 아님</span></p>' : "") + '<div class="callout"><b>' + esc(PRE_REF) + "</b><p>" + esc(r.label) + " · 기준일 " + esc(dt(r.base)) + " · 노후 연한 " + esc(Prescreen.ORD) + " · 산정식·배점 " + esc(Prescreen.FORM) + "</p></div>" +
      (r.blocked ? '<p class="tags" style="margin:10px 0"><span class="tg tg-warn">입안 불가 구간: 노후도(동수) 60% 미만</span></p>' : "") +
      '<div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th>구분</th><th>산정식 (서식)</th><th class="num">산정값</th><th class="num">배점</th><th>근거</th></tr></thead><tbody>' +
      r.items.map(function (it) {
        return '<tr><td class="k">' + esc(it.name) + "</td><td>" + esc(it.formula) + '</td><td class="num">' + (it.pending ? '<span class="tg tg-warn">' + (it.key === "road" || it.key === "access" ? "자료 대기" : "주민 제출값 확인 필요") + "</span>" : esc(preVal(it)) + (it.estimated ? '<br><span class="tg tg-warn">' + esc(Prescreen.GEO_NOTE) + "</span>" : "") + (it.road ? '<br><small class="muted">필지 단독 ' + (it.road.parcel.pct == null ? "-" : Math.round(it.road.parcel.pct * 10) / 10 + "%") + "</small>" : "")) + '</td><td class="num">' + esc(preScore(it)) + (it.road ? '<br><small class="muted">필지 단독 ' + (it.road.parcel.pct != null && it.road.parcel.pct < 10 ? "-" : esc(String(it.road.parcel.score == null ? "-" : it.road.parcel.score))) + "</small>" : "") + "</td><td>" + esc(it.detail || "") + "</td></tr>";
      }).join("") +
      '<tr style="font-weight:600"><td class="k">계산한 항목 소계</td><td colspan="2">노후도(동수)·노후도(연면적)·구역면적·호수밀도·신축건축물만. 주민동의·사업시급성은 빼고, 도로 두 줄(점유율·접도율, 택1)은 도형으로 추정한 값이라 넣지 않아 합계 점수는 내지 않음</td><td class="num">' + fmt(r.subtotal) + "</td><td></td></tr>" +
      "</tbody></table></div>" + rangeNote +
      '<p class="note">건축물은 건축물대장 표제부 주건축물만 셉니다 (부속건축물 ' + fmt(r.counts.atch) + "동 제외, 대장이 없는 건물은 셀 수 없음). 노후는 연수경과만 봤고 구조안전·설비불량은 보지 않았습니다. 구조나 사용승인일이 없는 건물은 노후에도 노후 아님에도 넣지 않고 「미상」 " + fmt(r.counts.unknown) + "동으로 따로 셉니다. 공동주택 호수는 대장에 기준층 세대수가 없어 세대수로 셌습니다 (확인 필요). 구역면적은 연속지적도 도형 면적 합으로 토지대장 면적과 다를 수 있습니다.</p>" +
      '<h3 class="sec-h">근거 건물 ' + fmt(r.rows.length) + "동</h3>" +
      '<div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th class="num">번호</th><th>주소</th><th>용도</th><th>구조</th><th>사용승인일</th><th class="num">연면적(㎡, 지하 제외)</th><th>노후 여부</th><th>적용 연한</th></tr></thead><tbody>' +
      r.rows.slice(0, 400).map(function (x, i) { var b = x.b; return '<tr><td class="num">' + (i + 1) + "</td><td>" + esc(b[1]) + "</td><td>" + esc(b[4] || "-") + "</td><td>" + esc(b[6] || "-") + "</td><td>" + esc(preDay(b[7])) + '</td><td class="num">' + (x.area.area == null ? "-" : fmt(Math.round(x.area.area * 100) / 100)) + "</td><td>" + (x.old.status === "미상" ? '<span class="tg tg-warn">미상</span> ' + esc(x.old.reason) : esc(x.old.status)) + "</td><td>" + esc(x.old.rule || "-") + "</td></tr>"; }).join("") +
      "</tbody></table></div>" + (r.rows.length > 400 ? '<p class="note">화면에는 400동까지 보입니다. 전체는 CSV로 내려받으세요.</p>' : "");
  }
  // B. 경계설정 적정성 점검 (web/boundary.js). 판정하지 않고 확인 대상 목록만
  function addrOf(pnu) {
    var DN = { "2720010100": "이천동", "2720010200": "봉덕동", "2720010300": "대명동" };
    return DN[pnu.slice(0, 10)] + " " + (pnu[10] === "2" ? "산" : "") + (+pnu.slice(11, 15)) + (+pnu.slice(15) ? "-" + (+pnu.slice(15)) : "");
  }
  function bndRows(c) {
    var R = [];
    c.adjOut.forEach(function (x) { R.push(["1. 구역에 접한 제외 필지", addrOf(x.pnu), x.jimok, "맞닿은 길이 " + x.shared + "m (둘레의 " + Math.round(x.ratio * 100) + "%)", x.bldgs.map(function (b) { return (b.day ? b.day.slice(0, 4) + "년" : "사용승인 연도 없음") + " " + (b.flr === "" ? "층수 없음" : b.flr + "층") + (b.isNew ? " 신축" : ""); }).join(", ") || "건물 없음", x.hasNew ? "신축" : ""]); });
    c.straddle.forEach(function (x) { R.push(["2. 경계선이 걸리는 건물", x.inPnus.map(addrOf).join(", ") + " / 밖 " + x.outPnus.map(addrOf).join(", "), "", "안 " + Math.round(x.inShare * 100) + "% · 밖 " + Math.round(x.outShare * 100) + "%", (x.day ? x.day.slice(0, 4) + "년 " : "") + (x.flr === "" ? "" : x.flr + "층"), "건물 " + x.id]); });
    c.otherZone.forEach(function (x) { R.push(["3. 다른 정비구역에 포함된 필지", addrOf(x.pnu), "", "관리번호 " + x.manage.join(", "), x.alsoMain ? "대표 관리번호에도 포함" : "", ""]); });
    c.residual.forEach(function (x) { R.push(["4. 블록 안 잔여 필지", addrOf(x.pnu), x.jimok, "둘레의 " + Math.round(x.ratio * 100) + "%가 구역 필지와 맞닿음", x.bldgs.length + "동", ""]); });
    c.sens.forEach(function (x) { R.push(["5. 60% 선 민감 필지", addrOf(x.pnu), "", x.act + " 시 노후도(동수) " + (Math.round(x.pct * 10) / 10) + "%", "노후 " + x.old + " / 판정 " + x.known + "동", ""]); });
    return R;
  }
  function bndHtml(c) {
    var R = bndRows(c), n = function (k) { return R.filter(function (r) { return r[0].indexOf(k) === 0; }).length; };
    var sum = [["1. 구역에 접한 제외 필지", n("1."), "신축 있는 필지 " + fmt(c.adjOut.filter(function (x) { return x.hasNew; }).length) + "곳 (사용승인 " + Boundary.RULE.newYears + "년 이하)"],
      ["2. 경계선이 걸리는 건물", n("2."), "지도 건물이 구역 안·밖에 각각 " + Boundary.RULE.straddle * 100 + "% 이상"],
      ["3. 다른 정비구역에 포함된 필지", n("3."), "대표 관리번호 " + (c.main || "없음") + " (" + fmt(c.mainCount) + "필지). 등록 자료 없는 필지 " + fmt(c.regNoData) + "곳은 토지이음 확인"],
      ["4. 블록 안 잔여 필지", n("4."), "둘레의 " + Boundary.RULE.residual * 100 + "% 이상이 구역 필지와 맞닿은 제외 필지"],
      ["5. 60% 선 민감 필지", n("5."), "지금 노후도(동수) " + (c.oldPct == null ? "산정 불가" : (Math.round(c.oldPct * 10) / 10) + "%") + ", 필지 하나를 빼거나 더하면 60% 선을 넘나드는 필지"]];
    return '<h3 class="sec-h">경계설정 적정성 점검 · 확인 대상</h3><p class="note">' + esc(Boundary.SRC) + "의 기준을 규칙으로 옮겨 목록만 냅니다. 적정 여부는 판정하지 않습니다. 도로·구거·하천·철도·제방 필지를 통해서만 닿는 필지는 세지 않습니다.</p>" +
      '<table class="grid-tbl"><thead><tr><th>점검</th><th class="num">확인 대상</th><th>기준</th></tr></thead><tbody>' + sum.map(function (r) { return '<tr><td class="k">' + esc(r[0]) + '</td><td class="num"><b>' + fmt(r[1]) + "</b></td><td>" + esc(r[2]) + "</td></tr>"; }).join("") + "</tbody></table>" +
      (R.length ? '<div class="tbl-scroll" style="margin-top:8px"><table class="grid-tbl"><thead><tr><th>점검</th><th>필지</th><th>지목</th><th>내용</th><th>건물</th><th>표시</th></tr></thead><tbody>' +
        R.slice(0, 300).map(function (r) { return "<tr><td>" + esc(r[0]) + "</td><td>" + esc(r[1]) + "</td><td>" + esc(jimokName(r[2])) + "</td><td>" + esc(r[3]) + "</td><td>" + esc(r[4]) + '</td><td><span class="tg">확인 대상</span>' + (r[5] === "신축" ? ' <span class="tg tg-warn">신축</span>' : "") + "</td></tr>"; }).join("") + "</tbody></table></div>" +
        (R.length > 300 ? '<p class="note">화면에는 300줄까지 보입니다. 전체는 CSV로 내려받으세요.</p>' : "") : "") +
      '<div class="toolbar" style="margin-top:8px"><button class="btn ghost" type="button" id="btn-bnd-csv">경계 점검 CSV 내려받기</button></div>';
  }
  // C. 건축물조서 대조 (web/josuh.js). 규칙으로 열을 찾고 원문 대조를 통과한 열만 쓴다. 규칙으로 못 찾은 열은 collect/ai_read_josuh.js 판독 결과(.map.json)를 함께 올린다
  function inflateRaw(d) { return new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer(); }
  function josuhHtml() {
    return '<h3 class="sec-h">건축물조서 대조</h3><p class="note">CSV·XLSX·HWPX 건축물조서를 올리면 표를 읽어 주소·용도·구조·연면적·사용승인일·허가유무 열을 찾고, 위 계산 범위의 건축물대장 표제부와 건물별로 맞춥니다. 열 이름을 규칙으로 못 찾으면 <code>node collect/ai_read_josuh.js 조서파일</code> 로 AI 판독(원문 대조 통과한 열만)한 .map.json 을 함께 올리세요. 파일은 이 화면 안에서만 읽고 보내지 않습니다.</p>' +
      '<form class="toolbar" id="js-form"><label>조서 <input type="file" id="js-file" accept=".csv,.xlsx,.hwpx"></label><label>AI 판독 결과(선택) <input type="file" id="js-map" accept=".json"></label><button class="btn" type="submit">대조</button></form><div id="js-out"></div>';
  }
  function josuhResultHtml(prep, out) {
    var C = ["일치", "값 다름", "조서에만 있음", "대장에만 있음"], n = function (c) { return out.filter(function (o) { return o.cls === c; }).length; };
    var cell = function (o) { return o.r ? esc(String(o.r[prep.map.addr] || "")) : esc(o.b ? o.b[1] : ""); };
    return '<table class="grid-tbl"><thead><tr><th>열</th><th>원문 열 이름</th><th>찾은 방법</th><th>원문 대조</th></tr></thead><tbody>' + prep.report.map(function (r) {
        return '<tr><td class="k">' + esc(r.label) + "</td><td>" + esc(r.header || "-") + "</td><td>" + esc(r.src || "-") + "</td><td>" + (r.status === "통과" ? "통과 (형식 맞음 " + Math.round(r.rate * 100) + "%)" : '<span class="tg tg-warn">' + esc(r.status) + "</span>") + "</td></tr>";
      }).join("") + "</tbody></table>" +
      '<div class="kpi" role="group" aria-label="대조 집계" style="margin-top:10px">' + C.map(function (c, i) { return "<div" + (i === 0 ? ' class="k1"' : "") + '><span class="k">' + c + '</span><span class="v">' + fmt(n(c)) + '<i>동</i></span><span class="s">' + (i ? "확인 대상" : "조서 = 대장") + "</span></div>"; }).join("") + "</div>" +
      '<div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th>구분</th><th>주소</th><th>다른 값 (조서 / 대장)</th><th>비고</th></tr></thead><tbody>' +
      out.filter(function (o) { return o.cls !== "일치"; }).slice(0, 400).map(function (o) {
        return "<tr><td>" + esc(o.cls) + "</td><td>" + cell(o) + "</td><td>" + esc((o.diff || []).map(function (d) { return d[0] + " " + d[1] + " / " + d[2]; }).join(", ")) + "</td><td>" + esc(o.reason || "") + "</td></tr>";
      }).join("") + "</tbody></table></div>" + '<div class="toolbar" style="margin-top:8px"><button class="btn ghost" type="button" id="btn-js-csv">대조 결과 CSV 내려받기</button></div>';
  }
  function bindJosuh(scope) {
    var f = document.getElementById("js-form");
    if (!f) return;
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var file = document.getElementById("js-file").files[0], mf = document.getElementById("js-map").files[0], box = document.getElementById("js-out");
      if (!file) { box.innerHTML = '<p class="note">조서 파일을 고르세요.</p>'; return; }
      box.innerHTML = '<p class="note">읽는 중…</p>';
      Promise.all([file.arrayBuffer(), mf ? mf.text().then(JSON.parse) : null]).then(function (r) {
        return Josuh.readTable(file.name, r[0], inflateRaw).then(function (rows) { return { rows: rows, ai: r[1] }; });
      }).then(function (x) {
        var prep = Josuh.prepare(x.rows, x.ai ? { header_row: x.ai.header_row, columns: x.ai.columns } : null);
        if (prep.error || prep.map.addr == null) { box.innerHTML = '<p class="note">주소 열을 찾지 못해 대조하지 않았습니다. AI 판독 결과(.map.json)를 함께 올려 주세요.</p>' + (prep.report ? josuhResultHtml(prep, []) : ""); return; }
        var out = Josuh.compare(prep.body, prep.map, preIndex().by, scope);
        box.innerHTML = josuhResultHtml(prep, out);
        document.getElementById("btn-js-csv").onclick = function () {
          csvDownload("건축물조서_대조_" + file.name.replace(/\.[^.]+$/, "") + ".csv", ["구분", "조서 주소", "대장 주소", "다른 값 (조서 / 대장)", "비고"],
            out.map(function (o) { return [o.cls, o.r ? o.r[prep.map.addr] : "", o.b ? o.b[1] : "", (o.diff || []).map(function (d) { return d[0] + " " + d[1] + " / " + d[2]; }).join(", "), o.reason || ""]; }));
        };
      }).catch(function (err) { box.innerHTML = '<p class="note">읽지 못했습니다: ' + esc(err.message) + "</p>"; });
    });
  }
  // D. 노후도 세 값과 미상 건물 현장 확인 순서 (collect/train_old_model.py 추정, 법정 산정 아님)
  var EST = "추정, 법정 산정 아님";
  function predHtml(r) {
    var n = r.counts.main, unk = r.rows.filter(function (x) { return x.old.status === "미상"; }), P = (D.pred && D.pred.pred) || {};
    if (!n) return "";
    var withP = unk.filter(function (x) { return P[x.b[13]] != null; }), sumP = withP.reduce(function (a, x) { return a + P[x.b[13]]; }, 0);
    var known = n - unk.length, v1 = known ? r.counts.old / known * 100 : null, v2 = (r.counts.old + unk.length) / n * 100;
    var v3 = (known + withP.length) ? (r.counts.old + sumP) / (known + withP.length) * 100 : null;
    var f = function (v) { return v == null ? "-" : (Math.round(v * 10) / 10) + "%"; };
    var order = unk.slice().sort(function (a, b) { return (P[b.b[13]] == null ? -1 : P[b.b[13]]) - (P[a.b[13]] == null ? -1 : P[a.b[13]]); });
    return '<h3 class="sec-h">노후도(동수) 세 값</h3><table class="grid-tbl"><thead><tr><th>값</th><th class="num">노후도(동수)</th><th>셈</th></tr></thead><tbody>' +
      '<tr><td class="k">미상 제외 (법정 계산과 같은 값)</td><td class="num"><b>' + f(v1) + "</b></td><td>노후 " + fmt(r.counts.old) + " / 판정 " + fmt(known) + "동</td></tr>" +
      '<tr><td class="k">미상 전부 노후로 가정</td><td class="num">' + f(v2) + "</td><td>(노후 " + fmt(r.counts.old) + " + 미상 " + fmt(unk.length) + ") / 전체 " + fmt(n) + "동</td></tr>" +
      '<tr><td class="k">모델 추정 반영 <span class="tg tg-warn">' + EST + '</span></td><td class="num">' + f(v3) + "</td><td>(노후 " + fmt(r.counts.old) + " + 미상 " + fmt(withP.length) + "동의 추정 확률 합 " + (Math.round(sumP * 10) / 10) + ") / " + fmt(known + withP.length) + "동" + (unk.length - withP.length ? ", 추정 없는 미상 " + fmt(unk.length - withP.length) + "동 제외" : "") + "</td></tr></tbody></table>" +
      '<p class="note">모델: ' + esc(D.pred && D.pred.model || "") + ' (남구 표제부 주건축물로 학습, 입력 ' + esc(D.pred && D.pred.features ? D.pred.features.join(", ") : "") + '). ' + (D.pred && D.pred.cv ? D.pred.cv.grid_m + "m 격자 " + D.pred.cv.folds + "겹 교차검증 AUC " + D.pred.cv.auc + " (다른 모델 " + D.pred.cv.other_auc + ", 이웃 8동 다수결 기준선 " + D.pred.cv.baseline_auc + "). 두 모델 중 AUC 가 높은 쪽을 씁니다." : "") + ' 배점과 입안 불가 구간은 첫째 값으로만 셉니다.</p>' +
      (unk.length ? '<h3 class="sec-h">미상 건물 현장 확인 순서 · ' + fmt(unk.length) + "동</h3>" + '<div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th class="num">순서</th><th>주소</th><th>용도</th><th>미상 사유</th><th class="num">노후 추정 확률</th></tr></thead><tbody>' +
        order.map(function (x, i) { var q = P[x.b[13]]; return '<tr><td class="num">' + (i + 1) + "</td><td>" + esc(x.b[1]) + "</td><td>" + esc(x.b[4] || "-") + "</td><td>" + esc(x.old.reason) + '</td><td class="num">' + (q == null ? "추정 없음" : Math.round(q * 100) + "%") + "</td></tr>"; }).join("") +
        '</tbody></table></div><p class="note">추정 확률이 높은 순서입니다. ' + EST + ". 현장·대장으로 확인한 값만 법정 계산에 넣으세요.</p>" : "");
  }
  function preDay(s) { s = String(s || ""); return /^\d{8}$/.test(s) ? s.slice(0, 4) + "." + s.slice(4, 6) + "." + s.slice(6) : s || "-"; }
  function prescreenHtml() {
    var P = D.pre, mode = qget("m") === "list" ? "list" : "zone", demoOn = !!D.demo && (!qget("z") || qget("z") === D.demo.name), z = demoOn ? null : zoneByName(qget("z")) || D.off.zones[0];
    var h = workHead("prescreen", [["기준일", esc(dt(P.base_date))], ["산정식·배점", esc(P.form)], ["노후 연한", esc(P.ordinance)], ["자료", esc(P.sources.title) + " · " + esc(P.sources.area)]],
      '<button class="btn" type="button" id="btn-csv" disabled>CSV 내려받기</button><button class="btn ghost" type="button" id="btn-hwpx-w" disabled>한글(HWPX) 내려받기</button>');
    h += '<div class="g-body"><div id="tab-panel"><div class="callout"><b>' + esc(PRE_REF) + "</b><p>서식의 주거정비지수 체크리스트 산정식과 배점표로 계산한 항목만 보입니다. 주민동의, 사업시급성은 계산하지 않고 「주민 제출값 확인 필요」로 둡니다. 도로 두 줄(4m 미만 도로 점유율, 4m 이상 주택 접도율)은 도형으로 추정한 값이라 소계에 넣지 않습니다.</p></div>" +
      '<form class="toolbar" id="ps-mode"><label><input type="radio" name="ps-m" value="zone"' + (mode === "zone" ? " checked" : "") + '> 기존 정비구역 선택</label><label><input type="radio" name="ps-m" value="list"' + (mode === "list" ? " checked" : "") + "> 지번 여러 줄 붙여넣기</label></form>" +
      (mode === "zone" ? '<form class="toolbar" id="ps-zone-form">' + zoneSelect("ps-zone", z, null, D.demo) + "</form>" :
        '<form id="ps-list-form" autocomplete="off"><div class="toolbar"><label>지번만 적은 줄의 법정동 <select id="ps-dong">' + ["대명동", "봉덕동", "이천동"].map(function (d) { return '<option value="' + d + '">' + d + "</option>"; }).join("") + "</select></label></div>" +
          '<textarea id="ps-list" rows="7" aria-label="지번 목록" placeholder="대명동 2301-2&#10;봉덕동 536-3&#10;1097-1" style="width:100%;font:inherit;font-size:13px;padding:8px 10px;border:1px solid var(--line-2);border-radius:var(--r-md);box-sizing:border-box"></textarea>' +
          '<div class="toolbar" style="margin-top:8px"><button class="btn" type="submit">계산</button></div></form><div id="ps-lines"></div>') +
      '<div id="ps-out"></div><p class="note">입력한 지번은 저장하거나 보내지 않습니다. 계산은 이 화면 안에서 공개 자료로 합니다.</p></div>' +
      asideRef([["노후 연한", "조례(제6552호, 2026.10.30) 제3조 제2항"], ["공동주택", "1994년 이후 30년, 1985~1993년 21년+(준공연도-1985), 1984년 이전 20년"], ["그 외", "철근콘크리트·철골콘크리트·강구조 30년, 그 밖의 구조 20년"],
        ["미상", "구조·사용승인일 없음, 따로 셈"], ["추정값", "쓰지 않음"]]) + "</div>";
    return h;
  }
  function bindPrescreen() {
    var last = null;
    var show = function (r) {
      last = r;
      var X = preIndex();
      // 일부만 넣은 도로 필지(가상 구역)는 경계 점검에서 뺀다. 긴 도로 필지를 통째로 구역으로 보면 경계 건수가 부푼다
      r.bnd = Boundary.check(r.part ? r.pnus.filter(function (p) { return r.part[p] == null; }) : r.pnus, D.bnd, X.by, D.pre.base_date);
      document.getElementById("ps-out").innerHTML = preResultHtml(r) + predHtml(r) + bndHtml(r.bnd) + josuhHtml();
      bindJosuh(r.pnus);
      document.getElementById("btn-bnd-csv").onclick = function () {
        csvDownload("경계설정_적정성_점검_" + tag() + ".csv", ["점검", "필지", "지목", "내용", "건물", "표시"], bndRows(r.bnd).map(function (x) { return x.slice(0, 5).concat(["확인 대상" + (x[5] === "신축" ? " · 신축" : "")]); }).concat([[Boundary.SRC], ["판정하지 않음, 확인 대상"]]));
      };
      document.getElementById("btn-csv").disabled = false;
      document.getElementById("btn-hwpx-w").disabled = false;
    };
    document.querySelectorAll('input[name="ps-m"]').forEach(function (el) {
      el.addEventListener("change", function () { history.replaceState(null, "", "?work=prescreen&m=" + this.value); render(); });
    });
    var zs = document.getElementById("ps-zone");
    if (zs) {
      var runZone = function () {
        if (D.demo && zs.value === D.demo.name) { show(preRun(D.demo.pnus, "[가상] " + D.demo.name + " · 필지 " + fmt(D.demo.pnus.length) + "곳 (도로 필지 " + fmt(Object.keys(D.demo.road_part || {}).length) + "곳은 구역 경계 " + (D.demo.road_clip_m || 6) + "m 안쪽 부분만)", D.demo.road_part)); return; }
        var pz = D.pre.zones.filter(function (x) { return x.name === zs.value; })[0], oz = zoneByName(zs.value);
        show(preRun(pz.pnus, oz.name + " (" + oz.no + ") 일치 필지 " + fmt(pz.pnus.length) + "곳"));
      };
      zs.addEventListener("change", function () { history.replaceState(null, "", "?work=prescreen&m=zone&z=" + encodeURIComponent(zs.value)); runZone(); });
      runZone();
    }
    var lf = document.getElementById("ps-list-form");
    if (lf) lf.addEventListener("submit", function (e) {
      e.preventDefault();
      var q = preParse(document.getElementById("ps-list").value, document.getElementById("ps-dong").value);
      var bad = q.lines.filter(function (l) { return !/^찾음/.test(l[3]); });
      document.getElementById("ps-lines").innerHTML = '<p class="note">입력 ' + fmt(q.lines.length) + "줄 · 찾은 필지 " + fmt(q.pnus.length) + "곳" + (bad.length ? " · 확인할 줄 " + fmt(bad.length) + "줄: " + bad.slice(0, 20).map(function (l) { return esc(l[0] + " (" + l[3] + ")"); }).join(", ") + (bad.length > 20 ? " 외" : "") : "") + "</p>";
      if (!q.pnus.length) { document.getElementById("ps-out").innerHTML = ""; return; }
      show(preRun(q.pnus, "입력한 필지 " + fmt(q.pnus.length) + "곳"));
    });
    var tag = function () { return last.label.replace(/[^\w가-힣]+/g, "_").replace(/^_|_$/g, ""); };
    var top = function () { return [PRE_REF, "기준일 " + last.base, last.label, "노후 연한 " + Prescreen.ORD, "산정식·배점 " + Prescreen.FORM]; };
    document.getElementById("btn-csv").onclick = function () {
      var rows = top().slice(1).map(function (t) { return [t]; });
      rows.push([]);
      rows.push(["구분", "산정식", "산정값", "배점", "근거"]);
      last.items.forEach(function (it) { rows.push([it.name, it.formula, preVal(it), preScore(it), it.detail || ""]); });
      rows.push(["계산한 항목 소계", "주민동의·도로·사업시급성 제외, 합계 점수 없음", "", last.subtotal, ""]);
      if (last.blocked) rows.push(["입안 불가 구간", "노후도(동수) 60% 미만"]);
      rows.push([]);
      rows.push(["번호", "주소", "용도", "구조", "사용승인일", "연면적(㎡, 지하 제외)", "연면적 출처", "노후 여부", "적용 연한", "미상 사유"]);
      last.rows.forEach(function (x, i) { var b = x.b; rows.push([i + 1, b[1], b[4], b[6], preDay(b[7]), x.area.area == null ? "" : x.area.area, x.area.src, x.old.status, x.old.years == null ? "" : x.old.years + "년 (" + x.old.rule + ")", x.old.reason]); });
      csvDownload("주거정비지수_사전검증_" + tag() + ".csv", [PRE_REF], rows);
    };
    document.getElementById("btn-hwpx-w").onclick = function () {
      var paras = [{ text: "주거정비지수 사전 검증", style: "title" }].concat(top().map(function (t, i) { return { text: t, style: i === 0 ? "head" : "small" }; }));
      paras.push({ text: "항목별 산정값", style: "head" });
      last.items.forEach(function (it) { paras.push({ text: it.name + ": " + preVal(it) + " · 배점 " + preScore(it) + (it.detail ? " · " + it.detail : "") }); });
      paras.push({ text: "계산한 항목 소계 " + last.subtotal + " (주민동의·도로·사업시급성 제외, 합계 점수 없음)" + (last.blocked ? " · 입안 불가 구간 (노후도 동수 60% 미만)" : "") });
      paras.push({ text: "근거 건물 " + last.rows.length + "동 (주소 · 용도 · 구조 · 사용승인일 · 연면적 · 노후 여부 · 적용 연한)", style: "head" });
      last.rows.forEach(function (x, i) { var b = x.b; paras.push({ text: (i + 1) + ". " + b[1] + " · " + (b[4] || "-") + " · " + (b[6] || "-") + " · " + preDay(b[7]) + " · " + (x.area.area == null ? "-" : x.area.area + "㎡") + " · " + x.old.status + (x.old.reason ? " (" + x.old.reason + ")" : "") + " · " + (x.old.rule || "-") }); });
      hwpxButton(this, paras, "주거정비지수 사전 검증", "주거정비지수_사전검증_" + tag() + ".hwpx");
    };
  }

  // 4. 건축행정팀: 구역 내 대장 미결합 건물 (REG_NA)
  // E. 요건 충족 후보 묶음 (collect/build_candidates.py). 내부 검토용, 공개 금지. 지도는 블록 단위로만 그린다 (필지 도형 없음)
  var CAND_NOTE = "내부 검토용, 공개 금지";
  function candMap(C, gsel) {
    var bs = C.blocks, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    function each(g, f) { (g.type === "Polygon" ? [g.coordinates] : g.coordinates).forEach(function (poly) { poly.forEach(function (ring) { f(ring); }); }); }
    var show = gsel ? bs.filter(function (b) { return gsel.blocks.indexOf(b.id) >= 0; }) : bs;
    show.forEach(function (b) { each(b.geom, function (r) { r.forEach(function (c) { if (c[0] < x0) x0 = c[0]; if (c[0] > x1) x1 = c[0]; if (c[1] < y0) y0 = c[1]; if (c[1] > y1) y1 = c[1]; }); }); });
    var pad = gsel ? 0.002 : 0, W = 720, kx = Math.cos(35.84 * Math.PI / 180);
    x0 -= pad; x1 += pad; y0 -= pad; y1 += pad;
    var sc = W / ((x1 - x0) * kx), H = Math.round((y1 - y0) * sc);
    function path(g) { var d = ""; each(g, function (r) { d += r.map(function (c, i) { return (i ? "L" : "M") + ((c[0] - x0) * kx * sc).toFixed(1) + " " + ((y1 - c[1]) * sc).toFixed(1); }).join("") + "Z"; }); return d; }
    return '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="블록 단위 후보 묶음 지도" style="width:100%;max-width:' + W + 'px;height:auto;background:#fafaf7;border:1px solid var(--line, #ddd)">' +
      bs.filter(function (b) { return !gsel || gsel.blocks.indexOf(b.id) >= 0 || true; }).map(function (b) {
        var on = gsel ? gsel.id === b.g : b.g > 0, fill = b.ex ? "#cfcfcf" : on ? "#c27a12" : b.g > 0 ? "#e9c98f" : "#ffffff";
        return '<path d="' + path(b.geom) + '" fill="' + fill + '" stroke="#999" stroke-width="0.4"><title>' + esc((b.ex ? "기존 정비구역과 겹침 · " : b.g ? "묶음 " + b.g + " · " : "") + b.dong + " 블록 · " + fmt(b.area) + "㎡ · 주건축물 " + b.bldg + "동") + "</title></path>";
      }).join("") + "</svg>" +
      '<p class="note">색: 진한 주황 = ' + (gsel ? "고른 묶음" : "후보 묶음 블록") + (gsel ? ", 연한 주황 = 다른 묶음" : "") + ", 회색 = 기존 정비구역과 겹쳐 뺀 블록, 흰색 = 요건 미달 블록. 필지 단위로는 그리지 않습니다.</p>";
  }
  function candHtml() {
    var C = D.cand, gid = +qget("g") || 0, gsel = C.groups.filter(function (g) { return g.id === gid; })[0];
    var dongs = Object.keys(C.by_dong).map(function (k) { return k + " " + fmt(C.by_dong[k]); }).join(" · ");
    var h = workHead("candidates", [["표시", "<b>" + CAND_NOTE + "</b>"], ["건축물대장 기준일", esc(dt(C.base_date))], ["요건", "노후도(동수) " + C.rule.line_pct + "% 이상, 면적 " + fmt(C.rule.min_area_m2) + "㎡ 이상 (조례(제6552호, 2026.10.30) 제3조 제2항 연한, 미상 제외)"],
        ["블록", esc(C.rule.block) + " · 이웃 블록은 같은 도로에 맞닿고 중심이 " + C.rule.near_m + "m 안"], ["제외", esc(C.rule.exclude) + (C.rep_missing.length ? " · 대표 지번을 못 찾은 " + C.rep_missing.length + "곳은 빼지 못함: " + esc(C.rep_missing.join(", ")) : "")]],
      '<button class="btn ghost" type="button" id="btn-cand-csv">묶음 목록 CSV</button>',
      [["후보 묶음", fmt(C.groups.length) + "<i>곳</i>", dongs], ["블록", fmt(C.blocks_total) + "<i>개</i>", "필지 인접 그래프"], ["제외 블록", fmt(C.blocks_excluded) + "<i>개</i>", "기존 정비구역과 겹침"]]);
    h += '<div class="g-body"><div id="tab-panel"><div class="callout"><b>' + CAND_NOTE + '</b><p>담당자 검토용 탐색 결과입니다. 주민 화면과 공개 자료에 쓰지 않습니다. 지정 가능 여부를 판정하지 않으며, 블록을 붙이는 순서(노후도가 가장 높아지는 이웃부터)에 따라 묶음이 달라질 수 있습니다.</p></div>' +
      '<form class="toolbar" id="cd-form"><label>묶음 <select id="cd-g"><option value="">전체 지도</option>' + C.groups.map(function (g) {
        return '<option value="' + g.id + '"' + (g === gsel ? " selected" : "") + ">묶음 " + g.id + " · " + esc(g.dong) + " · " + g.pct + "% · " + fmt(g.area) + "㎡</option>";
      }).join("") + "</select></label></form>" + candMap(C, gsel) +
      '<div class="tbl-scroll"><table class="grid-tbl"><thead><tr><th class="num">묶음</th><th>동</th><th class="num">블록</th><th class="num">면적(㎡)</th><th class="num">노후도(동수)</th><th class="num">노후 / 판정</th><th class="num">주건축물</th></tr></thead><tbody>' +
      C.groups.map(function (g) {
        return '<tr><td class="num"><a href="?work=candidates&g=' + g.id + '">' + g.id + "</a></td><td>" + esc(g.dong) + '</td><td class="num">' + g.blocks.length + '</td><td class="num">' + fmt(g.area) + '</td><td class="num">' + g.pct + '%</td><td class="num">' + fmt(g.old) + " / " + fmt(g.known) + '</td><td class="num">' + fmt(g.bldg) + "</td></tr>";
      }).join("") + "</tbody></table></div></div></div>";
    return h;
  }
  function bindCand() {
    var sel = document.getElementById("cd-g");
    if (sel) sel.addEventListener("change", function () { history.replaceState(null, "", "?work=candidates" + (sel.value ? "&g=" + sel.value : "")); render(); });
    var b = document.getElementById("btn-cand-csv");
    if (b) b.onclick = function () {
      csvDownload("요건충족_후보묶음_내부검토용.csv", ["표시", "묶음", "동", "블록 수", "면적(㎡)", "노후도(동수)", "노후", "판정", "주건축물"],
        D.cand.groups.map(function (g) { return [CAND_NOTE, g.id, g.dong, g.blocks.length, g.area, g.pct, g.old, g.known, g.bldg]; }));
    };
  }
  // 1. 질문 도우미 (web/helper.js). 검색·근거 평가는 브라우저 안 코드, 근거가 충분할 때만 문장 쓰기를 생성형 AI(/api/write)에 맡기고 답은 서버 코드가 다시 검증. 질문 분류 → 도구 고르기(용어 사전, 남구 집계, 지침 검색) → 근거 평가(코드)
  //    → 부족하면 다시 찾기(최대 2번) → 그래도 부족하면 거절. 답은 문단의 문장을 원문 그대로 보인다. 평가: collect/eval_helper.js
  var GD_EX = ["주거정비지수가 뭐야?", "구역 경계선이 건축물을 지나가도 되나요?", "남구 점검 후보는 몇 동이야?", "건폐율 상한은 얼마인가요?"];
  var GD_NUMQ = /몇|얼마|배점|점수|퍼센트|%|비율|이상이어야|기간|언제/;
  function guideHelper() {
    if (!D.helper) D.helper = Helper.create({ paras: D.guide.paras, glossary: D.glossary, oldSmall: D.oldSmall, numbers: D.numbersRaw });
    return D.helper;
  }
  function guideHtml() {
    var G = D.guide, q = qget("q");
    var docs = Object.keys(G.docs).map(function (k) { return esc(k) + " " + fmt(G.docs[k]) + "문단"; }).join(" · ");
    var h = workHead("guide", [["찾는 곳", docs + " · 용어 사전 " + fmt(D.glossary.terms.length) + "개 · 남구 집계"], ["하는 순서", "질문 분류 → 도구 고르기 → 근거 평가 → 부족하면 다시 찾기(최대 " + Helper.MAX_RETRY + "번) → 그래도 부족하면 거절"], ["생성형 AI", "근거가 충분할 때만 질문과 근거 문단(공개 지침·조례) 3개를 보내 문장을 씁니다. 찾기·근거 평가·답 검증은 코드가 합니다. 근거가 없으면 보내지 않고 거절합니다"], ["답", "원문 문장과 생성형 AI 가 쓴 답을 함께 보입니다. 판단은 근거 문단을 보고 담당자가 합니다"]]);
    h += '<div class="g-body"><div id="tab-panel"><form class="toolbar" id="gd-form"><label style="flex:1">질문 <input id="gd-q" type="search" style="width:100%" value="' + esc(q) + '" placeholder="예: 경계선이 건축물에 걸려도 되나요?"></label><button class="btn" type="submit">묻기</button><label class="gd-gen-sw no-print"><input type="checkbox" id="gd-gen-on"' + (genOn() ? " checked" : "") + "> 생성형 AI 로 문장 쓰기</label></form>";
    h += '<p class="gd-ex no-print">' + GD_EX.map(function (x) { return '<button type="button" class="gd-chip">' + esc(x) + "</button>"; }).join("") + "</p>";
    if (q) {
      var r = guideHelper().ask(q);
      D.gdLast = r;
      // 문장 쓰기(생성형 AI)와 답 검증(서버 코드)은 근거가 충분한 지침 질문에만 붙는다. 결과는 bindGuide 가 채운다
      // 숫자·배점·기간을 묻는 질문은 원문 문장만 보인다. 배포 평가(docs/ai_check.md)에서 생성형 AI 가 표의 다른 칸 숫자를 옮긴 오답 2개가 답 검증을 통과했기 때문
      var numQ = r.kind === "guide" && !r.refused && GD_NUMQ.test(q);
      var gen = r.kind === "guide" && !r.refused && !numQ && genOn();
      if (numQ) r.steps.push({ tool: "문장 쓰기", text: "숫자·배점을 묻는 질문이라 생성형 AI 에 보내지 않고 원문 문장만 보임" });
      else if (r.kind === "guide" && r.refused) r.steps.push({ tool: "문장 쓰기", text: "근거가 없어 생성형 AI 에 보내지 않음" });
      else if (r.kind === "guide" && !gen) r.steps.push({ tool: "문장 쓰기", text: "생성형 AI 꺼짐. 원문 문장만 보임" });
      h += '<h3 class="sec-h">처리 순서 ' + (r.steps.length + (gen ? 2 : 0)) + '단계</h3><ol class="gd-steps">' + r.steps.map(function (s) {
        return '<li class="' + (s.ok === false || s.tool === "거절" ? "bad" : s.ok ? "ok" : "") + '"><b>' + esc(s.tool) + "</b>" + (s.auto ? '<i class="gd-auto">코드 자동</i>' : "") + "<span>" + esc(s.text) + "</span></li>";
      }).join("") + (gen ? '<li id="gd-st-gen"><b>문장 쓰기</b><i class="gd-auto gd-ai">생성형 AI</i><span>질문과 근거 문단 ' + r.evid.length + '개를 보내는 중</span></li><li id="gd-st-chk"><b>답 검증</b><i class="gd-auto">코드 자동</i><span>기다리는 중</span></li>' : "") + "</ol>";
      if (r.refused) h += '<div class="callout"><b>' + esc(Guide.NOT_FOUND) + "</b><p>" + esc(r.reason) + ' 실린 문서 밖의 내용이라 답하지 않습니다.</p><p class="note">실린 문서: ' + docs + "</p></div>";
      else if (r.kind === "term") h += '<div class="callout"><b>' + esc(r.term.term) + " · 쉬운 말 풀이</b><p>" + esc(r.term.easy) + '</p><p class="note">풀이는 팀이 쓴 설명이며 법적 정의가 아닙니다.' + (r.term.law ? " 근거 법령: " + esc(r.term.law) + "." : "") + " 숫자 기준은 아래 근거 문단으로 확인하세요.</p></div>";
      else if (r.kind === "fact") h += '<div class="callout"><b>' + esc(r.fact.label) + '</b><p class="gd-num">' + esc(r.fact.value) + '</p><p class="note">' + esc(r.fact.src) + " · " + esc(r.fact.note) + "</p></div>";
      else h += '<div class="callout"><b>원문에서 찾은 문장</b><p>' + esc(r.answer) + '</p><p class="note">' + esc(r.from.p.doc) + " · " + esc(r.from.p.loc) + ". 이 문장이 질문의 답인지는 아래 근거 문단으로 확인하세요.</p></div>" + (gen ? '<div class="callout gd-gen" id="gd-gen"><b>생성형 AI 가 쓴 답</b><p class="muted">쓰는 중</p></div>' : "");
      if (r.evid.length) h += '<h3 class="sec-h">근거 문단 ' + r.evid.length + "개</h3>" + '<table class="grid-tbl"><thead><tr><th class="num">순위</th><th>문서</th><th>쪽·조문</th><th>원문</th></tr></thead><tbody>' +
        r.evid.map(function (x, i) { return '<tr><td class="num">' + (i + 1) + "</td><td>" + esc(x.p.doc) + "</td><td>" + esc(x.p.loc) + "</td><td>" + esc(x.p.text) + "</td></tr>"; }).join("") + "</tbody></table>";
    }
    return h + "</div></div>";
  }
  function genOn() { try { return localStorage.getItem("mirichae.gen") !== "0"; } catch (e) { return true; } }
  // 문장 쓰기: 질문과 근거 문단 번호만 서버(/api/write)에 보낸다. 서버가 공개 자료에서 문단을 꺼내 생성형 AI 에 넘기고, 답을 코드로 검증해 돌려준다
  function guideWrite(r) {
    var box = document.getElementById("gd-gen"), st = document.getElementById("gd-st-gen"), ck = document.getElementById("gd-st-chk");
    if (!box || !st || !ck) return;
    function fail(msg, why) {
      st.querySelector("span").textContent = msg; ck.querySelector("span").textContent = why; ck.className = "bad";
      box.innerHTML = "<b>생성형 AI 가 쓴 답</b><p>" + esc(why) + '. 위의 원문 문장으로 답합니다.</p>';
    }
    fetch("/api/write", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ q: r.q, ids: r.evid.map(function (x) { return x.p.id; }) }) })
      .then(function (x) { return x.json().then(function (j) { return { s: x.status, j: j }; }); })
      .then(function (o) {
        if (D.gdLast !== r) return;
        var j = o.j;
        if (o.s !== 200) return fail("생성형 AI 에 연결하지 못함", j.error || "연결 오류 " + o.s);
        if (!j.ok) return fail("답을 받았으나 쓰지 않음 (" + (j.model || "") + ")", "검증 탈락: " + j.why);
        st.className = "ok"; st.querySelector("span").textContent = j.model + " 에 질문과 근거 문단 " + j.sent.paras + "개(" + fmt(j.sent.chars) + "자)만 보냄";
        ck.className = "ok"; ck.querySelector("span").textContent = "근거 번호 " + j.cites.map(function (c) { return "[" + c + "]"; }).join(" ") + " 확인, 답의 숫자가 모두 근거에 있음 → 통과";
        box.innerHTML = "<b>생성형 AI 가 쓴 답</b><p>" + esc(j.answer) + '</p><p class="note">' + esc(j.model) + " · 근거 문단만 보고 쓴 글입니다. [번호]는 아래 근거 문단의 순위입니다.</p>";
      })
      .catch(function () { if (D.gdLast === r) fail("생성형 AI 에 연결하지 못함", "연결 오류"); });
  }
  function bindGuide() {
    var sw = document.getElementById("gd-gen-on");
    if (sw) sw.addEventListener("change", function () { try { localStorage.setItem("mirichae.gen", sw.checked ? "1" : "0"); } catch (e) {} render(); });
    if (D.gdLast && document.getElementById("gd-gen")) guideWrite(D.gdLast);
    function go(v) { history.replaceState(null, "", "?work=guide" + (v ? "&q=" + encodeURIComponent(v) : "")); render(); }
    var f = document.getElementById("gd-form");
    if (f) f.addEventListener("submit", function (e) { e.preventDefault(); go(document.getElementById("gd-q").value.trim()); });
    document.querySelectorAll(".gd-chip").forEach(function (b) { b.addEventListener("click", function () { go(b.textContent); }); });
  }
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
      ["남구 전체", fmt(pm.recent) + "건 (받은 " + fmt(pm.received) + "건 중 허가일이 기간 안)"], ["표시", "<b>확인 대상</b> (적법 여부를 판정하지 않음)"]], "",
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
    var V = { zones: zonesHtml, lookup: lookupHtml, history: historyHtml, mismatch: mismatchHtml, prescreen: prescreenHtml, safety: safetyHtml, regna: regnaHtml, candidates: candHtml, permits: permitsHtml, guide: guideHtml };
    var B = { lookup: bindLookup, mismatch: bindMismatch, prescreen: bindPrescreen, safety: bindSafety, regna: bindRegna, candidates: bindCand, guide: bindGuide };
    if (w === "guide" && !D.guide) {
      $view.innerHTML = '<div class="gosi-grid"><aside class="gosi-side" aria-label="고시 목록">' + listHtml(null) + '</aside><section class="gosi-detail"><p class="note">지침 문단을 읽는 중…</p></section></div>';
      Promise.all([getJSON("data/namgu/guide_index.json"), getJSON("data/namgu/glossary.json"), getJSON("data/namgu/old_small.json"), getJSON("data/namgu/numbers.json")]).then(function (r) { D.guide = r[0]; D.glossary = r[1]; D.oldSmall = r[2]; D.numbersRaw = r[3]; if (currentWork() === w) render(); }).catch(function (e) { $view.querySelector(".gosi-detail").innerHTML = '<p class="note">자료를 읽지 못했습니다: ' + esc(e.message) + "</p>"; });
      return;
    }
    if (w === "candidates" && !D.cand) {
      $view.innerHTML = '<div class="gosi-grid"><aside class="gosi-side" aria-label="고시 목록">' + listHtml(null) + '</aside><section class="gosi-detail"><p class="note">블록 자료를 읽는 중…</p></section></div>';
      getJSON("data/namgu/candidates.json").then(function (r) { D.cand = r; if (currentWork() === w) render(); }).catch(function (e) { $view.querySelector(".gosi-detail").innerHTML = '<p class="note">자료를 읽지 못했습니다: ' + esc(e.message) + "</p>"; });
      return;
    }
    if ((w === "prescreen" || w === "safety") && (!D.pre || (w === "prescreen" && (!D.bnd || !D.pred || !D.road)))) {
      $view.innerHTML = '<div class="gosi-grid"><aside class="gosi-side" aria-label="고시 목록">' + listHtml(null) + '</aside><section class="gosi-detail"><p class="note">건축물대장 자료를 읽는 중…</p></section></div>';
      Promise.all([D.pre || getJSON("data/namgu/prescreen.json"), w === "prescreen" ? D.bnd || getJSON("data/namgu/boundary.json") : null, w === "prescreen" ? D.pred || getJSON("data/namgu/old_pred.json") : null, w === "prescreen" ? D.road || getJSON("data/namgu/road.json") : null, w === "prescreen" ? D.demo || getJSON("data/namgu/demo_zone.json").catch(function () { return null; }) : null]).then(function (r) { D.pre = r[0]; if (r[1]) D.bnd = r[1]; if (r[2]) D.pred = r[2]; if (r[3]) D.road = r[3]; if (r[4]) D.demo = r[4]; if (currentWork() === w) render(); }).catch(function (e) { $view.querySelector(".gosi-detail").innerHTML = '<p class="note">자료를 읽지 못했습니다: ' + esc(e.message) + "</p>"; });
      return;
    }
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
    getJSON("data/namgu/officer.json"), getJSON("data/namgu/resident.json"), getJSON("data/namgu/gosi_cls.json").catch(function () { return null; })]).then(function (r) {
    D.gosi = r[0]; D.drafts = r[1]; D.off = r[2]; D.res = r[3]; D.cls = r[4];
    document.getElementById("hdr-gosi").textContent = fmt(D.gosi.length);
    render();
  }).catch(function (e) { $view.innerHTML = "<p>자료를 불러오지 못했습니다: " + esc(e.message) + "</p>"; });
})();
