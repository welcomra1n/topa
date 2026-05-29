// 공약 재원조달 카테고리 자동분류 — 사실 라벨만, 점수·평가 X.
// 안전 운영: 객관 키워드 매칭, 모든 후보 동일 기준, 근거 데이터 공개.
// 실행: node scripts/classify-funding.mjs

import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('../data/candidates/', import.meta.url));

// 키워드 분류 — 카테고리별 매칭 패턴
const CATS = [
  { key: '자연증가분',   re: /(자연\s*증가|세수\s*자연|지방세\s*증가|세수\s*증가|자연\s*증세)/ },
  { key: '국비지원',     re: /(국비|국가\s*지원|중앙정부|국고\s*보조|매칭\s*펀드|보조금)/ },
  { key: '민간자본',     re: /(민간\s*자본|민간\s*투자|PPP|투자\s*유치|모태\s*펀드|민간\s*펀드|기업\s*투자)/ },
  { key: '예산조정',     re: /(구조\s*조정|이월금|세출\s*조정|세입\s*증대|예산\s*재편|불용액)/ },
  { key: '자체재원·시비', re: /(시비|자체\s*재원|시\s*예산|구비|군비|지방채|지방\s*채권|자체\s*예산)/ },
  { key: '증세',         re: /(증세|세율\s*인상|신설\s*세목|법인세\s*인상|소득세\s*인상)/ },
  { key: '기금·특별회계', re: /(기금\s*조성|특별\s*회계|특별\s*교부세|특별\s*기금|기금\s*신설)/ },
  { key: '대기업유치',   re: /(대기업\s*유치|본사\s*유치|기업\s*이전|법인\s*유치)/ },
];

function extractFundingText(parsed) {
  if (!parsed?.sections) return '';
  const buf = [];
  for (const sec of parsed.sections) {
    const t = sec.title || '';
    if (!/재원|조달|예산|재정/.test(t)) continue;
    for (const item of sec.items || []) {
      if (item.type === 'p') buf.push(item.text);
      else if (item.type === 'sub') buf.push(item.text);
      else if (item.type === 'list') buf.push(...item.items);
      else if (item.type === 'tag') buf.push(`${item.k} ${item.v || ''}`);
    }
  }
  return buf.join(' ');
}

function classify(text) {
  if (!text || !text.trim()) return ['재원미상'];
  const hits = [];
  for (const c of CATS) if (c.re.test(text)) hits.push(c.key);
  return hits.length ? hits : ['재원미상'];
}

const files = readdirSync(DIR).filter((f) => f.endsWith('.json'));
let touched = 0, classified = 0;
const dist = {};
for (const f of files) {
  const path = DIR + f;
  const obj = JSON.parse(readFileSync(path, 'utf8'));
  let changed = false;
  for (const c of obj.candidates || []) {
    for (const p of c.pledges || []) {
      if (typeof p === 'string' || !p.parsed) continue;
      const txt = extractFundingText(p.parsed);
      p.재원분류 = classify(txt);
      for (const k of p.재원분류) dist[k] = (dist[k] || 0) + 1;
      classified++;
      changed = true;
    }
  }
  if (changed) { writeFileSync(path, JSON.stringify(obj, null, 2)); touched++; }
}
console.log(`분류 완료: 파일 ${touched}, 공약 ${classified}`);
console.log('분포:', dist);
