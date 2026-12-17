# Store pilot · specification

Branch `003-store-pilot` builds on `002-platform-operations` at `7d083d1`. The user wants the remaining five steps completed, including real verification. Distinguish local engineering evidence from field sign-off.

| Story | Local acceptance | External acceptance |
| --- | --- | --- |
| US1 Android shopper | Exercise the real decoder and geofence with controlled input. Provide a camera-only phone check, a precise location test and a privacy-conscious result export. No test grants a visit or changes an order. | Test a physical phone at the branch and beyond the radius. Check real printed labels, GPS drift, permission denial and recovery. |
| US2 Merchant | Read-only checks reject missing credentials, invalid mappings, inaccessible orders or inactive Route accounts. Credentials never enter the browser. | Confirm the merchant test and live account separately, including signed delivery to the deployed webhook. |
| US3 UPI | Reconcile missed captures, pending refunds and net transfers without resubmission. Handle duplicate notifications. Record reversals separately from customer refunds. | Compare a specifically authorised payment, linked settlement and refund with provider and bank evidence. |
| US4 Retailer | Provide two-way price, offer, inventory and sales integration. Enforce branch identity, event cursors, idempotency and availability after reservations. | Run against the retailer’s actual POS and verify its till reports, voids, returns and competing sales. |
| US5 Deployment | Build a restricted service behind HTTPS with durable storage, background reconciliation, readiness checks and a tested backup. Block demo and test credentials in production. | Verify the intended domain, host, persistent storage, TLS, alerts, secrets and rollback on the approved target. |

Do not place a real charge, issue a refund, publish client data or provision paid infrastructure without the specific target, authority and transaction details. A running container in this workspace is a rehearsal.
