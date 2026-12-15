#!/usr/bin/env node
/*
 * Vercel 빌드: web/ 를 public/ 으로 옮기고, 브이월드 3D 지도 키만 index.html 에 넣는다.
 *
 *   vercel.json  buildCommand: node server/scripts/vercel-build.js   outputDirectory: public
 *
 * - 지도 키(VWORLD_KEY)는 Vercel 프로젝트 환경변수에서 읽는다. 저장소에는 자리표시자(__VWORLD_KEY__)만 있다.
 *   3D 지도는 브라우저가 키를 붙여 브이월드 스크립트를 부르는 구조라 배포된 화면에서는 키가 보인다.
 *   보호는 브이월드에 등록한 서비스 주소(mirichae.vercel.app)로 한다.
 * - 그 밖의 키(OPENAI_API_KEY 등)는 화면 파일에 넣지 않는다. AI 호출은 서버 함수(/api/*)에서만 한다.
 * - 키가 없으면 빌드를 멈춘다 (키 없는 화면이 배포되지 않게). 키 값은 찍지 않는다.
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const SRC = path.join(ROOT, "web");
const OUT = path.join(ROOT, "public");
const KEY = (process.env.VWORLD_KEY || "").trim();

if (!KEY) { console.error("VWORLD_KEY 환경변수 없음: 빌드를 멈춤"); process.exit(1); }

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(SRC, OUT, { recursive: true });

// 내부 검토용 화면(요건 충족 후보 묶음, ?work=candidates)과 그 자료는 공개 배포에서 뺀다
const INTERNAL_FILES = ["data/namgu/candidates.json"];
INTERNAL_FILES.forEach((f) => fs.rmSync(path.join(OUT, f), { force: true }));
const gjs = path.join(OUT, "gosi.js");
const gsrc = fs.readFileSync(gjs, "utf8");
if (!gsrc.includes("var PUBLIC_BUILD = false;")) { console.error("gosi.js 에 PUBLIC_BUILD 자리가 없음"); process.exit(1); }
fs.writeFileSync(gjs, gsrc.replace("var PUBLIC_BUILD = false;", "var PUBLIC_BUILD = true;"));
const left = INTERNAL_FILES.filter((f) => fs.existsSync(path.join(OUT, f)));
if (left.length) { console.error("내부 자료가 남음: " + left.join(", ")); process.exit(1); }

const idx = path.join(OUT, "index.html");
const html = fs.readFileSync(idx, "utf8");
if (!html.includes("__VWORLD_KEY__")) { console.error("index.html 에 지도 키 자리표시자가 없음"); process.exit(1); }
fs.writeFileSync(idx, html.split("__VWORLD_KEY__").join(KEY));

// 다른 화면 파일에 키가 섞여 들어가지 않았는지 확인 (index.html 의 지도 키 한 곳만 허용)
const leaks = [];
(function walk(d) {
  fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
    const p = path.join(d, e.name);
    if (e.isDirectory()) return walk(p);
    if (p === idx || !/\.(html|js|css|json)$/.test(e.name)) return;
    const t = fs.readFileSync(p, "utf8");
    if (t.includes(KEY) || (process.env.OPENAI_API_KEY && t.includes(process.env.OPENAI_API_KEY))) leaks.push(path.relative(OUT, p));
  });
})(OUT);
if (leaks.length) { console.error("키가 들어간 화면 파일: " + leaks.join(", ")); process.exit(1); }
console.log("public/ 준비 완료 (지도 키는 index.html 한 곳에만)");
