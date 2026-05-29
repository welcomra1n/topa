// 공공데이터포털 NEC OpenAPI → data/*.json 빌드
// 실행: node scripts/fetch-data.mjs [sgId]
// 키는 .env 의 NEC_SERVICE_KEY (클라이언트 노출 금지, 빌드 시점만 사용)

import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

function loadEnv() {
  try {
    const txt = readFileSync(new URL('../.env', import.meta.url), 'utf8');
    for (const line of txt.split('\n')) {
      const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.+?)\s*$/);
      if (m) process.env[m[1]] = m[2];
    }
  } catch {}
}
loadEnv();

const KEY = process.env.NEC_SERVICE_KEY;
if (!KEY) { console.error('NEC_SERVICE_KEY 없음 (.env 확인)'); process.exit(1); }

const BASE = 'http://apis.data.go.kr/9760000';
const SIDO = (process.argv.find((a) => a.startsWith('--sido=')) || '--sido=인천광역시').replace('--sido=', '');
const CAND_OP = 'PofelcddInfoInqireService/getPofelcddRegistSttusInfoInqire';
const PRMS_OP = 'ElecPrmsInfoInqireService/getCnddtElecPrmsInfoInqire';

// 제9회 지방선거 선거종류 (CommonCodeService 확인)
// scope: sido=시 단위 공유 / gu=자치구별 / sgg=선거구(sggName)별
const RACES = [
  { key: 'mayor',      label: '시·도지사',      code: '3',  scope: 'sido', seats: 1, pledge: true },
  { key: 'edu',        label: '교육감',         code: '11', scope: 'sido', seats: 1, pledge: true },
  { key: 'propSido',   label: '시·도의원 비례', code: '8',  scope: 'sido', party: true },
  { key: 'guHead',     label: '구·시·군의 장',  code: '4',  scope: 'gu',   seats: 1, pledge: true },
  { key: 'sidoMember', label: '시·도의원',      code: '5',  scope: 'sgg',  seats: 1 },
  { key: 'guMember',   label: '구·시·군의원',   code: '6',  scope: 'sgg',  multi: true },
  { key: 'propGu',     label: '구·시·군의원 비례', code: '9',  scope: 'sgg',  party: true },
];

const arr = (x) => (Array.isArray(x) ? x : x ? [x] : []);

