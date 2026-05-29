// 후보 JSON 의 모든 공약 원문 → parsed 필드 사전생성 (브라우저 파싱 부담 제거).
// 실행: node scripts/parse-pledges.mjs

import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parsePledge } from '../js/pledge-parser.js';

const DIR = fileURLToPath(new URL('../data/candidates/', import.meta.url));
const files = readdirSync(DIR).filter((f) => f.endsWith('.json'));
let touched = 0, plCount = 0;
for (const f of files) {
  const path = DIR + f;
  const obj = JSON.parse(readFileSync(path, 'utf8'));
  let changed = false;
  for (const c of obj.candidates || []) {
    if (!c.pledges) continue;
    for (const p of c.pledges) {
      if (typeof p === 'string' || !p.내용) continue;
      const parsed = parsePledge(p.내용);
      p.parsed = parsed;
      changed = true; plCount++;
    }
  }
  if (changed) { writeFileSync(path, JSON.stringify(obj, null, 2)); touched++; }
}
console.log(`파싱 완료: 파일 ${touched}, 공약 ${plCount}`);
