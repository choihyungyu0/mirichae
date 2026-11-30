#!/usr/bin/env node
/*
 * 둘러보기 7단계를 끝까지 눌러 보며 확인 (PC 1440폭 · 375폭)
 *
 *   BASE=http://localhost:3400/ node collect/verify_tour.js          확인만
 *   SHOTS=docs/screens_final node collect/verify_tour.js              단계마다 PC 캡처도 남김 (tour_<n>.png)
 *
 * admin.html?tour=1 에서 시작해 「다음」을 눌러 가며 단계마다 말풍선(1/7…7/7)과 스포트라이트 대상이 잡혔는지 본다.
 * 화면이 바뀌는 단계(고시·3D 지도)는 주소의 tstep 으로 이어진다. 3D 지도 단계는 지도가 뜰 때까지 최대 60초 기다린다.
 * 마지막 「끝내기」 뒤에는 본 기록(localStorage)이 남았는지, 다시 열었을 때 자동으로 뜨지 않는지 본다.
 */
"use strict";
const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const CHROME = process.env.CHROME || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const BASE = process.env.BASE || "https://mirichae.vercel.app/";
const SHOTS = process.env.SHOTS ? path.resolve(__dirname, "..", process.env.SHOTS) : null;
const PORT = 9337;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PC = { width: 1440, height: 900, mobile: false, deviceScaleFactor: 1 };
const M = { width: 375, height: 812, mobile: true, deviceScaleFactor: 2 };

async function tab(vp) {
  const t = await fetch("http://127.0.0.1:" + PORT + "/json/new?about:blank", { method: "PUT" }).then((r) => r.json());
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res) => { ws.onopen = res; });
  let id = 0; const wait = {}; const errors = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && wait[m.id]) { wait[m.id](m); delete wait[m.id]; return; }
    if (m.method === "Runtime.exceptionThrown") {   // 오류 문장 + 난 곳(파일:줄)
      const d = m.params.exceptionDetails, f = d.stackTrace && d.stackTrace.callFrames[0];
      errors.push(d.text + " " + ((d.exception || {}).description || "").split("\n")[0] + " @ " + ((f && f.url) || d.url || "").split("/").pop().split("?")[0] + ":" + ((f ? f.lineNumber : d.lineNumber) + 1));
    }
    if (m.method === "Page.javascriptDialogOpening") { errors.push("경고창: " + m.params.message); send("Page.handleJavaScriptDialog", { accept: true }); }
  };
  const send = (method, params) => new Promise((res) => { const i = ++id; wait[i] = res; ws.send(JSON.stringify({ id: i, method, params: params || {} })); });
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", vp);
  if (vp.mobile) await send("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36" });
  const ev = async (x) => { const r = await send("Runtime.evaluate", { expression: x, returnByValue: true, awaitPromise: true }); return r.result && r.result.result ? r.result.result.value : undefined; };
  return { send, ev, errors, close: () => { ws.close(); return fetch("http://127.0.0.1:" + PORT + "/json/close/" + t.id).catch(() => {}); } };
}

const STATE = "(function(){var p=document.querySelector('.mt-pop');if(!p)return null;var s=p.querySelector('.mt-step');var h=document.querySelector('.mt-layer');" +
  "var hole=document.querySelector('.mt-hole');var hr=hole&&hole.style.display!=='none'?hole.getBoundingClientRect():null;var pr=p.getBoundingClientRect();" +
  "return {step:s?s.textContent:'',title:(p.querySelector('h3')||{}).textContent||'',loading:!!p.querySelector('.mt-wait'),hole:!!(h&&h.classList.contains('has-hole')),holeH:hr?Math.round(hr.height):0," +
  "pop:[Math.round(pr.left),Math.round(pr.top),Math.round(pr.width),Math.round(pr.height)],vw:innerWidth,vh:innerHeight,dots:p.querySelectorAll('.mt-dots i').length,page:location.pathname.split('/').pop()+location.search}})()";

