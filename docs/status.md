# SwiftCart progress report

See the [authenticated platform report](../specs/004-supabase-platform/tasks.md) for Supabase, the Kolkata workflow and current acceptance status. The sections below track the earlier SQLite pilot.

**17 December 2026 · Ready for a local demonstration.** Seven of the eight [planned milestones](plan.md) have been implemented for the demo. The remaining milestone covers a real store pilot. It includes several independent decisions, so the milestone count cannot predict launch readiness or the time left.

## Store pilot update

[Tasks and evidence](../specs/003-store-pilot/tasks.md) · [Deployment procedure](pilot.md) · [Retailer contract](../specs/003-store-pilot/contracts/README.md)

| Workstream | Completed and verified here | Still requires external access |
| --- | --- | --- |
| Android | Phone check screen, real decoder on generated frames, inside, outside, imprecise and permission-denied paths, redacted export | Physical Android handset, actual indoor readings and printed codes |
| Razorpay | Read-only account checker, held and mismatched account tests, signed callback tests | Merchant test credentials, verified Route account and public webhook delivery |
| Settlement and refunds | Missed capture recovery, refund replay protection, reversal and external refund review with simulated provider responses | Specific authorised transaction and bank evidence |
| Retailer POS | Authenticated JSON API, file bridge, isolated cursors, replay protection and inventory updates over local HTTPS | Real retailer vendor mapping and till acceptance |
| Deployment | Docker database persistence, TLS with a local CA, app health, worker and verified backup restore | Target host, production DNS, secrets, monitoring and launch sign-off |

## Six requested features

