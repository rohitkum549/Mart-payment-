# SwiftCart implementation and test report

The single review branch is `feature/supabase-platform`, based on the merge of PR #2. The platform is an authenticated web application with a dedicated Express API, Supabase Auth and PostgreSQL.

[Setup and field checklist](../../docs/platform-setup.md) · [API contract](../../docs/platform.openapi.yaml) · [Architecture and diagrams](../../docs/platform-architecture.md) · [Printable test codes](../../docs/kolkata-codes.pdf)

| Work | Local result | Evidence |
| --- | --- | --- |
| Private schema | Applied, 12 tables with row-level security | [Migration](../../supabase/migrations/004_mart_management.sql), PostGIS in public and extensions tested locally |
| Registration and role-specific login | Passed | Real GoTrue login, wrong role, stale email, disabled user, logout replay, first administrator |
| Scoped staff actions | Passed | Assigned area, mart proposal and approval, revocation, separate product editor with version checks |
| Kolkata directory and visit | Passed | Three fictional results within 5 km, far and imprecise locations denied |
| Camera and saved carts | Passed | EANs, item QR, offer QR, three shoppers, concurrent cart edits and sign-in recovery |
| Checkout and exit | Passed | Frozen prices, one retry-safe order, verified payment, gate QR and replay rejection |
| Refunds | Passed with simulated provider | Approve, decline, late payment, stock release, competing exit and refund, uncertain submission |
| Responsive screens | Passed in Chromium | Mobile shopper and staff, desktop shopping and review |
| Swagger | Passed | OpenAPI validation and matching Express routes for all 19 operations |

## Screens from local browser tests

[Login](../../docs/screens/platform/login.png) · [Nearby marts](../../docs/screens/platform/nearby.png) · [Mobile cart](../../docs/screens/platform/cart.png) · [Desktop store](../../docs/screens/platform/desktop.png) · [Demo bill](../../docs/screens/platform/bill.png) · [Exit checker](../../docs/screens/platform/exit.png) · [Super admin](../../docs/screens/platform/super-admin.png)

## Automated verification

| Suite | Passed | Failed |
| --- | ---: | ---: |
| Node unit, server and contract tests | 48 | 0 |
| Existing pilot browser regressions | 19 | 0 |
| New PostGIS, GoTrue and payment integrations | 10 | 0 |
| New platform browser journeys | 5 | 0 |
| **Total** | **82** | **0** |

The container was built with an offline npm cache mount after a direct Docker dependency fetch stalled. The non-root platform service served the client, health endpoint and unauthenticated session against the local database.

## Remaining external acceptance

| Gate | Evidence still needed |
| --- | --- |
| Hosted Supabase | Project access with migration permission, runtime login, publishable key, email confirmation and access checks on the target |
| Physical Android | Camera on real packaging, store lighting, permissions, GPS uncertainty, weak connectivity and device handoff |
| Merchant | Authorised Razorpay test and live checks, actual UPI capture, linked-account settlement and refund reversal |
| Retailer and deployment | Retailer catalogue and POS reconciliation, HTTPS host, monitoring, restore rehearsal, tax invoice approval and sign-off |
| Capacity | Representative concurrent scans and checkouts, database measurements and failure recovery before increasing traffic |

The local checkout uses simulated payments. No live funds were transferred, no hosted database was changed and no production deployment was performed.
