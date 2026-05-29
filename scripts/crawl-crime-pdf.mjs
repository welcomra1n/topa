// 전과 있는 후보의 전과기록 PDF 직링크 수집 → candidates/*.json 의 crimePdf
// info.nec.go.kr scanSearchJson(gubun=5) → FILEPATH(.tif) → /unielec_pdf_file/...PDF
// 이 PDF 는 세션 없이 직접 열림(NEC 호스팅). 재호스팅 아님 = 단순 딥링크.
// 실행: node scripts/crawl-crime-pdf.mjs

import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SGID = '20260603';
const ELECTION_ID = '00' + SGID;
const HOST = 'http://info.nec.go.kr';
const DIR = fileURLToPath(new URL('../data/candidates/', import.meta.url));
const STMT = 'CPRI03_candidate_scanSearch';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// gubun: 5=전과, 4=병역, 2=재산, 3=납세, 1=학력
async function scanPdfs(huboId, gubun, jsid, pageUrl) {
  const u = `${HOST}/electioninfo/candidate_detail_scanSearchJson.json?gubun=${gubun}&electionId=${ELECTION_ID}&huboId=${huboId}&statementId=${STMT}`;
  const res = await fetch(u, { headers: { Cookie: jsid, Referer: pageUrl, 'X-Requested-With': 'XMLHttpRequest' } });
  const j = await res.json();
  const body = j?.jsonResult?.body;
  if (!Array.isArray(body) || !body.length) return [];
  return body
    .sort((a, b) => (a.DISP_SEQ || 0) - (b.DISP_SEQ || 0))
    .map((it) => `${HOST}/unielec_pdf_file/${it.FILEPATH.replace(/\.[^.]+$/, '.PDF')}`);
}

async function session(huboId) {
  const pageUrl = `${HOST}/electioninfo/candidate_detail_info.xhtml?electionId=${ELECTION_ID}&huboId=${huboId}`;
  const pageRes = await fetch(pageUrl);
  const jsid = (pageRes.headers.get('set-cookie') || '').match(/JSESSIONID=[^;]+/)?.[0] || '';
  await pageRes.text();
  return { jsid, pageUrl };
}

(async function main() {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.json'));
  let done = 0, fail = 0;
  for (const f of files) {
    const path = DIR + f;
    const obj = JSON.parse(readFileSync(path, 'utf8'));
    let changed = false;
    for (const c of obj.candidates) {
      if (!c.cnddtId || !c.disclosure) continue;
      const 전과있음 = c.disclosure.전과 && c.disclosure.전과 !== '없음';
      const 병역대상 = c.disclosure.병역 && c.disclosure.병역 !== '해당없음(비대상)';
      if (!전과있음 && !병역대상) continue;
      try {
        const { jsid, pageUrl } = await session(c.cnddtId);
        if (전과있음) { const u = await scanPdfs(c.cnddtId, '5', jsid, pageUrl); if (u.length) c.crimePdf = u; }
        if (병역대상) { const u = await scanPdfs(c.cnddtId, '4', jsid, pageUrl); if (u.length) c.militaryPdf = u; }
        changed = true; done++;
        await sleep(150);
      } catch (e) { fail++; console.warn('실패', c.cnddtId, c.name, e.message); }
    }
    if (changed) writeFileSync(path, JSON.stringify(obj, null, 2));
  }
  console.log(`전과 PDF 링크: ${done}명, 실패 ${fail}`);
})();
