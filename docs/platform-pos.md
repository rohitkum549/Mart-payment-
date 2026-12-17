# PostgreSQL retailer bridge

This bridge exchanges whole-pack inventory, completed sales and approved full returns with a retailer over HTTPS. The [OpenAPI contract](platform.openapi.yaml) and [file adapter](../scripts/pos.js) define the integration boundary. A local test verifies that boundary. A real retailer still needs to validate its till, stock source, identifiers and accounting rules.

## Rollout

1. Pause checkout, reconcile prior sales, returns and outstanding reservations, and back up the database. Apply [005_pos.sql](../supabase/migrations/005_pos.sql) once after migration 004. Keep `mart_management` private. The new system-only tables `pos_sync` and `pos_events` use row-level security. The feed starts at the migration. Historical sales and returns without a matching feed sale require separate reconciliation.
2. Choose one authoritative source of counts, prices and offers. Avoid manual catalogue edits while the bridge imports those values. Agree on an inventory pool reserved for SwiftCart or connect real-time reservation logic before sharing stock with independent lanes. A batch count alone cannot prevent another till selling the last pack.
3. Activate the branch. Configure `SWIFTCART_POS_KEYS` as a server-only JSON object mapping each uppercase branch code to a separate bearer token. Generate 32 random bytes per token and encode them as hexadecimal. Keep the mapping in a secrets manager. No mapping means access is denied. A staff cookie cannot authorize a retailer request.
4. Install Node 24.11 or newer on the retailer integration host. Set `SWIFTCART_POS_URL` to the HTTPS origin and securely supply `SWIFTCART_POS_TOKEN` for that branch alone. Use separate databases and credentials for demo, test and live. The feed filters by payment mode and key ID. Reconcile all events and pending orders before rotating merchant IDs. See [merchant acceptance](platform-setup.md#merchant-acceptance).

## Synchronization

Use the actual code of your branch in place of KOL1. The adapter requires a new file for every download.

```sh
node scripts/pos.js pull KOL1 events-001.json 0
node scripts/pos.js push KOL1 inventory-001.json
```

| Operation | Retailer responsibility |
| --- | --- |
| `GET /api/pos/{code}?after=0` | Apply up to 100 events. Persist changes and the new `next` cursor in one transaction. Deduplicate by branch and cursor. Request the next page using `after=next` while `more` is true. Cursors can have gaps. |
| `PUT /api/pos/{code}` | Submit the prior revision plus one and set `through` to the last applied cursor. Send physical on-hand counts after sales and returns, before deducting pending reservations. Replace 1–100 complete pack records per request, up to 64 KiB. Other packs stay unchanged. |
| Timeout or conflict | Retry the identical latest batch to recover its acknowledgement. If HTTP 409 is returned, fetch events, reconcile the revision and recount before retrying. Never advance a cursor without applying its events. |

For a new branch with revision and cursor both zero, this is a complete first inventory file. Prices are integer paise. Include the entire offer to preserve it. Set `active` to false to withdraw a pack.

```json
{
  "revision": 1,
  "through": 0,
  "products": [
    {
      "barcode": "2000000000022",
      "name": "Fresh Milk",
      "pack": "500 ml",
      "category": "Dairy",
      "price": 3200,
      "stock": 5,
      "active": true
    }
  ]
}
```

A sale appears when payment is captured against a valid reservation. A return appears once the corresponding approved full refund completes. Both totals are positive, with direction determined by `kind`. Payment after stock release creates neither event. A suspended mart can drain existing events but cannot import new counts.

The order transaction locks the branch sync record before allocating a cursor. A second sale cannot publish a higher cursor ahead of an uncommitted first sale. An import takes that same lock, writes products in barcode order, then reads outstanding holds in a new statement at PostgreSQL's default Read Committed isolation level. If any count would go below zero, the entire import rolls back.

## Acceptance checks

Run `npm run test:platform` for the [database integration tests](../tests/platform/pos.test.js). Before accepting retailer traffic, test a complete round trip with the vendor in its sandbox. Match branch, barcode, quantity, promotional price, tax treatment, positive totals, refund direction and event IDs. Verify delayed captures, interrupted downloads, restart recovery, duplicate delivery, stale counts and a reservation racing a recount. Capture reconciliation totals and the last applied cursor without sharing keys or shopper data.
