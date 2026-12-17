# Store pilot and deployment

[Plan](../specs/003-store-pilot/plan.md) · [Task status](../specs/003-store-pilot/tasks.md) · [POS contract and file bridge](../specs/003-store-pilot/contracts/README.md) · [Merchant and refund guide](payments.md) · [Field tests](qa.md)

The tested deployment consists of one Node service, a reconciliation worker and Caddy on a single Docker host. A persistent SQLite volume holds the orders, identities, sales events and inventory. Only Caddy publishes ports. The app and worker run as a non-root user with read-only application files. This setup has a single host failure point. A restart can briefly interrupt checkout. Monitor availability and retain a staffed fallback.

## Rehearse without a merchant account

Use Node 24.11 or later, Chromium, Docker Engine with Compose v2, Bash and curl. From the repository root run

```sh
npm ci
npm run verify
docker build -t swiftcart:local .
docker pull caddy:2-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
npm run test:deploy
```

The [rehearsal script](../scripts/rehearse.sh) creates a unique Compose project on temporary loopback ports. It skips the external account check and supplies an isolated sandbox fixture. It verifies the local HTTPS certificate, store provisioning, POS file exchange, replay, worker startup, backup integrity, restoration to a second database and persistence after restart. It removes the disposable containers and volumes. The production path includes the separate merchant verification service.

## Merchant and host prerequisites

1. Obtain an authorised Linux host, persistent local storage, DNS name and firewall access to ports 80 and 443. Keep Docker access restricted. Ensure outbound HTTPS for certificate issuance and Razorpay. Set a separate Compose project, DNS name, volume and credentials for each environment. Start with sandbox.
2. Copy [the environment example](../ops/deploy/merchant.env.example) to a protected path outside the repository and restrict it to the operator. Inject `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and a distinct `RAZORPAY_WEBHOOK_SECRET`. Set `SWIFTCART_ROUTE_ACCOUNTS` to the server-side branch mapping. Set `SWIFTCART_POS_KEYS` only for connected branches. Do not print the resolved Compose configuration with real credentials.
3. Use the actual DNS name and environment path instead of the example values. Set an immutable release tag from the reviewed commit. The app build uses the versioned lockfile and excludes local data and credentials.

```sh
export COMPOSE_PROJECT_NAME=swiftcart-sandbox
export SWIFTCART_STAGE=sandbox
export SWIFTCART_DOMAIN=checkout-test.example.org
export SWIFTCART_RUNTIME_ENV=/etc/swiftcart/sandbox.env
export SWIFTCART_IMAGE="swiftcart:$(git rev-parse --short HEAD)"
docker compose config --quiet
docker compose build app
docker compose pull edge
docker compose run --rm verify
docker compose up -d --no-build --pull never
docker compose ps -a
curl -fsS "https://$SWIFTCART_DOMAIN/healthz"
```

The verification job performs authenticated GET requests only. It reads one order page and checks each distinct Route account’s ID, type, activation and hold status. Live mode also requires enabled payments. A nonzero exit blocks normal startup. Investigate missing permissions and provider responses before proceeding. No checks are bypassed for a deployed merchant. Sandbox requires a test key. Production requires a live key. Both require persistent storage. Swagger is served only in local mode. The health check confirms service and database availability. It cannot establish bank or provider health.

4. Bootstrap an operator using a one-time environment variable. In Bash on the host, use a unique password of 12–128 characters.

```bash
(
  read -r -s -p 'Operator password ' SWIFTCART_PASSWORD
  export SWIFTCART_PASSWORD
  docker compose exec -T -e SWIFTCART_PASSWORD app node server/provision.js platform ops_user
)
```

5. Follow [mart onboarding](operations.md) and the [retailer bridge procedure](../specs/003-store-pilot/contracts/README.md). Confirm account ownership, branch coordinates, stock, tax-inclusive prices and a unique staff login before testing.
6. Configure the matching provider’s signed webhook for `payment.captured`, `refund.created`, `refund.processed` and `refund.failed` at `https://<domain>/api/webhooks/razorpay`. Confirm actual delivery using the test dashboard, then rehearse a verified UPI purchase, an approved return, a rejected duplicate and the transfer reversal. The refund switch defaults to off. Enable `SWIFTCART_REFUNDS=1` only in the separately authorised environment.
7. Inspect `docker compose logs worker` for an entry after each pass. Monitor missing or delayed checks, `alert: true`, disk space, provider discrepancies and HTTP errors. Forward alerts to the operator’s monitoring system. Review bank statements separately. The process is not a bank statement importer.

