# Implementation plan

Use GitHub Spec Kit’s feature, plan, task and prerequisite scripts. Keep the existing mobile web client, Express API, SQLite WAL and one service instance. Keep environment-specific secrets outside Git.

```mermaid
flowchart LR
 Phone[Android Chrome] -->|HTTPS| Edge[Caddy]
 Till[Retailer adapter] -->|Bearer and JSON| Edge
 Edge --> API[Express]
 API -->|Order and refund| Razorpay
 Razorpay -->|Signed notification| Edge
 Worker[Periodic checks] -->|Read captures, refunds and transfers| Razorpay
 API --> SQLite[(SQLite)]
 Worker --> SQLite
 SQLite --> Snapshot[Verified backup]
```

1. Implement POS storage and a branch-authenticated contract first. Commit sale and refund events in the order transaction. Do not expose personal or payment credentials.
2. Add read-only merchant checks. Reuse the existing verification and refund transitions for webhooks, scheduled reads and manual review. Keep outbound calls outside transactions.
3. Reuse camera decoding and the radius calculation for a dedicated Android check. Exercise successful and failed paths on mobile Chromium.
4. Assemble the service, background polling, backup and HTTPS proxy. Run the existing suite, rehearse deployment with isolated data, verify persistence, document remaining external evidence and publish a review branch.

External costs depend on the agreed hosting region, volume and backup retention, device lab or handset, merchant charges, retailer integration and support. Do not infer a tariff from the example in the [cost model](../../docs/marketplace.md).
