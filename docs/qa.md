# Release checks

Run `node --test tests/api.test.js` from the repository root after installing dependencies. This exercises HTTP routes against disposable SQLite databases, including non-demo paths with a fake Razorpay transport. It makes no bank requests. Run the broader checks listed in the README before handoff.

## Device and deployment evidence

Use [the field guide](pilot.md#physical-android-acceptance) for real phones. The [browser tests](../tests/device.spec.js) simulate camera frames and GPS via a Pixel 7 browser profile. Run `node --test tests/pilot.test.js tests/pos.test.js` for the account, webhook, worker and inventory tests. The separate [deployment rehearsal](pilot.md#rehearse-without-a-merchant-account) uses local HTTPS and temporary storage. These checks cannot establish real settlement or merchant acceptance.

## Operations checks

Run `node --test tests/operations.test.js` for the server cases and `npm run verify` for the complete release suite including [browser workflows](../tests/operations.spec.js). Follow the [screen walkthrough](operations.md) on an isolated demo. In an authorised merchant test environment repeat these checks with verified sample data.

| Scenario | Required evidence |
| --- | --- |
| Approval and permissions | Approve a pending application, log in with the manager account, add a pack and provision a checker. Verify a shopper scan uses this mart’s price. A manager cannot approve a branch. |
| Commission | Compare the captured total, frozen fee and net amount. Edit the rate and check the old statement. Compare test Route records to the expected net transfer. |
| Inventory | Race two shoppers for a single pack, try a stale stock edit and check release after expiry. Reopen the database and verify persistence. |
| Cancellation and refund | Cancel before capture. Submit a delayed confirmation. Check that exit stays blocked. Lose a refund response, reconcile by receipt and verify one submission, one release and the linked reversal. |
| Recovery | Save a key, reset on another device and verify that old sessions, password and key no longer work. Sign in to retrieve the original history. |

## Two-item marketplace purchase

Run `npm run verify` to rebuild all three interfaces and run the automated tests. The [marketplace browser walkthrough](../tests/marketplace.spec.js) feeds actual QR images rendered by the admin screen through a simulated video stream. The [server checks](../tests/marketplace.test.js) exercise account privacy, price tampering, routing, reconciliation and a legacy database upgrade. The provider transport is a fixture.

| Action | Expected outcome |
| --- | --- |
| Use a fresh demo, page 2 of the [practice sheet](demo-codes.pdf), a shopper phone and a staff device. Register and select FreshMart by QR. | The phone opens the FreshMart shelf. A different store’s item QR is refused. |
| Scan one banana item QR and one milk item QR. Scan the banana offer twice. | The total changes from ₹48 to ₹80 to ₹72 and stays there. Reload and verify two packs. |
| Simulate payment. Open the FreshMart admin transfer report, then sign out and switch to exit staff. | The report shows ₹72 as simulated. The bill has ₹40 bananas and ₹32 milk. |
| Scan the bill at the exit, compare both physical packs and confirm once. Sign back in on another shopper device. | The shopper can recover the receipt. The same exit code cannot be used again. |
| In the provider test environment, verify the platform’s capture and the branch destination. Run `npm run reconcile` twice. | No second transfer. Confirm amount, recipient and actual settlement status in the provider dashboard. Document any discrepancy before release. |

## Scan to cart

Start with an empty FreshMart basket. Use the [practice barcodes](demo-codes.pdf) on a second screen or printed sheet. On a phone the cart should open after every successful scan. On desktop check the cart at the right.

| Action | Expected basket | Total |
| --- | --- | --- |
| Tap **Scan item** and hold `2000000000015` in view. | One Robusta Banana pack at ₹48. The camera stops after a single read. | ₹48 |
| Tap **Scan next item** and scan the same code. | One line with quantity 2. | ₹96 |
| Tap **Scan next item** and scan `2000000000022`. | Fresh Milk at ₹32 appears first. Both banana packs remain. The cart shows 3 packs. | ₹128 |
| Enter an unknown barcode such as `2000000000992`. | The app reports an unknown barcode. Both lines and their quantities stay unchanged. | ₹128 |
| Open the cart and tap **Proceed to pay**. | The server returns the same quantities, unit prices and line totals. | ₹128 |

Run `npm run test:browser` to reproduce these checks in Chromium. [The camera fixture](../tests/camera.js) streams generated barcode images through the browser video element and ZXing decoder, including the unknown code. [Shopper tests](../tests/shopping.spec.js) inspect the cart after each scan, including repeat scans, a zero-prefixed EAN-13, different branch prices, camera denial and the 99-pack limit. [Separate client tests](../tests/clients.spec.js) scan a pack after a manager changes its price and follow that amount through payment and exit. Physical camera checks still require a phone.

## Two-device demo

Use a fresh demo database, an Android phone in Chrome, and a second device for staff. Use separate browser profiles. Serve over HTTPS when accessing from a phone. The demo skips the physical location requirement. Its receipts cannot prove a real purchase.

| Exercise | Expected result |
| --- | --- |
| Sign in as `admin` (demo password `swiftcart`). Display the entrance QR. On the phone change store by QR or enter `FRESH`. | The shopper sees the same branch and current active products. No admin controls appear in the shopper session. |
| As admin add a test pack with EAN-13 `0001234567895` at ₹12.50. Refresh the shopper catalogue and scan its printed barcode twice. Reduce the quantity once. Try an unknown barcode and deny camera access, then type the original code. | Each intentional scan adds one. The total goes from ₹25 to ₹12.50 and back to ₹25. A failed read adds nothing. Leading zeroes are preserved. |
| Abandon a store change. Then switch to `DAILY` and compare `2000000000015` (Robusta Banana). | Cancelling preserves the basket. Completing a switch separates the baskets and shows ₹54 in Daily Mart instead of ₹48 in FreshMart. |
| Return to `FRESH`, add the pack, then change its price on the staff device. Attempt checkout from the old basket. | Stale prices are rejected. Review the refreshed price before retrying. |
| Complete simulated payment. Reload and reopen the bill. Print it. | Store, payment reference, timestamp, quantities, total and QR are legible. The bill is labelled as simulated. No other guest can read it. |
| Sign out of admin and sign in as `exit2` for `DAILY`. Scan the bill, then retry with `exit` for `FRESH`. | Only the correct branch can view the bill. Inspection alone leaves it available. Compare every pack and quantity before confirming. |
| Confirm once, then scan the same code again. Refresh the shopper bill. | Only the first confirmation succeeds. Both sides show that the bill has already been used. |

## Pilot gates

Use an isolated merchant test environment with demo disabled. Record device, browser, build, branch, timing and outcome for each run. Redact payment references, location, cookies, tokens and QR images from shared logs.

- **Location.** Test inside and outside the configured radius, with permissions denied and with poor indoor accuracy. Walk out after entering, then try checkout. Wait past visit expiry and retry. Require re-entry or a cashier when access cannot be verified.
- **Camera and layout.** Test printed QR and EAN-13 in bright and dim light. Stop scanning mid-read, background and resume, and check that the camera indicator turns off. Try keyboard-only navigation, screen reader, mobile landscape and enlarged text. Totals and controls should stay visible.
- **Payment recovery.** Test a cancelled checkout, interrupted browser return, lost network, failed payment, delayed capture, repeated webhook and repeated order submission. An unconfirmed order must never produce an exit code. A successful capture must produce one bill with the original amount. Reconcile against the provider dashboard before enabling funds.
- **Exit and exceptions.** Try the same code on two terminals at once. Only one can release the goods. For a mismatch, unavailable network, missing bill or unresolved payment, stop and escalate to the manager. Do not accept screenshots or ask the customer to pay again before reconciliation.
- **Operations.** Confirm every catalogue price against the POS, train operators on exceptions, and agree on refunds, required tax-invoice fields, retention and access controls with the merchant. Record pilot metrics from [the delivery plan](plan.md).

These are acceptance checks to run before release. Automated results alone cannot establish indoor GPS accuracy, physical scan reliability, payment settlement or compliance.
