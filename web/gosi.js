/*
 * 미리채 — 고시 화면 (대구시·남구 고시 39건)
 *
 * 왼쪽: 고시 목록 (구역을 확인한 시범 고시가 위, 대표 사례 먼저)
 * 오른쪽: 고시 상세 · AI가 읽은 값의 원문 대조 표 · 반영 대기 안내 · 구역 판정 건수 · 3D 지도 연결 · 검토서 초안(#draft)과 문장별 근거 표
 * 데이터: data/namgu/{gosi,drafts,numbers}.json (collect/build_namgu_web.js). 키 없이 동작한다.
 * 화면 표시는 실제 처리 방식대로: 「AI 읽음 · 원문 대조 통과」 「AI 초안 · 자동 검사 통과」, 생성일.
 */
(function () {
  "use strict";

  var $view = document.getElementById("view");
  var D = {};
  var FIELD = { zone_name: "구역명", change_type: "변경 종류", rep_jibun: "대표 지번" };
  var SRC_TAG = { "교차 일치": "done", AI: "check", 규칙: "wait" };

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

  function current() {
    var m = location.search.match(/[?&]gosi=(\d+)/);
    return (m && byId(m[1])) || rep() || D.gosi[0];
  }

  function render() {
    var sel = current();
    var list = D.gosi.slice().sort(function (a, b) {
      if ((a.status === "판정") !== (b.status === "판정")) return a.status === "판정" ? -1 : 1;
      if ((a.role === "대표") !== (b.role === "대표")) return a.role === "대표" ? -1 : 1;
      return a.date < b.date ? 1 : -1;
    });
    var h = '<p class="eyebrow">건축과 · 고시 검토</p><h2>고시</h2><p class="lead">토지이음에 올라온 대구시·남구 고시 ' + fmt(D.gosi.length) +
      "건입니다. 구역을 확인한 시범 고시 " + fmt(list.filter(function (g) { return g.status === "판정"; }).length) + "건만 남구 건물 판정을 합니다.</p>";
    h += '<div class="gosi-grid"><aside class="gosi-side card" style="padding:0"><ul class="gosi-list">' + list.map(function (g) {
      return '<li><a href="?gosi=' + g.id + '"' + (g.id === sel.id ? ' aria-current="true"' : "") + ">" + esc(g.zone || g.title) +
        (g.role ? ' <span class="tag' + (g.role === "대표" ? " done" : "") + '">' + esc(g.role) + "</span>" : "") +
        '<span class="meta">' + esc(label(g)) + " · " + esc(g.date) + " · " + esc(g.change) + (!g.zone && g.zone_ai ? " · AI 구역명 " + esc(g.zone_ai) : "") +
        (g.status === "판정" ? " · 대상 " + fmt(g.counts.대상) + "동" : " · 판정 전") + "</span></a></li>";
    }).join("") + '</ul></aside><section class="gosi-detail">' + detail(sel) + "</section></div>";
    $view.innerHTML = h;
    bind(sel);
    if (location.hash === "#draft") { var d = document.getElementById("draft"); if (d) d.scrollIntoView(); }
  }

  function detail(g) {
    var h = '<article class="card"><p class="eyebrow" style="margin:0">' + esc(g.kind) + "</p><h2>" + esc(g.title) + "</h2>" +
      '<p style="margin:0 0 8px"><span class="tag" title="고시 변경 종류">' + esc(g.change) + "</span> " +
      (g.role ? '<span class="tag' + (g.role === "대표" ? " done" : "") + '">' + esc(g.role) + " 사례</span> " : "") +
      (g.pending ? '<span class="tag wait crit" title="구역 도형 고시일이 이번 고시보다 이릅니다">반영 대기</span>' : "") + "</p>" +
      '<table class="facts-tbl"><tbody><tr><th>고시번호</th><td>' + esc(g.no) + "</td></tr><tr><th>고시일</th><td class=\"num\">" + esc(g.date) +
      "</td></tr><tr><th>담당기관</th><td>" + esc(g.org) + '</td></tr><tr><th>원문</th><td><a href="' + esc(g.link) + '" target="_blank" rel="noopener">토지이음에서 원문 보기 ↗</a>' +
      '<div class="muted small">열리지 않으면 토지이음(eum.go.kr) 고시정보에서 고시번호로 검색하세요.</div></td></tr></tbody></table></article>';

    // AI가 읽은 값 (원문 대조 표)
    if (g.read) {
      var r = g.read;
      h += '<article class="card" data-tour="gosi-extract"><h3 style="margin-top:0">고시 글에서 읽은 내용 <span class="tag done">' + esc(r.label) + "</span></h3>" +
        '<p class="muted small" style="margin:0 0 8px">' + esc(r.model) + " · 읽은 날 " + esc(r.read_at || r.generated_at) +
        " · 근거 문구가 원문에 그대로 있는 값만 남겼습니다" + (r.rejected ? " (원문 대조에서 뺀 값 " + fmt(r.rejected) + "개)" : "") + ".</p>" +
        '<div class="table-wrap"><table class="dt"><thead><tr><th>항목</th><th>읽은 값</th><th>근거 문구 (원문)</th><th>출처</th><th>대조</th></tr></thead><tbody>' +
        ["zone_name", "change_type", "rep_jibun"].map(function (k) {
          var v = r.fields[k];
          if (!v) return "<tr><td>" + FIELD[k] + '</td><td colspan="4" class="muted">원문에서 확인하지 못함</td></tr>';
          return "<tr><td>" + FIELD[k] + "</td><td>" + esc(v.value) + '</td><td class="small">' + esc(v.evidence) + "</td>" +
            '<td><span class="tag src-tag ' + (SRC_TAG[v.source] || "") + '" title="' + (v.source === "교차 일치" ? "규칙 읽기와 AI 읽기가 같은 값" : v.source === "AI" ? "AI만 읽은 값 (원문 대조 통과)" : "규칙으로만 읽은 값") + '">' + esc(v.source) + "</span></td>" +
            '<td><span class="tag done">통과</span></td></tr>';
        }).join("") + "</tbody></table></div>";
      if (g.extract) {
        var extra = g.extract.filter(function (e) { return e.field === "이전 고시" || e.field === "근거 법령" || e.field === "구역 면적(㎡)"; });
        if (extra.length) h += '<h4 style="margin:14px 0 6px">규칙으로 더 읽은 내용</h4><div class="table-wrap"><table class="dt"><tbody>' +
          extra.map(function (e) { return "<tr><td>" + esc(e.field) + "</td><td>" + esc(e.value) + '</td><td class="small">' + esc(e.evidence) + '</td><td><span class="tag ' + (e.check ? "done" : "wait") + '">' + (e.check ? "통과" : "보류") + "</span></td></tr>"; }).join("") +
          "</tbody></table></div>";
      }
      h += "</article>";
    }

    if (g.status !== "판정") {
      h += '<div class="note-box">이 고시는 구역 자료(지번 목록·구역 도형)를 아직 확보하지 않아 남구 건물 판정을 하지 않았습니다. 대표 지번만으로는 판정하지 않습니다(PARCEL_RANGE).</div>';
    } else {
      h += '<article class="card"><h3 style="margin-top:0">구역 판정</h3><div class="mini-kpis">' +
        '<div class="kpi"><div class="label">대상 건물</div><div class="value t">' + fmt(g.counts.대상) + '동</div><div class="sub">두 기준 모두 해당</div></div>' +
        '<div class="kpi"><div class="label">확인 필요 건물</div><div class="value n">' + fmt(g.counts.경계선) + '동</div><div class="sub">두 기준 중 하나만</div></div>' +
        '<div class="kpi"><div class="label">대상 필지</div><div class="value">' + fmt(g.parcels.대상) + '</div><div class="sub">확인 필요 ' + fmt(g.parcels.확인필요) + "필지</div></div>" +
        '<div class="kpi"><div class="label">30년 이상</div><div class="value">' + (g.old30.pct == null ? "-" : g.old30.pct + "%") + '</div><div class="sub">사용승인일 있는 ' + fmt(g.old30.known) + "동 중 " + fmt(g.old30.count) + "동</div></div></div>" +
        '<p class="small" style="margin:0">고시문에 지번조서가 없어 대표 지번만 있습니다. 구역은 ① 필지별 토지이용계획의 정비구역 속성, ② 브이월드 구역 도형(' + esc(g.zone_kind) + "구역)으로 확인했습니다. 두 기준이 모두 맞으면 대상, 하나만 맞으면 확인 필요입니다.</p>";
      if (g.pending) h += '<div class="note-box" style="margin-top:10px"><b>반영 대기</b> · 구역 도형은 ' + esc(g.zone_gosi_date) + " 고시 기준입니다. 이번 고시(" + esc(g.date) + ")의 변경이 도형에 아직 반영되지 않았을 수 있습니다.</div>";
      if (g.mismatch && g.mismatch.length) h += '<h4 style="margin:14px 0 6px">두 기준이 다른 필지</h4><div class="table-wrap"><table class="dt"><thead><tr><th>지번</th><th>이유</th><th>설명</th></tr></thead><tbody>' +
        g.mismatch.map(function (m) { return '<tr><td class="num">' + esc(m.jibun) + "</td><td>" + esc(m.reason) + '</td><td class="small">' + esc(m.note) + "</td></tr>"; }).join("") + "</tbody></table></div>";
      h += '<div class="btns" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><a class="btn" href="index.html?gosi=' + g.id + '">3D 지도에서 보기</a><a class="btn ghost" href="#draft">검토서 초안</a></div></article>';
      h += draftHtml(g);
    }
    if (g.body) h += '<details class="card"><summary>고시 본문 (토지이음 상세, ' + esc(g.body.fetched_at) + ' 받음)</summary><div class="quote body-quote">' + esc(g.body.text) + "</div></details>";
    return h;
  }

  function draftHtml(g) {
    var d = D.drafts[g.id];
    if (!d) return "";
    var inputs = [g.source.text, g.no, g.date];
    var checks = d.sentences.map(function (s) { return NamguCheck.compare(s.text, inputs.concat(s.evidence.map(function (e) { return e.text; }))); });
    var pass = checks.every(function (c) { return c.pass; });
    var isAi = d.status === "AI 초안";
    var h = '<article class="card" id="draft" data-tour="draft"><h3 style="margin-top:0">검토서 초안 ' +
      (pass ? '<span class="tag done">' + esc(isAi ? "AI 초안 · 자동 검사 통과" : "기본 문장 · 자동 검사 통과") + "</span>" : '<span class="tag wait crit">검사 탈락 · 담당자 확인 필요</span>') + "</h3>" +
      '<p class="muted small" style="margin:0 0 8px">' + (isAi ? esc(d.model) + " · 초안 생성일 " + esc(d.generated_at) + " · 개조식" : esc(d.method)) +
      " · 입력에 없던 숫자 " + checks.reduce(function (a, c) { return a + c.missing.length; }, 0) + "개</p>";
    h += '<div class="draft-body"><p style="margin:0 0 6px"><b>' + esc(d.title) + "</b></p>";
    var open = false;
    d.sentences.forEach(function (s, k) {
      if (s.h) { if (open) h += "</ul>"; h += '<p class="sec">' + esc(s.h) + "</p><ul>"; open = true; }
      else if (!open) { h += "<ul>"; open = true; }
      h += '<li class="' + (checks[k].pass ? "" : "fail") + '">' + esc(s.text) + "</li>";
    });
    if (open) h += "</ul>";
    h += '<p class="draft-foot">' + esc(d.footer) + "</p></div>";
    h += '<div class="btns no-print" style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0"><button class="btn" type="button" id="btn-hwpx">한글(HWPX) 내려받기</button><button class="btn ghost" type="button" id="btn-print">인쇄</button></div>';
    h += '<h4 style="margin:14px 0 6px">문장별 근거</h4><div class="table-wrap"><table class="dt"><thead><tr><th>줄</th><th>근거</th><th>검사</th></tr></thead><tbody>' +
      d.sentences.map(function (s, k) {
        return '<tr><td class="small">' + esc(s.text) + '</td><td class="small">' + s.evidence.map(function (e) {
          return '<span class="tag">' + esc((e.id ? e.id + " " : "") + e.kind) + "</span> " + esc(e.text);
        }).join("<br>") + "</td><td>" + (checks[k].pass ? '<span class="tag done">통과</span>' : '<span class="tag wait crit">없는 값 ' + esc(checks[k].missing.join(", ")) + "</span>") + "</td></tr>";
      }).join("") + "</tbody></table></div></article>";
    return h;
  }

  function bind(g) {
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

  Promise.all([getJSON("data/namgu/gosi.json"), getJSON("data/namgu/drafts.json")]).then(function (r) {
    D.gosi = r[0]; D.drafts = r[1];
    document.getElementById("hdr-gosi").textContent = fmt(D.gosi.length);
    render();
  }).catch(function (e) { $view.innerHTML = "<p>자료를 불러오지 못했습니다: " + esc(e.message) + "</p>"; });
})();
