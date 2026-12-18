# Verify the mart database and sign-in

## Identify the connected database

Use the authenticated platform via `npm run platform:local` for the isolated local proof, or `npm run start:platform` with a provisioned hosted environment. The original `npm start` entry runs the earlier SQLite prototype.

1. Sign in with **Staff sign-in → Super admin**. The connection panel under **Network overview** reads the active PostgreSQL catalogue. It displays the schema, tables, foreign keys, row-level security count and check time. **Refresh** re-reads it. Loopback connections show **Local PostgreSQL**. Recognised Supabase connection strings show their public project reference. Other servers are labelled PostgreSQL. Only the super admin receives this data.
2. In the target Supabase dashboard, open **Table Editor** and choose **mart** from the schema selector. The app does not put its tables in public. The Auth service owns login identities in `auth.users`. `mart.profiles.id` references the Auth user UUID.
3. Run [the read-only check](../supabase/verify.sql) in the SQL editor. Each expected table is listed even if missing. Look for 15 installed tables with RLS, 31 policies in this release, and 22 foreign keys across the tables. The query returns no account data. Compare the [local test inventory](screens/platform/local-mart-inventory.csv) and [super-admin screenshot](screens/platform/super-admin.png).

The screenshot and CSV are from a local test. They establish no connection to an external project.

## Install into an empty mart schema

The one-time installer accepts an existing empty `mart` schema and creates it if absent. It checks for existing relations, data types and functions before changing the schema's privileges. Application access goes through Express. Keep the schema out of the exposed Data API schemas. Back up the target and check the project reference before installing.

- For a new deployment with Supabase Auth, run the complete [SQL installer](../supabase/mart-setup.sql) once in the project SQL editor. It installs 004, 005 and 006 together and returns the verification report. There is no demo data or password in this file. See the [IDE and SQL Editor guide](../supabase/README.md) for connection details and how to regenerate the installer.
- Alternatively provide the operator-only connection via `MART_MIGRATION_URL` and run `npm run platform:migrate` on a trusted host. This runner recognises complete revisions and applies only missing ones. It stops on a partial installation. Pause checkout and back up the database before an upgrade.
- Earlier independent `mart_management` tables are left intact. No customer data, tokens or pending orders are silently moved. Existing operators should reconcile that data first. Only use `-- --new-mart` with the migration runner when deliberately starting a separate fresh database schema.
- Follow [hosted setup](platform-setup.md#hosted-supabase) to configure the restricted login, areas and email confirmation. The runtime needs its own `MART_DATABASE_URL`, Supabase URL and publishable key. Never mount the migration URL in the application or worker. No sample credentials are shipped.

## Verify identity and sign-out

| Session | What to test | Expected outcome |
| --- | --- | --- |
| Customer | Create account, confirm email when requested, sign in, open the store finder | Own visits, cart and bills only |
| Area admin | Create a verified shopper first. Have the super admin assign an area, then use Staff sign-in | Assigned marts and return reviews only. Product and role edits denied |
| Super admin | Bootstrap once via [operator instructions](platform-setup.md#onboard-a-shopper-and-staff) and use Staff sign-in | Database evidence, branch approvals and staff assignments |
| All three | Open a second tab, sign out, use Back and reload. Try the old session again | Both tabs show sign-in. Old cookies cannot read protected endpoints |

`npm run test:platform` runs these checks in an isolated GoTrue and PostgreSQL stack. The suite uses generated credentials. The dashboard project reference and hosted email delivery require separate checks on the intended project.

## Verify deployment without moving money

1. `npm run platform:check` checks email sign-up, the restricted database login, RLS, PostGIS, open orders from another payment scope and the merchant's read-only API. Supply the sandbox or production environment first. It reports missing fields by name and fails closed. With `node --env-file=.env.local-platform server/platform/preflight.js` it instead checks the local services and marks payments simulated.
2. [Deploy configuration](../ops/platform/deploy.yaml) uses the platform server, settlement worker and HTTPS edge. Set `SWIFTCART_RUNTIME_ENV` to an absolute, protected env file path, `SWIFTCART_DOMAIN` to the actual hostname and `SWIFTCART_STAGE` to sandbox or production. Use a readable non-secret Caddyfile (0644) or specify its path with `SWIFTCART_CADDYFILE`. For a custom database CA, mount the certificate read-only in verify, app and worker and set their `MART_CA_FILE` to that path. Provide the DNS record, inbound 80/443 and a trusted deployment host. Run `docker compose -f ops/platform/deploy.yaml build app` then `docker compose -f ops/platform/deploy.yaml up -d`. The real deployment requires the verification service to complete successfully before starting the API.
3. To rehearse locally, build `docker build -t swiftcart:platform .` and run `npm run test:platform:deploy`. It uses isolated credentials, temporary TLS certificates, real local GoTrue and PostgreSQL, and simulated Razorpay GET responses. It tests login, secure cookies, inventory import, the reconciliation command, restart persistence and safe POS replay. It removes its temporary containers, test volume and keys. This is separate from production deployment.
4. Use the [phone checklist](platform-device.md), [retailer integration guide](platform-pos.md) and [transfer checks](platform-settlements.md) before field sign-off. A successful payment verification alone cannot establish a bank settlement.
