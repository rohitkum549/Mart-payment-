# Run the authenticated SwiftCart platform

[Verify database and deployment](mart-verification.md) · [Implementation and test report](../specs/004-supabase-platform/tasks.md) · [Data model and sequence diagrams](platform-architecture.md) · [OpenAPI](platform.openapi.yaml) · [Kolkata labels](kolkata-codes.pdf)

## Local setup

Use Node 24.11 or newer, npm, Bash and Docker Compose v2 with inline configs support (2.23.1 or newer). Run these commands from the repository root.

```sh
npm ci
npm run platform:local
```

Open [the shop](http://127.0.0.1:3000/) or [Swagger](http://127.0.0.1:3000/docs/). The command generates a private, ignored `.env.local-platform`, starts PostgreSQL 17 with PostGIS and Supabase Auth (GoTrue), applies the migration on first use, seeds the three example marts, builds the client and starts Express. It uses demo payments and automatic email confirmation on loopback only. Use fictional accounts and unique test passwords. The local database persists in the Compose volume. Stop the server with Ctrl+C, then stop the local services without deleting the data.

```sh
docker compose --env-file .env.local-platform -f ops/platform/compose.yaml down
```

Keep the generated file with the local volume. It contains the local owner password. To avoid port conflicts choose `LOCAL_PG_PORT` and `LOCAL_AUTH_PORT` before generating the file. Defaults are 55432 and 55433. For hot reload, keep the Express server running and run `npm run dev:platform` in a second terminal. The browser uses one origin for all API operations.

## Onboard a shopper and staff

1. Select **Create account** and register a different email for each person. Hosted users must confirm their email if the project requires it. Each person needs to sign in at least once as a shopper for a profile to exist.
2. To appoint the first super admin, register a dedicated account and run the following command in a separate terminal with the verified email. Only an operator with the database owner connection can run it. It rejects a second bootstrap.
   ```sh
   node --env-file=.env.local-platform scripts/platform-bootstrap.js lead@example.org
   ```
3. Sign out, open **Staff sign-in**, select **Super admin** and sign in again. Open **Staff → Assign staff**. Give an area admin the Kolkata area. Assign a catalogue operator and an exit checker to KOL1 on two separate accounts. Each member chooses their role at staff sign-in. A role change revokes existing staff sessions.
4. The area admin can submit new locations via **Add mart** and handle return requests for that area. Approval and suspension belong to a super admin. The catalogue operator edits products, stock, offers and QR labels at the assigned mart. This pilot permits one staff assignment per identity.
5. Use separate browser profiles or different devices for simultaneous sessions. Tabs within the same browser profile share login cookies.

## Two-item Kolkata walkthrough

Allow precise location. For a development browser use the Sensors panel to set latitude **22.5726**, longitude **88.3639** and accuracy **5 m**. The three marts are fictional. The real entrance check requires the distance plus uncertainty to fit inside the selected radius. The app repeats that check for cart mutations and checkout. A reported GPS fix alone cannot prove physical presence.

| Action | Expected result |
| --- | --- |
| Find nearby marts | FreshMart, Daily Mart and City Grocers in distance order |
| Select FreshMart or scan its KOL1 entrance QR | The store catalogue and the shopper’s saved cart appear |
| Scan pack `2000000000015` and then `2000000000022` | One banana pack and one milk pack total ₹80 |
| Scan the banana offer on [page 2](kolkata-codes.pdf) twice | Two packs remain, total is ₹72 |
| Sign out and back in, then re-enter KOL1 | Both packs are restored. A different shopper starts with their own cart |
| Checkout and simulate payment | One bill has a scannable exit QR |
| KOL1 checker scans the bill and confirms the goods | The exit completes once. A repeat cannot confirm it |
| Pay for a separate cart and request a return before leaving | The pass disappears. The area admin can approve or decline with a reason |
| Check the bill again | Approval waits for a verified full refund. A declined request receives a fresh pass |

Only fixed-price packs and full pre-exit returns are supported. Use the retailer desk for partial or post-exit returns. The bill is a checkout receipt. Retailer tax invoice and compliance requirements still need retailer approval. Use a real Android device with a trusted HTTPS origin for field acceptance.

## Hosted Supabase

Use a separate non-production project for acceptance. Keep the SQLite pilot and its backups intact. This change creates new tables and identities. It does not import old passwords, sessions, financial records or POS connections. Reconcile previous orders before cutover. Preserve a read-only historical ledger and invite shoppers to sign in again.

1. Configure Supabase email authentication, approved site URL, email confirmation and mail delivery. Keep `mart` outside exposed Data API schemas. Back up the project before applying migrations. Choose a database account with role, schema and PostGIS installation privileges.
2. Provide an owner PostgreSQL URL in `MART_MIGRATION_URL` to the migration process only. Use a direct or session pool connection, a percent-encoded password and no URL query parameters. For a private CA set `MART_CA_FILE` to the Supabase database root certificate. Remote TLS certificates are verified.
3. Run `npm run platform:migrate` or run the [single SQL installation](mart-verification.md#install-into-an-empty-mart-schema) in the Supabase SQL editor. The script installs missing revisions 004–006. It accepts a new or already-created empty `mart` schema. Do not apply the example seed to a production project.
4. Create a dedicated database login with a securely generated password in your secret manager. Grant it membership of `mart_api` with permission to set that role. Example SQL for a new login follows. Set its password securely before connecting. Insert only areas you operate.
   ```sql
   create role swiftcart_runtime login noinherit nosuperuser nocreatedb nocreaterole nobypassrls;
   grant mart_api to swiftcart_runtime;
   insert into mart.areas(name) values ('Kolkata') on conflict do nothing;
   ```
5. Provide `MART_DATABASE_URL` using that restricted login, `SUPABASE_URL` with the project HTTPS origin and `SUPABASE_PUBLISHABLE_KEY` with the project's publishable key. The server rejects an owner or RLS-bypassing login. Never put the database URL or a service role key in browser code. The server can set the trusted internal transaction context. Protect its credentials accordingly.
6. For the first administrator run `npm run platform:bootstrap -- verified-address@example.org` with the owner URL in the operator environment after the first verified shopper login. The application process needs no migration credential. Never publish the local GoTrue configuration.
7. Build with `npm run build:platform` and run `npm run start:platform`. Append `-- --api-only` for separate hosting. The Docker image includes both clients. Override its command with `node server/platform/index.js` for this platform. The previous default command runs the SQLite pilot. Keep the app behind HTTPS with the original Host header. Set `SWIFTCART_BEHIND_PROXY=1` only behind exactly one trusted proxy that overwrites forwarding headers. Check `/healthz` and the login flow independently. Swagger is served only in local mode.

### Merchant acceptance

- Use distinct environments and databases for demo, test and production. Sandbox needs `SWIFTCART_STAGE=sandbox`, `SWIFTCART_MODE=razorpay`, a test key in `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, a distinct `RAZORPAY_WEBHOOK_SECRET` and a JSON `SWIFTCART_ROUTE_ACCOUNTS` mapping each branch code to its approved linked account. Run `npm run merchant:check -- --platform` before acceptance. Production requires live keys and `SWIFTCART_STAGE=production`.
- Configure signed POST notifications at `/api/webhooks/razorpay` for `payment.captured`, `refund.created`, `refund.processed` and `refund.failed`. No browser callback alone issues a bill. Enable `SWIFTCART_REFUNDS=1` only after confirming transfer reversals with the merchant. Review uncertain outcomes before retrying. A status check never submits another refund.
- This version routes the full amount to the linked mart. Confirm the transfer and settlement separately with the provider. Use the [PostgreSQL POS bridge](platform-pos.md) and [reconciliation worker](platform-settlements.md). The SQLite commission settings remain separate.
- Orders are scoped by provider key ID. Before rotation pause new orders, drain holds and reconcile paid bills, refund cases and settlement references. Preserve a backup and plan an audited migration for the same merchant before switching IDs. Switching IDs alone hides prior orders and prevents their automatic reconciliation. Never move test records into live scope.
- Review privileged MFA, account recovery, data retention, monitoring, load testing and database recovery with the operator before broad rollout. This pilot has no guaranteed million-user capacity. See [capacity planning](platform-architecture.md#capacity-and-next-checks).

## Run the checks

Install Chromium with `npx playwright install chromium` or point `CHROMIUM_PATH` to an existing binary.

```sh
npm run verify
npm run test:platform
```

The second command creates and removes its own local Docker project and volume, using ports 55442, 55443 and 3297. It tests real PostgreSQL, PostGIS, GoTrue and browser clients. Razorpay network responses, browser GPS and camera frames are controlled test fixtures. No external credentials are needed. Regenerate the printed labels with `npm run labels -- --kolkata`.
