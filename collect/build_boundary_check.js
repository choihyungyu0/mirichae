// 판정을 마친 5개 구역(일치 필지)에 경계설정 적정성 점검을 돌려 data/boundary_zones.json 으로 남긴다 (문서·시험용)
// 사용: node collect/build_boundary_check.js
"use strict";
const fs = require("fs");
const path = require("path");
const Bd = require("../web/boundary.js");

const WEB = path.join(__dirname, "..", "web", "data", "namgu");
const pre = JSON.parse(fs.readFileSync(path.join(WEB, "prescreen.json"), "utf8"));
const B = JSON.parse(fs.readFileSync(path.join(WEB, "boundary.json"), "utf8"));
const byPnu = {};
pre.bldgs.forEach((b) => { (byPnu[b[0]] = byPnu[b[0]] || []).push(b); });
const out = pre.zones.map((z) => {
  const r = Bd.check(z.pnus, B, byPnu, pre.base_date);
  return {
    name: z.name, parcels: r.parcels, missing: r.missing,
    adj_out: r.adjOut.length, adj_out_road: r.adjOut.filter((x) => x.jimok === "도").length,
    adj_out_bldg: r.adjOut.reduce((s, x) => s + x.bldgs.length, 0), adj_out_new: r.adjOut.filter((x) => x.hasNew).length,
    straddle: r.straddle.length, main: r.main, main_count: r.mainCount, other_zone: r.otherZone.length,
    other_manage: [...new Set(r.otherZone.flatMap((x) => x.manage))], reg_no_data: r.regNoData,
    residual: r.residual.length, residual_list: r.residual.map((x) => x.pnu),
    old_pct: r.oldPct, old: r.old, known: r.known, sens: r.sens.length, sens_list: r.sens.map((x) => [x.pnu, x.act, x.pct]),
  };
});
fs.writeFileSync(path.join(__dirname, "..", "data", "boundary_zones.json"), JSON.stringify({ base_date: pre.base_date, rule: Bd.RULE, zones: out }, null, 1));
console.log("| 구역 | 필지 | 맞닿은 제외 필지 (도로) | 그 위 건물 | 신축 있는 필지 | 경계 걸친 건물 | 다른 정비구역 포함 | 등록 자료 없음 | 잔여 필지 | 노후도(동수) | 60% 선 민감 필지 |");
out.forEach((z) => console.log(`| ${z.name} | ${z.parcels} | ${z.adj_out} (${z.adj_out_road}) | ${z.adj_out_bldg} | ${z.adj_out_new} | ${z.straddle} | ${z.other_zone} | ${z.reg_no_data} | ${z.residual} | ${z.old_pct == null ? "-" : z.old_pct.toFixed(1) + "%"} | ${z.sens} |`));
out.forEach((z) => { if (z.other_manage.length) console.log(z.name, "다른 관리번호", z.other_manage.join(", ")); });
