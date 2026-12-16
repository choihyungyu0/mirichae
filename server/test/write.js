// /api/write (질문 도우미의 문장 쓰기 단계) 시험. OpenAI 와 공개 자료 호출은 가짜로 바꿔서 한다
const assert = require("assert");
const path = require("path");
const fs = require("fs");
process.env.OPENAI_API_KEY = "test-key-not-real";
const guide = JSON.parse(fs.readFileSync(path.join(__dirname, "../../web/data/namgu/guide_index.json"), "utf8"));
let reply = "", sentBody = null, openaiCalls = 0;
global.fetch = async (url, opt) => {
  if (String(url).endsWith("namgu/guide_index.json")) return { ok: true, json: async () => guide };
  if (String(url).includes("api.openai.com")) { openaiCalls++; sentBody = JSON.parse(opt.body); return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: reply } }] }) }; }
  throw new Error("예상 밖 호출 " + url);
};
const handler = require("../api/write");
function call(method, body, origin) {
  return new Promise((resolve) => {
    const res = { code: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, json(j) { resolve({ code: this.code, j }); }, end() { resolve({ code: this.code }); } };
    handler({ method, headers: { origin: origin || "https://mirichae.vercel.app", "x-forwarded-for": "1.1.1." + Math.floor(Math.random() * 250) }, body }, res);
  });
}
(async () => {
  const A = guide.paras.findIndex((p) => /\d{3,}/.test(p.text));
  const p0 = guide.paras[A], num = String(p0.text).match(/\d{3,}/)[0];
  // 1. 통과: 근거 번호가 있고 숫자가 근거에 있음
  reply = "근거 문단에 " + num + " 이라고 적혀 있습니다. [1]";
  let r = await call("POST", { q: "기준이 뭐야?", ids: [A, 6] });
  assert.strictEqual(r.code, 200); assert.strictEqual(r.j.ok, true, JSON.stringify(r.j)); assert.deepStrictEqual(r.j.cites, [1]); assert.strictEqual(r.j.sent.paras, 2);
  // 생성형 AI 에는 질문과 그 문단 글만 간다
  const user = sentBody.messages[1].content;
  assert.ok(user.includes(String(p0.text).slice(0, 40)) && user.includes("기준이 뭐야?"));
  assert.strictEqual(sentBody.temperature, 0);
  // 2. 근거에 없는 숫자 → 탈락
  reply = "상한은 987654 퍼센트입니다. [1]";
  r = await call("POST", { q: "상한은?", ids: [5] });
  assert.strictEqual(r.j.ok, false); assert.ok(/근거에 없는 숫자/.test(r.j.why));
  // 3. 근거 번호 없음 → 탈락
  reply = "그렇습니다.";
  r = await call("POST", { q: "되나요?", ids: [5] });
  assert.strictEqual(r.j.ok, false); assert.ok(/근거 번호/.test(r.j.why));
  // 4. 없는 근거 번호 → 탈락
  reply = "그렇습니다. [3]";
  r = await call("POST", { q: "되나요?", ids: [5] });
  assert.strictEqual(r.j.ok, false);
  // 5. 모델이 답할 수 없다고 함 → 탈락
  reply = handler.NOT_FOUND;
  r = await call("POST", { q: "되나요?", ids: [5] });
  assert.strictEqual(r.j.ok, false);
  // 6. 문단 번호 없음·범위 밖·개인정보·다른 사이트는 생성형 AI 를 부르지 않는다
  const before = openaiCalls;
  r = await call("POST", { q: "되나요?", ids: [] }); assert.strictEqual(r.code, 400);
  r = await call("POST", { q: "되나요?", ids: [99999] }); assert.strictEqual(r.code, 400);
  r = await call("POST", { q: "010-1234-5678 로 알려줘", ids: [5] }); assert.strictEqual(r.j.ok, false);
  r = await call("POST", { q: "되나요?", ids: [5] }, "https://example.com"); assert.strictEqual(r.code, 403);
  r = await call("POST", { q: "", ids: [5] }); assert.strictEqual(r.code, 400);
  assert.strictEqual(openaiCalls, before);
  // 7. 문단은 3개까지만
  reply = "네. [1]";
  r = await call("POST", { q: "되나요?", ids: [1, 2, 3, 4, 5] }); assert.strictEqual(r.j.sent.paras, 3);
  console.log("write.js 시험 통과 (7묶음)");
})().catch((e) => { console.error(e); process.exit(1); });