## Physical Android acceptance

Open `/#device` in Android Chrome via trusted HTTPS. Select the surveyed store. Sign in as a shopper for merchant GPS checks. Use the [printed practice sheet](demo-codes.pdf) on a second surface.

1. Scan the Fresh Milk barcode, then the FreshMart entrance QR. Manual typing cannot pass these camera checks. Try a wrong label and denied camera permission.
2. Stand inside the branch, enable precise location and select **Check inside**. Move beyond the configured radius with a safety margin and select **Check outside**. A location uncertainty circle intersecting the boundary produces **uncertain**. Retry with a better fix. A test never starts a visit.
3. Save the [phone check](screens/device.png) report. It contains the branch, outcomes, timestamps, accuracy and browser indicators. It omits location coordinates and raw camera data. Browser identifiers can be emulated. Record the phone model, Chrome version and observed conditions alongside the report in the store’s restricted QA records.
4. Complete the [two-item selling flow](qa.md#two-item-marketplace-purchase) separately on two physical devices. Check the handoff to the UPI app, return to the browser and the single-use exit scan. Keep test and live evidence separate.

## Backup and restore

Run backups on a schedule agreed with the retailer and before upgrades. Run these commands against the intended Compose project with an encrypted off-host destination.

```sh
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
docker compose exec -T app node server/snapshot.js backup ".data/$stamp.sqlite"
docker compose cp "app:/app/.data/$stamp.sqlite" "/secure-backups/$stamp.sqlite"
```

Verify the off-host copy in an isolated recovery environment. Use the same mode and key ownership. Stop writes before switching databases. Copy the snapshot to the recovery volume and use a **new destination path**. For example, to test restoration from a local snapshot on the same volume run

```sh
docker compose exec -T -e SWIFTCART_DB="/app/.data/trial-$stamp.sqlite" app \
  node server/snapshot.js restore ".data/$stamp.sqlite"
```

The tool refuses to overwrite a database. It checks the payment mode, SQLite integrity and foreign keys. Before rollback, reconcile changes since the snapshot including captures, refunds, POS cursors and released stock. Retain the original volume. Never run the disposable teardown command on merchant data. Keep the prior image available and verify compatibility before switching. Protect backups as carefully as the live database.

## Production acceptance and costs

Production uses a separate project and host with `SWIFTCART_STAGE=production`, the designated live domain and a private live environment file. Repeat the read-only checks and HTTPS smoke tests. Obtain the merchant’s authorisation for the exact purchase and refund before moving funds. Confirm net settlement and reversal with actual account evidence. Do not reuse the sandbox database.

| Expense | Basis for approval |
| --- | --- |
| Hosting and recovery | Host hours × rate, disk and retained encrypted backup GB × rate, egress, DNS and monitoring |
| Field work | Android devices or device-lab time, travel, label printing and staff test hours |
| Payments | Provider quote for collections, Route transfers, refunds, disputes, settlement exceptions and applicable taxes |
| Retailer integration | Vendor adapter work, test till access, inventory cutover, reconciliation and ongoing support |

The [cost model](marketplace.md) includes a sensitivity example. Local rehearsals used the existing environment. No paid infrastructure, live settlement or refund was commissioned.