async function run(vp, label) {
  const p = await tab(vp);
  const out = [];
  await p.send("Page.navigate", { url: BASE + "admin.html?tour=1#/" });
  for (let n = 1; n <= 7; n++) {
    let st = null;
    const t0 = Date.now();
    while (Date.now() - t0 < 70000) {
      await sleep(700);
      st = await p.ev(STATE).catch(() => null);
      if (st && st.step === n + " / 7" && !st.loading) break;
    }
    if (!st || st.step !== n + " / 7") { out.push(label + " " + n + "단계: 말풍선이 뜨지 않음 (" + JSON.stringify(st) + ")"); break; }
    await sleep(n === 5 || n === 6 ? 2500 : 600);
    st = await p.ev(STATE);
    const sheet = vp.mobile ? (st.pop[1] + st.pop[3] >= st.vh - 2 ? "하단 시트" : "시트 아님") : "말풍선";
    out.push(label + " " + st.step + " 「" + st.title + "」 " + st.page + " · 대상 " + (st.hole ? "잡힘" : "못 잡음") + " · " + sheet + " · 점 " + st.dots);
    if (SHOTS && !vp.mobile) {
      fs.mkdirSync(SHOTS, { recursive: true });
      const s = await p.send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(SHOTS, "tour_" + n + ".png"), Buffer.from(s.result.data, "base64"));
    }
    if (n === 1) {   // 이전 버튼은 첫 단계에서 꺼져 있어야 함, ESC·건너뛰기는 마지막에 따로 본다
      const dis = await p.ev("document.querySelector('.mt-prev').disabled");
      out.push(label + "   1단계 「이전」 꺼짐: " + dis);
    }
    if (n === 2) {   // 이전으로 갔다가 다시 다음
      await p.ev("document.querySelector('.mt-prev').click()");
      await sleep(1200);
      const back = await p.ev(STATE);
      out.push(label + "   이전 → " + (back && back.step));
      await p.ev("document.querySelector('.mt-next').click()");
      await sleep(1200);
    }
    await p.ev("document.querySelector('.mt-next').click()");
  }
  await sleep(1500);
  const after = await p.ev("({layer: !!document.querySelector('.mt-layer'), seen: (function(){try{return localStorage.getItem('mirichae.tourSeen')}catch(e){return 'err'}})(), url: location.search})");
  out.push(label + " 끝내기 뒤: 말풍선 " + (after.layer ? "남음" : "닫힘") + " · 본 기록 " + after.seen + " · 주소 " + (after.url || "(깨끗함)"));
  // 본 뒤에는 자동으로 뜨지 않음, ?tour=1 이면 다시 뜸, ESC 로 닫힘
  await p.send("Page.navigate", { url: BASE + "gosi.html" }); await sleep(3500);
  out.push(label + " 다시 방문 자동 시작: " + (await p.ev("!!document.querySelector('.mt-layer')") ? "뜸(문제)" : "안 뜸"));
  await p.send("Page.navigate", { url: BASE + "admin.html?tour=1#/" }); await sleep(4000);
  out.push(label + " ?tour=1: " + (await p.ev("!!document.querySelector('.mt-pop')") ? "뜸" : "안 뜸(문제)"));
  await p.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await p.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await sleep(600);
  out.push(label + " ESC: " + (await p.ev("!!document.querySelector('.mt-layer')") ? "안 닫힘(문제)" : "닫힘"));
  await p.ev("document.querySelector('[data-tour-help]').click()"); await sleep(1500);
  out.push(label + " ? 버튼: " + (await p.ev("(document.querySelector('.mt-step')||{}).textContent||'안 뜸'")));
  await p.ev("document.querySelector('.mt-skip').click()"); await sleep(500);
  out.push(label + " 건너뛰기: " + (await p.ev("!!document.querySelector('.mt-layer')") ? "안 닫힘(문제)" : "닫힘"));
  out.push(label + " 스크립트 오류: " + (p.errors.filter((e) => !/favicon/.test(e)).slice(0, 3).join(" | ") || "없음"));
  await p.close();
  return out;
}

async function main() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "mirichae-tour-"));
  const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=" + PORT, "--user-data-dir=" + profile,
    "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--hide-scrollbars", "--window-size=1440,900", "about:blank"], { stdio: "ignore" });
  try {
    for (let n = 0; n < 40; n++) { await sleep(250); if (await fetch("http://127.0.0.1:" + PORT + "/json/version").then(() => true).catch(() => false)) break; }
    const which = process.env.ONLY || "pc,m";
    const lines = [];
    if (which.includes("pc")) lines.push(...await run(PC, "[PC]"));
    if (which.includes("m")) lines.push(...await run(M, "[375]"));
    console.log(lines.join("\n"));
    if (SHOTS) fs.writeFileSync(path.join(SHOTS, "tour_log.txt"), lines.join("\n") + "\n");
  } finally { chrome.kill(); }
}
main().catch((e) => { console.error(e); process.exit(1); });
