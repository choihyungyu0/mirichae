/* 우리 집 확인: 동·지번 → 판정을 마친 정비구역 해당 여부. 입력값은 저장·전송하지 않는다. */
(function () {
  "use strict";
  var D = null;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var ymd = function (s) { return String(s || "").replace(/-/g, "."); };
  var fmt = function (n) { return Number(n).toLocaleString("ko-KR"); };

  function norm(v) {
    v = String(v || "").replace(/\s+/g, "").replace(/번지$/, "").replace(/^산/, "");
    var m = v.match(/^(\d+)(?:-(\d+))?$/);
    if (!m) return null;
    return m[2] && m[2] !== "0" ? m[1] + "-" + String(Number(m[2])) : String(Number(m[1]));
  }
  function row(k, v) { return "<dt>" + k + "</dt><dd>" + v + "</dd>"; }

  function show(dong, raw) {
    var out = $("res-out"), j = norm(raw);
    if (!j) { out.innerHTML = '<div class="res-card"><p class="res-k">입력 확인</p><p class="res-t">지번은 숫자로 적어 주세요. 예: 1097-1</p></div>'; return; }
    var hits = (D.parcels[dong] || {})[j];
    // 주거환경개선지구(UDS100) 필지는 관리자 화면과 같은 문구로 따로 알린다
    var ui = !hits && D.uds && (D.uds.parcels[dong] || {})[j];
    if (ui) {
      var L = [];
      ui.forEach(function (i) { if (L.indexOf(D.uds.labels[i]) < 0) L.push(D.uds.labels[i]); });
      out.innerHTML = '<div class="res-card"><p class="res-k">판정을 마친 구역 기준</p><p class="res-t">' + esc(dong) + " " + esc(j) + "번지: " + D.zones.length + "곳에는 없음. " + esc(L.join(" · ")) + "</p>" +
        '<p class="res-next">판정을 마친 정비구역 ' + D.zones.length + "곳에는 들어 있지 않고, 토지이용계획에 주거환경개선지구로 등록된 필지입니다. 정비구역과는 다른 지구라 자세한 내용은 남구청 건축과에 확인해 주세요.</p></div>";
      return;
    }
    if (!hits) {
      out.innerHTML = '<div class="res-card"><p class="res-k">판정을 마친 구역 기준</p><p class="res-t">' + esc(dong) + " " + esc(j) + "번지는 판정을 마친 정비구역 " + D.zones.length + "곳에 들어 있지 않습니다</p>" +
        '<p class="res-next">남구 정비구역 ' + D.ledger_total + "곳 가운데 " + (D.ledger_total - D.zones.length) + "곳은 아직 판정 전입니다. 정확한 내용은 남구청 건축과에 확인해 주세요.</p></div>";
      return;
    }
    out.innerHTML = hits.map(function (h) {
      var z = D.zones[h[0]], ok = h[1] === 1;
      return '<div class="res-card ' + (ok ? "hit" : "near") + '"><p class="res-k">' + (ok ? "정비 고시 영향 범위" : "확인 필요") + "</p>" +
        '<p class="res-t">' + esc(dong) + " " + esc(j) + "번지는 " + esc(z.name) + (ok ? "에 들어 있습니다" : " 자료 두 가지 중 한쪽에만 나옵니다") + "</p><dl>" +
        row("근거 고시", esc(z.gosi_no) + " (" + ymd(z.gosi_date) + ') · <a href="gosi.html?gosi=' + esc(z.gosi_id) + '">고시 보기</a>') +
        row("추진 단계", esc(z.stage || "확인 전")) +
        row("계획 세대", z.households ? fmt(z.households) + "세대" : "공개 자료 없음") +
        row("판정 근거", ok ? "토지이용계획 정비구역 속성과 구역 도형이 모두 해당" : "두 자료 가운데 한쪽만 해당") +
        row("이 필지 건물", h[2] ? h[2] + "동" : "건축물 자료 없음") + "</dl>" +
        '<p class="res-next">' + (ok ? "이 화면은 공개 자료로 계산한 안내입니다. 보상·이주 등 구체 사항은 남구청 건축과와 해당 조합에 확인해 주세요." : "구역 지도(" + ymd(z.shape_date) + " 기준)가 최근 고시보다 이전이라 경계가 다를 수 있습니다. 남구청 건축과에 확인해 주세요.") + "</p></div>";
    }).join("");
  }

  fetch("data/namgu/resident.json").then(function (r) { return r.json(); }).then(function (d) {
    D = d;
    $("hdr-zones").textContent = d.zones.length;
    $("res-count").textContent = d.zones.length + "곳 · 필지 " + fmt(d.total) + "곳";
    $("res-zones").innerHTML = "<thead><tr><th>구역</th><th>추진 단계</th><th class=\"num\">계획 세대</th><th class=\"num\">필지</th><th>근거 고시</th></tr></thead><tbody>" +
      d.zones.map(function (z) {
        return "<tr><td>" + esc(z.name) + "</td><td>" + esc(z.stage || "") + '</td><td class="num">' + (z.households ? fmt(z.households) : "") + '</td><td class="num">' + fmt(z.parcels) +
          '</td><td><a href="gosi.html?gosi=' + esc(z.gosi_id) + '">' + esc(z.gosi_no.replace("대구광역시 ", "")) + "</a> " + ymd(z.gosi_date) + "</td></tr>";
      }).join("") + "</tbody>";
    $("res-note").textContent = "남구 정비구역 " + d.ledger_total + "곳 가운데 " + d.zones.length + "곳을 판정했습니다. 나머지는 구역 자료를 확보하는 대로 추가합니다.";
    var q = new URLSearchParams(location.search);
    if (q.get("d") && q.get("j")) { $("res-dong").value = q.get("d"); $("res-jibun").value = q.get("j"); show(q.get("d"), q.get("j")); }
  });
  $("res-form").addEventListener("submit", function (e) { e.preventDefault(); if (D) show($("res-dong").value, $("res-jibun").value); });
  document.querySelectorAll(".chip").forEach(function (b) {
    b.addEventListener("click", function () { $("res-dong").value = b.dataset.d; $("res-jibun").value = b.dataset.j; if (D) show(b.dataset.d, b.dataset.j); });
  });
})();
