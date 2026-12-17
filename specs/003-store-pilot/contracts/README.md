# Retailer and payment contracts

The canonical [OpenAPI 1.3.0 document](../../../docs/openapi.yaml) covers all 25 application operations. See the [deployment guide](../../../docs/pilot.md) for system health, environment settings and test evidence.

| Caller | Operation | Server rule |
| --- | --- | --- |
| Android web client | POST /api/store with checkOnly true | Always require a location fix. Report inside, outside or uncertain. No catalogue or visit. |
| Retailer bridge | GET /api/pos/{code}?after=0 | Read sales and returns for one branch using a separate bearer key. |
| Retailer bridge | PUT /api/pos/{code} | Submit the next version of a batch, including the last applied sale or return cursor. |
| Razorpay | POST /api/webhooks/razorpay | Validate exact signed bytes before reading a capture or refund. |
| Load balancer | GET /healthz | Check service and SQLite availability. No account or provider information. |

## Connect a retailer

Provision an approved branch first. The deployment operator supplies a separate random key per mart in the server-only JSON mapping `SWIFTCART_POS_KEYS`. Use 32 random bytes encoded as hexadecimal, store them in a secrets manager and rotate by replacing the mapping and restarting. No keys means all POS access is denied. An admin cookie grants no POS access.

On the retailer’s trusted integration host, install Node 24.11 or later. Inject that branch’s `SWIFTCART_POS_TOKEN` through a protected environment. Set `SWIFTCART_POS_URL` to the HTTPS origin. The [bridge](../../../scripts/pos.js) uses built-in Node APIs. It never follows redirects. Its output path must be new.

```sh
node scripts/pos.js pull FRESH events-001.json 0
node scripts/pos.js push FRESH inventory-001.json
```

For a new branch with no sales the first pull returns zero for both `revision` and `next`. The following example is a complete first inventory batch.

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
      "active": true,
      "stock": 5
    }
  ]
}
```

- Persist applied events and their cursor atomically at the retailer. Deduplicate on branch and cursor. Use `next` as the next pull’s `after`. Cursors can skip numbers across marts. Drain `more` pages of up to 100 records before reporting stock.
- A `sale` represents a captured, fulfilable order. A `return` reverses a previous sale when an approved full refund completes. Both amounts are positive integer paise. Apply the direction by event kind. Every line includes the barcode, quantity and frozen unit price. No credentials, shopper identifier or exit QR are included. Delayed captures after stock release create no goods movement. The feed starts at this upgrade, with no historical sale backfill.
- Send `through` equal to the last applied cursor and `revision` equal to the last accepted revision plus one. One batch replaces 1–100 specified pack records, up to 64 KB. Omitted packs are unchanged. Include the entire offer when keeping it. Use `active: false` for a withdrawal. Stock is physical sellable inventory after applying sales and returns, before subtracting pending SwiftCart reservations.
- An identical replay of the latest batch returns `replayed: true` without rewriting stock. A conflict returns HTTP 409 if sales arrived, the version is wrong or the proposed count is below reservations. Pull again and recompute. Never advance the cursor merely to clear an error.
- Treat the retailer as the catalogue authority when enabled. Avoid concurrent manual counts. A batch feed cannot reserve a pack at an independent checkout lane. For a shared shelf, agree on a reserved stock pool or connect the till’s real-time reservation service. Verify tax mapping, rounding, offers, returns and line identifiers with the actual POS vendor before live use.
