// info.nec.go.kr 후보자 정보공개 → data/candidates/*.json 의 disclosure/photo 채움
// 실행: node scripts/crawl-disclosure.mjs [sgId]   (--only=huboId,... 로 일부만)
//
// 주의(공직선거법 §49⑫): 정보공개 자료는 선거권 행사 보장 목적. 목적외 사용 금지.
// 이 뷰어는 유권자 정보제공 목적. 재배포 정책은 운영 전 검토 필요.

import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SGID = process.argv[2]?.match(/^\d{8}$/) ? process.argv[2] : '20260603';
const ELECTION_ID = '00' + SGID;
const DIR = fileURLToPath(new URL('../data/candidates/', import.meta.url));
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');

const strip = (h) => h
  .replace(/<script[\s\S]*?<\/script>/g, '')
  .replace(/<style[\s\S]*?<\/style>/g, '')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

// 천원 단위 문자열 → 사람이 읽기 쉬운 억/만원
function won(thousandStr) {
  const n = Number(String(thousandStr).replace(/[^\d-]/g, ''));
  if (!Number.isFinite(n)) return thousandStr;
  const won = n * 1000;
  const neg = won < 0 ? '-' : '';
  let v = Math.abs(won);
  const 억 = Math.floor(v / 1e8); v %= 1e8;
  const 만 = Math.floor(v / 1e4);
  const parts = [];
  if (억) parts.push(`${억}억`);
  if (만) parts.push(`${만.toLocaleString()}만`);
  return parts.length ? `${neg}${parts.join(' ')}원` : `${neg}${won.toLocaleString()}원`;
}

async function fetchDetail(huboId) {
  const url = `http://info.nec.go.kr/electioninfo/candidate_detail_info.xhtml?electionId=${ELECTION_ID}&huboId=${huboId}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`http ${res.status}`);
  const html = await res.text();
  const txt = strip(html);

  const pick = (re) => (txt.match(re)?.[1] || '').trim();
  const 재산 = pick(/재산신고액\(천원\)\s+([\d,]+)/);
  const 병역 = pick(/병역신고사항\(본인\)\s+(.+?)\s+납부액/);
  const 납부 = pick(/납부액\(천원\)\s+([\d,]+)/);
  const 체납 = pick(/최근 5년간 체납액\(천원\)\s+([\d,]+)/);
  const 전과 = pick(/전과기록유무\(건수\)\s+(.+?)\s+입후보/);
  const 입후보 = pick(/입후보 횟수\s+(\d+\s*회)/);
  const photo = (html.match(/src=["'](https?:\/\/cdn\.nec\.go\.kr\/photo[^"']+)["']/) || [])[1] || '';

  // 데이터 없으면(빈 페이지) null
  if (!재산 && !전과 && !병역) return { disclosure: null, photo };
  return {
    photo,
    disclosure: {
      전과: 전과 || '확인 불가',
      재산: 재산 ? won(재산) : '확인 불가',
      병역: 병역 || '',
      세금납부: 납부 ? won(납부) : '',
      체납: 체납 != null ? (체납 === '0' ? '없음' : won(체납)) : '',
      입후보: 입후보 || '',
    },
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async function main() {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.json'));
  let done = 0, fail = 0;
  for (const f of files) {
    const path = DIR + f;
    const obj = JSON.parse(readFileSync(path, 'utf8'));
    let changed = false;
    for (const c of obj.candidates) {
      if (!c.cnddtId) continue;
      if (only && !only.includes(c.cnddtId)) continue;
      try {
        const { disclosure, photo } = await fetchDetail(c.cnddtId);
        c.disclosure = disclosure;
        if (photo && !c.photo) c.photo = photo;
        changed = true; done++;
        await sleep(120);  // 예의상 간격
      } catch (e) { fail++; console.warn('실패', c.cnddtId, c.name, e.message); }
    }
    if (changed) writeFileSync(path, JSON.stringify(obj, null, 2));
  }
  console.log(`완료 ${done}명, 실패 ${fail}`);
})();
