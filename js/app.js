// 지방선거 규격화 뷰어 — 바닐라 JS, 해시 라우팅
// 규격화 원칙: 모든 후보 동일 카드 틀. 정렬 기능 없음(데이터 순서 = 기호 순서 그대로).
//
// 라우팅
//   #/                     → 시도 목록
//   #/시도                 → 자치구 목록
//   #/시도/구              → 이번에 뽑는 자리 개요 (몇 표, 누구를)
//   #/시도/구/raceKey      → 해당 자리 후보

import { parsePledge, renderPledge, renderMarkdown, highlightText } from './pledge-parser.js';

const app = document.getElementById('app');
const titleEl = document.getElementById('title');
const backBtn = document.getElementById('backBtn');
const topbarExtra = document.getElementById('topbarExtra');

function setTitle(text) {
  if (titleEl.textContent === text) return;
  titleEl.textContent = text;
  titleEl.classList.remove('title-pop');
  void titleEl.offsetWidth;
  titleEl.classList.add('title-pop');
}

// 선택한 요소가 좌상단 title로 날아가는 애니메이션
function animateToTitle(el, done) {
  const src = el.getBoundingClientRect();
  const dst = titleEl.getBoundingClientRect();
  const clone = el.cloneNode(true);
  Object.assign(clone.style, {
    position: 'fixed',
    left: src.left + 'px', top: src.top + 'px',
    width: src.width + 'px', height: src.height + 'px',
    margin: '0', zIndex: '100', pointerEvents: 'none',
    transition: 'transform 0.45s cubic-bezier(.4,1.2,.5,1), opacity 0.45s ease-out',
    transformOrigin: 'top left',
  });
  document.body.appendChild(clone);
  requestAnimationFrame(() => {
    const sx = Math.max(0.3, dst.height / src.height * 0.8);
    const tx = dst.left - src.left;
    const ty = dst.top - src.top;
    clone.style.transform = `translate(${tx}px, ${ty}px) scale(${sx})`;
    clone.style.opacity = '0.2';
  });
  setTimeout(() => { clone.remove(); done(); }, 450);
}
const topbarEl = document.querySelector('.topbar');

function syncStickyOffset() {
  const h = topbarEl ? topbarEl.getBoundingClientRect().height : 56;
  document.documentElement.style.setProperty('--topbar-h', `${Math.round(h)}px`);
}
window.addEventListener('resize', syncStickyOffset);
syncStickyOffset();

let regions = null;
const cache = new Map();
let routeToken = 0;

async function loadJSON(url) {
  if (cache.has(url)) return cache.get(url);
  const p = fetch(url)
    .then((r) => {
      if (!r.ok) { cache.delete(url); return null; }  // B3: 실패응답 캐시 안 함
      return r.json();
    })
    .catch((e) => { cache.delete(url); return Promise.reject(e); });
  cache.set(url, p);
  return p;
}

function parseHash() {
  const raw = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
  return raw ? raw.split('/').filter(Boolean) : [];
}
function go(path) { location.hash = '#/' + path.map(encodeURIComponent).join('/'); }

function render() {
  const path = parseHash();
  backBtn.hidden = path.length === 0;
  topbarExtra.innerHTML = '';  // 라우트 전환시 topbar 보조영역 초기화
  // B1/B2/B7: 라우트 전환시 떠있는 모달·팝오버 정리
  closePdf(); closeRaw(); hideGloss();
  // 구 페이지 떠나면 동 picker 세션플래그 초기화 → 다시 들어올때 picker 재표시
  if (path.length < 2) dongPickedSession.clear();
  // B4: 라우트 토큰 — 비동기 stale 응답 차단
  routeToken++;
  if (path.length === 0) return renderSido();
  if (path.length === 1) return renderDistricts(path[0]);
  if (path.length === 2) return renderBallot(path[0], path[1]);
  return renderRace(path[0], path[1], path[2]);
}

// ===== 목록 단계 =====
function renderSido() {
  setTitle('후보 톺아보기');
  app.innerHTML = `<div class="list">${
    Object.keys(regions).map((s) => `<button class="list-item" data-go="${s}">${s}</button>`).join('')
  }</div>`;
  bindGo([]);
}

function renderDistricts(sido) {
  setTitle(sido);
  const node = regions[sido];
  if (!node) return notFound();
  app.innerHTML = `<div class="list">${
    Object.keys(node.districts).map((d) => `<button class="list-item" data-go="${d}">${d}</button>`).join('')
  }</div>`;
  bindGo([sido]);
}

// ===== 용어집(각주+팝오버) =====
const GLOSSARY = {
  '광역': '시·도 단위(인천광역시 등). 시·도지사·시·도의원·교육감.',
  '기초': '구·시·군 단위(남동구 등). 구·시·군의 장·구·시·군의원.',
  '비례대표': '지역구 X. 정당 득표율로 의석. 명부 순번대로 채움. 정당에 투표.',
  '중선거구': '한 선거구=2~4명 선출. 구·시·군의원 지역구만(시·도의원은 1인).',
  '단체장': '자치단체 장. 시·도지사(광역) + 구·시·군의 장(기초).',
  '조례': '지방의회 만든 법. 그 지역만 효력.',
  '의정': '의회 활동. 조례 발의·예산 심의·행정사무감사·시정질문.',
  '사표': '당선 반영 X 표. 낙선표 + 무효표.',
  '무효표': '빈칸·중복기표·식별불가 등 = 무효.',
};
function annotate(text, ctx) {
  if (!text) return '';
  const keys = Object.keys(GLOSSARY).sort((a, b) => b.length - a.length);
  let out = text;
  for (const k of keys) {
    if (ctx.seen[k]) continue;
    const i = out.indexOf(k);
    if (i < 0) continue;
    ctx.seen[k] = ++ctx.n;
    ctx.order.push(k);
    out = out.slice(0, i) + `<span class="gl" data-g="${k}" tabindex="0">${k}<sup>${ctx.seen[k]}</sup></span>` + out.slice(i + k.length);
  }
  return out;
}
function glossaryFootnotes(ctx) {
  if (!ctx.order.length) return '';
  const items = ctx.order.map((k, i) => `<li><b>${i + 1}. ${k}</b> — ${GLOSSARY[k]}</li>`).join('');
  return `<ul class="glossary-fn">${items}</ul>`;
}

