// 공약 원문 → 구조화 객체 + 렌더링.
// 브라우저 + node 둘 다에서 import 가능 (ES module).
// 마커: □ 섹션, ○ 부제, -/•/숫자. 슬로건 키워드. [태그]값.
// 마커 없으면 키워드 매칭으로 섹션 추정.

const SECTION_KW = [
  { key: '슬로건',   re: /^(?:슬로건|구호)\s*[:：\-]?\s*(.+)$/ },
  { key: '목표',     re: /^(?:목\s*표|핵심\s*목표|추진\s*목표)\s*[:：\-]?\s*(.*)$/ },
  { key: '이행방법', re: /^(?:이행\s*방법|추진\s*방법|추진\s*전략|실행\s*방안)\s*[:：\-]?\s*(.*)$/ },
  { key: '이행기간', re: /^(?:이행\s*기간|추진\s*일정|추진\s*기간|이행\s*시기)\s*[:：\-]?\s*(.*)$/ },
  { key: '재원조달', re: /^(?:재원\s*조달(?:\s*방안)?|재원\s*마련|소요\s*재원|예산\s*확보)\s*[:：\-]?\s*(.*)$/ },
];

export function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// 선택 기준이 될만한 키워드 강조. 카테고리별 색.
const HIGHLIGHTS = [
  { cls: 'hl-labor',  re: /(민주노총|한국노총|전국민주노동조합총연맹|한국노동조합총연맹|노동조합|노조|전교조|전공노)/g },
  { cls: 'hl-civic',  re: /(참여연대|경실련|환경운동연합|민변|정의기억연대|진보연대|민중연합|연대회의|시민연대|[가-힣]+연대|[가-힣]+재단|[가-힣]+협회|[가-힣]+포럼)/g },
  { cls: 'hl-religion', re: /(교회\s*장로|장로교|목사|신부|승려|스님|원불교|천주교|기독교)/g },
  { cls: 'hl-mil',    re: /(예비역\s*[가-힣]*장|예비역\s*대령|예비역\s*중령|육군사관학교|해군사관학교|공군사관학교|준장|소장|중장|대장)/g },
  { cls: 'hl-law',    re: /(검사|판사|변호사|법무법인|로펌)/g },
  { cls: 'hl-biz',    re: /(회장|사장|CEO|대표이사|상무|전무)/g },
  { cls: 'hl-pl-tag', re: /(확대|신규|유지|보강|강화|추가|신설|개선|폐지|변경|완료|추진|시행|검토|계획|지속|즉시|도입|시범|단계|조속|착수|추진중|시행중|검토중)\)/g },
  // 괄호 없는 상태 키워드 — 흐릿한 별도 칩
  { cls: 'hl-pl-state', re: /(예정|추진중|검토중|시범사업|단계적|조속히|연내|임기내|연도별|단기|중장기|상시|연중)(?=[\s,\.])/g },
];
export function highlight(escaped) {
  let out = escaped;
  for (const h of HIGHLIGHTS) out = out.replace(h.re, `<mark class="${h.cls}">$1</mark>`);
  return out;
}
export function highlightText(raw) { return highlight(esc(raw)); }

// `메인 : 서브` 패턴 분리. 메인 짧을 때만 분리(40자 이내).
export function renderTitled(raw) {
  if (!raw) return '';
  const m = String(raw).match(/^([^:：]{1,40})\s*[:：]\s*(.+)$/);
  if (!m) return highlightText(raw);
  return `<span class="pt-main">${highlightText(m[1].trim())}</span><span class="pt-sub">${highlightText(m[2].trim())}</span>`;
}

// 원문 → 구조화. 마커 우선, 없으면 키워드 fallback.
export function parsePledge(raw) {
  if (!raw) return { 슬로건: null, sections: [] };
  const lines = String(raw).split(/\r?\n/).map((l) => l.trim());
  const hasMarker = lines.some((l) => /^□\s+/.test(l));
  return hasMarker ? parseWithMarker(lines) : parseWithoutMarker(lines);
}

