// 질문 도우미의 생성형 AI 문장 쓰기 단계 평가 (배포 사이트 /api/write 를 실제로 부른다)
//   대상 A: 기존 지침 시험 질문 30개(data/guide_questions.json) 가운데 답이 있는(gold 가 있는) 24개
//   대상 B: 새 질문 34개(data/helper_questions.json) 가운데 지침 질문 10개 (정답 낱말이 없어 답은 사람이 읽음)
//   숫자·배점·기간을 묻는 질문은 화면(web/gosi.js GD_NUMQ)과 같은 규칙으로 생성형 AI 에 보내지 않는다
//   질문마다 web/helper.js 가 고른 근거 문단 번호(최대 3개)를 그대로 보낸다. 근거 평가에서 거절된 질문은 보내지 않는다
//   /api/write 는 1분 10회 제한이 있어 7초 간격으로 부른다
//   센다: 보낸 수, 답 검증 통과 수, 탈락 사유별 수, 통과한 답에 정답 낱말(key 또는 alt)이 든 수
//   정답 낱말 판정은 collect/eval_helper.js 와 같다(띄어쓰기를 지우고 포함 여부)
// 사용: node collect/eval_helper_gen.js [-v]   결과: data/helper_gen_eval.json
// 키는 쓰지 않는다(서버 함수가 Vercel 환경변수에서 읽음). 화면이나 파일에 키를 남기지 않는다
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const SITE = process.env.SITE || "https://mirichae.vercel.app";
const GAP_MS = 7000;
const J = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8"));
const Helper = require("../web/helper.js");
const H = Helper.create({ paras: J("web/data/namgu/guide_index.json").paras, glossary: J("web/data/namgu/glossary.json"), oldSmall: J("web/data/namgu/old_small.json"), numbers: J("web/data/namgu/numbers.json") });
const V = process.argv.includes("-v");
const norm = (t) => String(t || "").replace(/\s+/g, "");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// web/gosi.js 의 GD_NUMQ 와 같은 식 (바뀌면 함께 바꾼다)
const GD_NUMQ = /몇|얼마|배점|점수|퍼센트|%|비율|이상이어야|기간|언제/;
const src = fs.readFileSync(path.join(ROOT, "web", "gosi.js"), "utf8");
if (!src.includes("var GD_NUMQ = " + GD_NUMQ.toString() + ";")) throw new Error("web/gosi.js 의 GD_NUMQ 와 다름");

async function write(q, ids) {
  const r = await fetch(SITE + "/api/write", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: SITE },   // 서버는 허용한 사이트에서 온 요청만 받는다
    body: JSON.stringify({ q, ids }),
  });
  let j = null;
  try { j = await r.json(); } catch (e) { j = { error: "응답이 JSON 이 아님" }; }
  return { status: r.status, j };
}

let first = true;
async function run(qs, withKey) {
  const s = { n: qs.length, not_sent: 0, not_sent_why: {}, sent: 0, passed: 0, failed: 0, fail_why: {}, http_error: 0, http_error_why: {} };
  if (withKey) s.passed_key_in_answer = 0;
  const rows = [];
  for (const x of qs) {
    const r = H.ask(x.q);
    const row = { q: x.q, kind: r.kind, refused: !!r.refused };
    let why = null;
    if (r.kind !== "guide") why = "지침 질문으로 분류되지 않음(" + r.kind + ")";
    else if (r.refused) why = "근거 평가에서 거절";
    else if (GD_NUMQ.test(x.q)) why = "숫자·배점 질문이라 원문 문장만";
    if (why) {
      s.not_sent++; s.not_sent_why[why] = (s.not_sent_why[why] || 0) + 1;
      Object.assign(row, { sent: false, why, sentence: r.answer || null });
      rows.push(row);
      if (V) console.log("보내지 않음", why, x.q);
      continue;
    }
    if (!first) await sleep(GAP_MS);
    first = false;
    const ids = r.evid.map((e) => e.p.id);
    const o = await write(x.q, ids);
    s.sent++;
    Object.assign(row, { sent: true, ids, status: o.status, evid: r.evid.map((e) => e.p.text) });
    if (o.status !== 200) {
      const w = (o.j && o.j.error) || "상태 " + o.status;
      s.http_error++; s.http_error_why[w] = (s.http_error_why[w] || 0) + 1;
      row.error = w;
    } else if (o.j.ok) {
      s.passed++;
      Object.assign(row, { ok: true, answer: o.j.answer, cites: o.j.cites, model: o.j.model });
      if (withKey) {
        const keys = [x.key].concat(x.alt || []);
        row.key_in_answer = keys.some((k) => norm(o.j.answer).includes(norm(k)));
        if (row.key_in_answer) s.passed_key_in_answer++;
      }
    } else {
      const w = String(o.j.why || "").replace(/:.*$/, "");
      s.failed++; s.fail_why[w] = (s.fail_why[w] || 0) + 1;
      Object.assign(row, { ok: false, why: o.j.why, model: o.j.model });
    }
    rows.push(row);
    if (V) console.log(o.status, row.ok ? "통과" : "탈락", row.key_in_answer ? "낱말O" : "", row.why || row.error || "", x.q.slice(0, 34));
  }
  return { summary: s, rows };
}

(async () => {
  const A = await run(J("data/guide_questions.json").questions.filter((x) => x.gold.length > 0), true);
  const B = await run(J("data/helper_questions.json").questions.filter((x) => x.kind === "guide"), false);
  const out = { date: new Date().toISOString().slice(0, 10), site: SITE, gap_ms: GAP_MS, numq: GD_NUMQ.toString(),
    tuned_24: A, fresh_guide_10: B };
  fs.writeFileSync(path.join(ROOT, "data", "helper_gen_eval.json"), JSON.stringify(out, null, 1));
  console.log(JSON.stringify({ tuned_24: A.summary, fresh_guide_10: B.summary }));
})();
