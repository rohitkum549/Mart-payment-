#!/usr/bin/env bash
# Rehearse the platform image against disposable GoTrue and PostGIS services.
# No live gateway, hosted project, production credentials or real money involved.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
mkdir -p scratch
tmp=$(mktemp -d "$PWD/scratch/https.XXXXXXXX")
export TEST_CERT_DIR="$tmp/certs"
mkdir "$TEST_CERT_DIR"
# The edge drops all capabilities. A private checkout can leave non-secret
# bind mounts unreadable, so mount an isolated copy with explicit permissions.
install -m 0644 ops/deploy/Caddyfile "$tmp/Caddyfile"
export SWIFTCART_CADDYFILE="$tmp/Caddyfile"
export SWIFTCART_RUNTIME_ENV="$tmp/runtime.env"
export SWIFTCART_IMAGE="${SWIFTCART_REHEARSAL_IMAGE:-swiftcart:platform}"
export SWIFTCART_DOMAIN=localhost SWIFTCART_STAGE=sandbox
export SWIFTCART_HTTP_BIND=127.0.0.1:0 SWIFTCART_HTTPS_BIND=127.0.0.1:0
export LOCAL_PG_PORT=${REHEARSAL_PG_PORT:-55452}
export LOCAL_AUTH_PORT=${REHEARSAL_AUTH_PORT:-55453}
unset MART_MIGRATION_URL MART_DATABASE_URL MART_CA_FILE LOCAL_PG_PASSWORD LOCAL_API_PASSWORD LOCAL_JWT_SECRET
project="platform-$(node -p 'crypto.randomUUID()')"
node scripts/local-platform.js "$tmp/local.env"
# Obtain only the generated local application password for the runtime file.
login=$(sed -n 's/^LOCAL_API_PASSWORD=//p' "$tmp/local.env")
export SWIFTCART_POS_TOKEN="$(node -p 'crypto.randomUUID()')"
cat >"$SWIFTCART_RUNTIME_ENV" <<ENV
MART_DATABASE_URL=postgresql://mart_local:$login@postgres/postgres
SUPABASE_URL=https://gateway
SUPABASE_PUBLISHABLE_KEY=local-gotrue
RAZORPAY_KEY_ID=rzp_test_local
RAZORPAY_KEY_SECRET=local-fixture
RAZORPAY_WEBHOOK_SECRET=local-fixture-hook
SWIFTCART_ROUTE_ACCOUNTS={"KOL1":"acc_Example"}
SWIFTCART_POS_KEYS={"KOL1":"$SWIFTCART_POS_TOKEN"}
ENV
stack() {
  docker compose --env-file "$tmp/local.env" -p "$project" -f ops/platform/compose.yaml \
    -f ops/platform/deploy.yaml -f ops/platform/rehearsal.yaml "$@"
}
cleanup() {
  stack down -v >/dev/null
  node --input-type=module -e '
    import {rmSync} from "node:fs";
    const dir=process.argv[1];
    if (dir.startsWith(process.cwd()+"/scratch/https.")) rmSync(dir,{recursive:true});
  ' "$tmp"
}
trap cleanup EXIT
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=gateway \
  -addext 'subjectAltName=DNS:gateway,DNS:postgres' \
  -keyout "$TEST_CERT_DIR/server.key" -out "$TEST_CERT_DIR/server.crt" 2>/dev/null
