#!/usr/bin/env bash
set -euo pipefail

# در حالت خروجی استاتیک GitHub Pages، پوشه API Route سروری و تست وابسته به آن موقتاً کنار گذاشته می‌شود
# تا Next.js باندل کاملاً استاتیک (پوشه out) بسازد، و بلافاصله برگردانده می‌شود.
API_DIR="src/app/api"
API_TEST="src/lib/__tests__/api-route.test.ts"
BACKUP_DIR=".tmp_api_route_backup"
BACKUP_TEST=".tmp_api_route_test_backup"

cleanup() {
  if [ -d "$BACKUP_DIR" ]; then
    mkdir -p "$(dirname "$API_DIR")"
    mv "$BACKUP_DIR" "$API_DIR"
  fi
  if [ -f "$BACKUP_TEST" ]; then
    mv "$BACKUP_TEST" "$API_TEST"
  fi
}
trap cleanup EXIT

if [ -d "$API_DIR" ]; then
  mv "$API_DIR" "$BACKUP_DIR"
fi
if [ -f "$API_TEST" ]; then
  mv "$API_TEST" "$BACKUP_TEST"
fi

rm -rf .next/dev/types .next/types

GITHUB_PAGES_EXPORT=true \
NEXT_PUBLIC_STATIC_EXPORT=true \
NEXT_PUBLIC_BASE_PATH="${NEXT_PUBLIC_BASE_PATH:-/yadak-nerkh}" \
npx next build

touch out/.nojekyll
