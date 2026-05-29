// 복원된 옛 파일(prefix 없음)의 enrichment를 새 파일(인천광역시__ 접두)로 이주.
// rewritten, parsed, 재원분류, disclosure, crimePdf, militaryPdf, eduPdf, careerPdf, addr 보존.
// 실행: node scripts/migrate-old.mjs [--sido=인천광역시]

import { readFileSync, writeFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SIDO = (process.argv.find((a) => a.startsWith('--sido=')) || '--sido=인천광역시').replace('--sido=', '');
const DIR = fileURLToPath(new URL('../data/candidates/', import.meta.url));
const PREFIX = `${SIDO}__`;

const newFiles = readdirSync(DIR).filter((f) => f.startsWith(PREFIX) && f.endsWith('.json'));
let merged = 0, oldDel = 0, candEnriched = 0;
const ENRICH_FIELDS = ['disclosure', 'crimePdf', 'militaryPdf', 'eduPdf', 'careerPdf', 'addr', 'photo'];
const PLEDGE_FIELDS = ['rewritten', 'parsed', '재원분류'];

for (const nf of newFiles) {
  const oldName = nf.slice(PREFIX.length);
  const oldPath = DIR + oldName;
  if (!existsSync(oldPath)) continue;
  const oldObj = JSON.parse(readFileSync(oldPath, 'utf8'));
  const newObj = JSON.parse(readFileSync(DIR + nf, 'utf8'));
  const oldById = new Map();
  for (const c of oldObj.candidates || []) oldById.set(c.cnddtId, c);
  for (const c of newObj.candidates || []) {
    const o = oldById.get(c.cnddtId);
    if (!o) continue;
    for (const k of ENRICH_FIELDS) {
      if (o[k] != null && (c[k] == null || (Array.isArray(c[k]) && !c[k].length))) c[k] = o[k];
    }
    // 공약 필드별 enrichment 병합 (제목 매칭, 없으면 인덱스)
    if (Array.isArray(o.pledges) && Array.isArray(c.pledges)) {
      for (let i = 0; i < c.pledges.length; i++) {
        const np = c.pledges[i];
        if (typeof np !== 'object') continue;
        const op = o.pledges.find((x) => x && x.제목 === np.제목) || o.pledges[i];
        if (!op || typeof op !== 'object') continue;
        for (const k of PLEDGE_FIELDS) if (op[k] != null && np[k] == null) np[k] = op[k];
      }
    }
    candEnriched++;
  }
  writeFileSync(DIR + nf, JSON.stringify(newObj, null, 2));
  rmSync(oldPath); oldDel++; merged++;
}
console.log(`마이그레이션 완료: 파일 ${merged}, 후보 ${candEnriched}, 옛파일 삭제 ${oldDel}`);
