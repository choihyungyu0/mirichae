#!/usr/bin/env node
/*
 * 화면(web/)을 로컬에서 띄우기: http://localhost:3400
 *
 *   node server/scripts/web-local.js            (기본 포트 3400, PORT 로 바꿀 수 있음)
 *
 * 브이월드 키는 이 주소(http://localhost:3400)로 등록돼 있다. 키는 파일에 쓰지 않고,
 * index.html 을 보낼 때만 자리표시자(__VWORLD_KEY__)를 저장소 .env 의 VWORLD_KEY 로 바꿔 보낸다.
 * 127.0.0.1 에서만 받는다.
 */
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const WEB = path.join(ROOT, "web");
const PORT = Number(process.env.PORT || 3400);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".geojson": "application/geo+json; charset=utf-8", ".svg": "image/svg+xml",
  ".png": "image/png", ".woff2": "font/woff2", ".ico": "image/x-icon" };

function vworldKey() {
  if (process.env.VWORLD_KEY) return process.env.VWORLD_KEY.trim();
  const p = path.join(ROOT, ".env");
  if (!fs.existsSync(p)) return "";
  const line = fs.readFileSync(p, "utf8").split(/\n/).map((l) => l.trim()).find((l) => l.startsWith("VWORLD_KEY="));
  return line ? line.slice(11).trim() : "";
}
const KEY = vworldKey();

http.createServer((req, res) => {
  let rel = decodeURIComponent(req.url.split("?")[0]);
  if (rel.endsWith("/")) rel += "index.html";
  const file = path.normalize(path.join(WEB, rel));
  if (!file.startsWith(WEB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end("없음"); return; }
  const ext = path.extname(file).toLowerCase();
  res.setHeader("Content-Type", TYPES[ext] || "application/octet-stream");
  res.setHeader("Cache-Control", "no-store");
  if (ext === ".html") {
    let t = fs.readFileSync(file, "utf8");
    if (KEY) t = t.replace(/__VWORLD_KEY__/g, KEY);
    res.end(t);
    return;
  }
  fs.createReadStream(file).pipe(res);
}).listen(PORT, "127.0.0.1", () => console.log("화면 http://localhost:" + PORT + " (브이월드 키 " + (KEY ? "있음" : "없음: 가벼운 지도") + ")"));