// 자리별 임기·역할·실제 활동 (뭘 뽑는지 알고 뽑게)
const OFFICE = {
  mayor:      { term: '4년', role: '시·도지사(=광역단체장) — 시·도 살림 총괄. 예산·도시·교통·복지 결정.',
                what: '시 예산 편성 / 도시계획 / GTX·도시철도 같은 대형사업 / 시정 인사.',
                refs: [['인천시청 시정·보도', 'https://www.incheon.go.kr/'], ['시의회 시정질문', 'https://www.icouncil.go.kr/']] },
  edu:        { term: '4년', role: '교육감 — 시·도(광역) 교육 총괄. 학교·교육정책·교육예산. 정당 소속 X.',
                what: '학교 신설·통폐합 / 교원 인사 / 무상급식·돌봄 / 학력 격차 정책.',
                refs: [['인천시교육청', 'https://www.ice.go.kr/']] },
  propSido:   { term: '4년', role: '시·도의원 비례대표(=광역의원 비례) — 정당 득표율로 뽑는 시·도 의원. 시·도 조례·예산 심의.',
                what: '① 용지=정당명만. 정당에 투표(사람X). 명부 순번대로 의석.<br>② 안뽑아도 됨.<br>③ 「용지 안받음」 요청 = 통계無(공선법 §157) / 받고 빈칸 = 무효표 = 사표 신호.',
                refs: [['인천시의회', 'https://www.icouncil.go.kr/']] },
  guHead:     { term: '4년', role: '구·시·군의 장(=기초단체장) — 구·시·군 살림 총괄. 생활행정·민원·지역사업.',
                what: '동 행정·민원 / 도로·공원·청소 / 어린이집·복지센터 / 구청 예산 편성.',
                refs: [['인천시 자치구 안내', 'https://www.incheon.go.kr/']] },
  sidoMember: { term: '4년', role: '시·도의원(=광역의원) — 시·도의회 의원. 시·도 조례·예산·집행 감시.',
                what: '시 조례 발의 / 행정사무감사 / 시정질문 / 예산안 심사.',
                refs: [['인천시의회 의안·회의록', 'https://www.icouncil.go.kr/']] },
  guMember:   { term: '4년', role: '구·시·군의원(=기초의원) — 구·시·군의회 의원. 구·시·군 조례·예산·생활밀착 의정.',
                what: '구 조례 발의 / 구청 예산 심사 / 행정사무감사 / 주민 민원·청원.',
                refs: [['지방의회 안내', 'https://www.mois.go.kr/']] },
  propGu:     { term: '4년', role: '구·시·군의원 비례대표(=기초의원 비례) — 정당 득표율로 뽑는 구·시·군 의원. 구·시·군 조례·예산 심의.',
                what: '① 용지=정당명만. 정당에 투표(사람X). 명부 순번대로 의석.<br>② 안뽑아도 됨.<br>③ 「용지 안받음」 요청 = 통계無(공선법 §157) / 받고 빈칸 = 무효표 = 사표 신호.',
                refs: [['지방의회 안내', 'https://www.mois.go.kr/']] },
};

// ===== 자리 개요: 이번에 뽑는 사람 전체 구조 =====
function raceCount(r) {
  if (r.count != null) return r.count;
  if (r.subs) return r.subs.reduce((s, x) => s + (x.count || 0), 0);
  return 0;
}
function raceSummary(r) {
  const n = raceCount(r);
  if (r.party) {
    const seats = r.seatsRange || r.seats;
    return `정당 ${n}개 후보${seats ? ` · 정당 득표율로 ${seats}명 선출` : ''}`;
  }
  if (r.subs) {
    const seats = r.multi ? `각 선거구 ${r.seatsRange || '여러'}명씩 선출(중선거구)` : `각 선거구 1명씩 선출`;
    return `이 구 안 ${r.subs.length}개 선거구 · ${seats} · 거주 동에 따라 1곳만 투표`;
  }
  return `후보 ${r.count}명 중 ${r.seats || 1}명 선출`;
}

// 같은 세션에서 한번 dong 골랐는지 — 새로 /시도/구 진입시 무조건 picker 표시용
const dongPickedSession = new Set();

// 동 그룹화 — "청라1동/청라2동" 같이 prefix 같으면 같은 row
function groupDongs(dongs) {
  const groups = [];
  let lastKey = null;
  for (const d of dongs) {
    const key = d.replace(/\d+[가-힣]?$/, '').replace(/\s+/g, '');
    if (key !== lastKey) { groups.push([]); lastKey = key; }
    groups[groups.length - 1].push(d);
  }
  return groups;
}