function parseWithMarker(lines) {
  const result = { 슬로건: null, sections: [] };
  let cur = null;        // 현재 섹션
  let curList = null;    // 현재 리스트 항목 모으기
  const flushList = () => { if (curList) { cur.items.push({ type: 'list', items: curList }); curList = null; } };
  const pushItem = (item) => { flushList(); (cur ? cur.items : result.preamble = result.preamble || []).push(item); };
  for (const line of lines) {
    if (!line) { flushList(); continue; }
    let m;
    if ((m = line.match(/^슬로건\s*[:：\-]?\s*(.+)$/))) { result.슬로건 = m[1].trim(); continue; }
    if ((m = line.match(/^\[([^\]]+)\]\s*(.*)$/))) { pushItem({ type: 'tag', k: m[1].trim(), v: m[2].trim() }); continue; }
    if ((m = line.match(/^□\s*(.+)$/))) { flushList(); cur = { title: m[1].trim(), items: [] }; result.sections.push(cur); continue; }
    if ((m = line.match(/^○\s*(.+)$/))) { pushItem({ type: 'sub', text: m[1].trim() }); continue; }
    if ((m = line.match(/^(?:[-•·→▶▷►]|\d+[\.\)])\s*(.+)$/))) {
      if (!cur) { cur = { title: '', items: [] }; result.sections.push(cur); }
      (curList = curList || []).push(m[1].trim()); continue;
    }
    pushItem({ type: 'p', text: line });
  }
  flushList();
  return result;
}

function parseWithoutMarker(lines) {
  const result = { 슬로건: null, sections: [] };
  let cur = null;
  let curList = null;
  const flushList = () => { if (curList && cur) { cur.items.push({ type: 'list', items: curList }); curList = null; } };
  const ensureSec = (title) => { flushList(); cur = { title, items: [] }; result.sections.push(cur); };
  for (const line of lines) {
    if (!line) { flushList(); continue; }
    let matched = false;
    for (const kw of SECTION_KW) {
      const m = line.match(kw.re);
      if (!m) continue;
      matched = true;
      if (kw.key === '슬로건') { result.슬로건 = m[1].trim(); break; }
      ensureSec(kw.key);
      if (m[1] && m[1].trim()) cur.items.push({ type: 'p', text: m[1].trim() });
      break;
    }
    if (matched) continue;
    let m;
    if ((m = line.match(/^\[([^\]]+)\]\s*(.*)$/))) {
      (cur || ensureSec('내용')) && cur.items.push({ type: 'tag', k: m[1].trim(), v: m[2].trim() }); continue;
    }
    if ((m = line.match(/^(?:[-•·→▶▷►]|\d+[\.\)])\s*(.+)$/))) {
      if (!cur) ensureSec('내용');
      (curList = curList || []).push(m[1].trim()); continue;
    }
    if (!cur) ensureSec('내용');
    flushList();
    cur.items.push({ type: 'p', text: line.trim() });
  }
  flushList();
  return result;
}

