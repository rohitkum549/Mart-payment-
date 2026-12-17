# Delivery plan

The [store pilot plan](../specs/003-store-pilot/plan.md) and [acceptance tasks](../specs/003-store-pilot/tasks.md) separate deployment rehearsal from Android, bank, POS and production evidence.

For the six marketplace features see the [Spec Kit specification](../specs/002-platform-operations/spec.md), [implementation plan](../specs/002-platform-operations/plan.md) and [task checklist](../specs/002-platform-operations/tasks.md).

The [marketplace plan](marketplace.md) breaks the account, directory, QR offer and retailer routing work into tasks with acceptance checks, dependencies, cost assumptions and operating limits.

Success means one staffed check per completed basket, no cashier rescan for supported items and no release on an unconfirmed or reused payment. Measure median entry-to-first-scan, scan failure rate, payment-to-bill latency, exit wait and mismatch rate against a cashier lane before expansion.

| Chunk | Owner | Acceptance gate |
| --- | --- | --- |
| 1. Discovery and design | Product / UX | Agree on store access, mobile screens, handoffs and exceptions in design.md |
| 2. API contract | Backend | Validate OpenAPI, define role boundaries and failure cases before implementation |
| 3. Store and session | Backend | Two branches resolve the same barcode differently, reject bad location, isolate guests |
| 4. Shopper | Web | Camera and manual fallback, search, quantity, switch and reload on a phone-sized screen |
| 5. Payment and bills | Payments | Server prices, idempotent order, verified capture, history and printable QR |
| 6. Staff | Retail operations | Onboard a store, maintain prices, inspect and consume each paid exit code once |
| 7. Verification | QA | Run API, contract and browser checks. Test denial and replay paths |
| 8. Controlled pilot | Merchant / compliance | Validate actual handsets and UPI provider, invoices, reconciliations, staff procedures and security before handling money |

## Technical investigation

- [ZXing browser](https://www.npmjs.com/package/@zxing/browser) documents multi-format image and video decoding. Use it locally so unsupported native BarcodeDetector implementations do not block scanning. Test printed EAN-13 and QR, low light and permission refusal on physical phones.
- [Camera](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia) and [geolocation](https://developer.mozilla.org/en-US/docs/Web/API/Geolocation/getCurrentPosition) need permission and secure contexts. Localhost works for development. A plain LAN IP on a phone generally will not. GPS drift indoors requires a measured branch radius and staffed fallback.
- [GS1 GTIN](https://www.gs1.org/standards/id-keys/gtin) identifies a trade item. A retailer still needs to supply its sell price and pack size. Store codes as strings and money as integer paise.
- [Razorpay Standard Checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) and [webhook validation](https://razorpay.com/docs/webhooks/validate-test/) are the payment design references. Use hosted UPI checkout and server-side verification. A UPI app return, screenshot or user-entered UTR cannot certify settlement. Check merchant activation, supported intent/QR flows and capture settings with the provider before a pilot.
- One service and SQLite suit a small single-machine pilot. A full catalogue snapshot lets scans and cart edits run locally. Revalidate at checkout. Larger chains need incremental catalogue sync, POS integration and shared transactional storage.

## Delivery status and next sprint

The repository includes chunks 1–7 for a local demonstration. The automated browser checks use simulated devices and a stubbed provider. Chunk 8 remains with the merchant. The [QA checklist](qa.md) separates automated evidence from field tests. The [Paperclip package](paperclip.md) lets a team repeat the work as a staged review.

| Priority | Owner | Deliverable and decision |
| --- | --- | --- |
| P0 | Retailer | Agree on one branch, labelled fixed-weight packs, staff roles and a staffed exception lane. Verify each product and price against the point of sale. |
| P0 | Payments | Activate merchant test access. Verify Android UPI intent, webhook delivery, duplicate handling, amount limits and end-of-day reconciliation. Validate the 15-minute hold and full pre-exit refunds with the merchant. |
| P0 | Security and operations | Deploy behind HTTPS, enforce rate limits, validate backups and recovery, agree on data retention, assess dishonest clients and train staff to handle mismatches. |
| P0 | Finance | Validate invoice fields, tax treatment and returns with the retailer. Approve the POS sales and inventory posting workflow. |
| P1 | QA and store lead | Run the phone checklist under realistic lighting, GPS and network conditions. Compare queue times and payment exceptions against the existing checkout. Obtain explicit approval before a live trial. |
| Later | Platform | Evaluate a retailer feed adapter, multilingual labels, larger catalogues, assisted recovery for lost keys and automated refund reconciliation as separate projects. |
