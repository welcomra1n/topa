// 후보 공약 두괄식 재작성 — claude CLI OAuth 사용 (Pro/Max 플랜 빌링).
// 각 공약마다 rewritten: { 제목, 내용 } 필드 추가.
// 실행: node scripts/rewrite-pledges.mjs [--force]

import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const DIR = fileURLToPath(new URL('../data/candidates/', import.meta.url));
const FORCE = process.argv.includes('--force');
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) || '').replace('--only=', '');
const MODEL = 'claude-haiku-4-5-20251001';

const SYSTEM = `한국 선거 공약을 두괄식으로 재작성.

핵심: 첫 단어/첫 문장 = 결론·행동. 조건·전제·정량은 뒤로 (괄호 또는 다음 문장).

예시:
- 나쁨: "고유가 지속 시 인천 모든 주유소 주유비 20%(약 리터당 400원) 할인 연중 계속"
- 좋음: "인천 주유비 할인 연중지속 (고유가시 20%, 리터당 400원)"
- 나쁨: "신산업 집중육성을 통해 대한민국 G3 시대 기반 구축"
- 좋음: "신산업 집중육성 (목표: G3 기반 구축)"

원칙:
1. **제목 = 행동·결과 한문장.** 15자 이내 권장. 조건·전제는 괄호.
2. **본문 각 항목 = 첫 단어가 행동.** "~조성", "~확대", "~신설" 같은 명사형 또는 동사형.
3. 사실관계·숫자·연도·금액 그대로 유지. 추가·삭제 금지.
4. 평가·해석·왜곡 금지.
5. 마크다운: ## 섹션 / ### 서브 / - 리스트 / **굵게** / > 인용 / | 표 |
6. 「~을 통한」 「~함으로써」 같은 만연체 금지.
7. 표는 이행기간·재원 등 구조화 가능 정보만.`;

const USER_TPL = (pledges) => `다음 공약들을 두괄식 마크다운으로 재작성하라.
JSON 형식으로만 응답하라 (다른 텍스트·코드블록·설명 금지):
{"items":[{"id":0,"제목":"...","내용":"..."}, ...]}

원문:
${pledges.map((p, i) => `--- id=${i} ---
[제목] ${p.제목 || ''}
[분야] ${p.분야 || ''}
[내용]
${p.내용 || ''}`).join('\n\n')}`;

function callClaude(prompt) {
  const r = spawnSync('claude', ['-p', '--model', MODEL, '--append-system-prompt', SYSTEM, prompt], {
    encoding: 'utf8', maxBuffer: 10 * 1024 * 1024, timeout: 180000,
  });
  if (r.status !== 0) throw new Error(`claude exit ${r.status}: ${r.stderr}`);
  return r.stdout;
}

function extractJson(text) {
  // JSON 블록 추출 — 첫 { 부터 마지막 }
  const i = text.indexOf('{');
  const j = text.lastIndexOf('}');
  if (i < 0 || j < 0) throw new Error('no JSON in response: ' + text.slice(0, 200));
  return JSON.parse(text.slice(i, j + 1));
}

const files = readdirSync(DIR).filter((f) => f.endsWith('.json') && (!ONLY || f.startsWith(ONLY)));
let totalOk = 0, totalFail = 0, candDone = 0;
for (const f of files) {
  const path = DIR + f;
  const obj = JSON.parse(readFileSync(path, 'utf8'));
  let changed = false;
  for (const c of obj.candidates || []) {
    const pls = (c.pledges || []).filter((p) => typeof p === 'object' && p.내용);
    if (!pls.length) continue;
    if (!FORCE && pls.every((p) => p.rewritten)) continue;
    process.stdout.write(`[${f}] ${c.name}(${c.cnddtId}) ${pls.length}개 … `);
    try {
      const out = callClaude(USER_TPL(pls));
      const parsed = extractJson(out);
      for (const item of parsed.items || []) {
        const p = pls[item.id];
        if (!p) continue;
        p.rewritten = { 제목: item.제목 || p.제목, 내용: item.내용 || p.내용 };
        totalOk++;
      }
      changed = true; candDone++;
      console.log('OK');
    } catch (e) {
      totalFail++;
      console.log('FAIL', e.message);
    }
  }
  if (changed) writeFileSync(path, JSON.stringify(obj, null, 2));
}
console.log(`\n완료: 후보 ${candDone}명, 공약 ${totalOk}개 성공, ${totalFail}개 실패`);