function renderBallot(sido, gu) {
  const node = regions[sido]?.districts?.[gu];
  if (!node) return notFound();
  const ORDER = ['mayor', 'sidoMember', 'propSido', 'guHead', 'guMember', 'propGu', 'edu'];
  const races = [...node.races].sort((a, b) => {
    const ai = ORDER.indexOf(a.key); const bi = ORDER.indexOf(b.key);
    return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
  });

  // 동 풀 — 이 구의 모든 race subs[]에서 dong 수집·중복제거
  const dongSet = new Set();
  for (const r of races) {
    for (const sub of r.subs || []) {
      (sub.dong || '').split(/[,，]\s*/).map((d) => d.trim()).filter(Boolean).forEach((d) => dongSet.add(d));
    }
  }
  const dongs = [...dongSet].sort();
  const lsKey = `dong:${sido}:${gu}`;
  const saved = localStorage.getItem(lsKey) || '';

  // 동 선택 화면 — 다중동이면 매번 picker 먼저 (저장값은 강조). 이번 세션에 한번 picker 거치면 skip.
  if (dongs.length > 1 && !dongPickedSession.has(gu)) {
    setTitle(`${sido} ${gu}`);
    app.innerHTML = `
      <div class="ballot-intro">
        <p class="ballot-lead"><b>${gu} 거주 동</b>을 선택하세요</p>
        <p class="ballot-note">선택한 동의 선거구가 자동 매칭됩니다.${saved && saved !== '__skip__' ? ` 직전 선택: <b>${saved}</b>` : ''}</p>
      </div>
      ${groupDongs(dongs).map((g) => `<div class="dong-group"><div class="list dong-list">${g.map((d) => `<button class="list-item dong-pick${d === saved ? ' on' : ''}" data-dong="${d}">${d}</button>`).join('')}</div></div>`).join('')}
      <p class="ballot-note" style="text-align:center;margin-top:14px;">
        <button class="dong-clear" id="dongSkip">동 선택 건너뛰기 (전체보기)</button>
      </p>`;
    app.querySelectorAll('.dong-pick').forEach((btn) => {
      btn.addEventListener('click', () => {
        const d = btn.dataset.dong;
        animateToTitle(btn, () => {
          localStorage.setItem(lsKey, d);
          dongPickedSession.add(gu);
          renderBallot(sido, gu);
        });
      });
    });
    document.getElementById('dongSkip').addEventListener('click', () => {
      localStorage.setItem(lsKey, '__skip__');
      dongPickedSession.add(gu);
      renderBallot(sido, gu);
    });
    return;
  }

  const dongLabel = (saved && saved !== '__skip__') ? saved : '';
  setTitle(`${sido} ${gu}${dongLabel ? ` · ${dongLabel}` : ''}`);

  // 3×3 위계 그리드 — 컬럼별 위계 유지
  // 컬럼 1: 시·도지사 → 시·도의원 → 시·도의원 비례
  // 컬럼 2: 구·시·군장 → 구·시·군의원 → 구·시·군의원 비례
  // 컬럼 3: 교육감 → (빈칸) → (빈칸)
  const GRID = [
    ['mayor',      'guHead',   'edu'],
    ['sidoMember', 'guMember', null],
    ['propSido',   'propGu',   null],
  ];
  const raceByKey = Object.fromEntries(races.map((r) => [r.key, r]));
  const slotIcon = `<svg class="slot-icon" viewBox="0 0 60 60" aria-hidden="true">
    <circle cx="30" cy="22" r="9" fill="none" stroke="currentColor" stroke-width="2.5"/>
    <path d="M12 52 Q12 36 30 36 Q48 36 48 52" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>
    <text x="30" y="28" text-anchor="middle" font-size="14" font-weight="800" fill="currentColor">?</text>
  </svg>`;
  const renderSlot = (k) => {
    if (!k) return `<div class="ballot-slot-empty" aria-hidden="true"></div>`;
    const r = raceByKey[k];
    if (!r) return `<div class="ballot-slot-empty" aria-hidden="true"></div>`;
    const o = OFFICE[k] || {};
    return `<button class="ballot-slot" data-go="${k}">
      <div class="slot-top">${slotIcon}<span class="slot-label">${r.label}</span></div>
      ${o.role ? `<span class="slot-role">${o.role}</span>` : ''}
      <span class="slot-sum">${raceSummary(r)}</span>
      ${o.term ? `<span class="slot-term">임기 ${o.term} (2026.7~2030.6)</span>` : ''}
    </button>`;
  };
  const slotsHtml = GRID.map((row) => `<div class="ballot-row">${row.map(renderSlot).join('')}</div>`).join('');

  app.innerHTML = `
    <div class="ballot-intro">
      <p class="ballot-lead">이번 6월 지방선거에서<br><b>${gu}${dongLabel ? ` ${dongLabel}` : ''} 유권자</b>가 뽑는 자리</p>
      <p class="ballot-note">아래 자리를 누르면 해당 후보가 나옵니다.${dongLabel ? ` <button class="dong-change-btn" id="dongReset">동 변경</button>` : ''}</p>
    </div>
    <div class="ballot-board">
      <div class="ballot-board-h">뽑는 자리 <span class="ballot-count-inline">총 <b>${races.length}표</b></span></div>
      ${slotsHtml}
    </div>`;
  bindGo([sido, gu]);
  const resetBtn = document.getElementById('dongReset');
  if (resetBtn) resetBtn.addEventListener('click', () => {
    localStorage.removeItem(lsKey);
    dongPickedSession.delete(gu);
    renderBallot(sido, gu);
  });
}

