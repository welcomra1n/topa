// getCommonSggCodeList 의 sggJungsu(선출 정수) → data/regions.json 선거구별 seats 채움
// 실행: node scripts/patch-seats.mjs
// candidates/*.json 은 건드리지 않음 (regions.json 만 갱신)

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const KEY = readFileSync(new URL('../.env', import.meta.url), 'utf8').match(/NEC_SERVICE_KEY=(.+)/)[1].trim();
const BASE = 'http://apis.data.go.kr/9760000';
const SGID = '20260603';
const arr = (x) => (Array.isArray(x) ? x : x ? [x] : []);

// race.key → sgTypecode
const CODE = { mayor: '3', edu: '11', propSido: '8', guHead: '4', sidoMember: '5', guMember: '6', propGu: '9' };

async function sggJungsuMap(code) {
  const map = {};
  for (let page = 1; page <= 30; page++) {
    const u = new URL(`${BASE}/CommonCodeService/getCommonSggCodeList`);
    u.searchParams.set('serviceKey', KEY); u.searchParams.set('resultType', 'json');
    u.searchParams.set('sgId', SGID); u.searchParams.set('sgTypecode', code);
    u.searchParams.set('pageNo', String(page)); u.searchParams.set('numOfRows', '100');
    const j = await (await fetch(u)).json();
    const items = arr(j?.response?.body?.items?.item);
    for (const it of items) if (it.sggName) map[it.sggName] = Number(it.sggJungsu || 0) || null;
    const total = Number(j?.response?.body?.totalCount ?? items.length);
    if (Object.keys(map).length >= total || items.length < 100) break;
  }
  return map;
}

(async function main() {
  const path = fileURLToPath(new URL('../data/regions.json', import.meta.url));
  const regions = JSON.parse(readFileSync(path, 'utf8'));

  // 필요한 선거종류 정수맵 (선거구명 = sggName 기준)
  const maps = {};
  for (const key of ['sidoMember', 'guMember', 'propSido', 'propGu']) maps[key] = await sggJungsuMap(CODE[key]);

  let patched = 0;
  for (const sd of Object.values(regions)) {
    for (const gu of Object.values(sd.districts)) {
      for (const race of gu.races) {
        if (race.scope === 'sido' || race.scope === 'gu') { race.seats = race.seats ?? 1; continue; }
        if (race.subs) {
          const m = maps[race.key] || {};
          for (const sub of race.subs) {
            const s = m[sub.name];
            if (s) { sub.seats = s; patched++; }
          }
          // race 레벨 정수 범위 요약
          const seatVals = race.subs.map((s) => s.seats).filter(Boolean);
          if (seatVals.length) {
            const min = Math.min(...seatVals), max = Math.max(...seatVals);
            race.seatsRange = min === max ? `${min}` : `${min}~${max}`;
          }
        }
      }
    }
  }
  writeFileSync(path, JSON.stringify(regions, null, 2));
  console.log('seats 패치:', patched, '선거구');
})();
