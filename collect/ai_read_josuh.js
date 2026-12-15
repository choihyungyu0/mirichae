// 건축물조서 열 판독 (AI 판독 → 원문 대조, 통과한 열만 사용). 고시 판독(collect/ai_read_gosi.js)과 같은 방식
//   규칙으로 못 찾은 열만 AI 에게 묻는다. AI 에는 머리줄과 첫 3줄만 보낸다(개인정보 열은 조서에 없다고 가정하지 말고 담당자가 확인)
//   AI 답은 「열 이름」이어야 하며, 그 이름이 원문 머리줄에 그대로 있고 값의 80% 이상이 형식에 맞아야 쓴다 (web/josuh.js verify)
//   키: .env 의 OPENAI_API_KEY (값은 찍지 않는다). 모델: OPENAI_MODEL 또는 gpt-4o-mini
// 사용: node collect/ai_read_josuh.js <조서 파일> [출력 .map.json]
"use strict";
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const J = require("../web/josuh.js");

const ROOT = path.join(__dirname, "..");
function envKey(name) {
  if (process.env[name]) return process.env[name].trim();
  const p = path.join(ROOT, ".env");
  if (!fs.existsSync(p)) return "";
  const line = fs.readFileSync(p, "utf8").split(/\n/).map((l) => l.trim()).find((l) => l.startsWith(name + "="));
  return line ? line.slice(name.length + 1).trim().replace(/^["']|["']$/g, "") : "";
}

async function chat(key, model, messages) {
  for (let n = 0; n < 3; n++) {
    const r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
      body: JSON.stringify({ model, temperature: 0, response_format: { type: "json_object" }, messages }),
    });
    if (r.ok) { const j = await r.json(); return { text: j.choices[0].message.content, model: j.model, usage: j.usage || null }; }
    const body = (await r.text()).split(key).join("***").slice(0, 200);
    if (r.status === 401 || r.status === 403) throw new Error("키 오류 " + r.status + ": " + body);
    await new Promise((res) => setTimeout(res, 2000 * (n + 1)));
    if (n === 2) throw new Error("응답 실패 " + r.status + ": " + body);
  }
}

async function readMap(file) {
  const rows = await J.readTable(file, fs.readFileSync(file), (d) => zlib.inflateRawSync(Buffer.from(d)));
  const base = J.prepare(rows);
  const miss = J.FIELDS.filter((f) => !base.map || base.map[f] == null);
  const out = { file: path.basename(file), method: "규칙 → AI 판독 → 원문 대조", header_row: base.headerRow, rule: base.report, columns: {}, ai: null };
  if (!miss.length) { out.final = base.report; return out; }
  const key = envKey("OPENAI_API_KEY"), model = envKey("OPENAI_MODEL") || "gpt-4o-mini";
  if (!key) { out.error = "OPENAI_API_KEY 없음: AI 판독 안 함"; out.final = base.report; return out; }
  // 머리줄 후보: 규칙이 못 찾았으면 위 10줄을 함께 보낸다
  const top = rows.slice(0, base.headerRow != null && base.headerRow >= 0 ? base.headerRow + 4 : 10);
  const want = miss.map((f) => `${f}(${J.LABEL[f]})`).join(", ");
  const res = await chat(key, model, [
    { role: "system", content: "너는 건축물조서 표의 열 이름을 찾는다. 반드시 표에 실제로 적힌 머리줄 칸의 글자를 그대로 복사해 답한다. 없으면 null. JSON 만 답한다." },
    { role: "user", content: `찾을 열: ${want}\n표 위쪽 줄(JSON 배열):\n${JSON.stringify(top)}\n답 형식: {"header_row": 머리줄 번호(0부터), "columns": {"addr": "열 이름 또는 null", ...}}` },
  ]);
  let ans = {};
  try { ans = JSON.parse(res.text); } catch (e) { ans = {}; }
  out.ai = { model: res.model, header_row: ans.header_row, columns: ans.columns || {} };
  miss.forEach((f) => { if (ans.columns && typeof ans.columns[f] === "string") out.columns[f] = ans.columns[f]; });
  const fin = J.prepare(rows, { header_row: typeof ans.header_row === "number" ? ans.header_row : 0, columns: out.columns });
  out.header_row = fin.headerRow;
  out.final = fin.report;
  return out;
}

if (require.main === module) {
  const file = process.argv[2];
  if (!file) { console.error("사용: node collect/ai_read_josuh.js <조서 파일> [출력 .map.json]"); process.exit(2); }
  readMap(file).then((o) => {
    const dst = process.argv[3] || file + ".map.json";
    fs.writeFileSync(dst, JSON.stringify(o, null, 1));
    o.final.forEach((r) => console.log(`${r.label}: ${r.header || "-"} · ${r.status}${r.src ? " (" + r.src + ")" : ""}${r.rate != null ? " · 형식 맞음 " + Math.round(r.rate * 100) + "%" : ""}`));
    console.log("저장", path.relative(ROOT, dst));
  }).catch((e) => { console.error(e.message); process.exit(1); });
}
module.exports = { readMap, envKey, chat };
