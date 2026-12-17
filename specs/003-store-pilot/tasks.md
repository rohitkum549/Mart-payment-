# Store pilot tasks

## Build and verify in the repository

- [x] T001 Confirm published base and create a separate branch. Generate specification and plan with Spec Kit.
- [x] T002 [US4] Model ordered sale and return events and snapshot revisions.
- [x] T003 [US4] Authenticate retailer requests and apply catalogue and stock batches atomically.
- [x] T004 [US4] Specify the POS operations in Swagger and exercise duplicate delivery, stale counts, multiple branches and active holds.
- [x] T005 [US2] Verify account routing and API access using read-only checks.
- [x] T006 [US3] Reconcile delayed payment captures, refunds and transfers without resubmitting money movements.
- [x] T007 [US3] Verify signature, replay, mismatched amount, late capture and reversal cases.
- [x] T008 [US1] Provide on-device camera and GPS verification with a redacted report.
- [x] T009 [US1] Run mobile browser tests with camera and location fixtures.
- [x] T010 [US5] Package the service and TLS proxy. Validate production configuration and health checks.
- [x] T011 [US5] Rehearse container startup, HTTPS, persistence, backup and recovery locally.
- [x] T012 Run the complete suite, document operating costs and remaining gates, then commit and push.

[Server and browser results](../../docs/status.md) · [Local deployment evidence](../../docs/pilot.md) · [POS operations](contracts/README.md)

## External verification

- [ ] T013 [US1] Record an on-site Android test with a physical phone.
- [ ] T014 [US2] Verify the merchant account and a signed provider webhook in the target environment.
- [ ] T015 [US3] Verify an authorised real UPI purchase, settlement, refund and reversal against bank records.
- [ ] T016 [US4] Connect and validate the actual retailer POS.
- [ ] T017 [US5] Deploy and confirm production health at the designated hostname.
