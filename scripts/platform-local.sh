#!/usr/bin/env bash
# Run a persistent, loopback-only development stack. Never seed a remote project.
set -euo pipefail
unset MART_MIGRATION_URL MART_DATABASE_URL MART_CA_FILE SUPABASE_URL SUPABASE_PUBLISHABLE_KEY
unset LOCAL_API_PASSWORD LOCAL_PG_PASSWORD LOCAL_JWT_SECRET SWIFTCART_STAGE SWIFTCART_MODE
unset SWIFTCART_BEHIND_PROXY SWIFTCART_POS_KEYS SWIFTCART_ROUTE_ACCOUNTS SWIFTCART_REFUNDS
unset RAZORPAY_KEY_ID RAZORPAY_KEY_SECRET RAZORPAY_WEBHOOK_SECRET
file=${1:-.env.local-platform}
if [[ ! -e "$file" ]]; then node scripts/local-platform.js "$file"; fi
docker compose --env-file "$file" -f ops/platform/compose.yaml up -d
node --env-file="$file" --input-type=module <<'JS'
const url = new URL(process.env.SUPABASE_URL);
if (url.hostname !== '127.0.0.1') throw Error('Use the generated local environment file.');
for (let attempt=0; attempt<45; attempt++) {
  const auth=await fetch(url.origin+'/health').catch(()=>null);
  if (auth?.ok) process.exit(0);
  await new Promise(resolve=>setTimeout(resolve,1000));
}
throw Error('GoTrue did not start. Check the local auth container logs.');
JS
node --env-file="$file" scripts/platform-migrate.js --local
if [[ "${2:-}" == "prepare" ]]; then exit 0; fi
npm run build:platform
exec node scripts/platform-local-server.js "$file"