[Spec Kit plan](../specs/002-platform-operations/plan.md) · [18 tasks](../specs/002-platform-operations/tasks.md) · [Operating guide](operations.md) · [Automated checks](qa.md#operations-checks)

| Feature | Local status | What was verified | Before a store pilot |
| --- | --- | --- | --- |
| 1. Platform dashboard | Passed | Isolated role, activity and sales totals. Suspending a branch blocks new visits and checkout. | Assign named operators and review access. |
| 2. Mart onboarding | Passed | A retailer applied, received approval and added milk at ₹36. A simulated camera added the correct pack and the new checker confirmed exit. | Verify business ownership and enrol each linked account. |
| 3. Commission and settlements | Offline tests passed | ₹72 at 2.50% splits into ₹1.80 and ₹70.20. A later rate edit preserves the original statement. The transfer check uses the mart amount. | Verify funds, fees and tax treatment in the provider test environment. |
| 4. Cancellation and refunds | Offline tests passed | A request blocks exit. A late payment requires review. A lost refund response and later lookup produced only one submission. | Confirm full refunds, Route reversals and exceptions with the processor. Partial and post-exit returns require the returns desk. |
| 5. Inventory | Passed | One of two orders got the last pack. Expiry, cancellation and a confirmed refund restore each reservation once. | Count each pack and integrate any other point of sale. |
| 6. Security and recovery | Passed | A saved key resets the password once, preserves history and revokes old sessions. Excess guesses are throttled. | Review recovery for lost keys, staff identity, retention and proxy limits. |

## How a purchase works

| Step | Who | What happens | How to tell it worked |
| --- | --- | --- | --- |
| 1. Set up the store | Operator and admin | Register the branch, radius and staff accounts. Load barcodes and prices. Print the entrance QR. | The admin sees only their store’s catalogue. |
| 2. Enter | Shopper | Sign in and select the mart or scan the entrance QR. When GPS is enabled, allow precise location. | The correct store name, address and shelf appear. New sessions start in a searchable directory. The default demo skips GPS. |
| 3. Shop | Shopper | Scan one pack. Check the [cart](screens/cart.png) and tap **Scan next item** to continue. | The latest pack appears first. Each repeat scan adds one to the existing quantity. |
| 4. Check out | Shopper and server | The server verifies the store, location when required, current prices and total. The shopper approves payment. | Changed prices require review. Pending orders have no exit code. Demo payment moves no money. |
| 5. Collect the bill | Shopper | Open the itemised bill in My bills and present its QR. | Signed-in shoppers can retrieve their paid bills from another device. |
| 6. Leave | Exit staff | Scan the bill, match each physical pack and quantity, then confirm. | The first confirmation records exit. A second attempt is rejected. Escalate mismatches to a cashier. |

[Screen guide](design.md#mobile-screen-guide) · [Printable practice codes](demo-codes.pdf) · [Two-device walkthrough](qa.md#two-device-demo)

## Progress against the delivery plan

| Milestone | Status | Delivered | What remains |
| --- | --- | --- | --- |
| 1. Design and research | Done for demo | Shopper, manager and exit flows with eight [screen captures](design.md) | Validate with actual store staff and shoppers. |
| 2. API design | Done | [OpenAPI](openapi.yaml) covers all 25 operations. Swagger UI runs at `/docs/`. | Review integration needs with the retailer. |
| 3. Branch access | Done for demo | Directory, two demo stores, shopper accounts and configurable GPS checks | Survey the branch and measure indoor GPS accuracy. |
| 4. Shopping | Done for demo | Mobile web camera scanner, manual entry, search, quantities and cart recovery | Test physical Android phones and real packaging. |
| 5. Payment and bills | Implemented, simulated | Razorpay integration, signed payment checks, bill history and QR | Test a merchant account, Android UPI handoff, settlement and refunds. |
| 6. Staff | Done for demo | [Account setup](server.md), store signs, catalogue edits and single-use exit verification | Train staff and rehearse exceptions. |
| 7. Automated QA | Done for demo | Build, server, contract and browser checks | Complete [field checks](qa.md#pilot-gates). |
| 8. Controlled pilot | Pending | [Pilot plan](plan.md#delivery-status-and-next-sprint) and acceptance criteria | Select a branch, complete the checks below and obtain merchant approval. |

## Marketplace checkout

[Architecture, service boundaries and cost model](marketplace.md) · [Two-item test](qa.md#two-item-marketplace-purchase) · [Route setup](payments.md)

| Task | Status | Evidence and limits |
| --- | --- | --- |
| Shopper accounts | Passed | Login rotates the session. Bills follow the account across devices. Another shopper cannot read the order. A saved recovery key resets the password and revokes prior sessions. |
| Mart selection | Passed | Choose by area or scan the entrance. The wrong branch’s product QR is rejected. |
| Item and promotion QRs | Passed | Scanning two labels gives ₹80. The offer lowers the total to ₹72. Its second scan leaves two packs. Invalid offers and stale prices are rejected. |
| Platform payment | Offline tests passed | A Route instruction includes one verified destination for the mart’s share. No provider credentials or bank transfer were used. |
| Transfers | Offline tests passed | The job distinguishes pending, processed, held, settled and reversed funds. Amount and recipient mismatches go to review. The admin report is branch-specific. |
| Checkout and exit | Passed in demo | Staff see two paid packs at ₹72. A duplicate exit is rejected. |
| Upgrade | Passed | Prior bills and custom demo prices survive. Removing the sample offer remains effective across restarts. |
| Real-world rollout | Pending | Retailer catalogue integration, Android field tests, Route activation, live reconciliation, refunds, taxes and compliance review. |

## Update • Scan to cart

| Scenario | Result | Verified behaviour |
| --- | --- | --- |
| Scan a product on a phone-sized screen | Passed in Chromium | The camera stops and the cart opens with the pack, branch price, quantity and updated total. |
| Scan the same pack again | Passed | Two banana packs share one line at ₹96. Adding milk brings the FreshMart total to ₹128. Checkout shows the same three packs. |
| Change stores or edit prices | Passed | Milk scans at ₹32 in FreshMart and ₹30 in Daily Mart. The separate shopper app also charges the manager’s updated demo price of ₹33.50. |
| Scan a barcode with leading zeroes | Fixed | The scanner now recognises the store’s `0001234567895` even when the camera reports its 12-digit UPC-A equivalent. |
| Unknown barcode or quantity limit | Passed | The app explains the problem and leaves the basket unchanged. |
| Camera permission denied | Passed | Manual entry adds one pack and opens the same cart. |
| Scan printed packs on Android | Pending | Run the [phone checklist](qa.md#scan-to-cart) with a physical device over HTTPS. |

## Update • One server and separate interfaces

| Component | Status | Evidence |
| --- | --- | --- |
| API-only server | Verified | Serves 25 operations and Swagger without a frontend build. Direct cross-origin browser requests are rejected. |
| Shopper app | Verified | Independent build for shopping and bills. The staff link and staff route are excluded. |
| Staff app | Verified | Independent sign-in and role-based platform, admin or exit view. |
| Shared data | Verified | Admin changed a pack price to ₹33.50. A shopper bought it at that price in demo mode. Staff confirmed the bill and the shopper saw the verified exit. |
| Additional clients | Supported by contract | [Client integration guide](clients.md) covers the shared TypeScript client and API. Native Android and production hosting remain future work. |

## Issues resolved

| Issue | Change | Verification |
| --- | --- | --- |
| A simulated camera missed an exit QR | Increased QR size to 198 pixels and the white border to four modules. | Four consecutive mobile checkout and replay runs passed, followed by the complete suite. |
| An old pending order has no stock reservation | Close it on upgrade and review any late capture. | Upgrade and restart tests preserve paid bills and new counts. |
| Swagger rejected a product response description | Corrected YAML parsing of the description. | Schema validation compares the specification with the registered routes. |
| Checkout stalled during location monitoring | Pause the location watch during requests. Allow a fix up to five seconds old for checkout and request a fresh fix before payment. | Browser test covers leaving, rejoining with the cart and rejecting payment outside the store. |
| A catalogue refresh hid a price-change alert | Preserve the warning while refreshing the shelf. | A manager changes the price and the shopper sees the warning and revised total. |
| Staff and shopper times differed | Display payment time in Indian Standard Time on both screens. | Reviewed the [shopper bill](screens/bill.png) and [exit screen](screens/verify.png) for the same transaction. |

## Next decisions

| Sequence | Owner | Evidence needed before a live trial |
| --- | --- | --- |
| 1 | Store partner | One participating branch, its coordinates, sample barcodes and tax-inclusive prices from the point-of-sale system |
| 2 | Engineering and store staff | HTTPS test deployment, physical Android scans, entrance and exit tests, indoor location measurements and a fallback cashier process |
| 3 | Payments and finance | [Merchant test setup](payments.md), verified payment notifications, reconciliation, refunds, inventory updates and GST invoice review |
| 4 | Operations and store lead | Security, privacy, backup and recovery review, then approval for a limited trial. Measure checkout time and exit wait against a normal lane. |

The [Paperclip package](paperclip.md) contains six roles and eight tasks. Its import schema was checked. Codex agents performed the development work. No live Paperclip instance was started.

## Verification run on 17 December 2026

| Check | Result | Scope |
| --- | --- | --- |
| `npm run build` | Passed | TypeScript and production build with two non-blocking Lucide module directive warnings |
| `npm test` | 38 of 38 passed | 10 API, 5 marketplace, 8 operations, 7 payment adapter, 5 pilot, 2 POS and 1 contract test |
| `npm run test:browser` | 19 of 19 passed | Seventeen combined demo checks plus two API-only and independent client checks |
| `npm run test:deploy` | Passed | Local sandbox fixture, HTTPS and POS sync, non-root service, worker startup, app restart and verified restore. No provider account was used. |
| Practice sheet from the previous sprint | Passed in Chromium | All four QR images from page 2 of the generated PDF opened FreshMart and moved the basket from ₹48 to ₹80 to ₹72 against the upgraded demo database. |
| Physical store trial | Pending | Camera input, GPS and provider responses were simulated. No bank transfer or queue-time measurement took place. |
