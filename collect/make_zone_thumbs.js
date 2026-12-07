#!/usr/bin/env node
/*
 * 고시 화면 오른쪽의 3D 지도 정지 썸네일 → web/img/zone_<토지이음 seq>.jpg
 *
 *   node collect/make_zone_thumbs.js        (BASE 기본 https://mirichae.vercel.app/, 브이월드 키가 등록된 주소여야 함)
 *
 * 시범 고시 3건마다 index.html?gosi=<seq> 를 열어 3D 지도가 다 그려질 때까지 실제 시간만큼 기다린 뒤,
 * 고른 구역(지도 가운데)을 중심으로 640×400 을 잘라 JPEG 로 저장한다.
 */
"use strict";
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const CHROME = process.env.CHROME || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE || "https://mirichae.vercel.app/";
const OUT = path.resolve(__dirname, "..", "web", "img");
const PORT = Number(process.env.CDP_PORT || 9336);   // 윈도우가 이 포트를 막아 두었으면 CDP_PORT 로 바꾼다
// 기본은 처음 시범 3건. 다른 고시는 SEQS=639568,621876 처럼 쉼표로
const SEQS = process.env.SEQS ? process.env.SEQS.split(",") : ["624563", "639558", "641579"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "mirichae-thumb-"));
  const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=" + PORT, "--user-data-dir=" + profile,
    "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--hide-scrollbars", "--window-size=1440,900", "about:blank"], { stdio: "ignore" });
  try {
    for (let n = 0; n < 120; n++) { await sleep(250); if (await fetch("http://127.0.0.1:" + PORT + "/json/version").then(() => true).catch(() => false)) break; }
    for (const seq of SEQS) {
      const t = await fetch("http://127.0.0.1:" + PORT + "/json/new?about:blank", { method: "PUT" }).then((r) => r.json());
      const ws = new WebSocket(t.webSocketDebuggerUrl);
      await new Promise((res) => { ws.onopen = res; });
      let id = 0; const wait = {};
      ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && wait[m.id]) { wait[m.id](m); delete wait[m.id]; } };
      const send = (method, params) => new Promise((res) => { const i = ++id; wait[i] = res; ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
      await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, mobile: false, deviceScaleFactor: 1 });
      // 처음 온 사람에게 자동으로 열리는 둘러보기(tour.js)를 본 것으로 해 두어야 3D 지도 화면에 머문다
      await send("Page.enable");
      await send("Page.addScriptToEvaluateOnNewDocument", { source: "try{localStorage.setItem('mirichae.tourSeen',\"1\")}catch(e){}" });
      await send("Page.navigate", { url: BASE + "index.html?gosi=" + seq });
      await sleep(45000);
      const r = await send("Runtime.evaluate", { returnByValue: true, expression:
        "(function(){document.querySelectorAll('.lm-popup,.legend,.view-set,.map-note').forEach(function(e){e.style.visibility='hidden'});" +
        "var m=document.getElementById('map').getBoundingClientRect();return [m.left,m.top,m.width,m.height];})()" });
      const [L, T, W, H] = r.result.result.value;
      await sleep(500);
      const cw = 640, ch = 400;
      const shot = await send("Page.captureScreenshot", { format: "jpeg", quality: 78,
        clip: { x: L + (W - cw) / 2, y: T + (H - ch) / 2, width: cw, height: ch, scale: 1 } });
      const file = path.join(OUT, "zone_" + seq + ".jpg");
      fs.writeFileSync(file, Buffer.from(shot.result.data, "base64"));
      console.log("zone_" + seq + ".jpg " + Math.round(fs.statSync(file).size / 1024) + " KB");
      ws.close();
      await fetch("http://127.0.0.1:" + PORT + "/json/close/" + t.id).catch(() => {});
    }
  } finally { chrome.kill(); }
}
main().catch((e) => { console.error(e.message); process.exit(1); });
