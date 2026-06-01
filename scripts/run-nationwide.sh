#!/usr/bin/env bash
# 전국 14개 시도 일괄 빌드 (수도권 3개 제외).
# 1. 시도별 fetch-data
# 2. crawl-disclosure (전체)
# 3. crawl-crime-pdf (전체)
# 4. patch-extra (전체)
# 5. patch-seats / parse-pledges / classify-funding (전체)
# 6. rewrite-pledges (전체, LLM 두괄식)
# 실행: bash scripts/run-nationwide.sh

set -euo pipefail
cd "$(dirname "$0")/.."

SIDOS=(
  "대구광역시"
  "광주광역시"
  "대전광역시"
  "울산광역시"
  "세종특별자치시"
  "강원특별자치도"
  "충청북도"
  "충청남도"
  "전북특별자치도"
  "전라남도"
  "경상북도"
  "경상남도"
  "제주특별자치도"
)

echo "===== 1단계: fetch-data 14 시도 ====="
for sido in "${SIDOS[@]}"; do
  echo ">>> fetch $sido"
  node scripts/fetch-data.mjs --sido="$sido" || echo "[경고] $sido fetch 실패"
done

echo "===== 2단계: crawl-disclosure 전체 ====="
node scripts/crawl-disclosure.mjs

echo "===== 3단계: crawl-crime-pdf 전체 ====="
node scripts/crawl-crime-pdf.mjs

echo "===== 4단계: patch-extra 전체 ====="
node scripts/patch-extra.mjs

echo "===== 5단계: patch-seats / parse / classify ====="
node scripts/patch-seats.mjs
node scripts/parse-pledges.mjs
node scripts/classify-funding.mjs

echo "===== 6단계: rewrite-pledges (LLM) ====="
node scripts/rewrite-pledges.mjs

echo "===== 완료 ====="
