# Pilot records

| SQLite table | Lifetime and constraints |
| --- | --- |
| pos_events | Increasing cursor, branch, order, event kind and UTC creation time. Unique order and kind. Amount and lines come from the frozen order. Retain events for replay. |
| pos_sync | One latest revision and canonical payload digest per branch. Applying a batch and its revision is atomic. |
| provider_checks | Last check time for rotating through unresolved orders and refunds. A crash cannot turn a lookup into a payment or a refund submission. |
| refund_exceptions | One external refund flag per affected order. A flagged unused bill cannot authorise exit. An external event does not imply goods were returned. |

These tables are additive. Rehearse restoration before upgrading existing data. Legacy paid receipts predate the retailer feed. The phone report is generated in the browser. GPS coordinates and camera frames are absent from the database and report.
