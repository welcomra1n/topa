# scroll (topa) 프로젝트 가이드

지방선거 규격화 뷰어. NEC 공개데이터 기반 모바일 친화 후보 카드. 정적 사이트(바닐라 HTML/CSS/JS).

## 디자인 규칙

- **색상 없이 음영(grayscale) + 테두리로 구분.** 예외: 전과(빨강), 체납(주황), 미필(빨강), 정당 브랜드색(배지·차트).
- **정렬 기능 없음.** 데이터 순서(=기호 순서) 그대로. 필터만 허용.
- **칩 (badge·pill) shape 규칙:**
  - 1줄 텍스트 = 알약(`border-radius: 999px`)
  - 2줄 이상 wrap = 둥근 사각형(`border-radius: 14px`)
  - 이유: 알약 양끝 원호가 wrap시 어색하게 늘어남
- **위계 보존.** 부모-자식 관계 시각화 필수(들여쓰기·박스·그리드 컬럼 매칭).
- **빈공간 채우거나 줄이기.** 큰 여백 두지 말것.

## 코드 컨벤션

- ES module (`type="module"`)
- 색상 변수: `--shade-0~3`, `--ink`, `--line`
- 글로벌 gap: `var(--gap)`
- 데이터 파일 prefix: `${SIDO}__${race}__${district}.json`

## 작업 후 검증

수정 끝나면 알려줄 명령:
- `node --check js/app.js` 문법 체크
- 새로고침 안내 (Cmd+Shift+R)

## 보안

- `.env`의 `NEC_SERVICE_KEY`는 빌드시점만. 클라이언트 노출 절대 금지.
- 데이터 자체는 공개정보(NEC) — 후보 평가·점수화 금지(선거법 §250/§251). 객관 라벨링만.

## 배포

- 정적 호스팅: Cloudflare Pages (`topa-6rv.pages.dev`)
- GitHub: `welcomra1n/topa`
- 배포: `wrangler pages deploy . --project-name=topa --branch=main --commit-dirty=true`
