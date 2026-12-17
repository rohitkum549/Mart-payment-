# Tasks · Marketplace operations

## Foundation

- [x] T001 Branch from marketplace checkout. Generate the specification and plan using GitHub Spec Kit.
- [x] T002 Specify the operations contract and write failing acceptance checks in tests/operations.test.js.
- [x] T003 Add the SQLite tables and migration paths in server/db.js and server/operations-db.js.

## Independent stories

- [x] T004 [US1] Add platform-only credentials and sessions in server/auth.js and server/provision.js.
- [x] T005 [US1] Build dashboard metrics, suspension and activity history in server/platform.js and web/src/Operations.tsx.
- [x] T006 [US2] Add application, receipt, approval, rejection and branch exit provisioning in server/platform.js.
- [x] T007 [US2] Build retailer intake, review and manager tools in web/src/Operations.tsx.
- [x] T008 [US3] Freeze commission terms in server/orders.js, send the net allocation and reconcile with server/settlements.js.
- [x] T009 [US3] Show commission settings and statement amounts in the staff application.
- [x] T010 [US4] Add owner cancellation, refund decisions, provider lookup and exit interlock in server/actions.js.
- [x] T011 [US4] Add shopper actions and manager queue in web/src/Checkout.tsx and web/src/Operations.tsx.
- [x] T012 [US5] Add stock movements, reservation, expiry, conflict checks and restoration in server/stock.js.
- [x] T013 [US5] Display stock and offer quantity adjustments in the staff and shopper apps.
- [x] T014 [US6] Implement one-time recovery, credential hardening and session invalidation in server/auth.js.
- [x] T015 [US6] Add recovery and reset screens in web/src/Directory.tsx.

## Handoff

- [x] T016 Verify access boundaries, retries, snapshots, late captures and stock conflicts in Node tests.
- [x] T017 Exercise shopper and staff browser workflows and review narrow and wide screens.
- [x] T018 Verify Swagger, production builds, docs and release checks. Publish the review branch.

T003 precedes all stories. US2 requires US1 access. US3 and US5 establish the order invariants for US4. US6 is independent. T016–T018 cover all six stories.

## Verification record

| Tasks | Evidence |
| --- | --- |
| T001–T003 | [Specification](spec.md), [plan](plan.md), [API contract](contracts/README.md) and upgrade test in [operations.test.js](../../tests/operations.test.js) |
| T004–T007 | Platform permission and suspension tests, followed by a new branch’s first sale in [operations.spec.js](../../tests/operations.spec.js) |
| T008–T013 | Commission snapshot and net transfer checks, simultaneous last-pack orders, cancellation, expiry, refund refusal, late capture, timeout and receipt reconciliation |
| T014–T015 | Recovery on a phone-sized screen, invalidated sessions on two clients, one-time use and throttling |
| T016–T018 | [Release results](../../docs/status.md), [screens and procedures](../../docs/operations.md), [field checks](../../docs/qa.md) |

The six stories cover the local build and simulated provider tests. Production deployment, live transfers and store acceptance are separate from this checklist.
