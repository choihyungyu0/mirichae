/* 미리채 · 화면 로직 (브이월드 3D 지도, 실패 시 MapLibre GL JS 3D, 빌드 도구 없음) */
(function () {
  "use strict";

  // ---------------------------------------------------------------- 색
  // 노후도: 청록 한 가지 색의 진하기 (오래될수록 진하게). 사용승인일 없음은 회색
  var AGE_BINS = [
    { label: "~1979년", test: function (y) { return y <= 1979; }, color: "#0b3a42" },
    { label: "1980~1989년", test: function (y) { return y >= 1980 && y <= 1989; }, color: "#14636d" },
    { label: "1990~1999년", test: function (y) { return y >= 1990 && y <= 1999; }, color: "#3f8f98" },
    { label: "2000~2009년", test: function (y) { return y >= 2000 && y <= 2009; }, color: "#88bfc4" },
    { label: "2010년~", test: function (y) { return y >= 2010; }, color: "#cce5e7" },
  ];
  var AGE_UNKNOWN = { label: "사용승인일 없음", color: "#a3a9b2" };
  // 판정 4단계. admin.css 의 --s-* 와 같은 값으로 맞춘다
  var STATUS_COLOR = { 대상: "#c8372d", 경계선: "#e0a020", 비대상: "#d3d8df", 판정불가: "#5a5fc8" };
  var STATUS_DESC = {
    대상: "기준을 모두 충족",
    경계선: "기준에 근소하게 못 미침 (±10%, ±1년)",
    비대상: "기준에 해당하지 않음",
    판정불가: "속성 없음 또는 시행령 위임",
  };
  // 자동 분류 확신도가 이보다 낮으면 "분류 확인 필요". bills.json 의 review_threshold
  // (notebooks/field_classifier.ipynb 9-2절에서 검증 예측으로 정한 값)로 바꾼다. 0.6 은 파일에 값이 없을 때만 쓴다
  var CONF_LOW = 0.6;

  // ---------------------------------------------------------------- 상태
  var state = {
    fields: {},        // {1: "소방·화재", ...}
    bills: [],
    demos: {},         // bill_no -> demo
    checked: new Set(),
    query: "",
    selected: null,
    buildings: null,   // 지도용 FeatureCollection (_i, _h, _color)
    props: [],
    badges: /[?&]rank=1(&|$)/.test(location.search), // 현장 점검 순번 배지 (행정 화면 "지도에서 순번 보기"는 ?rank=1)
    badgeList: [],     // 배지를 붙일 점검 목록 상위 건물 [{rank, idx}]
    gosi: null,        // ?gosi=<토지이음 seq> 로 들어오면 고른 고시 {item, m: 건물 순번 → "T"|"B", reasons, zone}
  };
  var REGION_NAME = window.REGION ? REGION.name : "남구";

  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  var fmt = function (n) { return Number(n).toLocaleString("ko-KR"); };

  // ---------------------------------------------------------------- 지도
  // 브이월드 API 키가 들어 있으면 브이월드 3D 지도, 없거나 실패하면 기본 3D 지도(MapLibre)
  var FLOOR_M = 3;        // 층당 높이 가정 (m), 기본 지도와 브이월드 덧칠 미지원 시 사용
  var NO_FLOOR_M = 1.5;   // 층수 정보가 없는 건물은 낮게
  var VIEW_3D = { pitch: 55, bearing: -20 };
  var engine = null;      // "vworld" | "basic"
  var map = null;         // MapLibre 지도 (기본 지도일 때)
  var vmap = null;        // 브이월드 지도

  // 스크립트·스타일을 필요할 때만 불러온다 (브이월드 지도일 때는 MapLibre 를 받지 않음)
  function loadAsset(tag, attrs) {
    return new Promise(function (resolve, reject) {
      var el = document.createElement(tag);
      Object.keys(attrs).forEach(function (k) { el[k] = attrs[k]; });
      el.onload = resolve;
      el.onerror = function () { reject(new Error((attrs.src || attrs.href) + " 불러오기 실패")); };
      document.head.appendChild(el);
    });
  }
  // 같은 판을 사이트 안(web/vendor)에 둔다. 구청 망에서 바깥 CDN 이 막혀도 지도 그리기 라이브러리는 불러진다
  var MAPLIBRE = (typeof document !== "undefined" && document.currentScript && document.currentScript.src ? document.currentScript.src.replace(/[^/]*$/, "") : "") + "vendor/maplibre-gl-4.7.1/maplibre-gl";
  function loadMapLibre() {
    if (window.maplibregl) return Promise.resolve();
    return Promise.all([
      loadAsset("link", { rel: "stylesheet", href: MAPLIBRE + ".css" }),
      loadAsset("script", { src: MAPLIBRE + ".js" }),
    ]);
  }

  // 지도 종류 (브이월드 키가 있을 때)
  //   기본        브이월드 항공사진 + 층수 높이 상자 건물 (가벼움)
  //   ?map=real  브이월드 실제 3D 건물 모델 + 바닥면 색 덧칠 (무거움)
  //   ?map=basic MapLibre 흑백 지도 + 상자 건물 (브이월드를 받지 않음)
  // 지도 위 마지막 사용자 조작 시각 (건물 카드를 닫을지 정할 때 씀)
  var lastUserInput = 0;
  ["pointerdown", "wheel", "touchstart"].forEach(function (t) {
    document.getElementById("map").addEventListener(t, function () { lastUserInput = Date.now(); }, { passive: true, capture: true });
  });
  var wantBasic = /[?&]map=basic(&|$)/.test(location.search);
  var wantReal = /[?&]map=real(&|$)/.test(location.search);
  if (window.vw && window.vw.Map && window.VWorldMap && !wantBasic) {
    // 데이터를 받는 동안 브이월드 지도를 먼저 띄운다
    engine = "vworld";
    // 브이월드 하단 바를 숨기는 대신 출처를 고지 줄에 표시
    document.getElementById("map-note").textContent += " · 지도 © 국토교통부 브이월드 (참고용)";
    vmap = VWorldMap.create({
      mapId: "map",
      realModels: wantReal,
      onPick: showVWorldPopup,
      // 사용자가 지도를 움직이면 건물 카드를 닫는다. 브이월드가 스스로 카메라를 맞추는 움직임(시작 후 시점 맞추기 등)으로는 닫지 않는다
      onMove: function () { var p = document.querySelector(".lm-popup"); if (p && lastUserInput > (p._openedAt || 0)) p.remove(); },
    });
  }

  function createBasicMap() {
    map = new maplibregl.Map({
      container: "map",
      // 바탕지도: 키가 필요 없는 OpenStreetMap 표준 타일 (흑백 처리)
      style: {
        version: 8,
        sources: {
          osm: {
            type: "raster",
            tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
            tileSize: 256,
            maxzoom: 19,
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> 기여자 · 건물: 브이월드 건물통합정보 · 건축물대장',
          },
        },
        layers: [{
          id: "osm", type: "raster", source: "osm",
          paint: { "raster-saturation": -1, "raster-contrast": -0.15, "raster-brightness-min": 0.08 },
        }],
      },
      center: window.REGION ? REGION.center : [128.583, 35.84],
      zoom: 15,
      pitch: VIEW_3D.pitch,
      bearing: VIEW_3D.bearing,
      maxPitch: 75,
      attributionControl: { compact: false },
    });
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-left");
    map.addControl(new ViewToggle(), "top-left");

    // 바탕지도 타일을 다 받기(load) 전에 건물부터 올린다.
    // 스타일을 객체로 넘기면 style.load 가 생성자 안에서 이미 끝날 수 있어 내부 플래그도 확인한다.
    // (isStyleLoaded()는 타일 로딩 중이면 false 라서 쓸 수 없음)
    return new Promise(function (resolve) {
      if (map.style && map.style._loaded) resolve(); else map.once("style.load", resolve);
    });
  }

  // 2D / 3D 전환 버튼 (기본 지도)
  function ViewToggle() {}
  ViewToggle.prototype.onAdd = function () {
    var div = document.createElement("div");
    div.className = "maplibregl-ctrl maplibregl-ctrl-group view-toggle";
    div.innerHTML = '<button type="button" title="2D/3D 전환" aria-label="2D/3D 전환">2D</button>';
    var btn = div.firstChild;
    btn.addEventListener("click", function () {
      var flat = map.getPitch() > 5;
      map.easeTo(flat ? { pitch: 0, bearing: 0 } : VIEW_3D);
    });
    map.on("pitchend", function () { btn.textContent = map.getPitch() > 5 ? "2D" : "3D"; });
    return div;
  };
  ViewToggle.prototype.onRemove = function () {};

  // 둘러보기(tour.js)가 쓰는 손잡이: 지도가 준비되면 ready 가 풀리고, 대표 구역으로 카메라를 맞추거나 건물 카드를 연다
  var mapReadyResolve;
  window.MirichaeMap = {
    ready: new Promise(function (res) { mapReadyResolve = res; }),
    focusZone: function () {
      if (!state.gosi || !state.gosi.zone) return;
      var bb = bboxOfGeom(state.gosi.zone.geometry);
      if (engine === "vworld" && vmap && vmap.view) vmap.view(bb);
      else if (map) map.fitBounds([[bb[0], bb[1]], [bb[2], bb[3]]], { padding: 40, pitch: VIEW_3D.pitch, bearing: VIEW_3D.bearing, duration: 800 });
    },
    openSampleCard: function () {
      if (!state.gosi) return;
      var keys = Object.keys(state.gosi.m).filter(function (k) { return state.gosi.m[k] === "T"; }).map(Number);
      // 구역 가운데에 가까운 대상 건물 (지도에서 잘 보이게)
      var bb = state.gosi.zone ? bboxOfGeom(state.gosi.zone.geometry) : null;
      var cx = bb ? (bb[0] + bb[2]) / 2 : 0, cy = bb ? (bb[1] + bb[3]) / 2 : 0;
      keys.sort(function (a, b) {
        var pa = centerOf(state.buildings.features[a].geometry), pb = centerOf(state.buildings.features[b].geometry);
        return Math.hypot(pa[0] - cx, pa[1] - cy) - Math.hypot(pb[0] - cx, pb[1] - cy);
      });
      var i = keys[0];
      if (i == null) return;
      var c = centerOf(state.buildings.features[i].geometry);
      if (engine === "vworld" && vmap && vmap.toScreen) {
        // 브이월드가 스스로 카메라를 옮겼을 수 있어 구역에 다시 맞춘 뒤, 그 건물 위치에 카드를 연다
        if (bb && vmap.view) vmap.view(bb);
        setTimeout(function () {
          var pos = vmap.toScreen(c[0], c[1], state.buildings.features[i].properties._h || 6);
          showVWorldPopup(i, pos || { x: 40, y: 40 });
        }, bb ? 1200 : 0);
      } else if (map && window.maplibregl) {
        new maplibregl.Popup({ maxWidth: "260px" }).setLngLat(c).setHTML(buildingCard(state.props[i])).addTo(map);
      }
    },
  };

  function startMap(bnd) {
    renderEngineToggle();
    if (vmap) {
      renderLegend();
      return vmap.ready.then(function () {
        vmap.add(state.buildings, bnd,
          function (i) { return state.buildings.features[i].properties._color; },
          function (i) { return state.buildings.features[i].properties._h; },
          state.gosi && state.gosi.zone ? bboxOfGeom(state.gosi.zone.geometry) : null);
        if (state.gosi && state.gosi.zone && vmap.setZones) vmap.setZones([state.gosi.zone]);
        renderLegend();
        drawBadges();
        mapReadyResolve();
      }).catch(function (err) {
        console.warn("브이월드 3D 지도를 쓰지 못해 기본 3D 지도로 표시합니다:", err.message);
        vmap = null;
        $("map").innerHTML = "";
        return startBasic(bnd);
      });
    }
    return startBasic(bnd);
  }

  function startBasic(bnd) {
    engine = "basic";
    renderLegend();
    renderEngineToggle();
    return loadMapLibre().then(createBasicMap).then(function () { addLayers(bnd); drawBadges(); });
  }

  // ---------------------------------------------------------------- 현장 점검 순번 배지
  // 건물 바닥면 첫 고리의 꼭짓점 평균 (작은 건물이라 무게중심 대신 써도 충분)
  function centerOf(geom) {
    var ring = geom.type === "MultiPolygon" ? geom.coordinates[0][0] : geom.coordinates[0];
    var n = ring.length > 1 ? ring.length - 1 : ring.length, x = 0, y = 0;
    for (var k = 0; k < n; k++) { x += ring[k][0]; y += ring[k][1]; }
    return [x / n, y / n];
  }
  var badgeMarkers = [];
  function drawBadges() {
    var list = state.badges && currentDemo() ? state.badgeList : [];
    var items = list.map(function (r) {
      var f = state.buildings.features[r.idx], c = centerOf(f.geometry);
      return { lon: c[0], lat: c[1], h: f.properties._h, text: r.rank };
    });
    if (engine === "vworld" && vmap && vmap.setBadges) { vmap.setBadges(items); return; }
    if (!map || !window.maplibregl) return;
    badgeMarkers.forEach(function (m) { m.remove(); });
    badgeMarkers = items.map(function (it) {
      var el = document.createElement("div");
      el.className = "rank-badge";
      el.textContent = it.text;
      el.title = "현장 점검 순번 " + it.text;
      return new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([it.lon, it.lat]).addTo(map);
    });
  }

  // 보기 설정: 지도 종류 세 가지를 작은 창에서 고른다 (주소: 없음 / ?map=real / ?map=basic)
  // 브이월드 키가 없는 배포에서는 가벼운 지도만 고를 수 있다고 알려 준다
  var VIEW_OPTS = [
    { k: "box", q: "", name: "항공사진 + 상자 건물", desc: "브이월드 항공사진 위에 층수만큼 세운 건물 (기본)" },
    { k: "real", q: "?map=real", name: "실제 건물 모델", desc: "브이월드 실제 3D 건물 모델에 색을 입힘. 무겁고 사양이 필요" },
    { k: "basic", q: "?map=basic", name: "가벼운 지도", desc: "흑백 지도 위 층수 높이 건물. 느리거나 행정망일 때" },
  ];
  function renderEngineToggle() {
    var old = document.querySelector(".view-set");
    if (old) old.remove();
    var here = engine !== "vworld" ? "basic" : wantReal ? "real" : "box";
    // 고른 법안(?bill=)은 지도 종류를 바꿔도 이어지게, 창을 열 때 주소를 만든다
    var href = function (q) {
      var bill = state.selected ? "bill=" + state.selected : "";
      return location.pathname + (q ? q + (bill ? "&" + bill : "") : bill ? "?" + bill : "");
    };
    var cur = VIEW_OPTS.filter(function (o) { return o.k === here; })[0];
    var wrap = document.createElement("div");
    wrap.className = "view-set" + (engine === "vworld" ? " on-vworld" : "");
    wrap.innerHTML = '<button type="button" class="view-set-btn" aria-haspopup="true" aria-expanded="false" aria-controls="view-pop">' +
      '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M8 1.8 14.2 5 8 8.2 1.8 5Z"/><path d="m1.8 8 6.2 3.2L14.2 8"/><path d="m1.8 11 6.2 3.2 6.2-3.2"/></svg>' +
      '보기 설정 <span class="cur">' + esc(cur.name) + "</span></button>" +
      '<div class="view-pop hidden" id="view-pop" role="menu"><div class="hd">지도 종류</div>' +
      VIEW_OPTS.map(function (o) {
        var on = o.k === here;
        var can = window.VWORLD_ON || o.k === "basic";
        var inner = '<span class="chk" aria-hidden="true"></span><b>' + esc(o.name) + "</b><small>" + esc(o.desc) + "</small>";
        return can
          ? '<a role="menuitemradio" aria-checked="' + on + '" aria-current="' + on + '" data-q="' + o.q + '" href="' + esc(href(o.q)) + '">' + inner + "</a>"
          : '<div class="off" role="menuitemradio" aria-checked="false" aria-disabled="true">' + inner + "</div>";
      }).join("") +
      (window.VWORLD_ON ? "" : '<div class="foot">이 배포에는 브이월드 키가 없어 가벼운 지도만 쓸 수 있습니다.</div>') + "</div>";
    $("map").parentNode.appendChild(wrap);
    var btn = wrap.querySelector(".view-set-btn"), pop = wrap.querySelector(".view-pop");
    var setOpen = function (open) {
      pop.classList.toggle("hidden", !open);
      btn.setAttribute("aria-expanded", String(open));
    };
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      pop.querySelectorAll("a[data-q]").forEach(function (a) { a.href = href(a.getAttribute("data-q")); });
      setOpen(pop.classList.contains("hidden"));
    });
    document.addEventListener("click", function (e) { if (!wrap.contains(e.target)) setOpen(false); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !pop.classList.contains("hidden")) { setOpen(false); btn.focus(); }
    });
  }

  // 브이월드 지도의 건물 속성 카드
  function showVWorldPopup(i, pos) {
    var old = document.querySelector(".lm-popup");
    // 한 번 누른 것이 두 번 들어오고 두 번째 고르기가 빈 곳으로 나오는 경우가 있어, 방금 연 카드는 빈 곳 클릭으로 닫지 않는다
    if (i === null && old && Date.now() - (old._openedAt || 0) < 700) return;
    if (old) old.remove();
    if (i === null) return;
    var div = document.createElement("div");
    div.className = "lm-popup";
    div._openedAt = Date.now();
    div.innerHTML = '<button type="button" class="close" aria-label="닫기">×</button>' + buildingCard(state.props[i]);
    $("map").parentNode.appendChild(div);
    var wrap = $("map").getBoundingClientRect();
    var w = div.offsetWidth, h = div.offsetHeight;
    div.style.left = Math.max(8, Math.min(pos.x + 12, wrap.width - w - 8)) + "px";
    div.style.top = Math.max(8, Math.min(pos.y - h / 2, wrap.height - h - 8)) + "px";
    div.querySelector(".close").addEventListener("click", function () { div.remove(); });
  }

  function heightOf(p) {
    return Judge.isEmpty(p.grnd_flr) ? NO_FLOOR_M : Number(p.grnd_flr) * FLOOR_M;
  }
  // 색을 흰색 쪽으로 섞어 옅게 (fill-extrusion 은 건물별 투명도를 줄 수 없어서)
  function fade(hex, t) {
    var n = parseInt(hex.slice(1), 16);
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    var mix = function (c) { return Math.round(c + (255 - c) * t); };
    return "rgb(" + mix(r) + "," + mix(g) + "," + mix(b) + ")";
  }

  function yearOf(p) {
    if (Judge.isEmpty(p.useapr_day)) return null;
    var y = parseInt(String(p.useapr_day).slice(0, 4), 10);
    return isNaN(y) ? null : y;
  }
  function ageBin(p) {
    var y = yearOf(p);
    if (y === null) return AGE_UNKNOWN;
    for (var i = 0; i < AGE_BINS.length; i++) if (AGE_BINS[i].test(y)) return AGE_BINS[i];
    return AGE_UNKNOWN;
  }

  function currentDemo() {
    return state.selected && state.demos[state.selected] ? state.demos[state.selected] : null;
  }

  // 고시 판정 색: 대상 빨강, 확인 필요 주황, 나머지는 옅게
  function gosiColor(p) {
    var c = state.gosi.m[p._k];
    return c === "T" ? STATUS_COLOR.대상 : c === "B" ? STATUS_COLOR.경계선 : STATUS_COLOR.비대상;
  }
  function bboxOfGeom(g) {
    var b = [Infinity, Infinity, -Infinity, -Infinity];
    (function walk(c) { if (typeof c[0] === "number") { b[0] = Math.min(b[0], c[0]); b[1] = Math.min(b[1], c[1]); b[2] = Math.max(b[2], c[0]); b[3] = Math.max(b[3], c[1]); } else c.forEach(walk); })(g.coordinates);
    return b;
  }

  function colorFor(p) {
    if (state.gosi) return gosiColor(p);
    var demo = currentDemo();
    if (!demo) return ageBin(p).color;
    var r = Judge.judge(p, demo.rule);
    // 판정불가 중 속성 없음은 옅게
    return r.reason.indexOf("속성 없음") === 0 ? fade(STATUS_COLOR[r.status], 0.65) : STATUS_COLOR[r.status];
  }

  function dateText(d) {
    if (Judge.isEmpty(d)) return "-";
    d = String(d);
    return d.length >= 8 ? d.slice(0, 4) + "." + d.slice(4, 6) + "." + d.slice(6, 8) : d;
  }
  function val(v, unit) {
    return Judge.isEmpty(v) ? '<span class="muted">정보 없음</span>' : esc(v) + (unit || "");
  }

  function buildingCard(p) {
    var demo = currentDemo();
    // 값 출처: 브이월드 → 건축물대장 표제부(p.reg 에 채운 속성 이름) → 그래도 비면 모델 추정(참고용)
    function src(attr, html) {
      return p.reg && p.reg.indexOf(attr) >= 0 ? html + ' <span class="muted">(건축물대장 표제부)</span>' : html;
    }
    var rows = [
      ["주용도", Judge.isEmpty(p.usability) ? val(null) : src("usability", esc(Judge.useName(p.usability)))],
      ["연면적", Judge.isEmpty(p.totalarea) ? val(null) : src("totalarea", fmt(p.totalarea) + "㎡")],
      ["지상층수", Judge.isEmpty(p.grnd_flr) ? val(null) : src("grnd_flr", val(p.grnd_flr, "층"))],
      ["사용승인일", Judge.isEmpty(p.useapr_day) ? val(null) : src("useapr_day", dateText(p.useapr_day))],
      ["구조", Judge.isEmpty(p.strct_cd) ? val(null) : esc(Judge.structName(p.strct_cd))],
      ["PNU", val(p.pnu)],
    ];
    // 남구 건축물대장 결합본에는 구조 칸이 없다 → 칸이 없으면 줄을 뺀다 (값이 빈 것과 구분)
    if (!("strct_cd" in p)) rows.splice(4, 1);
    // 세대수는 건축물대장 표제부에만 있어(동별 값) 있을 때만 보인다
    if (!Judge.isEmpty(p.hhld_cnt)) rows.splice(5, 0, ["세대수", src("hhld_cnt", fmt(p.hhld_cnt) + "세대")]);
    // 속성이 빈 건물: 모델 추정 구간 (notebooks/building_imputation.ipynb). 판정에는 쓰지 않음
    // [속성, 구간 이름 키, 확률 키, 카드 이름, 넣을 자리(그 속성 줄 바로 아래)]
    // 방법(est_*_m)은 노트북이 대상마다 더 잘 맞는 쪽으로 고름: 모델 또는 이웃 8동 다수결
    [["useapr_day", "est_year", "est_year_p", "추정 사용승인 연대", 4, "est_year_m"],
     ["grnd_flr", "est_flr", "est_p", "추정 지상층수", 3, "est_flr_m"],
     ["totalarea", "est_area", "est_area_p", "추정 연면적", 2, "est_area_m"]].forEach(function (e) {
      if (!Judge.isEmpty(p[e[0]]) || Judge.isEmpty(p[e[1]])) return;
      var how = p[e[5]] === "이웃 8동 다수결" ? "이웃 8동 다수결" : "모델 추정";
      rows.splice(e[4], 0, [e[3], esc(p[e[1]]) +
        ' <span class="muted">(' + how + (p[e[2]] ? " " + Math.round(p[e[2]] * 100) + "%" : "") +
        ", 참고용 · 판정에 쓰지 않음)</span>"]);
    });
    if (p.reg_flag === "REG_PARCEL") rows.push(["대장 연결", '<span class="muted">필지 대표값 (한 필지 여러 동 중 주건축물 값)</span>']);
    if (p.reg_flag === "REG_NA") rows.push(["대장 연결", '<span class="muted">건축물대장과 맞추지 못함</span>']);
    var html = '<div class="bcard"><h4>건물 속성</h4><table>' +
      rows.map(function (r) { return "<tr><th>" + r[0] + "</th><td>" + r[1] + "</td></tr>"; }).join("") +
      "</table>";
    if (state.gosi) {
      var g = state.gosi, c = g.m[p._k];
      var st = c === "T" ? "대상" : c === "B" ? "확인 필요" : "해당 없음";
      html += '<div class="verdict"><b style="color:' + (c === "T" ? STATUS_COLOR.대상 : c === "B" ? STATUS_COLOR.경계선 : "inherit") + '">' + st +
        "</b> · " + esc(g.item.zone) + (g.reasons[p._k] ? '<br><span class="muted">' + esc(g.reasons[p._k]) + "</span>" : "") + "</div>" +
        '<p class="small" style="margin:6px 0 0"><a href="gosi.html?gosi=' + encodeURIComponent(g.item.id) + '">고시 상세</a>' +
        (c ? ' · <a href="gosi.html?gosi=' + encodeURIComponent(g.item.id) + '&tab=draft">검토서 초안</a>' : "") + "</p>";
    } else if (demo) {
      var r = Judge.judge(p, demo.rule);
      html += '<div class="verdict"><b style="color:' + STATUS_COLOR[r.status] + '">' + r.status +
        "</b> · " + esc(r.reason) + "</div>";
    }
    return html + "</div>";
  }

  function renderLegend() {
    var demo = currentDemo();
    var html;
    if (state.gosi) {
      var gc = state.gosi.item.counts;
      html = "<h4>고시 구역 판정</h4>" +
        '<div class="row" title="토지이용계획 정비구역 속성과 구역 도형이 모두 해당"><span class="sw" style="background:' + STATUS_COLOR.대상 + '"></span>대상<span class="n">' + fmt(gc.대상) + "동</span></div>" +
        '<div class="row" title="두 기준 중 하나만 해당"><span class="sw" style="background:' + STATUS_COLOR.경계선 + '"></span>확인 필요<span class="n">' + fmt(gc.경계선) + "동</span></div>" +
        '<div class="row"><span class="sw" style="background:' + STATUS_COLOR.비대상 + '"></span>해당 없음</div>' +
        '<div class="row"><span class="sw" style="background:transparent;border:2px solid #1d4e89"></span>구역 경계 (브이월드 ' + esc(state.gosi.item.zone_kind || "") + "구역)</div>";
    } else if (demo) {
      var c = Judge.countAll(state.props, demo.rule).counts;
      html = "<h4>판정 결과</h4>" + Judge.STATUSES.map(function (s) {
        return '<div class="row" title="' + STATUS_DESC[s] + '"><span class="sw" style="background:' +
          STATUS_COLOR[s] + '"></span>' + s + '<span class="n">' + fmt(c[s]) + "동</span></div>";
      }).join("") + '<div class="row muted small"><span class="sw" style="background:' + STATUS_COLOR.판정불가 +
        ';opacity:.3"></span>옅은 색: 속성 없음</div>';
    } else {
      var counts = new Map();
      state.props.forEach(function (p) { var b = ageBin(p); counts.set(b, (counts.get(b) || 0) + 1); });
      html = "<h4>사용승인 연도 (노후도)</h4>" + AGE_BINS.concat([AGE_UNKNOWN]).map(function (b) {
        return '<div class="row"><span class="sw" style="background:' + b.color + '"></span>' + b.label +
          '<span class="n">' + fmt(counts.get(b) || 0) + "</span></div>";
      }).join("");
    }
    if (engine === "vworld") {
      html += '<div class="row muted small legend-note">' +
        (vmap && vmap.classify() ? "건물: 브이월드 3D 모델 · 색: 바닥면 기준" : "높이: 지상층수 × " + FLOOR_M + "m (추정)") + "</div>";
    } else {
      html += '<div class="row muted small legend-note">높이: 지상층수 × ' + FLOOR_M + "m (추정)</div>";
    }
    $("legend").innerHTML = html;
  }

  var colorKey = null;   // 지금 칠한 색 기준 (노후도 / 판정 시범 번호)
  function restyle() {
    var key = state.gosi ? "gosi:" + state.gosi.item.id : currentDemo() ? state.selected : "age";
    if (key === colorKey) { renderLegend(); return; }
    colorKey = key;
    if (state.buildings) {
      state.buildings.features.forEach(function (f) {
        f.properties._color = colorFor(state.props[f.properties._i]);
      });
      if (engine === "vworld" && vmap) {
        vmap.recolor(function (i) { return state.buildings.features[i].properties._color; });
      } else if (map) {
        var src = map.getSource("bldg");
        if (src) src.setData(state.buildings);
      }
    }
    renderLegend();
  }

  // ---------------------------------------------------------------- 패널
  function renderFields() {
    var cnt = {};
    state.bills.forEach(function (b) { cnt[b.field] = (cnt[b.field] || 0) + 1; });
    var keys = Object.keys(state.fields);
    $("field-list").innerHTML = keys.map(function (k) {
      return '<label title="' + esc(state.fields[k]) + '"><input type="checkbox" value="' + k + '"' +
        (state.checked.has(Number(k)) ? " checked" : "") + '><span class="fname">' + k + ". " +
        esc(state.fields[k]) + '</span><span class="fcnt">' + (cnt[k] || 0) + "</span></label>";
    }).join("");
  }

  function filteredBills() {
    var q = state.query.trim().toLowerCase();
    return state.bills.filter(function (b) {
      if (!state.checked.has(b.field)) return false;
      if (!q) return true;
      return b._q.indexOf(q) >= 0;
    });
  }

  // 심사 단계 배지 (법사위 이후 진행 중이면 강조, 종결이면 점선)
  function stageBadge(b, withDate) {
    if (!b.stage) return "";
    var k = Judge.stageKind(b);
    return '<span class="meta-t" title="국회 심사 단계' + (b.stage_date ? " · " + esc(b.stage_date) : "") + '">' +
      esc(b.stage) + (withDate && b.stage_date ? " " + esc(b.stage_date) : "") + "</span>";
  }

  function renderBills() {
    var list = filteredBills();
    $("bill-count").textContent = "법안 " + fmt(list.length) + "건 / 전체 " + fmt(state.bills.length) + "건";
    // 판정한 법안을 맨 위로, 그중 남구 영향(대상+경계선)이 큰 순
    var weight = function (b) { var d = state.demos[b.no]; return d ? 1 + d.counts.대상 + d.counts.경계선 : 0; };
    list.sort(function (a, b) { return weight(b) - weight(a); });
    $("bill-list").innerHTML = list.map(function (b) {
      var badges = "";
      if (state.demos[b.no]) {
        var dd = state.demos[b.no], hit = dd.counts.대상 + dd.counts.경계선;
        badges += '<span class="meta-t strong">' + (hit ? fmt(hit) + "동" : "판정 0동") + "</span>";
      }
      if (b.conf != null && b.conf < CONF_LOW) badges += '<span class="badge check" title="자동 분류가 불확실합니다. 분야를 직접 확인하세요">확인 필요</span>';
      return '<li tabindex="0" data-no="' + b.no + '"' + (state.selected === b.no ? ' class="active"' : "") + ">" +
        '<div class="b-name">' + esc(b.name) + "</div>" +
        '<div class="b-meta"><span>' + esc(b.date) + "</span><span>" + esc(b.committee) + "</span>" +
        stageBadge(b) + '<span class="meta-t">' + esc(state.fields[b.field] || "미분류") + "</span>" + badges + "</div></li>";
    }).join("") || '<li class="muted">조건에 맞는 법안이 없습니다.</li>';
  }

  function ruleText(rule) {
    return JSON.stringify(rule).replace(/,"/g, ', "').replace(/:/g, ": ");
  }

  function renderGosiDetail() {
    var el = $("detail"), g = state.gosi.item;
    el.innerHTML = '<button class="close" type="button" aria-label="닫기">×</button>' +
      '<p class="muted small" style="margin:0">' + esc(g.kind) + " · " + esc(g.no) + " · " + esc(g.date) + "</p>" +
      "<h3>" + esc(g.zone) + "</h3>" +
      '<div class="b-meta"><span class="meta-t">' + esc(g.change) + "</span>" + (g.role === "대표" ? '<span class="badge rep">대표 사례</span>' : "") +
      (g.pending ? '<span class="badge wait" title="구역 도형 기준일 ' + esc(g.zone_gosi_date) + '">반영 대기</span>' : "") + "</div>" +
      '<p class="verdict-line">남구 건물 <b>' + fmt(g.counts.대상) + "동</b>에 닿습니다</p>" +
      '<div class="judge-box plain"><div class="counts two"><div><b>' + fmt(g.counts.대상) + '</b><span><i style="background:' + STATUS_COLOR.대상 + '"></i>대상</span></div>' +
      '<div><b>' + fmt(g.counts.경계선) + '</b><span><i style="background:' + STATUS_COLOR.경계선 + '"></i>확인 필요</span></div></div>' +
      '<p class="note">토지이용계획 정비구역 속성과 브이월드 구역 도형이 모두 해당하면 대상, 하나만 해당하면 확인 필요입니다.' +
      (g.pending ? " 구역 도형은 " + esc(g.zone_gosi_date) + " 고시 기준이라 이번 고시 변경이 아직 반영되지 않았을 수 있습니다." : "") + "</p></div>" +
      '<p><a href="gosi.html?gosi=' + encodeURIComponent(g.id) + '">고시 상세</a> · <a href="gosi.html?gosi=' + encodeURIComponent(g.id) + '&tab=check">원문 대조</a> · <a href="gosi.html?gosi=' + encodeURIComponent(g.id) + '&tab=draft">검토서 초안</a></p>';
    el.classList.remove("hidden");
    el.querySelector(".close").addEventListener("click", function () { location.href = location.pathname; });
  }

  function renderDetail() {
    if (state.gosi && !state.selected) { renderGosiDetail(); return; }
    var el = $("detail");
    var b = state.bills.find(function (x) { return x.no === state.selected; });
    if (!b) { el.classList.add("hidden"); el.innerHTML = ""; return; }
    var demo = state.demos[b.no];
    var html = '<button class="close" type="button" aria-label="닫기">×</button>' +
      "<h3>" + esc(b.name) + "</h3>" +
      '<div class="b-meta"><span>의안번호 ' + esc(b.no) + "</span><span>" + esc(b.date) + "</span><span>" +
      esc(b.committee) + '</span><span class="meta-t" title="법안 내용으로 자동 분류한 분야입니다">' + esc(state.fields[b.field] || "미분류") + " (자동 분류)</span>" +
      (b.conf != null && b.conf < CONF_LOW ? '<span class="badge check">확인 필요</span>' : "") + stageBadge(b, true) + "</div>";

    if (demo) {
      var res = Judge.countAll(state.props, demo.rule);
      var c = res.counts;
      var reasonLines = Object.keys(res.reasons).filter(function (k) { return k.indexOf("판정불가|") === 0; })
        .map(function (k) { return k.split("|")[1] + " " + fmt(res.reasons[k]) + "동"; }).join(" · ");
      html += '<div class="judge-box"><h4>판정 (' + REGION_NAME + " " + fmt(state.props.length) + "동)</h4>" +
        '<p class="method">기준 추출: ' + (/^AI/.test(demo.method || "") ? "AI 추출 (원문과 맞춰 봄, 담당자 검토 전)" : "사람 추출") + "</p>" +
        '<div class="quote">' + esc(demo.source_text) + "</div>" +
        '<div class="rule">' + esc(ruleText(demo.rule)) + "</div>" +
        '<div class="counts">' + Judge.STATUSES.map(function (s) {
          return '<div><b>' + fmt(c[s]) + '</b><span><i style="background:' + STATUS_COLOR[s] + '"></i>' + s + "</span></div>";
        }).join("") + "</div>" +
        '<p class="conclusion">' + esc(demo.conclusion) + "</p>" +
        (reasonLines ? '<p class="note">판정불가 내역: ' + esc(reasonLines) + "</p>" : "") +
        '<p class="note">' + esc(demo.rule_note) + "</p></div>" +
        '<div id="na-box"></div>';
    } else {
      html += '<p class="pending">이 법안은 아직 적용 기준(용도·면적·층수·연도)을 추출하지 않았습니다. 지도는 노후도 색으로 표시합니다.</p>';
    }
    html += '<p class="summary">' + esc(b.summary) + "</p>" +
      '<a href="' + esc(b.link) + '" target="_blank" rel="noopener">의안정보시스템에서 원문 보기 ↗</a>';
    el.innerHTML = html;
    el.classList.remove("hidden");
    el.querySelector(".close").addEventListener("click", function () { select(null); });
    state.badgeList = [];
    if (demo && window.NextActions) {
      var na = NextActions.render({
        el: $("na-box"), bill: b, demo: demo, props: state.props, region: REGION_NAME, compact: true, badges: state.badges,
        onBadges: function (on, top) { state.badges = on; state.badgeList = top; drawBadges(); },
      });
      state.badgeList = na.list.slice(0, NextActions.BADGE_N);
    }
    drawBadges();
  }

  function select(no) {
    if (state.gosi && no) { state.gosi = null; document.body.classList.remove("gosi-mode"); if (vmap && vmap.setZones) vmap.setZones([]); setZoneLayer(null); history.replaceState(null, "", location.pathname + "?bill=" + no); }
    state.selected = state.selected === no ? null : no;
    renderBills();
    renderDetail();
    restyle();
    if (state.selected && window.matchMedia("(max-width: 760px)").matches) {
      $("detail").scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  // ---------------------------------------------------------------- 이벤트
  $("field-list").addEventListener("change", function (e) {
    var v = Number(e.target.value);
    if (e.target.checked) state.checked.add(v); else state.checked.delete(v);
    renderBills();
  });
  $("f-all").addEventListener("click", function () {
    Object.keys(state.fields).forEach(function (k) { state.checked.add(Number(k)); });
    state.checked.add(null);
    renderFields(); renderBills();
  });
  $("f-none").addEventListener("click", function () {
    state.checked.clear();
    renderFields(); renderBills();
  });
  var searchTimer = null;
  $("search").addEventListener("input", function (e) {
    state.query = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(renderBills, 120);
  });
  $("bill-list").addEventListener("click", function (e) {
    var li = e.target.closest("li[data-no]");
    if (li) select(li.getAttribute("data-no"));
  });
  $("bill-list").addEventListener("keydown", function (e) {
    var li = e.target.closest("li[data-no]");
    if (li && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); select(li.getAttribute("data-no")); }
  });

  // ---------------------------------------------------------------- 시작
  function getJSON(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(url + " " + r.status);
      return r.json();
    });
  }

  // 고시 화면의 「3D 지도에서 보기」(?gosi=토지이음 seq)
  var wantGosi = (location.search.match(/[?&]gosi=(\d+)/) || [])[1] || null;
  function setGosi(r) {
    var item = r[0].filter(function (g) { return g.id === wantGosi && g.status === "판정"; })[0];
    if (!item) return;
    var j = r[1].g[item.id], m = {};
    j.대상.forEach(function (i) { m[i] = "T"; });
    j.경계선.forEach(function (i) { m[i] = "B"; });
    var zone = r[2].features.filter(function (f) { return f.properties.pilot === item.no; })[0] || null;
    state.gosi = { item: item, m: m, reasons: j.reasons || {}, zone: zone };
    document.body.classList.add("gosi-mode");   // 고시를 고르면 법안 분야 체크박스·검색을 숨김
  }
  function setZoneLayer(zone) {
    if (!map || !map.getSource) return;
    var data = { type: "FeatureCollection", features: zone ? [zone] : [] };
    if (map.getSource("zone")) map.getSource("zone").setData(data);
    else {
      map.addSource("zone", { type: "geojson", data: data });
      map.addLayer({ id: "zone", type: "line", source: "zone", paint: { "line-color": "#1d4e89", "line-width": 4 } });
    }
  }

  Promise.all([
    getJSON("data/buildings.geojson"),
    getJSON("data/boundary.geojson"),
    getJSON("data/bills.json"),
    getJSON("data/demo_rules.json"),
    wantGosi ? Promise.all([getJSON("data/namgu/gosi.json"), getJSON("data/namgu/judge.json"), getJSON("data/namgu/zones.json")]).catch(function () { return null; }) : null,
  ]).then(function (res) {
    var bldg = res[0], bnd = res[1], bills = res[2], demo = res[3];

    // 건축·주택·도시계획·정비 분야 법안만 (web/region.js, docs/decisions.md)
    state.fields = window.REGION ? REGION.keepFields(bills.fields) : bills.fields;
    if (typeof bills.review_threshold === "number") CONF_LOW = bills.review_threshold;
    state.bills = window.REGION ? bills.bills.filter(REGION.keepBill) : bills.bills;
    state.bills.forEach(function (b) { b._q = (b.name + " " + b.no + " " + b.summary + " " + b.committee).toLowerCase(); });
    Object.keys(state.fields).forEach(function (k) { state.checked.add(Number(k)); });
    state.checked.add(null); // 분야 예측이 없는 법안
    var shown = {};
    state.bills.forEach(function (b) { shown[b.no] = true; });
    demo.demos.forEach(function (d) { if (shown[d.bill_no]) state.demos[d.bill_no] = d; });
    state.props = bldg.features.map(function (f, i) { f.properties._k = i; return f.properties; });
    if (res[4]) setGosi(res[4]);
    $("bldg-total").textContent = fmt(state.props.length);

    // 지도용 사본: 원래 속성은 state.props 에 두고, 지도에는 번호·높이·색만 싣는다
    state.buildings = {
      type: "FeatureCollection",
      features: bldg.features.map(function (f, i) {
        return { type: "Feature", geometry: f.geometry,
          properties: { _i: i, _h: heightOf(f.properties), _color: colorFor(f.properties) } };
      }),
    };

    colorKey = state.gosi ? "gosi:" + state.gosi.item.id : "age";
    renderFields();
    if (state.gosi) renderDetail();
    renderBills();
    renderLegend();
    selfCheck();

    // 행정 화면의 "지도에서 보기"(?bill=번호)로 들어오면 그 법안을 골라 둔다
    var want = location.search.match(/[?&]bill=(\d+)/);
    if (want && state.bills.some(function (b) { return b.no === want[1]; })) select(want[1]);

    return startMap(bnd);
  }).catch(function (err) {
    console.error(err);
    $("bill-list").innerHTML = '<li class="muted">데이터를 불러오지 못했습니다: ' + esc(err.message) + "</li>";
  });

  function addLayers(bnd) {
    map.addSource("bldg", { type: "geojson", data: state.buildings });
    map.addSource("boundary", { type: "geojson", data: bnd });
    map.addLayer({
      id: "bldg", type: "fill-extrusion", source: "bldg",
      paint: {
        "fill-extrusion-color": ["get", "_color"],
        "fill-extrusion-height": ["get", "_h"],
        "fill-extrusion-base": 0,
        "fill-extrusion-opacity": 0.9,
        "fill-extrusion-vertical-gradient": true,
      },
    });
    map.addLayer({
      id: "boundary", type: "line", source: "boundary",
      paint: { "line-color": "#102038", "line-width": 2, "line-dasharray": [3, 2] },
    });

    // 경계(남구 법정동 전체)에 맞춰 보기. 고시를 골랐으면 그 구역에 맞춘다
    var b = new maplibregl.LngLatBounds();
    var walkB = function (c) { if (typeof c[0] === "number") b.extend(c); else c.forEach(walkB); };
    if (state.gosi && state.gosi.zone) walkB(state.gosi.zone.geometry.coordinates);
    else bnd.features.forEach(function (f) { walkB(f.geometry.coordinates); });
    map.fitBounds(b, { padding: 30, pitch: VIEW_3D.pitch, bearing: VIEW_3D.bearing, duration: 0 });
    if (state.gosi) setZoneLayer(state.gosi.zone);

    map.on("click", "bldg", function (e) {
      var p = state.props[e.features[0].properties._i];
      new maplibregl.Popup({ maxWidth: "260px" }).setLngLat(e.lngLat).setHTML(buildingCard(p)).addTo(map);
    });
    map.on("mouseenter", "bldg", function () { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", "bldg", function () { map.getCanvas().style.cursor = ""; });
  }

  // 시범 규칙의 동수가 미리 계산한 숫자(collect/build_namgu_web.js 결과)와 같은지 콘솔에서 확인
  function selfCheck() {
    console.group("[미리채] 판정 동수 확인");
    Object.keys(state.demos).forEach(function (no) {
      var d = state.demos[no];
      var got = Judge.countAll(state.props, d.rule).counts;
      var ok = Judge.STATUSES.every(function (s) { return got[s] === d.counts[s]; });
      console.log((ok ? "✅ 일치" : "❌ 불일치") + " " + no + " " + d.title, { judge_js: got, expected: d.counts });
      if (no === "2220631") {
        var maxArea = Math.max.apply(null, state.props.map(function (p) { return Number(p.totalarea) || 0; }));
        console.log("   " + REGION_NAME + " 최대 연면적 " + fmt(Math.round(maxArea)) + "㎡ (기대 " + fmt(d.max_totalarea) + "㎡) · 대상 " + got.대상 + "동 · 경계선 " + got.경계선 + "동");
      }
      if (no === "2220895") {
        var n2 = state.props.filter(function (p) { return !Judge.isEmpty(p.grnd_flr) && p.grnd_flr >= 2; }).length;
        console.log("   2층 이상 후보 " + fmt(n2) + "동 (기대 " + fmt(d.candidates_2f_plus) + "동) → 시행령 위임으로 판정불가");
      }
    });
    console.groupEnd();
  }
})();
