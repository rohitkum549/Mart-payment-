# Operating a participating mart

[Specification](../specs/002-platform-operations/spec.md) · [Architecture](../specs/002-platform-operations/plan.md) · [Tasks](../specs/002-platform-operations/tasks.md) · [Ten new API operations](../specs/002-platform-operations/contracts/README.md) · [Swagger](openapi.yaml)

Use Node 24.11 or later. Run `npm ci`, `npm run build` and `SWIFTCART_DB=:memory: npm start`. The disposable demo starts with two fictional stores. Restarting discards all changes. Open `/` as the shopper and `/#staff` in another browser profile. Separate profiles prevent staff cookies from replacing each other. The demo uses simulated payments.

## Access and screens

| Person | Entry | Permitted work |
| --- | --- | --- |
| Retailer | Staff → [Register a mart or track application](screens/apply.png) | Apply, save the private receipt and check the decision |
| Platform operator | Staff → [Platform dashboard](screens/platform.png) | Review applications, suspend or reopen marts, set rates and inspect sales, open cases and the latest 40 activity entries |
| Manager | Staff → FRESH admin → [Inventory](screens/inventory.png), [Refunds](screens/refunds.png) or Exit team | Maintain this branch’s shelf, packs and exit logins. Resolve returns and inspect Mart transfers. |
| Shopper | Shop → My account or My bills | Save a recovery key, cancel an unpaid checkout or [request a full refund](screens/refund-request.png) before exit |
| Checker | Staff → FRESH exit | Inspect the paid bill, compare the physical packs and confirm once for that branch |

Demo shortcuts use `operator`, `admin` and `exit` with password `swiftcart`. DAILY uses `admin2` and `exit2`. Never deploy demo mode for real sales. A branch login cannot become a platform operator by selecting that option. The two credential stores and session tables are separate.

## Take the first sale

1. Apply with an unused branch code, name, address, surveyed latitude, longitude, radius of 1–1,000 metres, contact email and manager credentials. Choose a 12–128 character password. Keep the private receipt. Anyone with it can read the code, decision and reason. Redact receipt paths in access logs. The email is a contact field. There is no automated identity or email verification.
2. In a separate profile open **Platform dashboard → Applications**. Verify authority to operate the mart and the beneficiary independently. Approve or give a rejection reason. Approval creates the branch and manager in one transaction. A conflict leaves the application pending. Rejection creates neither. The application’s password hash is cleared after a decision.
3. Use **Marts** to set commission or suspend a mart. Suspension removes it from discovery and blocks new entry and checkout. Old paid bills can still be checked. Already launched payment sheets may still capture. The operator can reopen the branch by clearing the checkbox and saving.
4. With the credentials from the approved application, sign in as manager. Add a product such as milk with barcode `2000000000022`, pack 500 ml and price ₹36. Check **Inventory**, enter a reason and save the available pack count. Use **Exit team** to create a distinct checker login. Print the entrance and product labels.
5. As shopper, choose that branch, allow location and camera as required and scan the milk. The price should be ₹36 even though the same barcode at FreshMart is ₹32. Check the cart, simulate payment and show the QR to the checker. Compare physical packs to the server record and confirm once. Reject a repeated code.

## Commission and settlements

The default fee is 0%. The server accepts 0–9,999 basis points and rounds the fee to the nearest paise, half up. It rejects a zero mart allocation. Terms are frozen when checkout starts. Later policy changes affect future orders. The linked account comes from server configuration. No phone, label or mart manager supplies it.

| Example | Shopper pays | Platform commission | Mart allocation |
| --- | ---: | ---: | ---: |
| Two packs with SAVE8 at 2.50% | ₹72.00 | ₹1.80 | ₹70.20 |
| The same packs without the offer at 2.50% | ₹80.00 | ₹2.00 | ₹78.00 |

