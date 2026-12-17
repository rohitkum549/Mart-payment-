# Reconcile Razorpay Route transfers

Use this check to compare captured platform payments with their transfers to linked retailer accounts. It only calls the provider's GET endpoint for payment transfers. It records observations in PostgreSQL. It cannot issue transfers, refunds or reversals, consume exit passes or change stock.

## Before running

Apply [migration 006](../supabase/migrations/006_settlements.sql) with the other platform migrations while checkout traffic is paused. Upgrade all application replicas before reopening checkout. This avoids a gap in which a previous application version could still create orders without snapshots. Check the [platform setup guide](platform-setup.md) for the restricted database login and merchant environment.

The reservation transaction saves the exact linked account and INR amount in paise in the private `mart_management.order_settlements` table. Only system transactions can access it. The runtime role cannot update the destination or amount. An older order with no reliable destination is marked `unmapped`. Reconcile it manually against historical merchant records. A current branch mapping cannot prove an earlier payment's destination.

## Run the check

Use the same merchant credentials as the deployment. Start with an authorised sandbox account.

```sh
npm run platform:reconcile
npm run platform:reconcile -- --limit=20
npm run platform:reconcile -- --watch
```

Each batch selects up to 50 captured orders by default, starting with the oldest attempts. The limit accepts 1–100. Watch mode waits one minute between batches. The worker filters by exact Razorpay key ID and excludes demo orders. Complete reconciliation before rotating keys. A worker with the new key will not read orders under the old key. Keep the output in restricted operator logs.

| Report status | Next step |
| --- | --- |
| `pending`, `processed` | Wait for confirmation and repeat. An accepted transfer does not by itself prove settlement. |
| `settled` | The provider reported settlement for the matching full-value transfer with no hold or reversal. Check the bank statement separately for cash reconciliation. |
| `held`, `failed` | Check linked-account eligibility and provider messages. |
| `partially_reversed`, `reversed` | Compare against the refund case. Only a full reversal on a refunded order clears the reversal alert. |
| `unknown`, `review`, `unmapped` | Investigate the order in the provider dashboard. Never settle a mismatch by resending funds. |
| `lookup_error`, `superseded` | Run another read. An outage preserves the previous observation. A superseded result cannot overwrite a newer check. |

A one-shot run exits with 0 for a batch without alerts, 1 for a batch containing alerts and 2 for setup or database failure. A zero exit may include pending transfers or an empty batch. Watch mode emits each JSON report with a batch alert flag. Alert on that flag and monitor the age of pending items.

## Test evidence

`tests/platform/settlements.test.js` uses a local PostgreSQL database and Supabase Auth with controlled provider HTTP responses. It exercises the production payment adapter, merchant isolation, immutable routing, access controls, hold and reversal handling, mismatches, network outages and concurrent reads. A live transfer, bank settlement and real refund reversal require separate merchant acceptance.