chmod 755 "$TEST_CERT_DIR"
chmod 644 "$TEST_CERT_DIR/server.crt"
stack config --quiet
stack up --pull never --no-build -d postgres auth gateway
# Docker can publish a port before GoTrue accepts requests. Retry only the
# idempotent health checks, including empty replies and gateway startup errors.
wait_for_health() {
  local url="$1"
  shift
  curl --noproxy localhost,127.0.0.1 --retry 30 --retry-delay 1 --retry-all-errors \
    --retry-max-time 45 --max-time 4 -fsS "$url" "$@" -o "$tmp/health.json" 2>"$tmp/health.err" || {
    echo "Timed out waiting for $url" >&2
    tail -1 "$tmp/health.err" >&2
    return 1
  }
}
wait_for_health "http://127.0.0.1:$LOCAL_AUTH_PORT/health"
node --env-file="$tmp/local.env" scripts/platform-migrate.js --local
# Production Compose requires the real merchant preflight. This isolated job
# substitutes only the provider GET transport, then starts the same services.
stack run --rm -T --no-deps --pull never verify node --input-type=module <<'JS'
import { preflight } from './server/platform/preflight.js';
const report=await preflight(process.env,async (url,options)=>{
  const path=new URL(url);
  if(path.hostname==='gateway') return fetch(url,options);
  if(path.hostname!=='api.razorpay.com'||options.method!=='GET')throw Error('Unexpected request.');
  if(path.pathname==='/v1/orders')return Response.json({entity:'collection',items:[],count:0});
  if(path.pathname==='/v2/accounts/acc_Example')return Response.json({id:'acc_Example',type:'route',status:'activated',hold_funds:false});
  throw Error('Unexpected provider operation.');
});
console.log('Local TLS services and simulated merchant:',JSON.stringify(report));
if(!report.ok) process.exitCode=1;
JS
stack up -d --no-deps --no-build --pull never app
stack up -d --no-deps --no-build --pull never worker edge
port=$(stack port edge 9443)
origin="https://localhost:${port##*:}"
for i in {1..25}; do
  if stack exec -T edge cat /data/caddy/pki/authorities/local/root.crt >"$tmp/edge.crt" 2>/dev/null; then break; fi
  sleep 1
done
test -s "$tmp/edge.crt" || { echo 'Missing Caddy root certificate' >&2; exit 1; }
wait_for_app() {
  wait_for_health "$origin/healthz" --cacert "$tmp/edge.crt"
  grep -q '"ready":true' "$tmp/health.json"
}
probe() {
  curl --noproxy localhost --max-time 8 --cacert "$tmp/edge.crt" -fsS "$origin$1" "${@:2}"
}
wait_for_app
stack exec -T app sh -ec 'test "$(id -u)" != 0'
stack exec -T worker node server/platform/reconcile.js
probe / | grep -q 'In-store checkout'
printf '{"email":"exercise@example.org","password":"%s","action":"register","role":"shopper"}' \
  "$(node -p 'crypto.randomUUID()')" >"$tmp/user.json"
probe /api/session -H 'Content-Type: application/json' -H "Origin: $origin" \
  -d @"$tmp/user.json" -c "$tmp/cookies" -D "$tmp/headers" | grep -q '"role":"shopper"'
grep -qi '^set-cookie:.*HttpOnly.*Secure.*SameSite=Strict' "$tmp/headers"
export SWIFTCART_POS_URL="$origin" NODE_EXTRA_CA_CERTS="$tmp/edge.crt"
node scripts/pos.js pull KOL1 "$tmp/catalogue.json"
cat >"$tmp/new.json" <<'JSON'
{"through":0,"revision":1,"products":[{"barcode":"41112222","name":"Local test pack","pack":"1 kg","category":"Test","stock":4,"active":true,"price":2300}]}
JSON
node scripts/pos.js push KOL1 "$tmp/new.json" | grep -q '"replayed":false'
stack restart app >/dev/null
wait_for_app
probe /api/session -b "$tmp/cookies" | grep -q '"role":"shopper"'
node scripts/pos.js push KOL1 "$tmp/new.json" | grep -q '"replayed":true'
probe /api/visit -H 'Content-Type: application/json' -b "$tmp/cookies" \
  -d '{"code":"KOL1","position":{"latitude":22.5726,"longitude":88.3639,"accuracy":5}}' | grep -q '"barcode":"41112222"'
echo 'PASS: local HTTPS, TLS database, Auth session, worker, POS replay and restart persistence.'
