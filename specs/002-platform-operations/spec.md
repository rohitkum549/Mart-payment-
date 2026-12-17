# Feature specification · Marketplace operations

**Feature branch** `002-platform-operations` · **Base** `20c589e` · **Created** 17 December 2026

Deliver the six operations requested for SwiftCart. Keep the existing camera, price, payment and exit flows usable by shoppers while staff work in a separate interface.

## User scenarios and acceptance tests

| ID | Priority | Story | Independent acceptance test |
| --- | --- | --- | --- |
| US1 | P1 | A platform operator oversees participating marts. | Sign in with platform credentials. Inspect store metrics and action history. Suspend a store, verify it disappears from discovery and blocks checkout, then reopen it. Branch staff must be denied platform access. |
| US2 | P1 | A retailer submits a mart and receives a decision. | Apply with branch and manager details. The store stays hidden until approval. An approved manager signs in, creates an exit login and adds products. Rejecting a second application leaves no store or user. |
| US3 | P1 | An operator configures per-mart commission. | At 2.50%, a ₹72 payment allocates ₹1.80 to the platform and ₹70.20 to the mart. Change the rate and check the previous statement remains unchanged. |
| US4 | P1 | A shopper cancels an unpaid basket or requests a full refund before exit. | A request freezes the exit code. The correct manager can decline or approve. A delayed, failed or unknown provider response cannot cause a second submission or release goods. |
| US5 | P1 | A manager records physical stock and a shopper buys the last pack. | Race two orders for one unit. Confirm a single successful reservation and exactly one release on cancellation, expiry or confirmed refund. |
| US6 | P1 | A shopper recovers access after losing their password. | Create a recovery key while signed in, reset from another device and confirm that old sessions, password and key stop working. Keep the bills. |

## Functional requirements

- FR1. Authorise actions on the server using platform, branch admin, exit staff and shopper identity. Deny staff elevation through application fields. Keep secrets out of lists and audit events.
- FR2. Validate branch coordinates, code, radius, contact and credentials. Avoid overwriting existing branches or usernames. Store application status behind an opaque receipt.
- FR3. Use integer paise and basis points. Snapshot the fee and beneficiary before sending an order. Show gross, fee, net, refund and provider state separately.
- FR4. Check ownership and allowed transitions on every cancellation or refund. Stop scanning an exit during a refund. Reconcile ambiguous responses without another debit or refund.
- FR5. Enforce nonnegative branch stock and prevent stale stock edits. Legacy purchases and bills remain readable after an additive migration.
- FR6. Hash credentials, throttle sensitive requests, make recovery keys single-use and invalidate every shopper session on recovery.

## Success criteria and assumptions

Run the previous 37 checks and new API, browser and persistence tests. Review mobile and desktop views. No live financial calls in tests. Commission starts at zero. Full pre-exit refunds are in scope. A customer who has already left requires a separate returns desk process. Stock counts cover this system only. A retailer POS feed, external identity verification, messaging and production hosting require separate work.