// ===== 자리별 후보 =====
async function renderRace(sido, gu, raceKey) {
  const myToken = routeToken;
  const isStale = () => myToken !== routeToken;
  const node = regions[sido]?.districts?.[gu];
  const race = node?.races.find((r) => r.key === raceKey);
  if (!race) return notFound();
  const savedDong = localStorage.getItem(`dong:${sido}:${gu}`);
  setTitle(`${gu}${savedDong ? `·${savedDong}` : ''} · ${race.label}`);
  app.innerHTML = '<p class="loading">불러오는 중…</p>';

  const base = 'data/candidates/';
  const o = OFFICE[race.key] || {};
  const refs = (o.refs || []).map(([l, u]) => `<a href="${u}" target="_blank" rel="noopener">${l} ↗</a>`).join(' · ');
  const gctx = { n: 0, seen: {}, order: [] };
  const roleA = o.role ? annotate(o.role, gctx) : '';
  const whatA = o.what ? annotate(o.what, gctx) : '';
  const statA = annotate(raceSummary(race), gctx);
  let html = `<div class="race-intro">
    <span class="race-intro-h">${race.label}${o.term ? `<span class="term">임기 ${o.term} (2026.7 ~ 2030.6)</span>` : ''}</span>
    ${roleA ? `<span class="race-intro-role">${roleA}</span>` : ''}
    ${whatA ? `<span class="race-intro-what">${whatA}</span>` : ''}
    <span class="race-intro-stat">${statA}</span>
    ${refs ? `<span class="race-intro-refs">실제 활동: ${refs}</span>` : ''}
    ${glossaryFootnotes(gctx)}
  </div>`;

  if (race.party) {
    html += `<p class="vote-note">정당에 투표합니다. 아래는 정당별 비례대표 명부 순번입니다.</p>`;
  }

  // 다중선거구 race에서 동 미선택시 picker 강제 표시 (D안: 동 강제선택)
  if (race.subs && race.subs.length > 1) {
    const savedDong = localStorage.getItem(`dong:${sido}:${gu}`);
    if (!savedDong || savedDong === '__skip__') {
      // 동 풀 수집
      const dongSet = new Set();
      for (const sub of race.subs) {
        (sub.dong || '').split(/[,，]\s*/).map((d) => d.trim()).filter(Boolean).forEach((d) => dongSet.add(d));
      }
      const dongs = [...dongSet].sort();
      if (dongs.length > 1) {
        setTitle(`${gu} · ${race.label}`);
        const lsKey = `dong:${sido}:${gu}`;
        app.innerHTML = `
          <div class="ballot-intro">
            <p class="ballot-lead"><b>${gu} 거주 동</b>을 선택하세요</p>
            <p class="ballot-note">${race.label} = 선거구 ${race.subs.length}곳. 본인 동의 선거구만 보입니다.</p>
          </div>
          ${groupDongs(dongs).map((g) => `<div class="dong-group"><div class="list dong-list">${g.map((d) => `<button class="list-item dong-pick" data-dong="${d}">${d}</button>`).join('')}</div></div>`).join('')}
          <p class="ballot-note" style="text-align:center;margin-top:14px;">
            <button class="dong-clear" id="dongSkipRace">동 선택 없이 전체보기</button>
          </p>`;
        app.querySelectorAll('.dong-pick').forEach((btn) => {
          btn.addEventListener('click', () => {
            const d = btn.dataset.dong;
            animateToTitle(btn, () => {
              localStorage.setItem(lsKey, d);
              renderRace(sido, gu, raceKey);
            });
          });
        });
        document.getElementById('dongSkipRace').addEventListener('click', () => {
          localStorage.setItem(lsKey, '__skip__');
          renderRace(sido, gu, raceKey);
        });
        return;
      }
    }
  }

  try {
    let allCands = [];
    const groups = [];
    let sectionsHtml = '';
    let autoSecId = '';
    if (race.subs) {
      // 구 단위 동 설정 → 현 race에서 해당 sub 찾기
      const savedDong = localStorage.getItem(`dong:${sido}:${gu}`);
      if (savedDong && savedDong !== '__skip__') {
        const matched = race.subs.find((sub) => (sub.dong || '').split(/[,，]\s*/).map((d) => d.trim()).includes(savedDong));
        if (matched) {
          autoSecId = `sec-${cssId(matched.name)}`;
          html += `<div class="dong-applied">「${savedDong}」 기준 = <b>${matched.name}</b>만 표시 <a href="#/${encodeURIComponent(sido)}/${encodeURIComponent(gu)}" class="dong-change">동 변경 ↗</a></div>`;
        }
      }
      if (race.subs.length > 1 && !autoSecId) {
        html += `<p class="vote-note">거주 동에 따라 아래 선거구 중 <b>1곳</b>에서만 투표. <a href="#/${encodeURIComponent(sido)}/${encodeURIComponent(gu)}" class="dong-change">동 선택 ↗</a></p>`;
      }
      for (const sub of race.subs) {
        const data = await loadJSON(base + sub.file);
        if (data?.candidates) allCands.push(...data.candidates);
        groups.push({ label: sub.name, cands: data?.candidates || [], secId: `sec-${cssId(sub.name)}` });
        const head = sub.seats ? `${sub.name} · ${sub.seats}명 선출` : sub.name;
        sectionsHtml += renderSection(head, data, sub.dong, `sec-${cssId(sub.name)}`);
      }
    } else if (race.party) {
      // 비례: 정당별로 묶기
      const data = await loadJSON(base + race.file);
      const cands = data?.candidates || [];
      allCands.push(...cands);
      const byParty = new Map();
      for (const c of cands) {
        const p = c.party || '무소속';
        if (!byParty.has(p)) byParty.set(p, []);
        byParty.get(p).push(c);
      }
      for (const [partyName, pCands] of byParty) {
        const secId = `sec-${cssId(partyName)}`;
        groups.push({ label: partyName, cands: pCands, secId });
        sectionsHtml += renderSection(`${partyName} · 명부 ${pCands.length}명`, { candidates: pCands }, null, secId);
      }
    } else {
      const data = await loadJSON(base + race.file);
      if (data?.candidates) allCands.push(...data.candidates);
      groups.push({ label: race.scope === 'sido' ? `${sido} 전체` : gu, cands: data?.candidates || [], secId: 'sec-main' });
      const head = (race.scope === 'sido' ? `${sido} 전체` : gu) + (race.seats ? ` · ${race.seats}명 선출` : '');
      sectionsHtml += renderSection(head, data, null, 'sec-main');
    }
    if (isStale()) return;
    const filterBar = allCands.length ? buildFilterBar(allCands) : '';
    const anchors = allCands.length ? buildAnchors(groups) : '';
    html += `<div class="race-view">${anchors}${filterBar}${sectionsHtml}</div>`;
    app.innerHTML = html;
    // 앵커바를 topbar 내부로 이동 (한몸으로)
    const ab = app.querySelector('.anchor-bar');
    if (ab) topbarExtra.appendChild(ab);
    // 동 자동필터 (구 페이지에서 선택한 동 기준)
    if (autoSecId) applyDongFilter(autoSecId);
  } catch (e) {
    if (isStale()) return;
    app.innerHTML = `<p class="loading">불러오기 실패. 새로고침 해주세요.<br><small>${e.message}</small></p>`;
  }
}

// 정당 홈페이지·정책공약집 페이지 (2026 지방선거 기준 — 정확한 PDF 경로는 변동, 홈페이지로 대체)
const PARTY_LINKS = {
  '더불어민주당': 'https://theminjoo.kr/',
  '국민의힘':     'https://www.peoplepowerparty.kr/',
  '조국혁신당':   'https://rebuildingkoreaparty.kr/',
  '개혁신당':     'https://www.reformparty.kr/',
  '진보당':       'https://jinboparty.com/',
  '정의당':       'https://www.justice21.org/',
  '기본소득당':   'https://basicincomeparty.kr/',
  '사회민주당':   'https://samindang.kr/',
  '녹색당':       'https://www.kgreens.org/',
  '자유통일당':   'https://freeunification.kr/',
};

// 후보별 외부 참고링크 — 의정활동·언론·정당공약집
function extraLinks(c) {
  const out = [];
  const name = c.name || '';
  const 현직 = (c.career || []).some((x) => /\(현\)|\(現\)|^현\s/.test(x));
  // 1. 의정활동 검색
  if (현직) {
    const q = encodeURIComponent(`${name} 인천`);
    out.push({ label: '의정활동 검색 ↗', url: `https://www.google.com/search?q=${q}+의원+의정활동` });
  }
  // 2. 뉴스 검색
  const nq = encodeURIComponent(`"${name}" 인천`);
  out.push({ label: '뉴스 검색 ↗', url: `https://search.naver.com/search.naver?where=news&query=${nq}` });
  // 3. 정당 공약집
  if (c.party && PARTY_LINKS[c.party]) {
    out.push({ label: `${c.party} 공식 ↗`, url: PARTY_LINKS[c.party] });
  }
  return out;
}

