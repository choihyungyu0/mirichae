#!/usr/bin/env node
/*
 * 배포 주소 흐름 확인 + 제안서용 캡처 → docs/screens_deploy/
 *
 *   node collect/verify_deploy.js            (BASE 기본 https://mirichae.vercel.app/)
 *
 * 흐름: 상황판 → (고시 탭) → 대명6동 44구역 → 3D 지도 → 건물 카드 → 검토서 → 한글 내려받기, 그리고 375폭 가로 넘침 확인.
 * 크롬을 화면 없이 띄우되 WebGL(SwiftShader)을 켜고 실제 시간만큼 기다린다. 브이월드 경고창(키·도메인 오류)이 뜨면 그 문구를 그대로 남기고 멈춘다.
 * PC 캡처는 1440폭. 3D 지도는 고른 고시 구역에 맞춰 시작하므로(대표 사례 구역이 지도 가운데), 가운데와의 차이를 재서 남긴다.
 */
"use strict";
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const CHROME = process.env.CHROME || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE || "https://mirichae.vercel.app/";
const OUT = path.resolve(__dirname, "..", "docs", process.env.OUT_DIR || "screens_deploy");
const DL = fs.mkdtempSync(path.join(os.tmpdir(), "mirichae-dl-"));
const PORT = 9335;
const REP = "624563";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PC = { width: 1440, height: 900, mobile: false, deviceScaleFactor: 1 };
const M = { width: 375, height: 812, mobile: true, deviceScaleFactor: 2 };
const log = [];
const say = (s) => { log.push(s); console.log(s); };

async function open(vp) {
  const t = await fetch("http://127.0.0.1:" + PORT + "/json/new?about:blank", { method: "PUT" }).then((r) => r.json());
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const wait = {}, events = { dialogs: [], console: [] };
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && wait[m.id]) { wait[m.id](m); delete wait[m.id]; return; }
    if (m.method === "Page.javascriptDialogOpening") {
      events.dialogs.push(m.params.message);
      send("Page.handleJavaScriptDialog", { accept: true });
    }
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") events.console.push(m.params.args.map((a) => a.value || a.description || "").join(" "));
    if (m.method === "Runtime.exceptionThrown") events.console.push(m.params.exceptionDetails.text + " " + ((m.params.exceptionDetails.exception || {}).description || ""));
  };
  const send = (method, params) => new Promise((res) => { const i = ++id; wait[i] = res; ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", vp);
  if (vp.mobile) await send("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36" });
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: DL });
  const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true }); return r.result && r.result.result ? r.result.result.value : undefined; };
  const go = async (u, ms) => { await send("Page.navigate", { url: BASE + u }); await sleep(ms); };
  const shot = async (name, full) => {
    let params = { format: "png" };
    if (full) {
      await ev("(function(){var s=document.getElementById('status');if(s){s.style.position='static';document.body.style.paddingBottom='0'}})()");
      const m = await send("Page.getLayoutMetrics");
      const cs = m.result.cssContentSize || m.result.contentSize;
      params = { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: vp.width, height: Math.min(cs.height, 4000), scale: 1 } };
    }
    const s = await send("Page.captureScreenshot", params);
    fs.writeFileSync(path.join(OUT, name + ".png"), Buffer.from(s.result.data, "base64"));
    say("  캡처 " + name);
  };
  const click = async (x, y) => {
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
    await sleep(80);
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
  };
  return { send, ev, go, shot, click, events, close: () => { ws.close(); return fetch("http://127.0.0.1:" + PORT + "/json/close/" + t.id).catch(() => {}); } };
}

/** 대표 사례 구역 가운데를 지도 가운데로: 구역 도형 중심 위로 카메라를 옮긴다 (비스듬히 내려다봄) */
const CENTER_ZONE = "(async function(){try{var z=await fetch('data/namgu/zones.json').then(r=>r.json());var f=z.features.filter(function(x){return String(x.properties.pilot).indexOf('2025-184')>=0})[0];" +
  "var b=[1e9,1e9,-1e9,-1e9];(function w(c){if(typeof c[0]==='number'){b[0]=Math.min(b[0],c[0]);b[1]=Math.min(b[1],c[1]);b[2]=Math.max(b[2],c[0]);b[3]=Math.max(b[3],c[1]);}else c.forEach(w)})(f.geometry.coordinates);" +
  "var T=Cesium.SceneTransforms;var p=(T.wgs84ToWindowCoordinates||T.worldToWindowCoordinates)(ws3d.viewer.scene,Cesium.Cartesian3.fromDegrees((b[0]+b[2])/2,(b[1]+b[3])/2,0));var m=document.getElementById('map');" +
  "return {x:p.x,y:p.y,w:m.clientWidth,h:m.clientHeight};}catch(e){return {err:String(e)}}})()";
