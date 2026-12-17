#!/usr/bin/env bash
# Give each test run its own database and network. No reset of the development database.
set -euo pipefail
unset MART_MIGRATION_URL MART_DATABASE_URL SUPABASE_URL SUPABASE_PUBLISHABLE_KEY LOCAL_API_PASSWORD LOCAL_PG_PASSWORD LOCAL_JWT_SECRET SWIFTCART_STAGE SWIFTCART_MODE
unset SWIFTCART_POS_KEYS SWIFTCART_BEHIND_PROXY SWIFTCART_ROUTE_ACCOUNTS SWIFTCART_REFUNDS MART_CA_FILE
unset RAZORPAY_KEY_ID RAZORPAY_KEY_SECRET RAZORPAY_WEBHOOK_SECRET
export COMPOSE_PROJECT_NAME="swiftcart-test-$$"
export LOCAL_PG_PORT=${TEST_PG_PORT:-55442}
export LOCAL_AUTH_PORT=${TEST_AUTH_PORT:-55443}
export NODE_ENV=test
file=".env.$COMPOSE_PROJECT_NAME"
node scripts/local-platform.js "$file"
cleanup(){
  docker compose --env-file "$file" -f ops/platform/compose.yaml down -v
  unlink "$file"
}
trap cleanup EXIT
bash scripts/platform-local.sh "$file" prepare
# A second migration pass must preserve the first installation.
node --env-file="$file" scripts/platform-migrate.js --local
node --env-file="$file" server/platform/preflight.js
npm run build:platform
node --env-file="$file" --test --test-concurrency=1 tests/platform/*.test.js
node --env-file="$file" node_modules/@playwright/test/cli.js test --config=playwright.platform.js