async function api(path, params) {
  const url = new URL(`${BASE}/${path}`);
  url.searchParams.set('serviceKey', KEY);
  url.searchParams.set('resultType', 'json');
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    url.searchParams.set(k, v);
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url.pathname}`);
  return res.json();
}

// 한 선거종류 인천 전체 후보 raw → 매핑 (선거구=sggName 보존)
// API가 numOfRows 무시하고 100개씩 잘라줌 → 페이지네이션 필수
async function rawCandidates(code) {
  const PER = 100;
  let items = [];
  for (let page = 1; page <= 50; page++) {
    const j = await api(CAND_OP, { sgId: SGID, sgTypecode: code, sdName: SIDO, pageNo: String(page), numOfRows: String(PER) });
    const batch = arr(j?.response?.body?.items?.item);
    items = items.concat(batch);
    const total = Number(j?.response?.body?.totalCount ?? batch.length);
    if (items.length >= total || batch.length < PER) break;
  }
  return items.map((it) => ({
    district: it.sggName,           // 선거구명 (그룹핑용)
    num: Number(it.giho ?? 0),
    cnddtId: it.huboid,
    name: it.name,
    party: it.jdName ?? '',
    photo: '',
    birth: it.birthday ?? '',
    gender: it.gender ?? '',
    age: it.age ? Number(it.age) : null,
    job: it.job ?? '',
    edu: it.edu ? [it.edu] : [],
    career: [it.career1, it.career2].filter(Boolean),
    pledges: [],
    disclosure: null,               // 전과/재산: OpenAPI 미제공 → open.nec.go.kr 수집 예정
    gongboPdf: '',
  }));
}

// 공약 — prmsCnt 전부 (추리지 않음)
async function fetchPledges(code, cnddtId) {
  const j = await api(PRMS_OP, { sgId: SGID, sgTypecode: code, cnddtId, pageNo: '1', numOfRows: '10' });
  const it = arr(j?.response?.body?.items?.item)[0];
  if (!it) return [];
  const cnt = Number(it.prmsCnt ?? 0);
  const out = [];
  for (let n = 1; n <= cnt; n++) {
    const 제목 = it[`prmsTitle${n}`];
    if (!제목) continue;
    out.push({ 분야: it[`prmsRealmName${n}`] || '', 제목, 내용: it[`prmmCont${n}`] || '' });
  }
  return out;
}

function save(name, obj) {
  const path = fileURLToPath(new URL(`../data/candidates/${name}`, import.meta.url));
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(obj, null, 2));
}
function saveRoot(name, obj) {
  writeFileSync(fileURLToPath(new URL(`../data/${name}`, import.meta.url)), JSON.stringify(obj, null, 2));
}

let SGID = '20260603';

(async function main() {
  SGID = (process.argv.find((a) => /^\d{8}$/.test(a))) || '20260603';

  // 1) 자치구 목록 = 구청장 선거구
  const heads = await rawCandidates('4');
  const guList = [...new Set(heads.map((c) => c.district))].filter(Boolean)
    .sort((a, b) => b.length - a.length);  // 긴 이름 우선 (prefix 충돌 방지)
  const assignGu = (district) => guList.find((g) => district && district.startsWith(g)) || null;

  // 자치구별 race 목록 누적
  const guRaces = {};
  for (const g of guList) guRaces[g] = [];

  // 디렉토리 — 이번 SIDO 파일만 정리 (다른 시도 데이터 보존)
  const candDir = fileURLToPath(new URL('../data/candidates', import.meta.url));
  mkdirSync(candDir, { recursive: true });
  try {
    for (const f of (await import('node:fs')).readdirSync(candDir)) {
      if (f.startsWith(`${SIDO}__`)) rmSync(candDir + '/' + f);
    }
  } catch {}

  for (const race of RACES) {
    const cands = await rawCandidates(race.code);
    if (!cands.length) { console.log(race.label, '0명 (건너뜀)'); continue; }

    // 공약 병합 (지자체장/교육감만)
    if (race.pledge) {
      for (const c of cands) {
        if (!c.cnddtId) continue;
        try { c.pledges = await fetchPledges(race.code, c.cnddtId); } catch {}
      }
    }

    // 선거구(sggName)별 그룹
    const groups = {};
    for (const c of cands) (groups[c.district] = groups[c.district] || []).push(c);

    if (race.scope === 'sido') {
      // 시 단위 공유: 한 파일, 전 자치구에 동일 race 등록
      const file = `${SIDO}__${race.key}.json`;
      const candidates = cands.map(({ district, ...rest }) => rest);
      save(file, { electionType: race.label, scope: 'sido', party: !!race.party, candidates });
      const entry = { key: race.key, label: race.label, scope: 'sido', party: !!race.party,
        seats: race.seats ?? null, file, count: candidates.length };
      for (const g of guList) guRaces[g].push(entry);
      console.log(race.label, candidates.length, '명 (시 단위)');
    } else {
      // 자치구/선거구별
      const perGuSubs = {};   // 지역구 의원: 자치구 → [{선거구}]
      for (const [district, list] of Object.entries(groups)) {
        const gu = assignGu(district);
        if (!gu) { console.warn('자치구 매핑 실패:', district); continue; }
        const file = `${SIDO}__${race.key}__${district}.json`;
        const candidates = list.map(({ district: _d, ...rest }) => rest);
        save(file, { electionType: race.label, district, candidates });
        if (race.scope === 'gu') {
          guRaces[gu].push({ key: race.key, label: race.label, scope: 'gu',
            party: !!race.party, seats: race.seats ?? null, file, count: candidates.length });
        } else {
          (perGuSubs[gu] = perGuSubs[gu] || []).push({ name: district, file, count: candidates.length });
        }
      }
      // sgg 지역구: 자치구당 선거구 묶음 1 race 엔트리
      for (const [gu, subs] of Object.entries(perGuSubs)) {
        subs.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
        guRaces[gu].push({ key: race.key, label: race.label, scope: 'sgg',
          party: !!race.party, multi: !!race.multi, subs });
      }
      console.log(race.label, cands.length, '명 /', Object.keys(groups).length, '선거구');
    }
  }

  // regions.json — 자치구별 race 목록 (RACES 정의 순서로 정렬)
  const order = Object.fromEntries(RACES.map((r, i) => [r.key, i]));
  const districts = {};
  for (const g of guList.slice().sort((a, b) => a.localeCompare(b, 'ko'))) {
    guRaces[g].sort((a, b) => order[a.key] - order[b.key]);
    districts[g] = { races: guRaces[g] };
  }
  // 기존 regions.json 머지 (다른 시도 보존)
  let merged = {};
  try { merged = JSON.parse(readFileSync(fileURLToPath(new URL('../data/regions.json', import.meta.url)), 'utf8')); } catch {}
  merged[SIDO] = { districts };
  saveRoot('regions.json', merged);
  console.log('regions.json:', SIDO, Object.keys(districts).length, '자치구. 전체 시도:', Object.keys(merged).length);
})();