async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "mirichae-cap-"));
  const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=" + PORT, "--user-data-dir=" + profile,
    "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--hide-scrollbars", "--window-size=1440,900", "about:blank"], { stdio: "ignore" });
  let stop = null;
  try {
    for (let n = 0; n < 40; n++) { await sleep(250); if (await fetch("http://127.0.0.1:" + PORT + "/json/version").then(() => true).catch(() => false)) break; }
    const p = await open(PC);
    // 첫 방문 둘러보기가 캡처를 가리지 않게 본 것으로 표시 (둘러보기 장면은 collect/verify_tour.js 가 따로 찍음)
    await p.go("gosi.html", 1500);
    await p.ev("(function(){try{localStorage.setItem('mirichae.tourSeen','1')}catch(e){}})()");
    say("1. 상황판");
    await p.go("admin.html?shot=1#/", 5000);
    say("   결론 줄: " + await p.ev("(document.querySelector('#home-verdict .hv-kpi .k1')||{}).textContent||'없음'"));
    say("   작은 줄: " + await p.ev("(document.querySelector('#home-verdict .sub')||{}).textContent||'없음'"));
    say("   고시 카드: " + await p.ev("[].map.call(document.querySelectorAll('#gosi-cards tbody tr'),function(a){return a.querySelector('.title a').textContent+' '+a.querySelector('.big-n').textContent+'동'+(a.querySelector('img')&&a.querySelector('img').naturalWidth?' 그림':' 그림 없음')}).join(' / ')"));
    say("   국회 법안 예보: " + await p.ev("document.querySelectorAll('#bill-forecast li').length") + "줄 · 법안 전체 보기 접힘: " + await p.ev("!!document.querySelector('#bills-more')&&!document.querySelector('#bills-more').open"));
    say("   숨김: 분야별 카드 " + await p.ev("!/분야별 계류 법안/.test(document.getElementById('view').innerText)") + ", 사이드 박스 " + await p.ev("getComputedStyle(document.getElementById('side-progress')).display==='none'") + ", 실무/심사 전환 " + await p.ev("getComputedStyle(document.getElementById('mode')).display==='none'"));
    await p.shot("01_dashboard_first");   // 첫 화면 1440×900 그대로
    say("   하단 여백: " + await p.ev("(async function(){document.documentElement.style.scrollBehavior='auto';window.scrollTo(0,1e7);document.querySelectorAll('*').forEach(function(e){var o=getComputedStyle(e).overflowY;if((o==='auto'||o==='scroll')&&e.scrollHeight>e.clientHeight+2)e.scrollTop=1e7});await new Promise(function(r){setTimeout(r,400)});var band=document.querySelector('#status,.est-band');if(!band)return '띠 없음';var bt=band.getBoundingClientRect().top;" +
      "var root=document.querySelector('#view')||document.querySelector('main')||document.body;var vis=function(e){var r=e.getBoundingClientRect();return r.height>0&&r.width>0&&getComputedStyle(e).position!=='fixed'&&!band.contains(e)};" +
      "var last=0;[].forEach.call(root.children,function(c){if(vis(c)&&getComputedStyle(c).position!=='absolute')last=Math.max(last,c.getBoundingClientRect().bottom)});" +
      "return (last<=bt+0.5?'가림 없음':'가림 '+Math.round(last-bt)+'px')+' (본문 끝 '+Math.round(last)+' / 띠 위 '+Math.round(bt)+')'})()"));
    await p.ev("window.scrollTo(0,0)");
    await p.shot("01_dashboard", true);
    await p.ev("document.querySelector('#gosi-cards .title a').click()");
    await sleep(3000);
    say("   첫 카드 누름 → " + await p.ev("location.pathname.split('/').pop()+location.search") + " · " + await p.ev("(document.querySelector('#gosi-verdict h2')||document.querySelector('#gosi-verdict')||{}).textContent.slice(0,40)"));
    say("2. 고시 탭 → 대명6동 44구역");
    const gosiHref = await p.ev("(document.querySelector('.page-tabs a[href=\"gosi.html\"]')||{}).href||''");
    say("   고시 탭 링크: " + gosiHref.replace(BASE, "/"));
    await p.go("gosi.html", 3000);
    const repHref = await p.ev("(document.querySelector('.gosi-list a[href=\"?gosi=" + REP + "\"]')||{}).textContent||''");
    say("   목록의 대표 사례: " + repHref.trim().slice(0, 40));
    await p.go("gosi.html?gosi=" + REP, 3000);
    await p.shot("02_gosi_summary");
    say("   하단 여백: " + await p.ev("(async function(){document.documentElement.style.scrollBehavior='auto';window.scrollTo(0,1e7);document.querySelectorAll('*').forEach(function(e){var o=getComputedStyle(e).overflowY;if((o==='auto'||o==='scroll')&&e.scrollHeight>e.clientHeight+2)e.scrollTop=1e7});await new Promise(function(r){setTimeout(r,400)});var band=document.querySelector('#status,.est-band');if(!band)return '띠 없음';var bt=band.getBoundingClientRect().top;" +
      "var root=document.querySelector('#view')||document.querySelector('main')||document.body;var vis=function(e){var r=e.getBoundingClientRect();return r.height>0&&r.width>0&&getComputedStyle(e).position!=='fixed'&&!band.contains(e)};" +
      "var last=0;[].forEach.call(root.children,function(c){if(vis(c)&&getComputedStyle(c).position!=='absolute')last=Math.max(last,c.getBoundingClientRect().bottom)});" +
      "return (last<=bt+0.5?'가림 없음':'가림 '+Math.round(last-bt)+'px')+' (본문 끝 '+Math.round(last)+' / 띠 위 '+Math.round(bt)+')'})()"));
    await p.go("gosi.html?gosi=" + REP + "&tab=check", 2500);
    await p.shot("03_gosi_check");
    say("3. 3D 지도 (index.html?gosi=" + REP + ")");
    await p.go("index.html?gosi=" + REP, 45000);
    if (p.events.dialogs.length) { stop = "브이월드 경고창: " + p.events.dialogs.join(" / "); throw new Error(stop); }
    const vw = await p.ev("({viewer: !!(window.ws3d&&ws3d.viewer), legend: (document.getElementById('legend')||{}).innerText||''})");
    say("   3D 지도 시작: " + vw.viewer + " · 범례: " + vw.legend.replace(/\n/g, " ").slice(0, 60));
    if (!vw.viewer) { stop = "3D 지도가 뜨지 않음. 콘솔 오류: " + p.events.console.slice(0, 5).join(" | "); throw new Error(stop); }
    // 지도는 고른 고시 구역에 맞춰 시작한다 (vworld.js focus). 구역 가운데가 지도 영역 가운데에서 얼마나 떨어졌는지 잰다
    const c2 = await p.ev(CENTER_ZONE);
    if (c2.err) say("   구역 가운데 계산 실패: " + c2.err);
    else say("   구역 가운데(지도 안 좌표): " + Math.round(c2.x) + "," + Math.round(c2.y) + " / 지도 가운데 " + Math.round(c2.w / 2) + "," + Math.round(c2.h / 2) + " (차이 " + Math.round(Math.hypot(c2.x - c2.w / 2, c2.y - c2.h / 2)) + "px)");
    say("   고시 고름: 분야 체크박스·검색 " + (await p.ev("getComputedStyle(document.querySelector('.filters')).display") === "none" ? "숨김" : "보임(문제)"));
    await p.ev("(function(){var p=document.querySelector('.lm-popup');if(p)p.remove()})()");
    await p.shot("04_map3d_rep_zone");
    say("4. 건물 카드");
    const pts = await p.ev("(async function(){var g=await fetch('data/buildings.geojson').then(r=>r.json());var j=await fetch('data/namgu/judge.json').then(r=>r.json());var m=document.getElementById('map').getBoundingClientRect();" +
      "return j.g['" + REP + "'].대상.slice(0,40).map(function(i){var c=g.features[i].geometry.coordinates;var ring=g.features[i].geometry.type==='MultiPolygon'?c[0][0]:c[0];var x=0,y=0;ring.forEach(function(q){x+=q[0];y+=q[1]});x/=ring.length;y/=ring.length;" +
      "var T=Cesium.SceneTransforms;var w=(T.wgs84ToWindowCoordinates||T.worldToWindowCoordinates)(ws3d.viewer.scene,Cesium.Cartesian3.fromDegrees(x,y,6));return w?[m.left+w.x,m.top+w.y]:null}).filter(Boolean)})()");
    let card = "";
    for (const [x, y] of pts.slice(0, 12)) {
      await p.click(x, y);
      await sleep(1500);
      card = await p.ev("(document.querySelector('.lm-popup')||{}).innerText||''");
      if (card.includes("대상")) break;
    }
    say("   건물 카드: " + card.replace(/\s+/g, " ").slice(0, 120));
    say("   건물 카드 코드 문자(REG_): " + (/REG_/.test(card) ? "보임(문제)" : "없음"));
    await sleep(1000);
    await p.shot("05_map3d_bld_card");
    const draftLink = await p.ev("(document.querySelector('.lm-popup a[href*=\"#draft\"]')||{}).href||''");
    say("5. 검토서 (카드의 링크: " + draftLink.replace(BASE, "/") + ")");
    await p.go("gosi.html?gosi=" + REP + "#draft", 3000);
    const badge = await p.ev("(document.querySelector('.draft-meta')||{}).textContent||''");
    say("   초안 표시: " + badge);
    // 첫 문장 각주를 펼친 장면
    await p.ev("(function(){var b=document.querySelector('.fn');if(b)b.click()})()");
    await sleep(500);
    say("   각주 펼침: " + await p.ev("!!document.querySelector('.fn-body:not([hidden])')"));
    say("   각주 라벨: " + await p.ev("(function(){var s={};document.querySelectorAll('.fn-body .kind').forEach(function(k){s[k.textContent.replace(/^\\S+\\.\\s*/,'')]=1});return Object.keys(s).join(', ')})()"));
    await p.shot("06_draft");
    say("6. 한글 내려받기");
    await p.ev("document.getElementById('btn-hwpx').click()");
    await sleep(6000);
    const files = fs.readdirSync(DL).filter((f) => f.endsWith(".hwpx"));
    say("   내려받은 파일: " + (files.length ? files.map((f) => f + " (" + fs.statSync(path.join(DL, f)).size + " bytes)").join(", ") : "없음"));
    if (files.length) {
      const head = fs.readFileSync(path.join(DL, files[0])).slice(0, 2).toString("latin1");
      say("   파일 형식: " + (head === "PK" ? "zip(HWPX) 정상" : "zip 아님"));
    }
    say("   콘솔 오류: " + (p.events.console.filter((e) => !/favicon/.test(e)).slice(0, 4).join(" | ") || "없음"));
    // 고시를 닫으면 체크박스·검색이 다시 보임
    await p.go("index.html", 8000);
    say("   고시 없이 연 지도: 분야 체크박스·검색 " + (await p.ev("getComputedStyle(document.querySelector('.filters')).display") === "none" ? "숨김(문제)" : "보임"));
    await p.close();

    say("7. 375폭");
    const m = await open(M);
    for (const [u, ms, name] of [["admin.html?shot=1#/", 5000, "상황판"], ["gosi.html?gosi=" + REP, 3000, "고시"], ["gosi.html?gosi=" + REP + "#draft", 3000, "검토서"], ["index.html?gosi=" + REP, 45000, "3D 지도"]]) {
      await m.go(u, ms);
      const r = await m.ev("({sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, viewer: !!(window.ws3d&&ws3d.viewer)})");
      say("   " + name + ": 가로 " + r.sw + "/" + r.cw + (r.sw > r.cw ? " 넘침" : " 넘침 없음") + (name === "3D 지도" ? ", 3D 지도 " + r.viewer : ""));
      if (name !== "3D 지도") say("     하단 여백: " + await m.ev("(async function(){document.documentElement.style.scrollBehavior='auto';window.scrollTo(0,1e7);document.querySelectorAll('*').forEach(function(e){var o=getComputedStyle(e).overflowY;if((o==='auto'||o==='scroll')&&e.scrollHeight>e.clientHeight+2)e.scrollTop=1e7});await new Promise(function(r){setTimeout(r,400)});var band=document.querySelector('#status,.est-band');if(!band)return '띠 없음';var bt=band.getBoundingClientRect().top;" +
      "var root=document.querySelector('#view')||document.querySelector('main')||document.body;var vis=function(e){var r=e.getBoundingClientRect();return r.height>0&&r.width>0&&getComputedStyle(e).position!=='fixed'&&!band.contains(e)};" +
      "var last=0;[].forEach.call(root.children,function(c){if(vis(c)&&getComputedStyle(c).position!=='absolute')last=Math.max(last,c.getBoundingClientRect().bottom)});" +
      "return (last<=bt+0.5?'가림 없음':'가림 '+Math.round(last-bt)+'px')+' (본문 끝 '+Math.round(last)+' / 띠 위 '+Math.round(bt)+')'})()"));
      if (name === "상황판") await m.shot("m_dashboard");
    }
    say("   경고창: " + (m.events.dialogs.join(" / ") || "없음"));
    await m.close();
  } catch (e) {
    say("멈춤: " + e.message);
  } finally {
    chrome.kill();
    fs.writeFileSync(path.join(OUT, "verify_log.txt"), log.join("\n") + "\n");
  }
  if (stop) process.exit(2);
}
main();