These allocations precede processor fees, GST, refunds and disputes. **Sales after refunds** and commission exclude completed refunds. An open case still counts until confirmed. The order count includes all captures. The manager’s latest 50 transfers show original amounts and refund state. Run the [read-only transfer check](payments.md#reconcile-transfers) against the original provider account. It compares the recipient and net amount and records provider status. Check that refund reversals reach the provider and reconcile the bank independently.

## Stock and cancellations

- The cart does not hold goods. A checkout reserves packs for 15 minutes in the same local transaction as order creation. A retry of the same order cannot reserve twice. The API sweeps expired holds on incoming requests and before recording a capture.
- **Available packs** excludes reserved units. Count only sellable, unreserved stock. A stale edit receives HTTP 409. Refresh, recount and resubmit with a reason. Catalogue edits leave counts intact. If another till sells the same packs, validate the [POS exchange](../specs/003-store-pilot/contracts/README.md) and agree on cross-lane reservations before relying on these counts.
- **Cancel order** requires confirmation. Cancellation or expiry releases the packs once. Check status before cancelling if the account was debited. Closing a local order cannot revoke an external UPI sheet. A capture received after cancellation or expiry opens a mandatory refund case and never authorises exit.
- A paid order consumes its reservation. Staff should hold returned packs separately until the refund completes. The service restores each reserved unit once. Adjust damaged or unsellable goods before putting them back on sale.

## Refund desk

| State | Action and effect |
| --- | --- |
| Paid, before exit | Shopper opens **My bills → Request refund**, supplies a reason and gives the goods to staff. Only the owner can request it. |
| Requested | Exit checks fail, including old screenshots. The manager compares the return with the bill. Decline with a reason to restore eligibility or approve a full refund. A late capture cannot be declined. |
| Processing | The server committed an attempt before contacting the provider. Use the status check to look up the original receipt. A repeated approval is refused. |
| Review | A timeout, unexpected amount, missing receipt or failed result requires provider investigation. Keep the goods with staff. Check status after investigating. Never start a second refund from an uncertain response. |
| Refunded | Confirm the refund reference and transfer reversal separately. The bill remains in history, with exit permanently blocked. |
| Exited or legacy paid | Refer to the retailer’s returns desk. Post-exit returns and partial refunds are outside this workflow. |

Demo approval is simulated. Merchant refund submission and lookup are disabled by default. The API returns 503 on approval or lookup while disabled. The shopper can still report the issue and the manager can see it. Enable `SWIFTCART_REFUNDS=1` only in an authorised environment after configuring [Razorpay Route](payments.md). First validate in merchant test mode. The adapter submits the gross amount, the order UUID as receipt and `reverse_all: true`. Confirm reversal support, provider response fields, receipt matching and sufficient balances. A status check only reads refunds. It accepts a single matching receipt, payment ID, INR amount and refund ID. A processed result completes the case. A failed or missing provider refund needs manual reconciliation. The server has no automated retry or manual override that marks money returned without evidence.

## Recovery and access changes

While signed in, choose **My account → Create recovery key**, confirm your current password and store the key privately in a password manager. If you forget the password, use **Shopper sign in → Forgot password?** with the username, key and new password. Save the replacement key and sign in again. A reset revokes all shopper sessions and preserves bill history. Reissuing the key invalidates the old one. Only its digest is stored. Without the password or a previously saved key there is no self-service reset.

Passwords use salted scrypt. Sensitive requests are throttled per direct client IP and operation group, with ten unsuccessful recovery attempts per minute per process. Use trusted edge controls in front of a shared proxy. Staff access can be rotated or revoked through the [CLI](server.md). To bootstrap a platform operator, select the merchant test database and public key as described there. Supply a distinct 12–128 character password via the secret environment variable `SWIFTCART_PASSWORD`. Run `node server/provision.js platform ops_user` and clear the variable. Repeating the command rotates the password and revokes sessions. Use `node server/provision.js revoke-platform ops_user` to remove access. Select **Platform operator** when signing in.

## Upgrade and cost checks

Back up SQLite with its online backup API, rehearse restoration on a copy and reconcile unpaid checkouts before upgrading. Use one Node service per database. Startup adds tables without replacing branch, account or order records. Unreserved old pending orders close. A later capture goes to review. Old paid bills still work at exit. New and migrated demo packs start at 100. Merchant packs start at zero unless an opening count was supplied for a new product in the CLI import. Reopening the database preserves recorded counts. Before reverting the application, stop writes and reconcile any new captures, refunds and stock movements against the backup. Older code cannot enforce these rules.

Local testing requires no paid provider, messaging service or additional infrastructure. The [deployment guide](pilot.md) covers the scheduled worker, [POS feed](../specs/003-store-pilot/contracts/README.md), phone tests and verified backups. The [cost worksheet](marketplace.md) covers deployment, engineering and per-transaction sensitivity. Obtain quotes for Route, reversal charges, taxes, support and POS integration. Real Android camera and indoor GPS tests, merchant sandbox acceptance, data retention, identity verification, staff training and a security review remain [pilot gates](qa.md#pilot-gates).