// 정당 색 (브랜드 컬러). 매칭 안되면 회색.
const PARTY_COLORS = {
  '더불어민주당': '#004ea2',
  '국민의힘':     '#e61e2b',
  '조국혁신당':   '#0073cf',
  '개혁신당':     '#ff7920',
  '진보당':       '#d6001c',
  '정의당':       '#ffcc00',
  '기본소득당':   '#00b0a4',
  '사회민주당':   '#f58220',
  '녹색당':       '#41ad49',
  '자유통일당':   '#003876',
  '무소속':       '#888',
};
function partyStyle(party) {
  const c = PARTY_COLORS[party];
  if (!c) return '';
  const dark = c === '#ffcc00' ? '#222' : '#fff';
  return `background:${c};color:${dark};border-color:${c};`;
}
function splitTitle(t) {
  if (!t) return '';
  const m = t.match(/^([^:：]{1,40})\s*[:：]\s*(.+)$/);
  if (!m) return t;
  return `<span class="pt-main">${m[1].trim()}</span><span class="pt-sub">${m[2].trim()}</span>`;
}
function partyChipVars(party) {
  const c = PARTY_COLORS[party];
  if (!c) return '';
  const fg = c === '#ffcc00' ? '#222' : '#fff';
  return `--chip-bg:${c};--chip-fg:${fg};`;
}

const has전과 = (c) => c.disclosure?.전과 && c.disclosure.전과 !== '없음';
const has체납 = (c) => c.disclosure?.체납 && c.disclosure.체납 !== '없음';
const 미필 = (c) => 병역라벨(c.disclosure?.병역) === '미필';
const 현직 = (c) => (c.career || []).some((x) => /\(현\)|\(現\)|^현\s/.test(x));
const 다회 = (c) => (Number((c.disclosure?.입후보 || '').replace(/[^\d]/g, '')) || 0) >= 2;

function cssId(s) { return String(s).replace(/[^A-Za-z0-9가-힣]+/g, '-'); }
function candAnchorId(c) {
  return c.cnddtId ? `cand-${c.cnddtId}` : `cand-${cssId(c.name)}-${c.num || 0}`;
}
function applyDongFilter(secId) {
  const rv = document.querySelector('#app .race-view, .topbar .anchor-bar');
  // 섹션 토글 (app 내부)
  document.querySelectorAll('#app .election-section').forEach((s) => {
    s.style.display = (!secId || s.id === secId) ? '' : 'none';
  });
  // 앵커 sub 토글 (topbar 내부로 이동된 상태)
  document.querySelectorAll('.topbar .anchor-sub').forEach((s) => {
    s.style.display = (!secId || s.dataset.sec === secId) ? '' : 'none';
  });
}

function buildAnchors(groups) {
  // 단일 선거구: 후보칩만 일렬
  if (groups.length === 1) {
    const items = groups[0].cands.map((c) => {
      const num = c.num > 0 ? c.num : '—';
      return `<a class="anchor-chip" data-num="${num}" data-anchor="${candAnchorId(c)}" href="#${candAnchorId(c)}" style="${partyChipVars(c.party)}">${c.name}</a>`;
    }).join('');
    return `<nav class="anchor-bar" aria-label="후보 바로가기">${items}</nav>`;
  }
  // 다중 선거구: 1단계=선거구칩(섹션으로 점프) / 2단계=각 그룹 펼쳐서 후보칩
  const lists = groups.map((g) => {
    const items = g.cands.map((c) => {
      const num = c.num > 0 ? c.num : '—';
      return `<a class="anchor-chip" data-num="${num}" data-anchor="${candAnchorId(c)}" href="#${candAnchorId(c)}" style="${partyChipVars(c.party)}">${c.name}</a>`;
    }).join('');
    return `<div class="anchor-sub" data-sec="${g.secId}"><a class="anchor-sub-h" data-anchor="${g.secId}" href="#${g.secId}">${g.label} <span class="ash-n">${g.cands.length}</span></a><div class="anchor-sub-row">${items}</div></div>`;
  }).join('');
  const totalCands = groups.reduce((s, g) => s + g.cands.length, 0);
  return `<nav class="anchor-bar grouped collapsed" aria-label="선거구·후보 바로가기">
    <button class="anchor-toggle" type="button" aria-expanded="false">
      <span class="anchor-toggle-label">후보 목록 (${groups.length}그룹 · ${totalCands}명)</span>
      <span class="anchor-toggle-icon">▾</span>
    </button>
    <div class="anchor-lists">${lists}</div>
  </nav>`;
}

function buildFilterBar(cands) {
  const warnN = cands.filter(has전과).length;
  const cleanN = cands.length - warnN;
  const debtN = cands.filter(has체납).length;
  const unfitN = cands.filter(미필).length;
  const incumN = cands.filter(현직).length;
  const repeatN = cands.filter(다회).length;
  const btn = (key, label, n, always) =>
    (n > 0 || always) ? `<button class="f-btn${key === 'all' ? ' on' : ''}" data-f="${key}" type="button">${label} <span class="fb-n">${n}</span></button>` : '';
  return `<div class="filter-bar" role="tablist">
    ${btn('all', '전체', cands.length, true)}
    ${btn('warn', '전과 있음', warnN)}
    ${btn('clean', '전과 없음', cleanN)}
    ${btn('debt', '체납 있음', debtN)}
    ${btn('unfit', '병역 미필', unfitN)}
    ${btn('incum', '현직', incumN)}
    ${btn('repeat', '재출마 2회+', repeatN)}
  </div>`;
}

function renderSection(heading, data, dong, secId) {
  const idAttr = secId ? ` id="${secId}"` : '';
  const areaNote = dong ? `<p class="area-note">관할 동 — ${dong}</p>` : '';
  if (!data || !data.candidates?.length) {
    return `<section class="election-section"${idAttr}><h2 class="election-head">${heading}</h2>${areaNote}
      <p class="loading">데이터 준비 중</p></section>`;
  }
  return `<section class="election-section"${idAttr}>
    <h2 class="election-head">${heading} <span class="count">후보 ${data.candidates.length}명</span></h2>
    ${areaNote}
    <div class="card-grid">${data.candidates.map(renderCard).join('')}</div>
  </section>`;
}


