/*
 * 미리채 · 둘러보기 (7단계 스포트라이트 투어, 세 화면을 넘나듦)
 *
 *   1 상황판 이번 주 고시 → 2 대표 사례 카드 → 3 고시 상세 결론 한 줄 → 4 원문 대조 탭
 *   → 5 3D 지도(대표 구역으로 카메라 이동) → 6 건물 카드 → 7 검토서와 한글 내려받기
 *
 * 언제 시작하나
 *   - 처음 온 사람: 자동으로 시작 (본 적이 있는지는 localStorage, 막혀 있으면 이번 방문에만 기억)
 *   - 주소에 ?tour=1: 본 적이 있어도 항상 1단계부터 (발표 시연용)
 *   - 머리 줄의 ? 버튼([data-tour-help]): 다시 보기
 * 다른 화면의 단계로 갈 때는 주소에 tstep=<단계>를 붙여 그 화면을 연다.
 * 조작: 다음·이전, 건너뛰기, ESC 로 닫기. 진행 점 7개. 760px 이하에서는 말풍선이 하단 시트가 된다.
 * 화면 숫자는 데이터에서만 나오므로 말풍선 글에는 숫자를 쓰지 않는다.
 */
(function (global) {
  "use strict";

  var SEEN_KEY = "mirichae.tourSeen";
  var REP = "624563";   // 대표 사례 고시 (토지이음 seq, data/namgu/gosi.json role=대표)
  var memSeen = false;

  var STEPS = [
    { page: "admin.html", hash: "#/", sel: "#home-verdict", title: "이번 주 결론",
      text: "상황판 맨 위 한 줄이 결론입니다. 구역을 확인한 고시가 남구 건물 몇 동에 닿는지, 이번 주 새 고시가 있는지 먼저 봅니다." },
    { page: "admin.html", hash: "#/", sel: "#gosi-cards", title: "고시 카드",
      text: "구역을 확인한 고시마다 3D 지도 그림과 닿는 건물 수가 있습니다. 대표 사례인 대명6동 44구역 카드를 누르면 고시 화면으로 갑니다." },
    { page: "gosi.html", query: "?gosi=" + REP, tab: "summary", sel: "#gosi-verdict", title: "결론부터 봅니다",
      text: "고시를 열면 맨 위에 「남구 건물 몇 동에 닿는지」가 크게 나옵니다. 오른쪽 그림을 누르면 3D 지도로 갑니다." },
    { page: "gosi.html", query: "?gosi=" + REP, tab: "check", sel: "#tab-panel", title: "원문 대조",
      text: "AI가 고시 글에서 읽은 구역명과 지번입니다. 원문에 글자 그대로 있는 값만 남기고, 맞지 않으면 「확인 필요」로 표시합니다." },
    { page: "index.html", query: "?gosi=" + REP, sel: "#map", wait: 45000, before: "map", title: "3D 지도",
      text: "고시 구역에 닿는 건물이 빨갛게 칠해집니다. 파란 선이 구역 경계입니다. 지도를 끌어 돌려 볼 수 있습니다." },
    { page: "index.html", query: "?gosi=" + REP, sel: ".lm-popup", wait: 45000, before: "card", title: "건물 카드",
      text: "건물을 누르면 용도, 면적, 층수, 사용승인일이 건축물대장 값으로 나옵니다. 이 건물에 걸린 고시와 검토서로 바로 갑니다." },
    { page: "gosi.html", query: "?gosi=" + REP, tab: "draft", sel: "#draft-tools", alsoSel: "#draft", title: "검토서와 한글 내려받기",
      text: "검토서 초안입니다. 문장 끝 번호를 누르면 근거가 펼쳐집니다. 「한글 내려받기」로 HWPX 파일을 받아 바로 고칠 수 있습니다." },
  ];

  function seen() { try { return localStorage.getItem(SEEN_KEY) === "1"; } catch (e) { return memSeen; } }
  function markSeen() { memSeen = true; try { localStorage.setItem(SEEN_KEY, "1"); } catch (e) { /* 사생활 보호 모드 등 */ } }
  function param(name) { var m = location.search.match(new RegExp("[?&]" + name + "=([^&]*)")); return m ? decodeURIComponent(m[1]) : null; }
  function pageName() { var p = location.pathname.split("/").pop(); return p || "index.html"; }

  function onStepPage(s) {
    if (pageName() !== s.page) return false;
    if (s.query && location.search.indexOf(s.query.slice(1)) < 0) return false;
    return true;
  }
  function urlFor(i) {
    var s = STEPS[i];
    var q = (s.query || "") + (s.tab && s.tab !== "summary" ? "&tab=" + s.tab : "");
    q += (q ? "&" : "?") + "tstep=" + (i + 1);
    return s.page + q + (s.hash || "");
  }
  function cleanUrl() {
    var u = location.search.replace(/([?&])(tstep|tour)=[^&]*&?/g, "$1").replace(/[?&]$/, "");
    history.replaceState(null, "", location.pathname + u + location.hash);
  }

  // ------------------------------------------------------------ 그리기
  var layer = null, at = -1, waitTimer = null, keyHandler = null;
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  function ensureLayer() {
    if (layer) return layer;
    layer = el("div", "mt-layer");
    layer.setAttribute("role", "dialog");
    layer.setAttribute("aria-modal", "true");
    layer.setAttribute("aria-label", "미리채 둘러보기");
    layer.appendChild(el("div", "mt-shade"));
    layer.appendChild(el("div", "mt-hole"));
    layer.appendChild(el("div", "mt-pop"));
    document.body.appendChild(layer);
    keyHandler = function (e) {
      if (!layer) return;
      if (e.key === "Escape") { e.preventDefault(); close(); }
      else if (e.key === "ArrowRight") { e.preventDefault(); next(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); prev(); }
    };
    document.addEventListener("keydown", keyHandler);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return layer;
  }
  function close() {
    clearTimeout(waitTimer);
    markSeen();
    if (layer) { layer.remove(); layer = null; }
    document.removeEventListener("keydown", keyHandler);
    window.removeEventListener("resize", place);
    window.removeEventListener("scroll", place, true);
    at = -1;
    cleanUrl();
  }
  function next() { if (at < STEPS.length - 1) go(at + 1); else close(); }
  function prev() { if (at > 0) go(at - 1); }

  function popHtml(s, loading) {
    return '<p class="mt-step">' + (at + 1) + " / " + STEPS.length + "</p><h3>" + esc(s.title) + '</h3><p class="mt-text">' +
      (loading ? '<span class="mt-wait" aria-hidden="true"></span>화면을 준비하고 있습니다. 3D 지도는 처음 뜰 때 시간이 조금 걸립니다.' : esc(s.text)) + "</p>" +
      '<div class="mt-dots" aria-hidden="true">' + STEPS.map(function (_, i) { return "<i" + (i === at ? ' class="on"' : "") + "></i>"; }).join("") + "</div>" +
      '<div class="mt-nav"><button type="button" class="mt-skip">건너뛰기</button><span class="sp"></span>' +
      '<button type="button" class="mt-prev"' + (at === 0 ? " disabled" : "") + '>이전</button><button type="button" class="mt-next">' + (at === STEPS.length - 1 ? "끝내기" : "다음") + "</button></div>";
  }
  function bindPop(pop) {
    pop.querySelector(".mt-skip").onclick = close;
    pop.querySelector(".mt-prev").onclick = prev;
    pop.querySelector(".mt-next").onclick = next;
    var n = pop.querySelector(".mt-next");
    if (n) n.focus({ preventScroll: true });
  }

  var target = null;
  function place() {
    if (!layer) return;
    var hole = layer.querySelector(".mt-hole"), pop = layer.querySelector(".mt-pop");
    var small = window.matchMedia("(max-width: 760px)").matches;
    if (!target || !document.body.contains(target)) {
      layer.classList.remove("has-hole");
      hole.style.display = "none";
      if (!small) { pop.style.left = Math.max(16, (window.innerWidth - pop.offsetWidth) / 2) + "px"; pop.style.top = Math.max(16, (window.innerHeight - pop.offsetHeight) / 2) + "px"; }
      return;
    }
    var r = target.getBoundingClientRect(), pad = 8;
    var top = Math.max(4, r.top - pad), left = Math.max(4, r.left - pad);
    var bottom = Math.min(window.innerHeight - 4, r.bottom + pad), right = Math.min(window.innerWidth - 4, r.right + pad);
    if (small) bottom = Math.min(bottom, window.innerHeight - pop.offsetHeight - 8);
    layer.classList.add("has-hole");
    hole.style.display = "block";
    hole.style.left = left + "px"; hole.style.top = top + "px";
    hole.style.width = Math.max(0, right - left) + "px"; hole.style.height = Math.max(0, bottom - top) + "px";
    if (small) return;   // 하단 시트는 CSS 로 고정
    var pw = pop.offsetWidth, ph = pop.offsetHeight, gap = 16;
    var px, py;
    if (window.innerHeight - bottom > ph + gap) { py = bottom + gap; px = left; }
    else if (top > ph + gap) { py = top - ph - gap; px = left; }
    else if (window.innerWidth - right > pw + gap) { px = right + gap; py = top; }
    else if (left > pw + gap) { px = left - pw - gap; py = top; }
    else { px = (window.innerWidth - pw) / 2; py = window.innerHeight - ph - gap; }
    pop.style.left = Math.max(16, Math.min(window.innerWidth - pw - 16, px)) + "px";
    pop.style.top = Math.max(16, Math.min(window.innerHeight - ph - 16, py)) + "px";
  }

  function show(s, node) {
    var pop = layer.querySelector(".mt-pop");
    target = node;
    pop.innerHTML = popHtml(s, false);
    bindPop(pop);
    if (node) {
      var r = node.getBoundingClientRect();
      if (r.top < 64 || r.bottom > window.innerHeight - 40) node.scrollIntoView({ block: r.height > window.innerHeight * 0.6 ? "start" : "center" });
    }
    setTimeout(place, 60);
    setTimeout(place, 400);
  }

  function waitFor(s, cb) {
    var t0 = Date.now(), limit = s.wait || 8000;
    (function poll() {
      if (!layer) return;
      var node = document.querySelector(s.sel);
      if (node && node.getBoundingClientRect().width > 0) { cb(node); return; }
      if (Date.now() - t0 > limit) { cb(null); return; }
      waitTimer = setTimeout(poll, 250);
    })();
  }

  // 3D 지도 단계: app.js 가 내놓는 MirichaeMap 으로 대표 구역에 카메라를 맞추고, 건물 카드를 연다
  function before(s, done) {
    var M = global.MirichaeMap;
    if (!s.before || !M || !M.ready) { done(); return; }
    var lim = new Promise(function (res) { setTimeout(res, s.wait || 45000); });
    Promise.race([M.ready, lim]).then(function () {
      if (s.before === "map" && M.focusZone) M.focusZone();
      if (s.before === "card" && M.openSampleCard) M.openSampleCard();
      setTimeout(done, s.before === "map" ? 900 : 400);
    });
  }

  function go(i) {
    clearTimeout(waitTimer);
    at = i;
    var s = STEPS[i];
    if (!onStepPage(s)) { location.href = urlFor(i); return; }
    ensureLayer();
    var pop = layer.querySelector(".mt-pop");
    target = null;
    pop.innerHTML = popHtml(s, true);
    bindPop(pop);
    place();
    var proceed = function () {
      before(s, function () {
        waitFor(s, function (node) { if (at === i) show(s, node); });
      });
    };
    // 고시 화면: 탭을 바꾼 뒤 대상 요소를 찾는다
    if (s.tab && global.MirichaeGosi && global.MirichaeGosi.ready) {
      global.MirichaeGosi.ready.then(function () {
        global.MirichaeGosi.showTab(s.tab);
        setTimeout(proceed, 50);
      });
    } else proceed();
    history.replaceState(null, "", location.pathname + location.search.replace(/([?&])tstep=\d+/, "$1tstep=" + (i + 1)) + location.hash);
  }

  function start() { if (onStepPage(STEPS[0])) go(0); else location.href = urlFor(0); }

  /** 이 화면에서 투어가 돌 예정인가 (행정 화면이 첫 방문 안내창을 띄울지 정할 때 씀) */
  function wanted() { return param("tour") === "1" || !!param("tstep") || !seen(); }

  function init() {
    document.querySelectorAll("[data-tour-help]").forEach(function (b) { b.addEventListener("click", start); });
    var step = parseInt(param("tstep") || "", 10);
    if (param("tour") === "1") { start(); return; }
    if (step >= 1 && step <= STEPS.length) { setTimeout(function () { go(step - 1); }, 300); return; }
    if (!seen()) setTimeout(start, 600);
  }

  global.MirichaeTour = { start: start, wanted: wanted, steps: STEPS.length };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})(this);
