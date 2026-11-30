/*
 * 미리채 · 지역 설정 (대구광역시 남구)
 *
 * 지도·행정 화면·고시 화면이 함께 쓴다. 건물 수 같은 숫자는 여기 두지 않는다
 * (숫자는 data/demo_rules.json · data/namgu/numbers.json 에서 읽는다. 기준: data/namgu_numbers.json).
 *
 * 법안 목록은 건축·주택·도시계획·정비 분야만 보여 준다 (docs/decisions.md).
 *   3 건축물 안전·노후·유지관리, 4 주택 공급·임대·금융, 5 공동주택 관리·주거환경, 6 정비사업·도시재생, 7 도시계획·건축규제
 *   빼는 분야: 1 소방·화재, 2 재난·안전관리, 8 주차·보행·교통, 9 건설산업·기술·기타, 분야 예측 없음
 */
(function (global) {
  "use strict";
  var FIELDS = [3, 4, 5, 6, 7];
  global.REGION = {
    name: "남구",
    full: "대구광역시 남구",
    center: [128.583, 35.84],   // 지도 첫 위치 (남구 가운데). 데이터를 받으면 경계에 맞춰 다시 맞춘다
    fields: FIELDS,
    /** 건축·주택·도시계획·정비 분야 법안인가 */
    keepBill: function (b) { return !!b && FIELDS.indexOf(Number(b.field)) >= 0; },
    /** bills.json 의 fields 에서 보여 줄 분야만 */
    keepFields: function (fields) {
      var out = {};
      Object.keys(fields || {}).forEach(function (k) { if (FIELDS.indexOf(Number(k)) >= 0) out[k] = fields[k]; });
      return out;
    },
  };
})(this);
