# Install and verify the mart schema from your IDE

Open the repository root on `feature/supabase-platform`. The hosted project still needs verification. The [test report](../specs/004-supabase-platform/tasks.md) covers an isolated local database.

## 1. Identify the target

Open the intended project in Supabase. Match its project reference to the one in **Connect** and confirm that you have a backup. Run [verify.sql](verify.sql) in **SQL Editor**. This read-only query always returns 15 expected names, including missing tables. Check the `installed` column.

| What you see | Next step |
| --- | --- |
| The schema is absent or empty | Use either installation method below. The installer accepts an existing empty `mart`. |
| All tables are installed | Check the policies and foreign keys in step 3. Skip the fresh installer. |
| Some tables are installed | Back up the database and inspect the [revisions](migrations). The IDE runner can add missing whole revisions. It rejects incomplete sets of tables within a revision. |
| Unrelated objects in `mart` or an earlier `mart_management` schema | Review ownership and existing data before proceeding. Do not drop or rename anything to bypass an installation error. |

## 2. Choose one installation method

### Supabase SQL Editor

Open [mart-setup.sql](mart-setup.sql) in your IDE. Copy the entire file into **SQL Editor** in the selected project and run it once as the database owner. It installs migrations 004–006 in one transaction and then runs the verification query. It creates the restricted `mart_api` role and uses PostGIS. It contains no user accounts, passwords or example marts. Keep [seed.sql](seed.sql) for local practice only.

### IDE terminal

Use Node.js 24.11 or newer. Run `npm ci` from the repository root. Obtain a PostgreSQL **direct** or **session pooler** connection string from **Connect**. Use an operator account with permission to create roles, schemas and PostGIS. The URL needs a percent-encoded password and no query string or fragment. If direct access requires IPv6 and your network only supports IPv4, use the session pooler.

Create a private, Git-ignored `.env.mart-owner` in the repository root with the following format. Replace the placeholder with the full database URI. Set `MART_CA_FILE` only when a custom root certificate is needed. Keep TLS verification enabled.

```dotenv
MART_MIGRATION_URL=REPLACE_WITH_POSTGRESQL_URI
# MART_CA_FILE=/absolute/path/to/supabase-root.crt
```

Use a terminal without conflicting exported values. Node gives existing environment variables precedence over the file. Pause checkout during upgrades.

```sh
node --env-file=.env.mart-owner scripts/platform-migrate.js
```

The runner reports each revision as installed or already present. Each revision has its own transaction. A Supabase personal access token, publishable key or project HTTPS URL cannot substitute for a PostgreSQL connection string.

## 3. Verify and connect the application

1. Rerun [verify.sql](verify.sql). Expect `installed` and `rls` to be true for all 15 rows, 31 policies in total and 22 foreign keys. Confirm that `mart.profiles.id` references `auth.users.id`. Compare the [example inventory](../docs/screens/platform/local-mart-inventory.csv). In **Table Editor**, select **mart** in the schema menu. Keep it outside the exposed Data API schemas.
2. Follow [hosted setup](../docs/platform-setup.md#hosted-supabase) to enable email sign-up, provision the restricted runtime login, grant it `mart_api` and add your operating areas. Store `MART_DATABASE_URL`, `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` separately in a private `.env.mart-runtime`. Keep the owner URL out of the app, worker and browser.
3. Run `node --env-file=.env.mart-runtime server/platform/preflight.js`. Review `checks.auth` and `checks.database` individually. A missing merchant configuration makes the overall command fail even when these two pass. Use [merchant acceptance](../docs/platform-setup.md#merchant-acceptance) for sandbox settings before deploying.
4. Once the app is running, register the intended first administrator as a shopper, confirm the email and sign in once. In the operator terminal replace the example address and run `node --env-file=.env.mart-owner scripts/platform-bootstrap.js lead@example.org` once. Sign out and choose **Staff sign-in → Super admin**. Verify the project reference and [test role access and logout](../docs/mart-verification.md#verify-identity-and-sign-out).

For a local walkthrough with fictional stores and simulated payments, use [the Docker setup](../docs/platform-setup.md#local-setup). The command `npm start` runs the separate SQLite pilot.

## Maintain the SQL file

Edit the [migrations](migrations) and [verification query](verify.sql) as needed. The [revision list](../server/platform/schema.js) controls the installation order. Regenerate the single file from the repository root in Bash and run the consistency test.

```sh
node scripts/platform-sql.js > supabase/mart-setup.sql
node --test tests/platform-readiness.test.js
```
