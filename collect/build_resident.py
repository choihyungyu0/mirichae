"""주민 조회 화면용 자료: 판정을 마친 정비구역의 필지(동·지번) → 구역·판정·근거 고시.
입력 data/gosi_judge.csv, web/data/namgu/zones_ledger.json, data/namgu_uds.json  출력 web/data/namgu/resident.json
개인정보 없음(지번과 판정 결과만)."""
import csv, json, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DONG = {'2720010100': '이천동', '2720010200': '봉덕동', '2720010300': '대명동'}
KEY = {'대명3동 뉴타운 재개발구역': '10-01', '대명2동 명덕지구 재개발구역': '10-05', '서봉덕 재개발구역': '10-19',
       '대명4동 재개발구역': '10-36', '대명6동 44구역 재건축구역': '10-44'}
ledger = {z['no']: z for z in json.load(open(ROOT + '/web/data/namgu/zones_ledger.json', encoding='utf8'))['zones']}
rows = list(csv.DictReader(open(ROOT + '/data/gosi_judge.csv', encoding='utf-8-sig')))
zones, zi, parcels, seen = [], {}, {}, set()
for r in rows:
    z = r['pilot_zone']
    if z not in zi:
        L = ledger[KEY[z]]; g = sorted(L['gosi'], key=lambda x: x['date'])[-1]
        zi[z] = len(zones)
        zones.append({'name': z, 'no': L['no'], 'stage': L['stage'], 'households': L['households'], 'shape_date': r['zone_gosi_date'],
                      'gosi_no': g['no'], 'gosi_date': g['date'], 'gosi_id': g['id'], 'parcels': 0, 'check': 0})
    k = (z, r['pnu'])
    if k in seen: continue
    seen.add(k)
    d = DONG[r['pnu'][:10]]; hit = 1 if r['judge'] == '대상' else 2
    zones[zi[z]]['parcels'] += 1; zones[zi[z]]['check'] += hit == 2
    parcels.setdefault(d, {}).setdefault(r['jibun'], []).append([zi[z], hit, int(r['bldg_cnt'])])
out = {'zones': zones, 'parcels': parcels, 'total': len(seen), 'ledger_total': json.load(open(ROOT + '/web/data/namgu/zones_ledger.json', encoding='utf8'))['total']}
# 주거환경개선지구(UDS100) 필지: 판정에는 쓰지 않고 「5곳에는 없음. 주거환경개선지구 해당」 표시용 (collect/namgu_uds.py → data/namgu_uds.json)
U = json.load(open(ROOT + '/data/namgu_uds.json', encoding='utf8'))
ui = {d['manage_no']: i for i, d in enumerate(U['districts'])}
out['uds'] = {'labels': [d['label'] for d in U['districts']], 'parcels': {}}
for p in U['parcels']:
    if not p['in_zone5']:
        out['uds']['parcels'].setdefault(p['dong'], {})[p['jibun']] = sorted({ui[m] for m in p['manage_no']})
json.dump(out, open(ROOT + '/web/data/namgu/resident.json', 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
print(len(zones), len(seen), {d: len(v) for d, v in parcels.items()}, sum(len(v) > 1 for d in parcels.values() for v in d.values()))