// 공약 원문 모달
function openRaw(title, raw) {
  let m = document.getElementById('rawModal');
  if (!m) {
    m = document.createElement('div');
    m.id = 'rawModal';
    m.className = 'raw-modal';
    m.innerHTML = `<div class="raw-modal-box">
      <div class="raw-modal-bar"><span class="raw-modal-title"></span><button class="raw-close" type="button" aria-label="닫기">×</button></div>
      <pre class="raw-modal-body"></pre>
    </div>`;
    document.body.appendChild(m);
    m.addEventListener('click', (e) => {
      if (e.target === m || e.target.closest('.raw-close')) closeRaw();
    });
  }
  m.querySelector('.raw-modal-title').textContent = title || '공약 원문';
  m.querySelector('.raw-modal-body').textContent = raw || '';
  m.classList.add('open');
  document.body.style.overflow = 'hidden';
}
function closeRaw() {
  const m = document.getElementById('rawModal');
  if (m) m.classList.remove('open');
  document.body.style.overflow = '';
}

// 후보 정보공개 원본(전과 PDF 등) — NEC 선거통계시스템 상세 페이지
function necUrl(cnddtId) {
  return `https://info.nec.go.kr/electioninfo/candidate_detail_info.xhtml?electionId=0020260603&huboId=${cnddtId}`;
}

// 병역 요약값 → 명료 라벨. (공익·만기·의가사 등 세부유형은 병역 PDF에만 → 링크로)
function 병역라벨(raw) {
  if (!raw) return '';
  if (raw.includes('마치지 아니')) return '미필';
  if (raw.includes('마친')) return '군필';
  if (raw.includes('비대상') || raw.includes('해당없음')) return '비대상';
  return raw;
}

// 정보공개(전과·재산) — 유권자 판단의 핵심.
function renderDisclosure(c) {
  const d = c.disclosure;
  const cnddtId = c.cnddtId;
  if (!d) {
    const link = cnddtId
      ? `<a href="${necUrl(cnddtId)}" target="_blank" rel="noopener">선관위 원본 보기 ↗</a>`
      : `<a href="https://open.nec.go.kr" target="_blank" rel="noopener">open.nec.go.kr ↗</a>`;
    return `<p class="disc-copy"><b>후보가 떳떳한지</b> 가장 잘 보여주는 정보입니다.
      말(공약)보다 살아온 기록을 보고 판단하세요.</p>
      <p class="nodata">자료 미수집. ${link}</p>`;
  }
  const row = (k, v, cls = '') => (v != null && v !== ''
    ? `<div class="disc-row ${cls}"><span class="disc-k">${k}</span><span class="disc-v">${v}</span></div>` : '');

  // 전과: "N건" + 전과기록 PDF 직링크(크롤됨) → 클릭 시 죄명·처분 바로
  const 전과위험 = d.전과 && d.전과 !== '없음';
  const crimeLink = c.crimePdf?.[0] || (cnddtId ? necUrl(cnddtId) : '');
  const necPage = cnddtId ? necUrl(cnddtId) : '';
  const 전과값 = 전과위험 && necPage
    ? `${d.전과} <a class="crime-link" href="${necPage}" target="_blank" rel="noopener">상단 「전과」 탭 ↗</a>`
    : d.전과;

  // 병역: 명료 라벨 + 세부유형(공익/만기/의가사 등) PDF 직링크
  const 병역값raw = 병역라벨(d.병역);
  const 미필 = 병역값raw === '미필';
  const milLink = c.militaryPdf?.[0];
  const 병역값 = (병역값raw && 병역값raw !== '비대상' && necPage)
    ? `${병역값raw} <a class="crime-link" href="${necPage}" target="_blank" rel="noopener">상단 「병역」 탭 ↗</a>`
    : 병역값raw;
  const 병역cls = 미필 ? 'warn' : (병역값raw === '군필' ? 'strong' : '');

  const rows = [
    row('전과', 전과값, 전과위험 ? 'warn' : ''),
    row('재산', d.재산),
    row('병역', 병역값, 병역cls),
    row('세금 납부', d.세금납부),
    row('5년 체납', d.체납, (d.체납 && d.체납 !== '없음') ? 'caution' : ''),
    row('입후보', d.입후보),
  ].join('');
  const src = cnddtId
    ? `<p class="disc-src"><a href="${necUrl(cnddtId)}" target="_blank" rel="noopener">선관위 정보공개 원본 ↗</a></p>`
    : '';
  return (rows || '<p class="nodata">정보 없음</p>') + src;
}

