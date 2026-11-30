/*
 * 미리채 남구판 · 화면
 *
 * 화면(WF): weekly 주간 보고 · gosi 고시 · bill 법안 · map 지도(+건물 카드) · draft 검토서 · dong 동별 요약 · std 산정 기준
 * 주소창 상태(NAV-02): ?tab=&gosi=&bill=&bld=  → 공유 링크로 같은 화면
 * 데이터: web/data/namgu/*.json (collect/build_namgu_web.js 가 만든 정적 파일). 키 없이 동작한다.
 * 숫자는 모두 데이터 파일에서 읽는다. 화면에서 지어낸 숫자는 없다.
 */
(function () {
  "use strict";

  var DATA = "../data/namgu/";
  var MAPLIBRE = "https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl";
  var EMDS = ["대명동", "봉덕동", "이천동"];
  var EMD_CODE = { "2720010100": "이천동", "2720010200": "봉덕동", "2720010300": "대명동" };
  var ST = { T: "대상", B: "경계선", X: "판정불가", ".": "비대상" };
  var COLOR = { 대상: "#C1121F", 경계선: "#F4A300", 비대상: "#BFC5CC", 판정불가: "#FFFFFF" };

  var D = {};            // numbers, meta, gosi, bills, judge, drafts
  var B = null;          // buildings.min.json (지도·건물 카드에서만 받음)
  var bIndex = null;     // 건물 id → 순번
  var state = {};
  var view = document.getElementById("view");

  // ------------------------------------------------------------ 도우미
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmt(n) { return n == null || n === "" ? "-" : Number(n).toLocaleString("ko-KR"); }
  function dot(d) { return d ? String(d).replace(/-/g, ".") : ""; }
  function ymd(s) { s = String(s || ""); return s.length === 8 ? s.slice(0, 4) + "." + s.slice(4, 6) + "." + s.slice(6) : s; }
  function getJSON(name) {
    return fetch(DATA + name).then(function (r) {
      if (!r.ok) throw new Error(name + " 불러오기 실패 (" + r.status + ")");
      return r.json();
    });
  }
  function link(params) {
    var q = Object.keys(params).filter(function (k) { return params[k] != null && params[k] !== ""; })
      .map(function (k) { return k + "=" + encodeURIComponent(params[k]); }).join("&");
    return "?" + q;
  }
  function cnt(n, cls) { return '<span class="num ' + (cls || "") + '">' + fmt(n) + "</span>"; }
  function gosiById(id) { return D.gosi.filter(function (g) { return g.id === id; })[0]; }
  function billById(id) { return D.bills.filter(function (b) { return b.id === id; })[0]; }
  function rep() { return D.gosi.filter(function (g) { return g.role === "대표"; })[0]; }
  function judged() { return D.gosi.filter(function (g) { return g.status === "판정"; }); }
  function itemLabel(it) { return it.no ? it.no.replace("대구광역시 ", "") : "의안 " + it.id; }

  /** BR-R1: 남구 대상 건물 수 내림차순 → 일자 최신순 → 번호 */
  function byImpact(a, b) {
    var ca = a.counts ? a.counts.대상 : -1, cb = b.counts ? b.counts.대상 : -1;
    if (cb !== ca) return cb - ca;
    if ((b.date || "") !== (a.date || "")) return (b.date || "") < (a.date || "") ? -1 : 1;
    return String(a.no || a.id) < String(b.no || b.id) ? -1 : 1;
  }

  function badgeRole(g) {
    return g.role === "대표" ? '<span class="badge accent">대표 사례</span>' : g.role === "보조" ? '<span class="badge">보조 사례</span>' : "";
  }
  function badgePending(g) {
    return g.pending ? '<span class="badge warn" title="구역 도형 고시일이 이번 고시보다 이릅니다">반영 대기</span>' : "";
  }

  // ------------------------------------------------------------ 라우터
  function readState() {
    var p = new URLSearchParams(location.search);
    state = { tab: p.get("tab") || (p.get("bld") ? "map" : p.get("gosi") ? "gosi" : p.get("bill") ? "bill" : "weekly"),
      gosi: p.get("gosi") || "", bill: p.get("bill") || "", bld: p.get("bld") || "" };
  }
  function go(href, replace) {
    history[replace ? "replaceState" : "pushState"](null, "", href);
    readState();
    render();
  }
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href^='?']");
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || a.target) return;
    e.preventDefault();
    var more = document.querySelector(".more");
    if (more) more.open = false;
    go(a.getAttribute("href"));
  });
  window.addEventListener("popstate", function () { readState(); render(); });

  function markNav() {
    var tab = state.tab === "draft" ? "gosi" : state.tab;
    document.querySelectorAll("[data-nav]").forEach(function (a) {
      if (a.classList.contains("brand") || a.classList.contains("help")) return;
      if (a.getAttribute("data-nav") === tab) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
  }

  function render() {
    markNav();
    document.body.classList.toggle("on-map", state.tab === "map");
    view.className = state.tab === "map" ? "full" : "";
    var fn = { weekly: vWeekly, gosi: vGosi, bill: vBill, map: vMap, draft: vDraft, dong: vDong, std: vStd }[state.tab] || vWeekly;
    try { fn(); } catch (err) { view.innerHTML = '<div class="notice">화면을 그리지 못했습니다: ' + esc(err.message) + "</div>"; console.error(err); }
    if (state.tab !== "map") window.scrollTo(0, 0);
  }

  // ------------------------------------------------------------ WF1 주간 보고
  function vWeekly() {
    var n = D.numbers, m = D.meta;
    var base = m.base_date;
    // 기준일 포함 7일. 시간대에 따라 하루 밀리지 않게 UTC 로 계산
    var bp = base.split("-").map(Number), from = new Date(Date.UTC(bp[0], bp[1] - 1, bp[2] - 6));
    var fromS = from.toISOString().slice(0, 10);
    var newGosi = D.gosi.filter(function (g) { return g.date >= fromS && g.date <= base; });
    var newBills = (m.recent_bills || []).filter(function (b) { return b.added >= fromS && b.added <= base; });
    var rows = judged().concat(D.bills).slice().sort(byImpact);
    var pending = D.gosi.filter(function (g) { return g.status !== "판정"; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; });

    var h = "";
    h += '<h1>주간 영향 보고</h1><p class="lead">기준일 ' + dot(base) + " · 지난 7일(" + dot(fromS) + "~" + dot(base) + ")에 새로 나온 고시·법안과, 남구 건물에 닿는 항목을 영향 큰 순서로 보여 줍니다.</p>";
    h += '<div class="stats">' +
      '<div class="stat"><b>' + fmt(n.buildings.total) + '</b><span>남구 건물 (동)</span></div>' +
      '<div class="stat"><b>' + fmt(n.gosi.total) + '</b><span>남구 관련 고시 (' + dot(n.gosi.from).slice(0, 7) + "~" + dot(n.gosi.to).slice(0, 7) + ")</span></div>" +
      '<div class="stat"><b>' + fmt(judged().length) + '</b><span>구역을 확인해 판정한 고시</span></div>' +
      '<div class="stat"><b>' + fmt(D.bills.length) + '</b><span>기준을 뽑아 판정한 법안</span></div></div>';

    h += "<h2>지난 7일 새 항목</h2>";
    if (!newGosi.length && !newBills.length) {
      h += '<p class="notice info">지난주 새 항목 없음. 아래에 최근 고시 5건을 보여 줍니다.</p>' + listGosiShort(pending.slice(0, 5));
    } else {
      h += '<div class="table-wrap"><table><thead><tr><th class="hide-sm">구분</th><th>제목</th><th class="hide-sm">일자</th><th class="n">대상</th><th class="n">경계선</th><th class="n hide-sm">판정불가</th></tr></thead><tbody>';
      if (!newGosi.length) h += '<tr><td class="hide-sm">고시</td><td colspan="5" class="muted">지난주 새 고시 없음 (가장 최근 고시 ' + dot(m.gosi_latest) + ")</td></tr>";
      newGosi.forEach(function (g) { h += rowOf(g); });
      newBills.forEach(function (b) {
        var j = billById(b.id);
        h += j ? rowOf(j) : '<tr><td class="small hide-sm">국회 법안</td><td>' + esc(b.name) + ' <span class="badge">기준 미추출</span><span class="meta small muted"> 국회 법안 · ' + dot(b.added) +
          '</span></td><td class="num hide-sm">' + dot(b.added) + '</td><td class="n muted" colspan="3">판정 전</td></tr>';
      });
      h += "</tbody></table></div>";
    }

    h += '<h2>남구 영향 순</h2><p class="sort-note">정렬: 남구 대상 건물 수 많은 순 → 일자 최신순 → 번호 순. 행을 누르면 상세로 갑니다.</p>';
    h += '<div class="table-wrap" data-tour="weekly"><table><thead><tr><th class="hide-sm">구분</th><th>제목</th><th class="hide-sm">일자</th><th class="n">대상</th><th class="n">경계선</th><th class="n hide-sm">판정불가</th></tr></thead><tbody>';
    rows.forEach(function (it) { h += rowOf(it); });
    h += "</tbody></table></div>";
    h += '<details class="fold"><summary>구역을 아직 확보하지 않은 고시 ' + fmt(pending.length) + '건 (판정 전)</summary>' + listGosiShort(pending) + "</details>";
    view.innerHTML = h;
    view.querySelectorAll("tr.row-link").forEach(function (tr) {
      tr.addEventListener("click", function (e) { if (!e.target.closest("a")) go(tr.getAttribute("data-href")); });
    });
  }
  function rowOf(it) {
    var isG = !!it.no, href = isG ? link({ tab: "gosi", gosi: it.id }) : link({ tab: "bill", bill: it.id });
    var kind = isG ? it.kind : "국회 법안";
    var title = isG ? (it.zone || it.title) : it.title;
    var c = it.counts || {};
    return '<tr class="row-link" data-href="' + href + '"><td class="small hide-sm">' + esc(kind) + "</td><td><a href=\"" + href + '">' + esc(title) + "</a> " +
      (isG ? badgeRole(it) + " " + badgePending(it) : "") + '<span class="meta small muted"> ' + esc(kind) + " · " + esc(itemLabel(it)) + "</span></td>" +
      '<td class="num hide-sm">' + dot(it.date) + "</td>" +
      '<td class="n">' + cnt(c.대상, c.대상 ? "c-target" : "") + '</td><td class="n">' + cnt(c.경계선, c.경계선 ? "c-near" : "") +
      '</td><td class="n hide-sm">' + cnt(c.판정불가, "c-unk") + "</td></tr>";
  }
  function listGosiShort(list) {
    return '<ul class="list card" style="padding:0">' + list.map(function (g) {
      return '<li><a href="' + link({ tab: "gosi", gosi: g.id }) + '">' + esc(g.title) + ' <span class="badge">' + esc(g.change) + "</span>" +
        '<span class="meta">' + esc(itemLabel(g)) + " · " + dot(g.date) + " · 판정 전 (구역 미확보)</span></a></li>";
    }).join("") + "</ul>";
  }

  // ------------------------------------------------------------ WF2 고시
  function vGosi() {
    var sel = state.gosi ? gosiById(state.gosi) : rep();
    var list = D.gosi.slice().sort(function (a, b) {
      if ((a.status === "판정") !== (b.status === "판정")) return a.status === "판정" ? -1 : 1;
      if ((a.role === "대표") !== (b.role === "대표")) return a.role === "대표" ? -1 : 1;
      return a.date < b.date ? 1 : -1;
    });
    var h = '<h1>고시</h1><p class="lead">토지이음에 올라온 대구시·남구 고시 ' + fmt(D.numbers.gosi.total) + "건. 구역을 확인한 시범 고시 " + fmt(judged().length) + "건만 건물 판정을 합니다.</p>";
    h += '<div class="grid2"><div class="card" style="padding:0"><ul class="list">' + list.map(function (g) {
      return '<li><a href="' + link({ tab: "gosi", gosi: g.id }) + '"' + (sel && sel.id === g.id ? ' aria-current="true"' : "") + ">" +
        esc(g.zone || g.title) + " " + badgeRole(g) + '<span class="meta">' + esc(itemLabel(g)) + " · " + dot(g.date) + " · " + esc(g.change) +
        (g.status === "판정" ? " · 대상 " + fmt(g.counts.대상) + "동" : " · 판정 전") + "</span></a></li>";
    }).join("") + '</ul></div><div class="detail-first">' + (sel ? gosiDetail(sel) : '<div class="card empty">왼쪽에서 고시를 고르세요.</div>') + "</div></div>";
    view.innerHTML = h;
  }

  function gosiDetail(g) {
    var h = '<article class="card"><p class="small muted" style="margin:0">' + esc(g.kind) + "</p>";
    h += '<h2 style="margin-top:2px">' + esc(g.title) + "</h2>";
    h += '<p><span class="badge accent" title="고시 변경 종류">' + esc(g.change) + "</span> " + badgeRole(g) + " " + badgePending(g) + "</p>";
    h += '<dl class="kv"><dt>고시번호</dt><dd>' + esc(g.no) + "</dd><dt>고시일</dt><dd class=\"num\">" + dot(g.date) + "</dd><dt>담당기관</dt><dd>" + esc(g.org) +
      '</dd><dt>원문</dt><dd><a href="' + esc(g.link) + '" target="_blank" rel="noopener">토지이음에서 원문 보기</a>' +
      '<br><span class="small muted">열리지 않으면 토지이음(eum.go.kr) 고시정보에서 고시번호로 검색하세요.</span></dd></dl></article>';
    if (g.status !== "판정") {
      h += '<div class="notice">이 고시는 구역 자료(지번 목록·구역 도형)를 아직 확보하지 않아 건물 판정을 하지 않았습니다. 원문의 지형도면으로 확인해 주세요.</div>';
      return h;
    }
    var d = D.drafts[g.id];
    h += '<div class="stats"><div class="stat"><b class="c-target">' + fmt(g.counts.대상) + '</b><span>대상 건물 (동)</span></div>' +
      '<div class="stat"><b class="c-near">' + fmt(g.counts.경계선) + '</b><span>확인 필요 건물 (경계선 색)</span></div>' +
      '<div class="stat"><b>' + fmt(g.parcels.대상) + '</b><span>대상 필지</span></div>' +
      '<div class="stat"><b>' + (g.old30.pct == null ? "-" : g.old30.pct + "%") + '</b><span>대상 건물 중 30년 이상 (사용승인일 있는 ' + fmt(g.old30.known) + "동 중)</span></div></div>";
    if (g.pending) {
      h += '<div class="notice"><b>반영 대기</b> · 구역 도형은 ' + dot(g.zone_gosi_date) + " 고시 기준입니다. 이번 고시(" + dot(g.date) + ")의 변경이 도형에 아직 반영되지 않았을 수 있습니다.</div>";
    }
    h += '<div class="btns"><a class="btn primary" href="' + link({ tab: "map", gosi: g.id }) + '">지도에서 보기</a>' +
      '<a class="btn" href="' + link({ tab: "draft", gosi: g.id }) + '">검토서 초안</a></div>';
    h += '<section class="card" data-tour="gosi-extract"><h3 style="margin-top:0">고시 글에서 읽은 내용 ' +
      (g.extract_pass ? '<span class="badge ok">원문 대조 통과</span>' : '<span class="badge warn">원문 대조 실패, 담당자 확인 필요</span>') + "</h3>" +
      '<p class="small muted">규칙으로 읽었습니다(AI 보완 없음). 근거 문구가 원문에 그대로 있는 것만 씁니다.</p>' +
      '<div class="table-wrap"><table><thead><tr><th>항목</th><th>읽은 값</th><th>근거 문구 (원문)</th><th>대조</th></tr></thead><tbody>' +
      g.extract.map(function (e) {
        return "<tr><td>" + esc(e.field) + "</td><td>" + esc(e.value) + (e.flag ? ' <span class="badge flag" title="지번 범위만 있어 지번으로는 판정 불가">' + esc(e.flag) + "</span>" : "") +
          '</td><td class="small">' + esc(e.evidence) + "</td><td>" + (e.check ? '<span class="badge ok">통과</span>' : '<span class="badge warn">보류</span>') + "</td></tr>";
      }).join("") + "</tbody></table></div>" +
      '<p class="small">고시문에는 지번조서가 없고 대표 지번(「○○번지 일원」)만 있습니다. 그래서 구역은 <b>① 필지별 토지이용계획의 정비구역 속성</b>과 <b>② 브이월드 구역 도형</b>(' + esc(g.zone_kind) + "구역)으로 확인했습니다. 두 기준이 모두 맞으면 대상, 하나만 맞으면 확인 필요입니다.</p></section>";
    if (g.mismatch && g.mismatch.length) {
      h += '<section class="card"><h3 style="margin-top:0">두 기준이 다른 필지 ' + fmt(g.mismatch.length) + '곳</h3><div class="table-wrap"><table><thead><tr><th>지번</th><th>이유</th><th>설명</th></tr></thead><tbody>' +
        g.mismatch.map(function (r) { return "<tr><td class=\"num\">" + esc(r.jibun) + "</td><td>" + esc(r.reason) + '</td><td class="small">' + esc(r.note) + "</td></tr>"; }).join("") + "</tbody></table></div></section>";
    }
    h += '<details class="card fold"><summary>원문 발췌 (' + esc(g.source.label) + ')</summary><blockquote class="quote">' + esc(g.source.text).replace(/\n/g, "<br>") + "</blockquote></details>";
    return h;
  }

  // ------------------------------------------------------------ WF2 법안
  var RULE_ORDER = ["용도", "연면적", "층수", "세대수", "사용승인"];
  function ruleText(rule) {
    var out = [];
    RULE_ORDER.forEach(function (k) {
      var r = rule[k];
      if (!r) return;
      if (k === "용도") out.push("용도: " + r.map(function (c) { return Judge.useName(c); }).join(", "));
      else if (k === "사용승인") out.push("사용승인: " + dot(r.before) + " 이전");
      else {
        var unit = k === "연면적" ? "㎡" : k === "층수" ? "층" : "세대";
        out.push(k + ": " + (r.min != null ? fmt(r.min) + unit + " 이상" : "") + (r.max != null ? " " + fmt(r.max) + unit + " 이하" : ""));
      }
    });
    if (rule.위임 && rule.위임.length) out.push("시행령 위임: " + rule.위임.join("·"));
    return out;
  }
  function vBill() {
    var sel = state.bill ? billById(state.bill) : null;
    var list = D.bills.slice().sort(function (a, b) {
      return (b.counts.대상 - a.counts.대상) || (Judge.stageRank(a.stage) - Judge.stageRank(b.stage));
    });
    var hit = list.filter(function (b) { return b.counts.대상 > 0 || b.counts.경계선 > 0; });
    var zero = list.filter(function (b) { return !(b.counts.대상 > 0 || b.counts.경계선 > 0); });
    var h = '<h1>법안</h1><p class="lead">앞으로 올 변화 예보입니다. 국회 계류 법안 ' + fmt(D.meta.bills_total) + "건 중 적용 기준을 뽑은 " + fmt(D.bills.length) +
      "건을 남구 건물에 그대로 적용했습니다. 정렬: 남구 대상 건물 수 많은 순 → 심사 단계가 앞선 순.</p>";
    h += '<div class="grid2"><div class="card" style="padding:0"><ul class="list">' + hit.map(billLi(sel)).join("") + "</ul>" +
      '<details class="fold" style="padding:0 12px 8px"><summary>남구 해당 없음 ' + fmt(zero.length) + "건</summary><ul class=\"list\">" + zero.map(billLi(sel)).join("") + "</ul></details>" +
      '<p class="small muted" style="padding:0 12px 10px">기준 미추출 ' + fmt(D.meta.bills_total - D.bills.length) + "건은 판정하지 않았습니다.</p></div><div class=\"detail-first\">" +
      (sel ? billDetail(sel) : '<div class="card empty">왼쪽에서 법안을 고르세요.</div>') + "</div></div>";
    view.innerHTML = h;
  }
  function billLi(sel) {
    return function (b) {
      return '<li><a href="' + link({ tab: "bill", bill: b.id }) + '"' + (sel && sel.id === b.id ? ' aria-current="true"' : "") + ">" + esc(b.title) +
        '<span class="meta">' + esc(b.stage || "단계 정보 없음") + " · 대상 " + fmt(b.counts.대상) + "동 · 경계선 " + fmt(b.counts.경계선) + "동</span></a></li>";
    };
  }
  function billDetail(b) {
    var src = b.method.indexOf("AI") >= 0 ? "AI 보완 (원문 대조 통과)" : "규칙·사람 추출";
    var h = '<article class="card" data-tour="bill-criteria"><p class="small muted" style="margin:0">국회 법안 · 의안 ' + esc(b.id) + " · " + esc(b.committee) + "</p>";
    h += '<h2 style="margin-top:2px">' + esc(b.title) + "</h2><p class=\"small muted\">" + esc(b.name) + "</p>";
    h += '<p><span class="badge">' + esc(b.stage || "단계 정보 없음") + "</span> " +
      '<span class="badge accent" title="기준을 뽑은 방법">출처: ' + esc(src) + "</span> " +
      (b.cross === "교차 확인됨" ? '<span class="badge ok flag" title="규칙·AI·팀원 AI가 같은 값">CROSS_OK 교차 확인됨</span> ' : "") +
      (b.delegated ? '<span class="badge warn flag" title="기준 일부를 시행령에 넘김">DELEGATED 시행령 위임</span>' : "") + "</p>";
    h += "<h3>적용 기준</h3><ul>" + ruleText(b.rule).map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul>";
    if (b.source_text) h += '<blockquote class="quote">' + esc(b.source_text) + "</blockquote>";
    if (b.rule_note) h += '<p class="small muted">' + esc(b.rule_note) + "</p>";
    h += '<div class="stats"><div class="stat"><b class="c-target">' + fmt(b.counts.대상) + '</b><span>대상</span></div><div class="stat"><b class="c-near">' + fmt(b.counts.경계선) +
      '</b><span>경계선 (±10%, ±1년)</span></div><div class="stat"><b>' + fmt(b.counts.판정불가) + '</b><span>판정불가</span></div><div class="stat"><b>' + fmt(b.counts.비대상) + "</b><span>비대상</span></div></div>";
    h += '<div class="btns"><a class="btn primary" href="' + link({ tab: "map", bill: b.id }) + '">지도에서 보기</a>' +
      (b.link ? '<a class="btn" href="' + esc(b.link) + '" target="_blank" rel="noopener">의안 원문</a>' : "") + "</div></article>";
    return h;
  }

  // ------------------------------------------------------------ 건물 데이터
  function loadBuildings() {
    if (B) return Promise.resolve(B);
    return getJSON("buildings.min.json").then(function (g) {
      B = g;
      bIndex = {};
      g.features.forEach(function (f, i) { bIndex[f.properties.id] = i; f.id = i; });
      return B;
    });
  }
  function selected() {
    if (state.bill && billById(state.bill)) return { type: "bill", item: billById(state.bill) };
    var g = state.gosi ? gosiById(state.gosi) : null;
    if (g && g.status === "판정") return { type: "gosi", item: g };
    return { type: "gosi", item: rep() };
  }
  /** 건물 순번 → 상태 글자 (T/B/X/.) */
  function statusFn(sel) {
    if (sel.type === "bill") {
      var s = D.judge.b[sel.item.id];
      return function (i) { return s.charAt(i); };
    }
    var j = D.judge.g[sel.item.id], m = {};
    j.대상.forEach(function (i) { m[i] = "T"; });
    j.경계선.forEach(function (i) { m[i] = "B"; });
    j.판정불가.forEach(function (i) { m[i] = "X"; });
    return function (i) { return m[i] || "."; };
  }
  /** 이 건물에 걸린 고시·법안 (BLD-02) */
  function hitsOf(i) {
    var out = [];
    judged().forEach(function (g) {
      var j = D.judge.g[g.id], st = j.대상.indexOf(i) >= 0 ? "대상" : j.경계선.indexOf(i) >= 0 ? "경계선" : null;
      if (st) out.push({ type: "gosi", item: g, status: st, reason: j.reasons[i] || "" });
    });
    var p = B.features[i].properties;
    var props = { usability: p.main_purps_cd, totalarea: p.totarea, grnd_flr: p.grnd_flr, useapr_day: p.useapr_day, hhld_cnt: p.hhld_cnt };
    D.bills.forEach(function (b) {
      var c = D.judge.b[b.id].charAt(i);
      if (c === "T" || c === "B") out.push({ type: "bill", item: b, status: ST[c], reason: Judge.judge(props, b.rule).reason });
    });
    return out;
  }

  // ------------------------------------------------------------ WF3 지도 + WF4 건물 카드
  var map = null, mapReady = null, curSel = null, filt = { T: true, B: true, X: true };
  function loadMapLibre() {
    if (window.maplibregl) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var css = document.createElement("link");
      css.rel = "stylesheet"; css.href = MAPLIBRE + ".css";
      document.head.appendChild(css);
      var s = document.createElement("script");
      s.src = MAPLIBRE + ".js"; s.onload = resolve;
      s.onerror = function () { reject(new Error("지도 프로그램을 불러오지 못했습니다")); };
      document.head.appendChild(s);
    });
  }

  function vMap() {
    var sel = selected();
    var options = judged().map(function (g) { return { v: "gosi:" + g.id, t: (g.role ? "[" + g.role + "] " : "") + g.zone + " (" + itemLabel(g) + ")" }; })
      .concat(D.bills.filter(function (b) { return b.counts.대상 + b.counts.경계선 > 0; }).sort(byImpact)
        .map(function (b) { return { v: "bill:" + b.id, t: "법안 · " + b.title }; }));
    var cur = sel.type + ":" + sel.item.id;
    var h = '<div class="map-layout"><aside class="map-side">';
    h += '<label class="small muted" for="sel-item">무엇을 볼까요</label><select id="sel-item" class="btn" style="width:100%;font-weight:600">' +
      options.map(function (o) { return '<option value="' + esc(o.v) + '"' + (o.v === cur ? " selected" : "") + ">" + esc(o.t) + "</option>"; }).join("") + "</select>";
    h += '<div id="map-summary" style="margin-top:10px"></div>';
    h += '<fieldset class="filters" style="border:0;padding:0;margin:10px 0"><legend class="small muted">판정 보기</legend>' +
      '<label><input type="checkbox" data-f="T"' + (filt.T ? " checked" : "") + '> <span class="swatch sw-target"></span>대상 <b class="num" id="fc-T"></b></label>' +
      '<label><input type="checkbox" data-f="B"' + (filt.B ? " checked" : "") + '> <span class="swatch sw-near"></span>경계선 <b class="num" id="fc-B"></b></label>' +
      '<label><input type="checkbox" data-f="X"' + (filt.X ? " checked" : "") + '> <span class="swatch sw-unk"></span>판정불가 <b class="num" id="fc-X"></b></label></fieldset>';
    h += '<p class="small muted">건물을 누르면 건물 카드가 열립니다. 색이 없는 건물은 비대상입니다.</p>' +
      '<details class="fold" id="bld-list-wrap"><summary>대상 건물 목록 (키보드로 열기)</summary><ul class="list small" id="bld-list"></ul></details></aside>';
    h += '<div class="map-box"><div id="map" data-tour="map" role="region" aria-label="남구 건물 지도"></div>' +
      '<div class="map-msg" id="map-msg"></div>' +
      '<div class="legend" id="legend"><div><span class="swatch sw-target"></span>대상</div><div><span class="swatch sw-near"></span>경계선 · 확인 필요</div>' +
      '<div><span class="swatch sw-none"></span>비대상</div><div><span class="swatch sw-unk"></span>판정불가</div>' +
      '<div class="small muted" style="margin-top:4px">건물: 브이월드 건물통합정보 · 속성: 건축HUB 건축물대장 · 기준일 ' + dot(D.meta.base_date) + '<br>바탕지도 © OpenStreetMap 기여자</div></div>' +
      '<div id="bld-card" class="bld-card card" hidden data-tour="bld-card"></div></div></div>';
    view.innerHTML = h;
    map = null; cv = null;
    document.getElementById("sel-item").addEventListener("change", function (e) {
      var v = e.target.value.split(":");
      go(link(v[0] === "bill" ? { tab: "map", bill: v[1] } : { tab: "map", gosi: v[1] }), true);
    });
    view.querySelectorAll("[data-f]").forEach(function (c) {
      c.addEventListener("change", function () { filt[c.getAttribute("data-f")] = c.checked; paint(); });
    });
    var msg = document.getElementById("map-msg");
    msg.innerHTML = '<div class="notice info small">건물 23,296동을 불러오는 중입니다…</div>';
    // 지도 프로그램(MapLibre, 외부 주소)이 6초 안에 안 오면 바탕지도 없이 건물만 직접 그린다 (행정망·오프라인 대비)
    var libTry = Promise.race([loadMapLibre(), new Promise(function (res, rej) { setTimeout(function () { rej(new Error("timeout")); }, 6000); })])
      .then(function () { return null; }, function (e) { return e; });
    Promise.all([loadBuildings(), getJSON("dong.json"), getJSON("zones.json"), libTry]).then(function (r) {
      var dong = r[1], zones = r[2], err = r[3];
      if (state.tab !== "map") return;
      msg.innerHTML = "";
      curSel = sel;
      applyStatus(sel);
      // ?engine=canvas : 바탕지도 없이 건물만 바로 그리기 (행정망·캡처용)
      if (err || !window.maplibregl || /[?&]engine=canvas(&|$)/.test(location.search)) {
        engine = "canvas";
        msg.innerHTML = err || !window.maplibregl
          ? '<div class="notice small">바탕 지도를 불러오지 못해 동 경계와 건물만 표시합니다.</div>'
          : '<div class="notice info small">바탕지도 없이 동 경계와 건물만 표시하는 화면입니다.</div>';
        initCanvas(dong, zones, sel);
      } else {
        engine = "maplibre";
        initMap(dong, zones, sel);
      }
      summary(sel);
      listTargets();
      if (state.bld) openCard(state.bld);
    }).catch(function (e) { msg.innerHTML = '<div class="notice">' + esc(e.message) + "</div>"; });
  }

  /** 키보드로도 건물 카드를 열 수 있게 대상·경계선 건물 목록 (최대 200동) */
  function listTargets() {
    var ul = document.getElementById("bld-list");
    if (!ul) return;
    var out = [];
    B.features.forEach(function (ft, i) { if ((ft.properties.s === "T" || ft.properties.s === "B") && out.length < 200) out.push(i); });
    ul.innerHTML = out.length ? out.map(function (i) {
      var p = B.features[i].properties;
      return '<li><button type="button" data-bld="' + esc(p.id) + '">' + (p.s === "T" ? '<b class="c-target">대상</b>' : '<b class="c-near">경계선</b>') + " · " +
        esc(p.main_purps_cd ? Judge.useName(p.main_purps_cd) : "용도 정보 없음") + '<span class="meta">필지 ' + esc(p.pnu) + (p.useapr_day ? " · 사용승인 " + ymd(p.useapr_day) : "") + "</span></button></li>";
    }).join("") : '<li class="muted" style="padding:8px">해당 건물 없음</li>';
    ul.querySelectorAll("[data-bld]").forEach(function (b) {
      b.addEventListener("click", function () { openCard(b.getAttribute("data-bld"), true); focusOn(bIndex[b.getAttribute("data-bld")]); });
    });
  }

  // ------------------------------------------------------------ 바탕지도 없는 지도 (캔버스)
  var engine = "maplibre", cv = null;
  function initCanvas(dong, zones, sel) {
    var box = document.getElementById("map");
    box.innerHTML = '<canvas tabindex="0" aria-label="남구 건물 지도 (바탕지도 없음)"></canvas>' +
      '<div style="position:absolute;left:10px;top:10px;display:grid;gap:4px;z-index:2"><button class="btn" type="button" data-z="1" aria-label="확대">+</button><button class="btn" type="button" data-z="-1" aria-label="축소">−</button></div>';
    var canvas = box.querySelector("canvas");
    var lat0 = 35.84, kx = Math.cos(lat0 * Math.PI / 180);
    cv = { canvas: canvas, ctx: canvas.getContext("2d"), dong: dong, zones: zones, sel: -1, kx: kx, cx: 128.583 * kx, cy: -35.84, scale: 60000 };
    // 건물마다 투영 좌표와 범위를 미리 계산
    cv.polys = B.features.map(function (ft) {
      var rings = [], minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
      (ft.geometry.type === "Polygon" ? [ft.geometry.coordinates] : ft.geometry.coordinates).forEach(function (poly) {
        poly.forEach(function (ring) {
          var r = ring.map(function (c) { var x = c[0] * kx, y = -c[1]; minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); return [x, y]; });
          rings.push(r);
        });
      });
      return { rings: rings, bb: [minx, miny, maxx, maxy] };
    });
    function size() {
      var r = box.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      canvas.width = r.width * dpr; canvas.height = r.height * dpr;
      canvas.style.width = r.width + "px"; canvas.style.height = r.height + "px";
      cv.w = r.width; cv.h = r.height; cv.dpr = dpr;
    }
    size();
    window.addEventListener("resize", function () { if (cv && cv.canvas === canvas) { size(); drawCanvas(); } });
    var drag = null;
    canvas.addEventListener("pointerdown", function (e) { drag = { x: e.clientX, y: e.clientY, cx: cv.cx, cy: cv.cy, moved: false }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener("pointermove", function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      cv.cx = drag.cx - dx / cv.scale; cv.cy = drag.cy - dy / cv.scale;
      drawCanvas();
    });
    canvas.addEventListener("pointerup", function (e) {
      var d = drag; drag = null;
      if (d && !d.moved) {
        var r = canvas.getBoundingClientRect();
        var i = pick(cv.cx + (e.clientX - r.left - cv.w / 2) / cv.scale, cv.cy + (e.clientY - r.top - cv.h / 2) / cv.scale);
        if (i >= 0) openCard(B.features[i].properties.id, true);
      }
    });
    canvas.addEventListener("wheel", function (e) { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.4 : 1 / 1.4); }, { passive: false });
    box.querySelectorAll("[data-z]").forEach(function (b) { b.addEventListener("click", function () { zoomBy(b.getAttribute("data-z") === "1" ? 1.6 : 1 / 1.6); }); });
    fitTo(sel);
    drawCanvas();
  }
  function zoomBy(f) { cv.scale = Math.max(3000, Math.min(2000000, cv.scale * f)); drawCanvas(); }
  function pick(x, y) {
    for (var i = cv.polys.length - 1; i >= 0; i--) {
      var p = cv.polys[i], b = p.bb;
      if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
      var inside = false, r = p.rings[0];
      for (var a = 0, c = r.length - 1; a < r.length; c = a++) {
        if (((r[a][1] > y) !== (r[c][1] > y)) && (x < (r[c][0] - r[a][0]) * (y - r[a][1]) / (r[c][1] - r[a][1]) + r[a][0])) inside = !inside;
      }
      if (inside) return i;
    }
    return -1;
  }
  function drawCanvas() {
    if (!cv) return;
    var ctx = cv.ctx, s = cv.scale, w = cv.w, h = cv.h;
    ctx.setTransform(cv.dpr, 0, 0, cv.dpr, 0, 0);
    ctx.fillStyle = "#ECEAE3"; ctx.fillRect(0, 0, w, h);
    function px(x) { return (x - cv.cx) * s + w / 2; }
    function py(y) { return (y - cv.cy) * s + h / 2; }
    var vx0 = cv.cx - w / 2 / s, vx1 = cv.cx + w / 2 / s, vy0 = cv.cy - h / 2 / s, vy1 = cv.cy + h / 2 / s;
    function path(rings) {
      ctx.beginPath();
      rings.forEach(function (r) { r.forEach(function (c, k) { var X = px(c[0]), Y = py(c[1]); if (k) ctx.lineTo(X, Y); else ctx.moveTo(X, Y); }); ctx.closePath(); });
    }
    function geoRings(g) {
      var out = [];
      (g.type === "Polygon" ? [g.coordinates] : g.coordinates).forEach(function (poly) { poly.forEach(function (ring) { out.push(ring.map(function (c) { return [c[0] * cv.kx, -c[1]]; })); }); });
      return out;
    }
    var order = { ".": 0, X: 1, B: 2, T: 3 };
    var idx = [];
    cv.polys.forEach(function (p, i) { var b = p.bb; if (b[2] >= vx0 && b[0] <= vx1 && b[3] >= vy0 && b[1] <= vy1) idx.push(i); });
    idx.sort(function (a, b) { return order[B.features[a].properties.s] - order[B.features[b].properties.s]; });
    idx.forEach(function (i) {
      var st = B.features[i].properties.s, show = st === "." || filt[st];
      path(cv.polys[i].rings);
      ctx.globalAlpha = st === "." ? 0.5 : show ? 0.92 : 0.08;
      ctx.fillStyle = st === "T" ? COLOR.대상 : st === "B" ? COLOR.경계선 : st === "X" ? COLOR.판정불가 : COLOR.비대상;
      ctx.fill();
      if (st === "X" && show) { ctx.globalAlpha = 1; ctx.strokeStyle = "#555555"; ctx.lineWidth = 1; ctx.stroke(); }
    });
    ctx.globalAlpha = 1;
    cv.zones.features.forEach(function (f) { path(geoRings(f.geometry)); ctx.strokeStyle = "#1D4E89"; ctx.lineWidth = f.properties.pilot ? 2.5 : 0.8; ctx.stroke(); });
    ctx.setLineDash([6, 4]);
    cv.dong.features.forEach(function (f) { path(geoRings(f.geometry)); ctx.strokeStyle = "#14213D"; ctx.lineWidth = 1.5; ctx.stroke(); });
    ctx.setLineDash([]);
    if (cv.sel >= 0) { path(cv.polys[cv.sel].rings); ctx.strokeStyle = "#1D4E89"; ctx.lineWidth = 3.5; ctx.stroke(); }
  }
  function focusOn(i) {
    if (i == null) return;
    if (engine === "canvas" && cv) {
      var b = cv.polys[i].bb;
      cv.cx = (b[0] + b[2]) / 2; cv.cy = (b[1] + b[3]) / 2; cv.scale = Math.max(cv.scale, 400000);
      drawCanvas();
    } else if (map) {
      var minx = 999, miny = 999, maxx = -999, maxy = -999;
      walk(B.features[i].geometry.coordinates, function (x, y) { minx = Math.min(minx, x); miny = Math.min(miny, y); maxx = Math.max(maxx, x); maxy = Math.max(maxy, y); });
      map.fitBounds([[minx, miny], [maxx, maxy]], { padding: 120, maxZoom: 18, duration: 0 });
    }
  }

  function applyStatus(sel) {
    var f = statusFn(sel);
    B.features.forEach(function (ft, i) { ft.properties.s = f(i); });
  }
  function summary(sel) {
    var c = { T: 0, B: 0, X: 0 };
    B.features.forEach(function (ft) { if (c[ft.properties.s] != null) c[ft.properties.s]++; });
    ["T", "B", "X"].forEach(function (k) { var el = document.getElementById("fc-" + k); if (el) el.textContent = fmt(c[k]) + "동"; });
    var it = sel.item, el = document.getElementById("map-summary");
    var title = sel.type === "gosi" ? it.zone : it.title;
    var back = sel.type === "gosi" ? link({ tab: "gosi", gosi: it.id }) : link({ tab: "bill", bill: it.id });
    var h = '<h2 style="margin:0 0 4px;font-size:16px">' + esc(title) + "</h2>" +
      (sel.type === "gosi" ? badgeRole(it) + " " + badgePending(it) : "") +
      '<p class="small" style="margin:6px 0">대상 <b class="c-target num">' + fmt(c.T) + "</b>동 · 경계선 <b class=\"c-near num\">" + fmt(c.B) + "</b>동 · 판정불가 <b class=\"num\">" + fmt(c.X) + "</b>동</p>";
    if (sel.type === "gosi" && it.counts && it.counts.대상 !== c.T) h += '<p class="notice small">상세 화면 건수와 지도 건수가 다릅니다.</p>';
    if (c.T === 0 && c.B === 0) h += '<p class="notice small">남구 해당 없음. 경계선 보기를 켜 두었는지 확인하세요.</p>';
    h += '<p class="small"><a href="' + back + '">상세로 돌아가기</a>' + (sel.type === "gosi" ? ' · <a href="' + link({ tab: "draft", gosi: it.id }) + '">검토서 초안</a>' : "") + "</p>";
    el.innerHTML = h;
  }

  function initMap(dong, zones, sel) {
    map = new maplibregl.Map({
      container: "map",
      style: {
        version: 8,
        sources: { osm: { type: "raster", tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], tileSize: 256, maxzoom: 19 } },
        layers: [{ id: "bg", type: "background", paint: { "background-color": "#ECEAE3" } },
          { id: "osm", type: "raster", source: "osm", paint: { "raster-saturation": -1, "raster-opacity": 0.55 } }],
      },
      center: [128.583, 35.84], zoom: 14, attributionControl: false,
    });
    window.NamguMap = map;   // 점검용 (화면 확인·캡처 스크립트가 지도 상태를 읽음)
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-left");
    var tileFail = false;
    map.on("error", function (e) {
      if (!tileFail && e && e.sourceId === "osm") {
        tileFail = true;
        document.getElementById("map-msg").innerHTML = '<div class="notice small">바탕 지도를 불러오지 못해 동 경계와 건물만 표시합니다.</div>';
      }
    });
    map.on("load", function () {
      map.addSource("dong", { type: "geojson", data: dong });
      map.addLayer({ id: "dong-line", type: "line", source: "dong", paint: { "line-color": "#14213D", "line-width": 1.5, "line-dasharray": [3, 2] } });
      map.addSource("zones", { type: "geojson", data: zones });
      map.addLayer({ id: "zones-line", type: "line", source: "zones", paint: { "line-color": "#1D4E89", "line-width": ["case", ["==", ["get", "pilot"], ""], 0.8, 2.5], "line-opacity": 0.8 } });
      map.addSource("b", { type: "geojson", data: B });
      map.addLayer({ id: "b-fill", type: "fill", source: "b", paint: {} });
      map.addLayer({ id: "b-line", type: "line", source: "b", minzoom: 15, paint: {} });
      paint();
      fitTo(sel);
      map.on("click", "b-fill", function (e) { if (e.features && e.features[0]) openCard(e.features[0].properties.id, true); });
      map.on("mouseenter", "b-fill", function () { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", "b-fill", function () { map.getCanvas().style.cursor = ""; });
      if (state.bld && bIndex[state.bld] != null) highlight(bIndex[state.bld]);
    });
  }
  function paint() {
    if (engine === "canvas") { drawCanvas(); return; }
    if (!map || !map.getLayer("b-fill")) return;
    map.getSource("b").setData(B);
    var on = ["any", ["==", ["get", "s"], "."]];
    ["T", "B", "X"].forEach(function (k) { if (filt[k]) on.push(["==", ["get", "s"], k]); });
    map.setPaintProperty("b-fill", "fill-color", ["match", ["get", "s"], "T", COLOR.대상, "B", COLOR.경계선, "X", COLOR.판정불가, COLOR.비대상]);
    map.setPaintProperty("b-fill", "fill-opacity", ["case", ["==", ["get", "s"], "."], 0.35,
      ["all", ["==", ["get", "s"], "T"], !filt.T], 0.06, ["all", ["==", ["get", "s"], "B"], !filt.B], 0.06, ["all", ["==", ["get", "s"], "X"], !filt.X], 0.06, 0.92]);
    map.setPaintProperty("b-line", "line-color", ["match", ["get", "s"], "X", "#555555", "T", "#7A0B13", "B", "#A86F00", "#9AA1AA"]);
    map.setPaintProperty("b-line", "line-width", ["match", ["get", "s"], "X", 1.2, 0.4]);
  }
  function fitTo(sel) {
    var idx = [];
    B.features.forEach(function (ft, i) { if (ft.properties.s === "T") idx.push(i); });
    if (!idx.length || idx.length > 3000) return;
    var minx = 999, miny = 999, maxx = -999, maxy = -999;
    idx.forEach(function (i) {
      walk(B.features[i].geometry.coordinates, function (x, y) { minx = Math.min(minx, x); miny = Math.min(miny, y); maxx = Math.max(maxx, x); maxy = Math.max(maxy, y); });
    });
    if (engine === "canvas" && cv) {
      var kx = cv.kx;
      cv.cx = (minx + maxx) / 2 * kx; cv.cy = -(miny + maxy) / 2;
      cv.scale = Math.min(cv.w / Math.max(1e-6, (maxx - minx) * kx), cv.h / Math.max(1e-6, maxy - miny)) * 0.75;
      cv.scale = Math.max(3000, Math.min(800000, cv.scale));
      return;
    }
    map.fitBounds([[minx, miny], [maxx, maxy]], { padding: 80, maxZoom: 17, duration: 0 });
  }
  function walk(c, f) { if (typeof c[0] === "number") f(c[0], c[1]); else c.forEach(function (x) { walk(x, f); }); }
  function highlight(i) {
    if (engine === "canvas") { if (cv) { cv.sel = i; drawCanvas(); } return; }
    if (!map || !map.getSource("b")) return;
    if (!map.getLayer("b-sel")) map.addLayer({ id: "b-sel", type: "line", source: "b", paint: { "line-color": "#1D4E89", "line-width": 3.5 }, filter: ["==", ["get", "id"], ""] });
    map.setFilter("b-sel", ["==", ["get", "id"], B.features[i].properties.id]);
  }

  function srcBadge(kind) {
    var t = { 대장: ["건축물대장", "ok"], 대표: ["필지 대표값", "warn"], 브이월드: ["브이월드", ""], 없음: ["정보 없음", ""] }[kind];
    return ' <span class="badge ' + t[1] + '">' + t[0] + "</span>";
  }
  function openCard(id, push) {
    var card = document.getElementById("bld-card");
    var i = bIndex[id];
    if (push) history.replaceState(null, "", link({ tab: "map", gosi: state.gosi, bill: state.bill, bld: id }));
    state.bld = id;
    card.hidden = false;
    if (i == null) {
      card.innerHTML = '<button class="close" aria-label="닫기">×</button><h3 style="margin-top:0">해당 건물이 없습니다</h3><p class="small">건물 키 ' + esc(id) + "를 찾지 못했습니다.</p>" +
        '<a class="btn" href="' + link({ tab: "map", gosi: state.gosi, bill: state.bill }) + '">지도로</a>';
      card.querySelector(".close").onclick = function () { card.hidden = true; };
      return;
    }
    highlight(i);
    var p = B.features[i].properties;
    var flag = p.reg_flag;
    var base = flag === "REG_NA" ? "없음" : flag === "REG_PARCEL" ? "대표" : "대장";
    var flrV = (D.meta.flr_vworld || []).indexOf(i) >= 0;
    function val(v, unit, kind) { return v == null || v === "" ? '<span class="muted">정보 없음</span>' : esc(v) + (unit || "") + srcBadge(kind); }
    var h = '<button class="close" aria-label="건물 카드 닫기">×</button>';
    h += '<p class="small muted" style="margin:0">' + esc(EMD_CODE[p.pnu.slice(0, 10)] || "") + " · 필지 " + esc(p.pnu) + "</p>";
    h += '<h3 style="margin:2px 0 8px">' + esc(p.main_purps_cd ? Judge.useName(p.main_purps_cd) : "용도 정보 없음") + "</h3>";
    if (flag === "REG_NA") h += '<p><span class="badge warn flag">REG_NA</span> <span class="small">건축물대장과 맞추지 못한 건물입니다. 층수만 브이월드 값입니다.</span></p>';
    if (flag === "REG_PARCEL") h += '<p><span class="badge warn flag">REG_PARCEL</span> <span class="small">한 필지에 건물이 여러 동이라 필지 주건축물 값(필지 대표값)을 씁니다. 신뢰도: 계산.</span></p>';
    h += '<dl class="kv small">' +
      "<dt>주용도</dt><dd>" + val(p.main_purps_cd ? Judge.useName(p.main_purps_cd) : "", "", base) + "</dd>" +
      "<dt>연면적</dt><dd>" + val(p.totarea != null ? fmt(p.totarea) : "", "㎡", base) + "</dd>" +
      "<dt>지상층수</dt><dd>" + val(p.grnd_flr, "층", flrV ? "브이월드" : base) + "</dd>" +
      "<dt>사용승인일</dt><dd>" + val(p.useapr_day ? ymd(p.useapr_day) : "", "", base) + "</dd>" +
      "<dt>세대수</dt><dd>" + val(p.hhld_cnt != null && p.hhld_cnt !== 0 ? fmt(p.hhld_cnt) : (p.hhld_cnt === 0 ? "0" : ""), "세대", base) + "</dd></dl>";
    h += '<p class="small muted">건물명·소유자·호별 정보는 저장하지 않습니다.</p>';
    var hits = hitsOf(i);
    h += '<h3>이 건물에 걸린 고시·법안</h3>';
    if (!hits.length) h += '<p class="small muted">현재 해당 없음</p>';
    else h += '<ul class="list small">' + hits.map(function (x) {
      var href = x.type === "gosi" ? link({ tab: "gosi", gosi: x.item.id }) : link({ tab: "bill", bill: x.item.id });
      return '<li><a href="' + href + '"><b class="' + (x.status === "대상" ? "c-target" : "c-near") + '">' + x.status + "</b> · " +
        esc(x.type === "gosi" ? x.item.zone : x.item.title) + '<span class="meta">' + esc(x.reason) + (flag === "REG_PARCEL" ? " · 필지 대표값" : "") + "</span></a></li>";
    }).join("") + "</ul>";
    var g = hits.filter(function (x) { return x.type === "gosi"; })[0];
    if (g) h += '<div class="btns"><a class="btn primary" href="' + link({ tab: "draft", gosi: g.item.id }) + '">검토서 초안</a></div>';
    card.innerHTML = h;
    card.querySelector(".close").onclick = function () {
      card.hidden = true; state.bld = "";
      history.replaceState(null, "", link({ tab: "map", gosi: state.gosi, bill: state.bill }));
      if (engine === "canvas") { if (cv) { cv.sel = -1; drawCanvas(); } }
      else if (map && map.getLayer("b-sel")) map.setFilter("b-sel", ["==", ["get", "id"], ""]);
    };
    card.querySelector(".close").focus();
  }

  // ------------------------------------------------------------ WF5 검토서
  function vDraft() {
    var g = state.gosi ? gosiById(state.gosi) : rep();
    var d = g && D.drafts[g.id];
    if (!d) {
      view.innerHTML = '<div class="card empty">이 고시는 판정 전이라 검토서 초안이 없습니다. <a href="' + link({ tab: "gosi", gosi: g ? g.id : "" }) + '">고시로 돌아가기</a></div>';
      return;
    }
    var inputs = [g.source.text, g.no, g.date, g.title, g.zone].concat(d.sentences.reduce(function (a, s) { return a.concat(s.evidence.map(function (e) { return e.text; })); }, []));
    var checks = d.sentences.map(function (s) { return NamguCheck.compare(s.text, inputs); });
    var pass = checks.every(function (c) { return c.pass; });
    var h = '<p class="small"><a href="' + link({ tab: "gosi", gosi: g.id }) + '">← ' + esc(g.zone) + "</a></p>";
    h += '<article class="card draft" data-tour="draft"><p class="print-only small">' + esc(D.meta.base_date) + " 기준 · 건축물 데이터 기반 추정, 확정은 담당자</p>";
    h += '<h1 style="font-size:20px">' + esc(d.title) + "</h1>";
    h += '<p><span class="badge">' + esc(d.status) + "</span> " +
      (pass ? '<span class="badge ok" title="숫자·지번·날짜가 모두 입력 자료에 있음">자동 검사 통과</span>' : '<span class="badge warn flag">LLM_FALLBACK 기본 문장</span>') +
      ' <span class="small muted">' + esc(d.method) + " · 입력에 없던 숫자 " + checks.reduce(function (a, c) { return a + c.missing.length; }, 0) + "개</span></p>";
    d.sentences.forEach(function (s, k) {
      if (s.h) h += "<h3>" + esc(s.h) + "</h3>";
      h += '<p class="' + (checks[k].pass ? "" : "s-fail") + '">' + esc(s.text) + "</p>";
      if (s.table) {
        h += '<div class="table-wrap" style="max-width:420px"><table><thead><tr><th>법정동</th><th class="n">대상 건물</th></tr></thead><tbody>' +
          s.table.map(function (r) { return "<tr><td>" + esc(r.emd) + '</td><td class="n">' + fmt(r.대상) + "</td></tr>"; }).join("") + "</tbody></table></div>";
      }
    });
    h += '<p class="draft-foot">' + esc(d.footer) + "</p></article>";
    h += '<div class="btns"><button class="btn primary" id="btn-hwpx" type="button">한글(HWPX) 내려받기</button><button class="btn" id="btn-print" type="button">인쇄</button></div>';
    h += '<h2>문장별 근거</h2><div class="table-wrap"><table><thead><tr><th>문장</th><th>근거 종류</th><th>근거</th><th>검사</th></tr></thead><tbody>' +
      d.sentences.map(function (s, k) {
        return s.evidence.map(function (e, n) {
          return "<tr>" + (n === 0 ? '<td rowspan="' + s.evidence.length + '" class="small">' + esc(s.text) + "</td>" : "") + "<td>" + esc(e.kind) + '</td><td class="small">' + esc(e.text) + "</td>" +
            (n === 0 ? '<td rowspan="' + s.evidence.length + '">' + (checks[k].pass ? '<span class="badge ok">통과</span>' : '<span class="badge warn">없는 값 ' + esc(checks[k].missing.join(", ")) + "</span>") + "</td>" : "") + "</tr>";
        }).join("");
      }).join("") + "</tbody></table></div>";
    view.innerHTML = h;
    document.getElementById("btn-print").onclick = function () { window.print(); };
    document.getElementById("btn-hwpx").onclick = function () {
      var btn = this;
      btn.disabled = true; btn.textContent = "만드는 중…";
      var paras = [{ text: d.title, style: "title" }, { text: "건축물 데이터 기반 추정, 확정은 담당자 · 기준일 " + d.base_date, style: "small" }];
      d.sentences.forEach(function (s) {
        if (s.h) paras.push({ text: s.h, style: "head" });
        paras.push({ text: s.text });
        if (s.table) s.table.forEach(function (r) { paras.push({ text: "  " + r.emd + ": " + fmt(r.대상) + "동" }); });
      });
      paras.push({ text: d.footer, style: "small" });
      Hwpx.build(paras, d.title).then(function (blob) {
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = d.no.replace(/\s+/g, "_") + "_남구영향검토서_초안.hwpx";
        document.body.appendChild(a); a.click(); a.remove();
        btn.disabled = false; btn.textContent = "한글(HWPX) 내려받기";
      }).catch(function (e) {
        btn.disabled = false; btn.textContent = "한글(HWPX) 내려받기";
        alert("한글 파일을 만들지 못했습니다: " + e.message);
      });
    };
  }

  // ------------------------------------------------------------ WF6 동별 요약
  function vDong() {
    var n = D.numbers;
    var items = judged().concat(D.bills.filter(function (b) { return b.counts.대상 > 0; })).sort(byImpact);
    var h = '<h1>동별 요약</h1><p class="lead">법정동 3개(대명·봉덕·이천)별 대상 건물 수입니다. 행정동 13개 경계는 아직 넣지 않았습니다.</p>';
    h += '<p class="print-only">미리채 남구판 · 동별 영향 요약 · 기준일 ' + esc(D.meta.base_date) + " · 건축물 데이터 기반 추정, 확정은 담당자 · 출처: 토지이음, 브이월드, 건축HUB 건축물대장, 열린국회정보</p>";
    h += '<div class="btns"><button class="btn" type="button" id="btn-print-dong">인쇄 (A4 가로)</button></div>';
    h += '<div class="table-wrap"><table><thead><tr><th>고시·법안</th>' + EMDS.map(function (e) { return '<th class="n">' + e + "</th>"; }).join("") + '<th class="n">합계</th><th class="n">검산</th></tr></thead><tbody>';
    items.forEach(function (it) {
      var sum = 0, cells = EMDS.map(function (e) { var v = it.by_emd[e].대상; sum += v; return '<td class="n">' + fmt(v) + "</td>"; }).join("");
      var ok = sum === it.counts.대상;
      h += "<tr><td>" + esc(it.no ? it.zone + " (" + itemLabel(it) + ")" : it.title) + "</td>" + cells + '<td class="n"><b>' + fmt(sum) + "</b></td><td class=\"n small\">" + (ok ? "일치" : "불일치") + "</td></tr>";
    });
    h += '<tr class="total"><td>남구 건물 전체</td>' + EMDS.map(function (e) { return '<td class="n">' + fmt(n.buildings.by_emd[e]) + "</td>"; }).join("") +
      '<td class="n">' + fmt(n.buildings.total) + "</td><td></td></tr>";
    h += '<tr><td>30년 이상 건물 (사용승인일 있는 건물 중)</td>' + EMDS.map(function (e) { var o = n.old30.by_emd[e]; return '<td class="n">' + fmt(o.count) + " (" + o.pct + "%)</td>"; }).join("") +
      '<td class="n">' + fmt(n.old30.count) + " (" + n.old30.pct_of_known + "%)</td><td></td></tr></tbody></table></div>";
    h += '<p class="small muted">합계는 각 항목의 상세 화면 대상 건수와 같아야 합니다(검산 칸). 사용승인일이 없는 건물 ' + fmt(n.buildings.total - n.old30.useapr_known) + "동은 노후 비율 계산에서 뺐습니다.</p>";
    view.innerHTML = h;
    document.getElementById("btn-print-dong").onclick = function () { window.print(); };
  }

  // ------------------------------------------------------------ WF7 산정 기준
  function vStd() {
    var n = D.numbers, m = D.meta;
    var h = '<h1>산정 기준</h1><p class="lead">판정 규칙, 데이터 출처, 정확도와 한계를 한 곳에 모았습니다. 숫자는 모두 원자료에서 계산했습니다.</p>';
    h += '<section class="card"><h2 style="margin-top:0">판정 규칙</h2><ul>' +
      "<li><b>대장 우선</b>: 같은 필지에 건축물대장 표제부가 있으면 용도·연면적·사용승인일·세대수·층수는 대장 값을 씁니다. 브이월드는 위치와 도형만 씁니다.</li>" +
      "<li><b>한 필지 여러 동</b>: 동별로 맞출 수 없으면 필지의 주건축물(연면적이 가장 큰 동) 값을 쓰고 「필지 대표값」(REG_PARCEL)으로 표시합니다. " + fmt(n.register.bldg_reg_parcel) + "동.</li>" +
      "<li><b>법안</b>: 법안 기준을 모두 충족하면 대상, 필요한 속성이 하나라도 비면 판정불가, 나머지는 비대상입니다. 빈 칸을 0으로 채우지 않습니다.</li>" +
      "<li><b>경계선</b>: 수치 기준에 " + esc(m.near_rule) + " 안으로 못 미치는 건물입니다(입법 사각지대 후보). 초기 가정값입니다.</li>" +
      "<li><b>고시 구역</b>: ① 필지별 토지이용계획의 정비구역 속성, ② 브이월드 구역 도형. 두 기준이 모두 맞으면 대상, 하나만 맞으면 확인 필요(지도에서 경계선 색). 구역 도형 고시일이 이번 고시보다 이르면 「반영 대기」입니다. 대표 지번(「○○번지 일원」)만으로는 판정하지 않습니다(PARCEL_RANGE).</li>" +
      "<li><b>30년 이상</b>: 기준일 " + dot(n.base_date) + "에서 30년 전(" + ymd(n.old_cutoff) + ") 이전에 사용승인된 건물입니다.</li></ul></section>";
    h += '<section class="card"><h2 style="margin-top:0">데이터 결합률</h2><div class="stats">' +
      '<div class="stat"><b>' + fmt(n.buildings.total) + '</b><span>남구 건물 (대명 ' + fmt(n.buildings.by_emd.대명동) + " · 봉덕 " + fmt(n.buildings.by_emd.봉덕동) + " · 이천 " + fmt(n.buildings.by_emd.이천동) + ")</span></div>" +
      '<div class="stat"><b>' + n.register.parcel_match_pct + '%</b><span>건축물대장 결합 필지 (' + fmt(n.register.parcels_matched) + "/" + fmt(n.register.parcels_total) + ")</span></div>" +
      '<div class="stat"><b>' + fmt(n.register.bldg_reg_na) + '</b><span>대장 없는 건물 (REG_NA, 판정불가 사유)</span></div>' +
      '<div class="stat"><b>' + n.old30.pct_of_known + '%</b><span>30년 이상 (사용승인일 있는 ' + fmt(n.old30.useapr_known) + "동 중 " + fmt(n.old30.count) + "동)</span></div></div>" +
      '<p class="small">남구 구역 도형 ' + fmt(n.zones.namgu) + "개(지구단위계획 " + fmt(n.zones.by_kind.지구단위계획) + " · 주거환경개선 " + fmt(n.zones.by_kind.주거환경개선) + " · 시장정비 " + fmt(n.zones.by_kind.시장정비) +
      ") 안 건물 " + fmt(n.zones.bldg_in_zones) + "동 중 30년 이상 " + fmt(n.zones.old30_in_zones) + "동(사용승인일 있는 건물의 " + n.zones.old30_pct_in_zones + "%). 남구 건물이 없는 도형 " + fmt(n.zones.excluded_no_namgu_bldg) + "개는 뺐습니다.</p></section>";
    // STD-02 정확도 공개
    h += '<section class="card"><h2 style="margin-top:0">판정 정확도 (부풀리지 않고 그대로)</h2><p class="small muted">고시 판정은 사람이 지번을 하나하나 대조한 정답표가 아직 없습니다. 대신 서로 다른 두 공공 자료(토지이용계획 속성, 구역 도형)가 얼마나 일치하는지 공개합니다.</p>' +
      '<div class="table-wrap" data-tour="accuracy"><table><thead><tr><th>시범 고시</th><th class="n">두 기준 일치 (대상 필지)</th><th class="n">하나만 해당 (확인 필요)</th><th class="n">일치율</th><th>도형 기준일</th></tr></thead><tbody>' +
      n.cases.map(function (c) {
        var t = c.parcels_target + c.parcels_check;
        return "<tr><td>" + esc(c.zone) + " " + (c.role === "대표" ? '<span class="badge accent">대표</span>' : "") + '</td><td class="n">' + fmt(c.parcels_target) + '</td><td class="n">' + fmt(c.parcels_check) +
          '</td><td class="n">' + (t ? (Math.round(1000 * c.parcels_target / t) / 10) + "%" : "-") + "</td><td>" + dot(c.zone_gosi_date) + " (" + esc(c.pending || "최신") + ")</td></tr>";
      }).join("") + "</tbody></table></div>";
    var mm = judged().reduce(function (a, g) { return a.concat((g.mismatch || []).map(function (r) { return [g.zone, r]; })); }, []);
    if (mm.length) h += '<h3>두 기준이 다른 필지의 이유</h3><div class="table-wrap"><table><thead><tr><th>구역</th><th>지번</th><th>이유</th><th>설명</th></tr></thead><tbody>' +
      mm.map(function (x) { return "<tr><td>" + esc(x[0]) + '</td><td class="num">' + esc(x[1].jibun) + "</td><td>" + esc(x[1].reason) + '</td><td class="small">' + esc(x[1].note) + "</td></tr>"; }).join("") + "</tbody></table></div>";
    var cs = m.crosscheck || {};
    h += '<h3>법안 기준 교차 확인 (미리채)</h3><p class="small">법안 기준 항목을 규칙·AI·팀원 AI 세 출처로 대조한 결과: 교차 확인됨 ' + fmt(cs["교차 확인됨"]) + "건, 확인 필요 " + fmt(cs["확인 필요"]) + "건, 단일 출처 " + fmt(cs["단일 출처"]) + "건.</p></section>";
    h += '<section class="card"><h2 style="margin-top:0">한계 (판정불가·확인 필요 사유)</h2><ul>' +
      "<li>건축물대장과 맞추지 못한 건물 " + fmt(n.register.bldg_reg_na) + "동은 속성이 비어 법안 판정에서 판정불가입니다.</li>" +
      "<li>고시 " + fmt(n.gosi.total) + "건 중 구역을 확인한 시범 고시는 " + fmt(judged().length) + "건입니다. 나머지는 「구역 미확보」로 판정하지 않습니다.</li>" +
      "<li>시범 고시 3건 모두 고시문에 지번조서가 없어 대표 지번만 있습니다. 2025-184 고시문은 글자를 뽑을 수 없어 토지이음 본문을 원문으로 씁니다.</li>" +
      "<li>구역 도형은 시범 고시보다 이른 고시 기준이라 3건 모두 「반영 대기」입니다.</li>" +
      "<li>검토서 초안은 규칙 문장으로 미리 만든 것입니다(AI 호출 없음). 확정은 담당자가 합니다.</li></ul></section>";
    h += '<section class="card"><h2 style="margin-top:0">출처</h2><div class="table-wrap"><table><thead><tr><th>항목</th><th>출처</th><th>신뢰도</th></tr></thead><tbody>' +
      m.sources.map(function (s) { return "<tr><td>" + esc(s[0]) + "</td><td>" + esc(s[1]) + "</td><td>" + esc(s[2]) + "</td></tr>"; }).join("") + "</tbody></table></div>" +
      '<p class="small muted">기준일 ' + dot(m.base_date) + " · 가장 최근 고시 " + dot(m.gosi_latest) + "</p></section>";
    h += '<section class="card"><h2 style="margin-top:0">고친 기록</h2><ul class="small">' + (m.decisions || []).map(function (l) { return "<li>" + esc(l) + "</li>"; }).join("") + "</ul></section>";
    view.innerHTML = h;
  }

  // ------------------------------------------------------------ 시작
  readState();
  Promise.all(["numbers.json", "meta.json", "gosi.json", "bills.json", "judge.json", "drafts.json"].map(getJSON)).then(function (r) {
    D = { numbers: r[0], meta: r[1], gosi: r[2], bills: r[3], judge: r[4], drafts: r[5] };
    document.getElementById("band").innerHTML = "<b>고시 기준 " + dot(D.meta.gosi_collected) + "</b> · 건축물 데이터 기반 추정, 확정은 담당자";
    render();
  }).catch(function (e) {
    view.innerHTML = '<div class="notice">자료를 불러오지 못했습니다: ' + esc(e.message) + "</div>";
  });
})();
