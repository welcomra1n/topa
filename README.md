# 지방선거 규격화 뷰어

종이 선거 공보물을 동일 카드 포맷으로 규격화 → 모바일에서 쉽게 비교.

## 구조

```
index.html          진입점
css/style.css       스타일 (색상 없이 음영+테두리)
js/app.js           해시 라우팅 + 카드 렌더 (정렬 없음)
data/regions.json   시도→시군구→선거 계층
data/candidates/*   선거구별 후보 데이터
scripts/fetch-data.mjs  data.go.kr API → JSON 빌드
.env                NEC_SERVICE_KEY (커밋 금지)
```

## 로컬 실행 (테스트)

```
cd ~/Desktop/election-viewer
python3 -m http.server 8000
```

브라우저: http://localhost:8000  → 인천 → 남동구

## 데이터 빌드

```
node scripts/fetch-data.mjs <제9회_지방선거_sgId>
```

## 주의

- API 서비스키는 **빌드 시점 스크립트에서만** 사용. 정적 사이트(클라이언트)에 노출 금지.
- 후보 정보 원본 그대로 표시. 가공·논평·우열 표현 금지 (공직선거법).
