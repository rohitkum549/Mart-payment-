#!/usr/bin/env bash
# Exercise a local, disposable Compose project. Requires the built app and Caddy images.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
mkdir -p scratch
tmp=$(mktemp -d "$PWD/scratch/rehearsal.XXXXXXXX")
project="swiftcart-check-$(node -p 'crypto.randomUUID()')"
export SWIFTCART_IMAGE="${SWIFTCART_REHEARSAL_IMAGE:-swiftcart:local}"
export SWIFTCART_DOMAIN=localhost SWIFTCART_STAGE=sandbox
export SWIFTCART_HTTP_BIND=127.0.0.1:0 SWIFTCART_HTTPS_BIND=127.0.0.1:0
export SWIFTCART_RUNTIME_ENV="$tmp/fixture.env"
cat > "$SWIFTCART_RUNTIME_ENV" <<'ENV'
RAZORPAY_KEY_ID=rzp_test_offline
RAZORPAY_KEY_SECRET=fixture-only
RAZORPAY_WEBHOOK_SECRET=fixture-only-signature
SWIFTCART_ROUTE_ACCOUNTS={"FRESH":"acc_Mart"}
SWIFTCART_REFUNDS=0
ENV

stack() {
  docker compose --env-file /dev/null -p "$project" -f compose.yaml "$@"
}
cleanup(){
  stack down --volumes >/dev/null
  rm -rf "$tmp"
}
trap cleanup EXIT
export SWIFTCART_POS_TOKEN="$(node -p 'crypto.randomUUID()')"
printf 'SWIFTCART_POS_KEYS={"FRESH":"%s"}\n' "$SWIFTCART_POS_TOKEN" >> "$SWIFTCART_RUNTIME_ENV"
stack config --quiet
# The isolated fixture has no merchant credentials. Skip the external account check.
stack up --no-deps --pull never --no-build -d app edge worker
stack exec -T app sh -ec 'test "$(id -u)" != 0'
for i in {1..20}; do
  if stack exec -T edge cat /data/caddy/pki/authorities/local/root.crt > "$tmp/ca.crt" 2>/dev/null; then break; fi
  sleep 1
done
port=$(stack port edge 9443)
origin="https://localhost:${port##*:}"
probe(){
  curl --retry 6 --retry-connrefused --retry-delay 1 --max-time 6 --cacert "$tmp/ca.crt" -fsS "$origin$1"
}
probe /healthz | grep -q '"ready":true'
probe /api/session | grep -q '"requireLocation":true'
test "$(curl -sS --cacert "$tmp/ca.crt" -o /dev/null -w '%{http_code}' "$origin/docs/")" = 404
printf '%s' '{"code":"FRESH","name":"Test branch","address":"Test road","latitude":12.9784,"longitude":77.6408,"radius":150}' |
  stack exec -T app sh -ec 'cat >/tmp/store.json && node server/provision.js store /tmp/store.json'
export SWIFTCART_POS_URL="$origin"
pos_test(){
  NODE_EXTRA_CA_CERTS="$tmp/ca.crt" node scripts/pos.js "$@"
}
pos_test pull FRESH "$tmp/events.json" 0
cat > "$tmp/packs.json" <<'PACKS'
{"revision":1,"through":0,"products":[{"barcode":"2000000000022","price":3200,"name":"Fresh Milk","pack":"500 ml","category":"Dairy","active":true,"stock":5}]}
PACKS
pos_test push FRESH "$tmp/packs.json" | grep -q '"replayed":false'
pos_test push FRESH "$tmp/packs.json" | grep -q '"replayed":true'
stack exec -T app node server/snapshot.js backup .data/backup.sqlite
stack exec -T -e SWIFTCART_DB=/app/.data/restored.sqlite app node server/snapshot.js restore .data/backup.sqlite
stack exec -T app node --input-type=module <<'NODE'
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
const db=new DatabaseSync('.data/restored.sqlite',{readOnly:true});
assert.equal(db.prepare('SELECT name FROM stores').get().name,'Test branch');
assert.equal(db.prepare('SELECT units FROM stock').get().units,5);
db.close();
NODE
if stack exec -T app node server/snapshot.js restore .data/backup.sqlite >/dev/null 2>&1; then
  echo 'Refusing to accept a restore that overwrites the current database' >&2
  exit 1
fi
stack restart app
probe /api/session | grep -q '"code":"FRESH"'
stack logs worker | grep -q '"alert":false'
echo 'Passed HTTPS, POS import and replay, merchant settings, worker startup, non-root app, persistence and backup restore.'
