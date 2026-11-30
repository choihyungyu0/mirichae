#!/usr/bin/env node
/*
 * 화면 캡처 → docs/screens_v3/ (OUT_DIR 로 바꿀 수 있음) (브이월드 3D 지도까지 실제로 그린 뒤 찍는다)
 *
 *   1) node server/scripts/web-local.js        (http://localhost:3400, 브이월드 키가 이 주소로 등록됨)
 *   2) node collect/capture_screens_v2.js
 *
 * 크롬을 화면 없이 띄우되 WebGL 을 켜고(SwiftShader), 개발자 도구 프로토콜로 실제 시간만큼 기다린 뒤 찍는다.
 * 가상 시간(--virtual-time-budget)을 쓰지 않으므로 지도 타일·3D 건물이 다 그려진 화면이 찍힌다.
 */
"use strict";
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const CHROME = process.env.CHROME || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE || "http://localhost:3400/";
const OUT = path.resolve(__dirname, "..", "docs", process.env.OUT_DIR || "screens_v3");
const PORT = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PC = { width: 1440, height: 900, mobile: false, deviceScaleFactor: 1 };
const M = { width: 375, height: 812, mobile: true, deviceScaleFactor: 2 };
const SHOTS = [
  { name: "pc_01_weekly_admin", url: "admin.html?shot=1#/", vp: PC, wait: 4000, full: true },
  { name: "pc_02_gosi_list_rep", url: "gosi.html?gosi=624563", vp: PC, wait: 2500 },
  { name: "pc_03_gosi_check_table", url: "gosi.html?gosi=624563", vp: PC, wait: 2500, full: true },
  { name: "pc_04_map3d_gosi", url: "index.html?gosi=624563", vp: PC, wait: 40000 },
  { name: "pc_05_map3d_bld_card", url: "index.html?gosi=624563", vp: PC, wait: 40000, card: true },
  { name: "pc_06_draft", url: "gosi.html?gosi=624563#draft", vp: PC, wait: 2500 },
  { name: "pc_07_bills", url: "admin.html?shot=1#/bills", vp: PC, wait: 4000 },
  { name: "m375_01_weekly_admin", url: "admin.html?shot=1#/", vp: M, wait: 4000 },
  { name: "m375_02_gosi_rep", url: "gosi.html?gosi=624563", vp: M, wait: 2500 },
  { name: "m375_03_map3d_gosi", url: "index.html?gosi=624563", vp: M, wait: 45000 },
  { name: "m375_04_map3d_bld_card", url: "index.html?gosi=624563", vp: M, wait: 45000, card: true },
  { name: "m375_05_draft", url: "gosi.html?gosi=624563#draft", vp: M, wait: 2500 },
];

async function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const wait = {};
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && wait[m.id]) { wait[m.id](m); delete wait[m.id]; } };
  const send = (method, params) => new Promise((res) => { const i = ++id; wait[i] = res; ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
  return { send, close: () => ws.close() };
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "ppaegok-cap-"));
  const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=" + PORT, "--user-data-dir=" + profile,
    "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--hide-scrollbars",
    "--window-size=1440,900", "about:blank"], { stdio: "ignore" });
  try {
    let ver = null;
    for (let n = 0; n < 40 && !ver; n++) { await sleep(250); ver = await fetch("http://127.0.0.1:" + PORT + "/json/version").then((r) => r.json()).catch(() => null); }
    if (!ver) throw new Error("크롬 개발자 도구에 연결하지 못함");
    const only = (process.env.ONLY || "").split(",").filter(Boolean);   // ONLY=pc_05_map3d_bld_card 처럼 일부만
    for (const s of SHOTS.filter((x) => !only.length || only.includes(x.name))) {
      const t = await fetch("http://127.0.0.1:" + PORT + "/json/new?about:blank", { method: "PUT" }).then((r) => r.json());
      const c = await cdp(t.webSocketDebuggerUrl);
      await c.send("Page.enable");
      await c.send("Emulation.setDeviceMetricsOverride", s.vp);
      if (s.vp.mobile) await c.send("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36" });
      await c.send("Page.navigate", { url: BASE + s.url });
      await sleep(s.wait);
      if (s.card) {
        // 고른 구역 가운데 근처를 차례로 눌러 건물 카드가 열리면 멈춘다
        // 구역 안 대상 건물 몇 동의 화면 좌표 (브이월드 3D 지도 = Cesium 좌표 변환)
        const r = await c.send("Runtime.evaluate", { returnByValue: true, awaitPromise: true, expression:
          "(async function(){var g=await fetch('data/buildings.geojson').then(r=>r.json());var j=await fetch('data/namgu/judge.json').then(r=>r.json());" +
          "var ids=j.g['624563'].대상.slice(0,40);var m=document.getElementById('map').getBoundingClientRect();var out=[];" +
          "ids.forEach(function(i){var c=g.features[i].geometry.coordinates;var ring=g.features[i].geometry.type==='MultiPolygon'?c[0][0]:c[0];var x=0,y=0;ring.forEach(function(p){x+=p[0];y+=p[1];});x/=ring.length;y/=ring.length;" +
          "var w=Cesium.SceneTransforms.wgs84ToWindowCoordinates?Cesium.SceneTransforms.wgs84ToWindowCoordinates(ws3d.viewer.scene,Cesium.Cartesian3.fromDegrees(x,y,6)):Cesium.SceneTransforms.worldToWindowCoordinates(ws3d.viewer.scene,Cesium.Cartesian3.fromDegrees(x,y,6));" +
          "if(w)out.push([m.left+w.x,m.top+w.y]);});return out;})()" });
        const pts = (r.result.result && r.result.result.value) || [];
        for (const [x, y] of pts.slice(0, 12)) {
          await c.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
          await c.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
          await sleep(80);
          await c.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
          await sleep(1500);
          const ok = await c.send("Runtime.evaluate", { returnByValue: true, expression: "!!document.querySelector('.lm-popup .verdict')" });
          if (ok.result.result.value) break;
        }
        await sleep(1500);
      }
      let params = { format: "png" };
      if (s.full) {
        // 전체 페이지를 한 장으로 찍으면 화면 아래에 붙은 하단 띠가 페이지 중간에 찍힌다 → 찍을 때만 띠를 페이지 맨 아래에 둔다
        await c.send("Runtime.evaluate", { expression: "(function(){var s=document.getElementById('status');if(s){s.style.position='static';document.body.style.paddingBottom='0'}})()" });
        const m = await c.send("Page.getLayoutMetrics");
        const cs = m.result.cssContentSize || m.result.contentSize;
        params = { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: s.vp.width, height: Math.min(cs.height, 4000), scale: 1 } };
      }
      const shot = await c.send("Page.captureScreenshot", params);
      const file = path.join(OUT, s.name + ".png");
      fs.writeFileSync(file, Buffer.from(shot.result.data, "base64"));
      console.log(s.name + "  " + Math.round(fs.statSync(file).size / 1024) + " KB");
      c.close();
      await fetch("http://127.0.0.1:" + PORT + "/json/close/" + t.id).catch(() => {});
    }
  } finally {
    chrome.kill();
  }
}
main().catch((e) => { console.error("캡처 실패: " + e.message); process.exit(1); });
