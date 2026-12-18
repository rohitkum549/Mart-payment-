# SwiftCart implementation and test report

The single review branch is `feature/supabase-platform`, based on the merge of PR #2. The platform is an authenticated web application with a dedicated Express API, Supabase Auth and PostgreSQL.

[Check the mart schema and login](../../docs/mart-verification.md) · [Setup and field checklist](../../docs/platform-setup.md) · [API contract](../../docs/platform.openapi.yaml) · [Architecture and diagrams](../../docs/platform-architecture.md) · [Printable test codes](../../docs/kolkata-codes.pdf)

| Work | Local result | Evidence |
| --- | --- | --- |
| Private schema | 15 tables with RLS, 22 foreign keys, 31 policies | [SQL verification query](../../supabase/verify.sql) and [local inventory](../../docs/screens/platform/local-mart-inventory.csv) |
| Registration and role-specific login | Passed | Real GoTrue registration, wrong role, stale email, disabled user, first administrator, shopper and staff logout across tabs, blocked session replay |
| Scoped staff actions | Passed | Assigned area, mart proposal and approval, revocation, separate product editor with version checks |
| Kolkata directory and visit | Passed | Three fictional results within 5 km, far and imprecise locations denied |
| Camera and saved carts | Passed | EANs, item QR, offer QR, three shoppers, concurrent cart edits and sign-in recovery |
| Checkout and exit | Passed | Frozen prices, one retry-safe order, verified payment, gate QR and replay rejection |
| Refunds | Passed with simulated provider | Approve, decline, late payment, stock release, competing exit and refund, uncertain submission |
| Responsive screens | Passed in Chromium | Mobile shopper and staff, desktop shopping and review |
| Database evidence | Passed | Super-admin panel reads the current schema, foreign keys and RLS counts from PostgreSQL |
| Android field screen | Passed in emulation | Camera-only scans, rejected permissions, GPS uncertainty and export without positions or scanned values |
| POS | Passed locally | Sales and returns feed, concurrent capture ordering, stock holds, stale uploads and retries |
| Settlement reconciliation | Passed with simulated HTTP | Frozen destination and amount, held or reversed transfers, stale and failed reads |
| Swagger | Passed | OpenAPI validation and matching Express routes for all 21 operations |

## Screens from local browser tests

[Login](../../docs/screens/platform/login.png) · [Nearby marts](../../docs/screens/platform/nearby.png) · [Mobile cart](../../docs/screens/platform/cart.png) · [Desktop store](../../docs/screens/platform/desktop.png) · [Demo bill](../../docs/screens/platform/bill.png) · [Exit checker](../../docs/screens/platform/exit.png) · [Super admin](../../docs/screens/platform/super-admin.png)

## Automated verification

| Suite | Passed | Failed |
| --- | ---: | ---: |
| Node unit, server, SQL installer and contract tests | 53 | 0 |
| Existing pilot browser regressions | 19 | 0 |
| PostGIS, GoTrue, payment, inventory and settlement integrations | 18 | 0 |
| Platform browser journeys | 10 | 0 |
| **Total** | **100** | **0** |

The release checks ran with `npm run verify` and `npm run test:platform`. The local platform tests started with an empty, pre-created `mart` schema. The migration runner completed twice without duplicating data. The installer test checks that the committed SQL matches the migration files and verification query. A separate run of the [SQL Editor installer](../../supabase/mart-setup.sql) on a fresh local database confirmed all 15 tables, 31 policies and 22 foreign keys. The second attempt stopped without changing the inventory. The IDE migration runner then recognised all three revisions and the restricted runtime login passed the database check.

**Additional HTTPS rehearsal passed.** The image used cached npm packages. `npm run test:platform:deploy` verified local TLS connections to PostgreSQL and GoTrue, secure cookies, the non-root API, worker startup, authenticated retailer inventory import, replay protection and session persistence after an application restart. The merchant read checks used controlled provider responses. This rehearsal is separate from the 100 automated tests.

## Remaining external acceptance

| Gate | Evidence still needed |
| --- | --- |
| Hosted Supabase | Cloud network access blocked the hosted migration. Use the [IDE or SQL Editor guide](../../supabase/README.md) to check the target, install missing revisions and verify the restricted login, Auth settings and email delivery |
| Physical Android | Camera on real packaging, store lighting, permissions, GPS uncertainty, weak connectivity and device handoff |
| Merchant | Authorised Razorpay test and live checks, actual UPI capture, linked-account settlement and refund reversal |
| Retailer and deployment | Retailer catalogue and POS reconciliation, HTTPS host, monitoring, restore rehearsal, tax invoice approval and sign-off |
| Capacity | Representative concurrent scans and checkouts, database measurements and failure recovery before increasing traffic |

The local checkout uses simulated payments. No live funds were transferred, no hosted database was changed and no production deployment was performed.
