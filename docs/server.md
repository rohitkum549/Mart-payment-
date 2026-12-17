# Running the SwiftCart service

Run commands from the repository root using Node 24.11 or later. By default the UI, API and interactive Swagger docs share an origin. For independent interfaces see [the client guide](clients.md). The browser includes separate HTTP-only guest and staff cookies automatically.

```sh
npm ci
npm run build
npm start
```

The default server listens at `127.0.0.1:3000`. Look for the shop at `/`, Swagger at `/docs/`, its source at `/openapi.yaml`, and the session snapshot at `/api/session`. Opening a session issues a guest cookie. For UI development, keep the server running and run `npm run dev` in another terminal. Vite proxies API and documentation requests to port 3000.

| Environment setting | Purpose |
| --- | --- |
| `HOST`, `PORT` | Listener address and port. Keep it private behind an HTTPS reverse proxy for phone access. |
| `SWIFTCART_STAGE` | Use `local`, `sandbox` or `production`. Production Node environments default to the production stage. Follow the [deployment guide](pilot.md). |
| `SWIFTCART_BEHIND_PROXY` | Set to `1` only for a service reachable exclusively through one trusted reverse proxy. Compose isolates the app behind Caddy. |
| `SWIFTCART_POS_KEYS` | A JSON mapping from branch codes to independent retailer bearer keys. The [bridge](../specs/003-store-pilot/contracts/README.md) is disabled by default. |
| `SWIFTCART_MODE` | Defaults to `demo`. Set `razorpay` to require provider credentials, location and secure cookies. |
| `SWIFTCART_DEMO_GPS` | Set to `1` to require location during demo entry, shopping and payment. Merchant mode always requires it. |
| `SWIFTCART_DB` | Optional SQLite filename. Defaults to `.data/demo.sqlite`, `.data/test.sqlite` or `.data/live.sqlite`. Use `:memory:` for disposable demos and tests. |
| `RAZORPAY_KEY_ID` | Public key. Prefix `rzp_test_` or `rzp_live_` selects the corresponding merchant database. |
| `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Server-only secret settings required at startup in merchant mode. See [payments](payments.md). |
| `SWIFTCART_ROUTE_ACCOUNTS` | JSON mapping of branch codes to provider-verified linked accounts. A missing or invalid mapping blocks approval and merchant checkout. |
| `SWIFTCART_REFUNDS` | Defaults to off in merchant mode. Set to `1` to allow the manager to submit and check full refunds. Review the [refund desk controls](operations.md#refund-desk) first. |
| `SWIFTCART_PASSWORD` | Provisioning CLI only. Supply it temporarily when creating or rotating a staff or operator account. |

## Demo

Use entrance code `FRESH` for FreshMart or `DAILY` for Daily Mart. Scan the codes printed by the admin or type the store code. Credentials are public fixtures. Use only sample information in demo mode.

| Store | Manager | Exit checker | Password |
| --- | --- | --- | --- |
| FRESH | admin | exit | swiftcart |
| DAILY | admin2 | exit2 | swiftcart |

By default demo mode allows entry and checkout without location. If a position is supplied the server checks it. The simulation endpoint can mark only the requesting shopper’s own demo order paid. It cannot communicate with a bank. Demo seed data loads once. Restarts retain edits. For a fresh demonstration use `SWIFTCART_DB=:memory: npm start`.

Use the demo **Platform dashboard** shortcut for the operator account. See [operations](operations.md) for merchant operator provisioning, the application workflow, stock migration and recovery. The CLI below also supports direct imports for verified branches.

## Onboard a merchant branch

1. Confirm the legal merchant and settlement account. Follow [payments](payments.md) with a test key first. Provisioning and startup must select the same database and mode. The CLI needs `SWIFTCART_MODE=razorpay` and the public key ID. Use a separate environment and keys for each platform mode. Map each enrolled branch to its verified retailer. Never share a test database with a live deployment.
2. Survey the branch entrance and interior. Prepare an internal JSON file, for example `.data/branch.json`, outside the web assets. This example uses illustrative coordinates and a tax-inclusive price of ₹32.

```json
{
  "code": "SHOP01",
  "name": "Example Grocery",
  "address": "Indiranagar, Bengaluru",
  "latitude": 12.9784,
  "longitude": 77.6408,
  "radius": 150,
  "products": [
    {
      "barcode": "2000000000022",
      "name": "Fresh Milk",
      "pack": "500 ml",
      "category": "Dairy",
      "price": 3200,
      "stock": 24,
      "active": true
    }
  ]
}
```

3. Run `node server/provision.js store .data/branch.json`. Codes use 1–32 letters, digits, underscores or hyphens and are normalised to uppercase. Radius is an integer in metres from 1 to 1,000. Products are optional. Reimporting updates the specified branch and packs transactionally. Omitted packs stay unchanged. Set `active` to false to take a pack off sale. Opening stock applies only to new rows. It defaults to zero in merchant mode. Set future counts in **Inventory**.
4. Create individual, globally unique staff usernames. Use 2–64 letters, digits, underscores, dots or hyphens. The designated operator sets a unique 12–128 character password for each account and delivers it securely. For example in Bash, with the merchant environment already selected, run the following twice using a different username, role and password each time.

```bash
(
  read -r -s -p "New password: " SWIFTCART_PASSWORD
  printf '\n'
  export SWIFTCART_PASSWORD
  node server/provision.js staff SHOP01 branch_manager admin
)
```

Use `node server/provision.js staff SHOP01 door_operator exit` inside the same pattern for the checker. Reusing a username updates its branch, role and password and revokes current sessions. Run `node server/provision.js revoke door_operator` to remove access. Passwords are stored as salted scrypt hashes.

5. Start the service with the matching settings. Sign in as the manager, check prices and active packs, then print the entrance QR. Test signed-in entry and a successful payment before handing off the checker device. An admin cannot consume bills. An exit checker cannot edit prices. Check the physical packs and quantities before confirming exit.
6. Protect the database directory and all backups. Exclude it from version control and web publishing. Use a SQLite-aware online backup procedure or stop the service cleanly before taking a consistent snapshot, and verify recovery.

## State and safeguards

- A shopper can register using 3–40 letters, digits, dots, underscores or hyphens and a 10–128 character password. Usernames are case insensitive. Each registration uses an independent salt and scrypt. Login and logout rotate or revoke the shopper session and clear the local cart. A new device must sign in to retrieve the account’s orders. A previously issued one-time recovery key allows self-service reset. See [recovery and access changes](operations.md#recovery-and-access-changes).
- The shopper cookie lasts 30 days. Staff cookies last eight hours. Staff sign-out clears the server session. Both cookies are scoped to `/api` with SameSite Strict. Merchant mode requires HTTPS. Staff login allows up to ten failed attempts per minute per direct client IP in this process. Behind a proxy this can be a shared address. Configure rate limits for individual clients at the trusted edge.
- There is one active branch per browser session for two hours. An unsuccessful switch leaves it intact. At entry, order creation and resumption, great-circle distance plus the reported location accuracy must fit inside the store radius. The server does not save shoppers' coordinates. GPS can be inaccurate indoors and coordinates can be falsified. When GPS is required the browser watches location while the shop screen is open. It closes the shelf on range or location errors. Monitoring stops on navigation away from shopping. Watch samples stay local. Only the fixes used for entry, checkout and payment launch are sent to the service. Order creation may use a fix up to five seconds old. The browser requests a fresh fix before opening the provider payment sheet. This cannot revoke previously downloaded data or stop an already launched UPI app. Bills remain readable after leaving.
- The browser's cart is tentative. On checkout the server checks each price, validates unique barcodes, calculates totals, freezes product and commission details and reserves the packs for 15 minutes. Retries with the same shopper, request ID and basket return the existing order. A changed basket needs a new ID. When the provider is in use, the order is persisted after the provider returns a verified order ID. A timeout before persistence can leave an unused upstream order, which staff should reconcile. No checkout ID is exposed to the shopper until persistence succeeds.
- An eligible verified capture unlocks a random 96-bit exit code. Cancelled, refund-pending and refunded bills cannot authorise exit. Receipt inspection checks the staff role and branch. Confirmation consumes the code in a SQLite transaction and records the checker and timestamp. A second attempt returns a conflict. A receipt image alone does not authorise release.
- The service assumes a single Node process with local SQLite storage. Limit public access, requests and payloads at the edge. Before wider deployment, establish monitoring, staff credential recovery, retention and deletion policies, exception handling, audit retention and payment reconciliation. Order records currently persist beyond the browser's access period. Review the [QA gates](qa.md) before field use.
