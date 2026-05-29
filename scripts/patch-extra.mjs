// 추가 정보 보강: 주소 + 학력 PDF + 공직선거경력 PDF
// candidates/*.json 의 addr, eduPdf, careerPdf 채움 (기존 disclosure/pledges 보존)
// 출처: info.nec.go.kr candidate_detail_info.xhtml + scanSearchJson(gubun=1 학력, 8 공직선거경력)
// 실행: node scripts/patch-extra.mjs

import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SGID = '20260603';
const ELECTION_ID = '00' + SGID;
const HOST = 'http://info.nec.go.kr';
const DIR = fileURLToPath(new URL('../data/candidates/', import.meta.url));
const STMT = 'CPRI03_candidate_scanSearch';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const strip = (h) => h
  .replace(/<script[\s\S]*?<\/script>/g, '')
  .replace(/<style[\s\S]*?<\/style>/g, '')
  .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

async function session(huboId) {
  const pageUrl = `${HOST}/electioninfo/candidate_detail_info.xhtml?electionId=${ELECTION_ID}&huboId=${huboId}`;
  const r = await fetch(pageUrl);
  const html = await r.text();
  const jsid = (r.headers.get('set-cookie') || '').match(/JSESSIONID=[^;]+/)?.[0] || '';
  const addr = (strip(html).match(/주소\s+([^\s]+(?:\s+[^\s]+)*?)\s+직업/) || [])[1] || '';
  return { jsid, pageUrl, addr };
}

async function scanPdfs(huboId, gubun, jsid, pageUrl) {
  const u = `${HOST}/electioninfo/candidate_detail_scanSearchJson.json?gubun=${gubun}&electionId=${ELECTION_ID}&huboId=${huboId}&statementId=${STMT}`;
  const r = await fetch(u, { headers: { Cookie: jsid, Referer: pageUrl, 'X-Requested-With': 'XMLHttpRequest' } });
  const j = await r.json();
  const body = j?.jsonResult?.body;
  if (!Array.isArray(body) || !body.length) return [];
  return body.sort((a, b) => (a.DISP_SEQ || 0) - (b.DISP_SEQ || 0))
    .map((it) => `${HOST}/unielec_pdf_file/${it.FILEPATH.replace(/\.[^.]+$/, '.PDF')}`);
}

(async function main() {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.json'));
  let done = 0, fail = 0;
  for (const f of files) {
    const path = DIR + f;
    const obj = JSON.parse(readFileSync(path, 'utf8'));
    let changed = false;
    for (const c of obj.candidates) {
      if (!c.cnddtId) continue;
      try {
        const { jsid, pageUrl, addr } = await session(c.cnddtId);
        if (addr) { c.addr = addr; }
        const edu = await scanPdfs(c.cnddtId, '1', jsid, pageUrl);
        if (edu.length) c.eduPdf = edu;
        const car = await scanPdfs(c.cnddtId, '8', jsid, pageUrl);
        if (car.length) c.careerPdf = car;
        changed = true; done++;
        await sleep(120);
      } catch (e) { fail++; console.warn('실패', c.cnddtId, c.name, e.message); }
    }
    if (changed) writeFileSync(path, JSON.stringify(obj, null, 2));
  }
  console.log(`완료 ${done}명, 실패 ${fail}`);
})();
