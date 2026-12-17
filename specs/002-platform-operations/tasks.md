# Tasks · Marketplace operations

## Foundation

- [x] T001 Branch from marketplace checkout. Generate the specification and plan using GitHub Spec Kit.
- [ ] T002 Specify the operations contract and write failing acceptance checks in tests/operations.test.js.
- [ ] T003 Add the SQLite tables and migration paths in server/db.js and server/operations-db.js.

## Independent stories

- [ ] T004 [US1] Add platform-only credentials and sessions in server/auth.js and server/provision.js.
- [ ] T005 [US1] Build dashboard metrics, suspension and activity history in server/platform.js and web/src/Operations.tsx.
- [ ] T006 [US2] Add application, receipt, approval, rejection and branch exit provisioning in server/platform.js.
- [ ] T007 [US2] Build retailer intake, review and manager tools in web/src/Operations.tsx.
- [ ] T008 [US3] Freeze commission terms in server/orders.js, send the net allocation and reconcile with server/settlements.js.
- [ ] T009 [US3] Show commission settings and statement amounts in the staff application.
- [ ] T010 [US4] Add owner cancellation, refund decisions, provider lookup and exit interlock in server/actions.js.
- [ ] T011 [US4] Add shopper actions and manager queue in web/src/Checkout.tsx and web/src/Operations.tsx.
- [ ] T012 [US5] Add stock movements, reservation, expiry, conflict checks and restoration in server/stock.js.
- [ ] T013 [US5] Display stock and offer quantity adjustments in the staff and shopper apps.
- [ ] T014 [US6] Implement one-time recovery, credential hardening and session invalidation in server/auth.js.
- [ ] T015 [US6] Add recovery and reset screens in web/src/Directory.tsx.

## Handoff

- [ ] T016 Verify access boundaries, retries, snapshots, late captures and stock conflicts in Node tests.
- [ ] T017 Exercise shopper and staff browser workflows and review narrow and wide screens.
- [ ] T018 Verify Swagger, production builds, docs and release checks. Publish the review branch.

T003 precedes all stories. US2 requires US1 access. US3 and US5 establish the order invariants for US4. US6 is independent. T016–T018 cover all six stories.