function renderCard(c) {
  const badge = c.num > 0 ? c.num : '—';
  const party = c.party ? `<span class="cand-party">${c.party}</span>` : '';
  const photo = c.photo
    ? `<img class="photo" src="${c.photo}" alt="${c.name} 사진" loading="lazy">`
    : `<div class="photo empty">사진</div>`;
  const birthYear = (c.birth && c.birth.length >= 4) ? `${c.birth.slice(0, 4)}년생` : '';
  const ageStr = c.age ? `만 ${c.age}세${birthYear ? ` (${birthYear})` : ''}` : birthYear;
  const meta = [ageStr, c.job].filter(Boolean).join(' · ');

  // 현직 여부 — career에 "(현)" 포함되면 현직
  const 현직 = (c.career || []).some((x) => /\(현\)|\(現\)|^현\s/.test(x));
  // 입후보 횟수
  const runs = Number((c.disclosure?.입후보 || '').replace(/[^\d]/g, '')) || 1;

  const career = (c.career || []).map((x) => {
    const past = /\(전\)|\(前\)|^전\s/.test(x);
    const curr = /\(현\)|\(現\)|^현\s/.test(x);
    const cls = past ? 'cr-past' : (curr ? 'cr-curr' : '');
    return `<li class="${cls}">${highlightText(x)}</li>`;
  }).join('') || '<li class="nodata">정보 없음</li>';
  const necP = c.cnddtId ? necUrl(c.cnddtId) : '';
  const careerLink = (c.careerPdf?.length && necP)
    ? ` <a class="crime-link" href="${necP}" target="_blank" rel="noopener">상단 「공직선거경력」 탭 ↗</a>` : '';
  const eduLine = (c.edu || []).length
    ? `<div class="edu-line">학력 — ${(c.edu || []).join(', ')}${c.eduPdf?.length && necP
        ? ` <a class="crime-link" href="${necP}" target="_blank" rel="noopener">상단 「학력」 탭 ↗</a>` : ''}</div>` : '';
  const addrLine = c.addr ? `<div class="addr-line">거주지 — ${c.addr}</div>` : '';

  const pledges = (c.pledges || []).map((p, i) => {
    const n = `<span class="pledge-n">${i + 1}</span>`;
    if (typeof p === 'string') return `<li class="pledge"><div class="pledge-head">${n}</div><div class="pledge-title">${p}</div></li>`;
    const realm = p.분야 ? `<span class="realm">${p.분야}</span>` : '';
    const useRewrite = !!p.rewritten?.내용;
    const cont = useRewrite
      ? `<div class="pledge-cont rewrite"><div class="rewrite-note">두괄식 자동 재구성 · 원문은 「원문보기」</div>${renderMarkdown(p.rewritten.내용)}</div>`
      : (p.내용 ? `<div class="pledge-cont">${renderPledge(p.parsed || parsePledge(p.내용))}</div>` : '');
    const titleSrc = p.rewritten?.제목 || p.제목 || '';
    const raw = p.내용 ? `<button class="pledge-raw" type="button" data-raw="${encodeURIComponent(p.내용)}" data-title="${encodeURIComponent(p.제목 || '')}">원문보기</button>` : '';
    const fundChips = (p.재원분류 || []).length
      ? `<div class="fund-chips" title="공약 재원조달 항목 자동분류(키워드 매칭). 평가·점수 아님.">재원 출처: ${(p.재원분류).map((k) => `<span class="fund-chip${k === '재원미상' ? ' fund-miss' : ''}">${k}</span>`).join('')}</div>` : '';
    return `<li class="pledge">
      <details>
        <summary class="pledge-sum">
          <div class="pledge-head">${n}${realm}<span class="pledge-tog" aria-hidden="true"><span class="pl-tog-open">접기</span><span class="pl-tog-closed">펼쳐서 자세히 보기</span></span></div>
          <div class="pledge-title">${splitTitle(titleSrc)}</div>
        </summary>
        ${cont}
        ${fundChips}
        ${raw}
      </details>
    </li>`;
  }).join('');
  const pledgeBlock = (c.pledges && c.pledges.length)
    ? `<div class="card-section">
        <h4>핵심 공약 <span class="count">${c.pledges.length}</span></h4>
        <ul class="pledges">${pledges}</ul>
      </div>` : '';
  const gongbo = c.gongboPdf
    ? `<a class="gongbo-btn" href="${c.gongboPdf}" target="_blank" rel="noopener">공보물 원본 보기</a>` : '';
  const xlinks = extraLinks(c);
  const xlinksBlock = xlinks.length
    ? `<div class="xlinks"><div class="xlinks-h">더 알아보기</div>${xlinks.map((l) => `<a class="xlink" href="${l.url}" target="_blank" rel="noopener">${l.label}</a>`).join('')}</div>` : '';
  const 전과위험_card = c.disclosure?.전과 && c.disclosure.전과 !== '없음';
  const 체납_card = c.disclosure?.체납 && c.disclosure.체납 !== '없음';
  const milRaw = 병역라벨(c.disclosure?.병역);
  const milKey = milRaw === '미필' ? 'unfit' : (milRaw === '군필' ? 'fit' : 'na');

  const anchorId = candAnchorId(c);
  return `<article class="card" id="${anchorId}"
    data-crime="${전과위험_card ? 1 : 0}"
    data-debt="${체납_card ? 1 : 0}"
    data-mil="${milKey}"
    data-incumbent="${현직 ? 1 : 0}"
    data-runs="${runs}">
    <div class="card-summary">
      <div class="num-badge" style="${partyStyle(c.party)}">${badge}</div>
      ${photo}
      <div class="name-block">
        <div class="cand-name">${c.name}${현직 ? '<span class="badge-incumbent">현직</span>' : ''}</div>
        ${party}
        ${meta ? `<div class="cand-meta">${meta}</div>` : ''}
      </div>
    </div>
    <div class="card-detail">
      <div class="card-section disclosure">
        <h4>정보공개 · 전과 / 재산</h4>
        ${renderDisclosure(c)}
      </div>
      ${pledgeBlock}
      <div class="card-section">
        <h4>주요 경력${careerLink}</h4>
        ${addrLine}
        ${eduLine}
        <ul class="career">${career}</ul>
      </div>
      ${xlinksBlock}
      ${gongbo}
    </div>
  </article>`;
}

function bindGo(prefix) {
  app.querySelectorAll('[data-go]').forEach((btn) => {
    btn.addEventListener('click', () => go([...prefix, btn.dataset.go]));
  });
}
function notFound() { app.innerHTML = '<p class="loading">데이터가 없습니다.</p>'; }

titleEl.addEventListener('click', () => go([]));
backBtn.addEventListener('click', () => {
  const path = parseHash();
  path.pop();
  go(path);
});

// 정보공개 PDF: 다운로드 대신 모달 뷰어로 인라인 표시 (NEC PDF는 application/x-pdf라 직접 열면 다운됨)
// 스캔은 [신고서 표지, 실제 증명서…] 여러 장 → 페이지 넘김. 다장이면 증명서(2번째)부터.
let pdfPages = [];
let pdfIdx = 0;
// NEC 자체 pdf.js 뷰어 사용 (same-origin to PDF, 구글 거치지 않음 = 빠름)
function necViewer(pdfUrl) {
  const host = 'http://info.nec.go.kr';
  const path = pdfUrl.startsWith(host) ? pdfUrl.slice(host.length) : pdfUrl;
  return `${host}/common/pdfViewer/web/viewer.html?file=${encodeURIComponent(path)}`;
}
function pdfShow() {
  const m = document.getElementById('pdfModal');
  const url = pdfPages[pdfIdx];
  const f = m.querySelector('.pdf-frame');
  m.querySelector('.pdf-loading').style.display = 'flex';
  f.onload = () => { m.querySelector('.pdf-loading').style.display = 'none'; };
  f.src = necViewer(url);
  m.querySelector('.pdf-ext').href = url;
  m.querySelector('.pdf-pageno').textContent = `${pdfIdx + 1} / ${pdfPages.length}`;
}
function openPdf(urls, hasCover) {
  pdfPages = urls.filter(Boolean);
  if (!pdfPages.length) return;
  // 납세·병역·재산만 1장이 신고서(표지) → 증명서(2장)부터. 전과·학력은 1장부터.
  pdfIdx = (hasCover && pdfPages.length > 1) ? 1 : 0;
  let m = document.getElementById('pdfModal');
  if (!m) {
    m = document.createElement('div');
    m.id = 'pdfModal';
    m.className = 'pdf-modal';
    m.innerHTML = `<div class="pdf-modal-box">
      <div class="pdf-modal-bar">
        <button class="pdf-nav pdf-prev" type="button" aria-label="이전">◀</button>
        <span class="pdf-pageno"></span>
        <button class="pdf-nav pdf-next" type="button" aria-label="다음">▶</button>
        <a class="pdf-ext" target="_blank" rel="noopener">새 탭 ↗</a>
        <button class="pdf-close" type="button" aria-label="닫기">✕</button>
      </div>
      <div class="pdf-stage">
        <iframe class="pdf-frame" title="정보공개 원본"></iframe>
        <div class="pdf-loading"><span class="spinner"></span>불러오는 중…</div>
      </div>
      <p class="pdf-hint">표지(신고서) 다음 장이 실제 증명서. 느리면 「새 탭」으로 바로 보세요.</p>
    </div>`;
    document.body.appendChild(m);
    m.addEventListener('click', (e) => {
      if (e.target === m || e.target.closest('.pdf-close')) return closePdf();
      if (e.target.closest('.pdf-prev')) { pdfIdx = (pdfIdx - 1 + pdfPages.length) % pdfPages.length; pdfShow(); }
      if (e.target.closest('.pdf-next')) { pdfIdx = (pdfIdx + 1) % pdfPages.length; pdfShow(); }
    });
  }
  m.querySelectorAll('.pdf-nav').forEach((b) => { b.style.display = pdfPages.length > 1 ? '' : 'none'; });
  pdfShow();
  m.classList.add('open');
  document.body.style.overflow = 'hidden';
}
function closePdf() {
  const m = document.getElementById('pdfModal');
  if (!m) return;
  m.classList.remove('open');
  m.querySelector('.pdf-frame').src = '';
  document.body.style.overflow = '';
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closePdf(); closeRaw(); hideGloss(); } });