// 미니 마크다운 → HTML. 두괄식 재작성된 공약 본문 렌더용.
// 지원: ##/###/####, -, 1., **bold**, > 인용, | 표 |
export function renderMarkdown(md) {
  if (!md) return '';
  const lines = String(md).split(/\r?\n/);
  let out = '';
  let listType = '';
  let inTable = false;
  let tableRows = [];
  const closeList = () => { if (listType) { out += `</${listType}>`; listType = ''; } };
  const flushTable = () => {
    if (!tableRows.length) return;
    out += '<table class="md-tbl"><thead><tr>' + tableRows[0].map((c) => `<th>${inlineMd(c)}</th>`).join('') + '</tr></thead><tbody>';
    for (let i = 2; i < tableRows.length; i++) {
      out += '<tr>' + tableRows[i].map((c) => `<td>${inlineMd(c)}</td>`).join('') + '</tr>';
    }
    out += '</tbody></table>';
    tableRows = []; inTable = false;
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { closeList(); flushTable(); continue; }
    // 표 (|...|)
    if (/^\|.*\|$/.test(line)) {
      closeList();
      const cells = line.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      inTable = true; tableRows.push(cells);
      continue;
    } else if (inTable) flushTable();
    let m;
    if ((m = line.match(/^####\s+(.+)$/))) { closeList(); out += `<h6 class="md-h6">${inlineMd(m[1])}</h6>`; continue; }
    if ((m = line.match(/^###\s+(.+)$/))) { closeList(); out += `<h5 class="md-h5">${inlineMd(m[1])}</h5>`; continue; }
    if ((m = line.match(/^##\s+(.+)$/))) { closeList(); out += `<h4 class="md-h4">${inlineMd(m[1])}</h4>`; continue; }
    if ((m = line.match(/^#\s+(.+)$/))) { closeList(); out += `<h3 class="md-h3">${inlineMd(m[1])}</h3>`; continue; }
    if ((m = line.match(/^>\s*(.+)$/))) { closeList(); out += `<blockquote class="md-slogan">${inlineMd(m[1])}</blockquote>`; continue; }
    if ((m = line.match(/^[-•·]\s+(.+)$/))) {
      if (listType !== 'ul') { closeList(); out += '<ul class="md-ul">'; listType = 'ul'; }
      out += `<li>${inlineMd(m[1])}</li>`; continue;
    }
    if ((m = line.match(/^\d+[\.\)]\s+(.+)$/))) {
      if (listType !== 'ol') { closeList(); out += '<ol class="md-ol">'; listType = 'ol'; }
      out += `<li>${inlineMd(m[1])}</li>`; continue;
    }
    closeList();
    out += `<p class="md-p">${inlineMd(line)}</p>`;
  }
  closeList(); flushTable();
  return `<div class="md">${out}</div>`;
}
function inlineMd(s) {
  let t = esc(s);
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  return highlight(t);
}

// 마크다운 의무화 적용 가정 — 정형 마크다운 구조로 렌더.
// 섹션=h3, 서브=h4, 리스트=ol/ul, 슬로건=blockquote.
// 원문은 별도 「원문보기」 모달.
export function renderPledge(parsed) {
  if (!parsed) return '';
  let out = '<div class="md">';
  if (parsed.슬로건) out += `<blockquote class="md-slogan">${highlightText(parsed.슬로건)}</blockquote>`;
  for (const sec of parsed.sections || []) {
    if (sec.title) out += `<h3 class="md-h3">${esc(sec.title)}</h3>`;
    for (const item of sec.items || []) {
      if (item.type === 'sub') out += `<h4 class="md-h4">${renderTitled(item.text)}</h4>`;
      else if (item.type === 'tag') out += `<p class="md-tag"><strong>${esc(item.k)}</strong>${item.v ? ` · ${highlightText(item.v)}` : ''}</p>`;
      else if (item.type === 'list') {
        const TAG_RE = /^(확대|신규|유지|보강|강화|추가|신설|개선|폐지|변경|완료|추진|시행|검토|계획|지속)\)\s*/;
        const groups = [];
        for (const t of item.items) {
          const mm = t.match(TAG_RE);
          const tag = mm ? mm[1] : '';
          const rest = mm ? t.slice(mm[0].length) : t;
          const last = groups[groups.length - 1];
          if (last && last.tag === tag) last.items.push(rest);
          else groups.push({ tag, items: [rest] });
        }
        for (const g of groups) {
          if (g.tag) out += `<p class="md-tag-row"><mark class="hl-pl-tag">${esc(g.tag)}</mark></p>`;
          out += `<ol class="md-ol">${g.items.map((t) => `<li>${renderTitled(t)}</li>`).join('')}</ol>`;
        }
      } else if (item.type === 'p') out += `<p class="md-p">${renderTitled(item.text)}</p>`;
    }
  }
  out += '</div>';
  return out;
}
