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

  // ------------------------------------------------------------ 목록
  function item(g, sel) {
    var meta = label(g) + " · " + g.date + (g.status === "판정" ? " · " + fmt(g.counts.대상) + "동" : "");
    return '<li><a href="' + href(g) + '"' + (sel && g.id === sel.id ? ' aria-current="true"' : "") + '><span class="t">' + esc(g.zone || g.title) + badgeRep(g) +
      '</span><span class="meta" title="' + esc(meta) + '">' + esc(meta) + "</span></a></li>";
  }
  function listHtml(sel) {
    var done = D.gosi.filter(function (g) { return g.status === "판정"; }).sort(function (a, b) {
      return (a.role === "대표" ? -1 : 0) - (b.role === "대표" ? -1 : 0) || b.counts.대상 - a.counts.대상;
    });
    var wait = D.gosi.filter(function (g) { return g.status !== "판정"; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var open = sel && sel.status !== "판정";
    return '<section class="list-group"><h3>구역 확인 ' + fmt(done.length) + '</h3><ul class="gosi-list">' + done.map(function (g) { return item(g, sel); }).join("") + "</ul></section>" +
      '<details class="list-group"' + (open ? " open" : "") + "><summary>구역 미확보 " + fmt(wait.length) + '</summary><ul class="gosi-list">' + wait.map(function (g) { return item(g, sel); }).join("") + "</ul></details>";
  }

  // ------------------------------------------------------------ 결론
  function verdictHtml(g) {
    var h = '<section class="verdict" id="gosi-verdict"><div><p class="kind">' + esc(g.kind) + " · " + esc(label(g)) + " · " + esc(g.date) + badgeRep(g) + badgeDone(g) + badgeWait(g) + "</p>" +
      "<h2>" + esc(g.title) + "</h2>";
    if (g.status === "판정") {
      h += (g.completed
          ? '<p class="big">구역 안 건물 <b>' + fmt(g.counts.대상) + "동</b></p>"   // 준공된 구역: 닿습니다 대신
          : '<p class="big">이 고시는 남구 건물 <b>' + fmt(g.counts.대상) + "동</b>에 닿습니다</p>") +
        (g.completed ? '<p class="sub">' + esc(g.completed.no.replace("대구광역시 ", "")) + "(준공인가, " + esc(g.completed.date) + ")로 사업이 준공되었습니다.</p>" : "") +
        '<p class="sub">' + (g.old30.pct == null ? "대상 건물에 사용승인일이 없어 노후 비율은 계산하지 않았습니다" : "30년 이상 <b>" + g.old30.pct + "%</b> (사용승인일 있는 " + fmt(g.old30.known) + "동 중 " + fmt(g.old30.count) + "동)") +
        (g.pending ? " · 반영 대기 (구역 도형 기준일 " + esc(g.zone_gosi_date) + ")" : "") + "</p></div>" +
        '<a class="thumb" href="index.html?gosi=' + g.id + '" title="3D 지도에서 보기"><img src="img/zone_' + g.id + '.jpg" alt="' + esc(g.zone) + ' 3D 지도" loading="lazy" onerror="this.style.display=\'none\'"><span>3D 지도에서 보기</span></a>';
    } else {
      h += '<p class="big">구역을 아직 확인하지 않은 고시입니다</p><p class="sub">지번 목록이나 구역 도형이 없어 남구 건물 판정을 하지 않았습니다.</p></div>';
    }
    return h + "</section>";
  }

  // ------------------------------------------------------------ 탭: 요약
  function summaryHtml(g) {
    var h = "";
    if (g.status === "판정") {
      h += '<div class="nums"><div><span class="v">' + fmt(g.counts.대상) + '동</span><span class="k">대상 건물</span></div>' +
        '<div><span class="v">' + fmt(g.parcels.대상) + '필지</span><span class="k">대상 필지</span></div>' +
        '<div><span class="v">' + fmt(g.counts.경계선) + '동</span><span class="k">확인 필요 건물</span></div>' +
        (g.old30.pct == null ? "" : '<div><span class="v">' + g.old30.pct + '%</span><span class="k">30년 이상</span></div>') + "</div>";
      if (g.pending) h += '<div class="sec"><h3>반영 대기' + badgeWait(g) + "</h3><p>구역 도형은 " + esc(g.zone_gosi_date) + " 고시 기준입니다. 이번 고시(" + esc(g.date) + ")의 변경이 도형에 아직 반영되지 않았을 수 있습니다.</p></div>";
    } else {
      h += '<div class="sec"><p>대표 지번만으로는 판정하지 않습니다. 원문의 지형도면으로 구역을 확인해 주세요.</p></div>';
    }
    h += '<div class="sec"><h3>고시 정보</h3><dl class="facts"><dt>고시번호</dt><dd>' + esc(g.no) + "</dd><dt>고시일</dt><dd>" + esc(g.date) + "</dd><dt>담당기관</dt><dd>" + esc(g.org) +
      "</dd><dt>변경 종류</dt><dd>" + esc(g.change) + '</dd><dt>원문</dt><dd><a href="' + esc(g.link) + '" target="_blank" rel="noopener">토지이음에서 원문 보기</a></dd></dl></div>';
    if (g.status === "판정") {
      h += '<details class="fold"><summary>어떻게 판정했나</summary><p>고시문에는 지번조서가 없고 대표 지번만 있습니다. 그래서 ① 필지별 토지이용계획의 정비구역 속성과 ② 브이월드 구역 도형(' + esc(g.zone_kind) +
        "구역)으로 구역을 확인했습니다. 두 기준이 모두 맞으면 대상, 하나만 맞으면 확인 필요입니다.</p></details>";
      if (g.mismatch && g.mismatch.length) {
        h += '<details class="fold"><summary>두 기준이 다른 필지 ' + fmt(g.mismatch.length) + '곳</summary><div class="tbl-scroll"><table class="plain-tbl"><thead><tr><th>지번</th><th>이유</th><th>설명</th></tr></thead><tbody>' +
          g.mismatch.map(function (m) { return "<tr><td class=\"k\">" + esc(m.jibun) + "</td><td>" + esc(m.reason) + '</td><td class="ev">' + esc(m.note) + "</td></tr>"; }).join("") + "</tbody></table></div></details>";
      }
    }
    if (g.body) h += '<details class="fold"><summary>고시 본문 (토지이음)</summary><p class="body-quote">' + esc(g.body.text) + "</p></details>";
    if (g.status === "판정") h += '<div class="actions"><a class="btn" href="index.html?gosi=' + g.id + '">3D 지도에서 보기</a>' + (D.drafts[g.id] ? '<a class="btn ghost" href="' + href(g, "draft") + '">검토서 초안</a>' : "") + "</div>";
    return h;
  }

  // ------------------------------------------------------------ 탭: 원문 대조
  function checkHtml(g) {
    var rows = [];
    if (g.read) ["zone_name", "change_type", "rep_jibun"].forEach(function (k) {
      var v = g.read.fields[k];
      rows.push(v ? { k: FIELD[k], v: v.value, ev: v.evidence, src: SRC[v.source] || v.source, ok: true } : { k: FIELD[k], v: "원문에서 찾지 못함", ev: "", src: "", ok: true });
    });
    (g.extract || []).filter(function (e) { return e.field === "이전 고시" || e.field === "근거 법령" || e.field === "구역 면적(㎡)"; })
      .forEach(function (e) { rows.push({ k: e.field, v: e.value, ev: e.evidence, src: "규칙", ok: e.check }); });
    if (!rows.length) return '<p class="note">이 고시는 원문에서 읽은 값이 없습니다.</p>';
    var h = '<p class="note">고시 글에서 읽은 값입니다. 근거 문구가 원문에 그대로 있는 값만 남겼습니다' +
      (g.read && g.read.rejected ? " (원문과 맞지 않아 뺀 값 " + fmt(g.read.rejected) + "개)" : "") + ".</p>";
    h += '<div class="tbl-scroll"><table class="plain-tbl" id="check-table"><thead><tr><th>항목</th><th>읽은 값</th><th>근거 문구 (원문)</th><th>읽은 방법</th></tr></thead><tbody>' +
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

  // ------------------------------------------------------------ 그리기
  function render() {
    var sel = current(), tab = currentTab(sel);
    var tabs = TABS.filter(function (t) { return t[0] !== "draft" || D.drafts[sel.id]; });
    var h = '<div class="gosi-head"><h2>고시</h2><p class="lead">토지이음에 올라온 대구시·남구 고시 ' + fmt(D.gosi.length) + "건 가운데 구역을 확인한 고시만 남구 건물에 닿는 수를 셉니다.</p></div>";
    h += '<div class="gosi-grid"><aside class="gosi-side" aria-label="고시 목록">' + listHtml(sel) + "</aside>" +
      '<section class="gosi-detail">' + verdictHtml(sel) +
      '<div class="tabs-bar" role="tablist" id="tabs-bar">' + tabs.map(function (t) {
        return '<button type="button" role="tab" data-tab="' + t[0] + '" aria-selected="' + (t[0] === tab) + '" aria-controls="tab-panel">' + t[1] + "</button>";
      }).join("") + "</div>" +
      '<div id="tab-panel" role="tabpanel">' + (tab === "check" ? checkHtml(sel) : tab === "draft" ? draftHtml(sel) : summaryHtml(sel)) + "</div></section></div>";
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
    var a = e.target.closest && e.target.closest("a[href^='?gosi=']");
    if (!a || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    history.pushState(null, "", a.getAttribute("href"));
    render();
    window.scrollTo(0, 0);
  });
  window.addEventListener("popstate", render);

  // 둘러보기(tour.js)가 탭을 바꿀 때 쓴다
  window.MirichaeGosi = { showTab: function (t) { if (D.gosi) showTab(t); }, ready: null };
  window.MirichaeGosi.ready = Promise.all([getJSON("data/namgu/gosi.json"), getJSON("data/namgu/drafts.json")]).then(function (r) {
    D.gosi = r[0]; D.drafts = r[1];
    document.getElementById("hdr-gosi").textContent = fmt(D.gosi.length);
    render();
  }).catch(function (e) { $view.innerHTML = "<p>자료를 불러오지 못했습니다: " + esc(e.message) + "</p>"; });
})();