// ===== 용어 팝오버 (PC 호버, 모바일 탭) =====
let glPop;
function showGloss(target) {
  const key = target.dataset.g;
  const def = GLOSSARY[key];
  if (!def) return;
  if (!glPop) {
    glPop = document.createElement('div');
    glPop.className = 'gl-pop';
    document.body.appendChild(glPop);
  }
  glPop.innerHTML = `<b>${key}</b><br>${def}`;
  glPop.style.display = 'block';
  const r = target.getBoundingClientRect();
  const w = Math.min(280, document.documentElement.clientWidth - 16);
  glPop.style.width = w + 'px';
  let left = r.left + window.scrollX;
  const maxLeft = window.scrollX + document.documentElement.clientWidth - w - 8;
  if (left > maxLeft) left = maxLeft;
  if (left < window.scrollX + 8) left = window.scrollX + 8;
  glPop.style.left = left + 'px';
  glPop.style.top = (r.bottom + window.scrollY + 4) + 'px';
}
function hideGloss() { if (glPop) glPop.style.display = 'none'; }
const hoverCapable = matchMedia('(hover: hover)').matches;
document.addEventListener('click', (e) => {
  const t = e.target.closest('.gl');
  if (t) { e.preventDefault(); e.stopPropagation(); showGloss(t); return; }
  if (glPop && !e.target.closest('.gl-pop')) hideGloss();
});
if (hoverCapable) {
  document.addEventListener('mouseover', (e) => {
    const t = e.target.closest('.gl');
    if (t) showGloss(t);
  });
  document.addEventListener('mouseout', (e) => {
    const t = e.target.closest('.gl');
    if (!t) return;
    const to = e.relatedTarget;
    if (to && (to.closest('.gl') === t || to.closest('.gl-pop'))) return;
    hideGloss();
  });
}

// 터치/키보드: 카드 클릭 시 상세 토글 (호버 없는 기기). 링크·접기·내비 클릭 무시.
document.addEventListener('click', (e) => {
  // 앵커바는 #app 바깥 stickyZone에 있어서 document 레벨로 잡음
  if (!e.target.closest('#app, .topbar')) return;
  // 필터 토글 (전체/전과있음/전과없음/체납있음/병역미필)
  const fb = e.target.closest('.f-btn');
  if (fb) {
    const sec = fb.closest('.race-view');
    ['warn', 'clean', 'debt', 'unfit', 'incum', 'repeat'].forEach((k) => sec.classList.remove('f-' + k));
    if (fb.dataset.f !== 'all') sec.classList.add('f-' + fb.dataset.f);
    sec.querySelectorAll('.f-btn').forEach((b) => b.classList.toggle('on', b === fb));
    return;
  }
  const pdf = e.target.closest('.pdf-link');
  if (pdf) {
    e.preventDefault();
    let urls = [];
    try { urls = JSON.parse(decodeURIComponent(pdf.dataset.pdfs || '[]')); } catch {}
    if (!urls.length && pdf.href) urls = [pdf.href];
    openPdf(urls, pdf.dataset.cover === '1');
    return;
  }
  const dc = e.target.closest('.dong-change');
  if (dc) {
    e.preventDefault();
    // 현재 경로에서 sido/gu 추출
    const path = parseHash();
    if (path.length >= 2) {
      const lsKey = `dong:${path[0]}:${path[1]}`;
      localStorage.removeItem(lsKey);
      dongPickedSession.delete(path[1]);
      go([path[0], path[1]]);  // ballot로 이동 → picker 자동 표시
    }
    return;
  }
  const tog = e.target.closest('.anchor-toggle');
  if (tog) {
    e.preventDefault();
    const bar = tog.closest('.anchor-bar');
    const collapsed = bar.classList.toggle('collapsed');
    tog.setAttribute('aria-expanded', String(!collapsed));
    return;
  }
  const anc = e.target.closest('.anchor-chip, .anchor-sub-h');
  if (anc) {
    e.preventDefault();
    const id = anc.dataset.anchor;
    const el = document.getElementById(id);
    if (el) {
      const tb = topbarEl ? topbarEl.getBoundingClientRect().height : 56;
      const y = el.getBoundingClientRect().top + window.scrollY - tb - 12;
      window.scrollTo({ top: y, behavior: 'smooth' });
    }
    return;
  }
  const raw = e.target.closest('.pledge-raw');
  if (raw) {
    e.preventDefault();
    openRaw(decodeURIComponent(raw.dataset.title || ''), decodeURIComponent(raw.dataset.raw || ''));
    return;
  }
});

window.addEventListener('hashchange', render);

(async function init() {
  regions = await loadJSON('data/regions.json');
  render();
})();
