# SwiftCart progress report

**16 December 2026 · Ready for a local demonstration.** Seven of the eight [planned milestones](plan.md) have been implemented for the demo. The remaining milestone covers a real store pilot. It includes several independent decisions, so the milestone count cannot predict launch readiness or the time left.

## How a purchase works

| Step | Who | What happens | How to tell it worked |
| --- | --- | --- | --- |
| 1. Set up the store | Operator and admin | Register the branch, radius and staff accounts. Load barcodes and prices. Print the entrance QR. | The admin sees only their store’s catalogue. |
| 2. Enter | Shopper | Scan the entrance QR or type the code. When GPS is enabled, allow precise location. | The correct store name, address and shelf appear. The default demo starts inside FreshMart and skips GPS. |
| 3. Shop | Shopper | Scan each pack or type its barcode. Adjust quantities and review the total. | A banana pack costs ₹48 at FreshMart and ₹54 at Daily Mart. Switching stores asks before clearing items. |
| 4. Check out | Shopper and server | The server verifies the store, location when required, current prices and total. The shopper approves payment. | Changed prices require review. Pending orders have no exit code. Demo payment moves no money. |
| 5. Collect the bill | Shopper | Open the itemised bill in My bills and present its QR. | A confirmed order has a printable bill in the same browser. |
| 6. Leave | Exit staff | Scan the bill, match each physical pack and quantity, then confirm. | The first confirmation records exit. A second attempt is rejected. Escalate mismatches to a cashier. |

[Screen guide](design.md#mobile-screen-guide) · [Printable practice codes](demo-codes.pdf) · [Two-device walkthrough](qa.md#two-device-demo)

## Progress against the delivery plan

| Milestone | Status | Delivered | What remains |
| --- | --- | --- | --- |
| 1. Design and research | Done for demo | Shopper, manager and exit flows with six [screen captures](design.md) | Validate with actual store staff and shoppers. |
| 2. API design | Done | [OpenAPI](openapi.yaml) covers all 10 operations. Swagger UI runs at `/docs/`. | Review integration needs with the retailer. |
| 3. Branch access | Done for demo | Two stores, separate prices, guest sessions and configurable GPS checks | Survey the branch and measure indoor GPS accuracy. |
| 4. Shopping | Done for demo | Mobile web camera scanner, manual entry, search, quantities and cart recovery | Test physical Android phones and real packaging. |
| 5. Payment and bills | Implemented, simulated | Razorpay integration, signed payment checks, bill history and QR | Test a merchant account, Android UPI handoff, settlement and refunds. |
| 6. Staff | Done for demo | [Account setup](server.md), store signs, catalogue edits and single-use exit verification | Train staff and rehearse exceptions. |
| 7. Automated QA | Done for demo | Build, server, contract and browser checks | Complete [field checks](qa.md#pilot-gates). |
| 8. Controlled pilot | Pending | [Pilot plan](plan.md#delivery-status-and-next-sprint) and acceptance criteria | Select a branch, complete the checks below and obtain merchant approval. |

## Update • One server and separate interfaces

| Component | Status | Evidence |
| --- | --- | --- |
| API-only server | Verified | Serves 10 operations and Swagger without a frontend build. Direct cross-origin browser requests are rejected. |
| Shopper app | Verified | Independent build for shopping and bills. The staff link and staff route are excluded. |
| Staff app | Verified | Independent sign-in and role-based admin or exit view. |
| Shared data | Verified | Admin changed a pack price to ₹33.50. A shopper bought it at that price in demo mode. Staff confirmed the bill and the shopper saw the verified exit. |
| Additional clients | Supported by contract | [Client integration guide](clients.md) covers the shared TypeScript client and API. Native Android and production hosting remain future work. |

## Issues resolved

| Issue | Change | Verification |
| --- | --- | --- |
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

## Verification run on 16 December 2026

| Check | Result | Scope |
| --- | --- | --- |
| `npm run build` | Passed | TypeScript and production build with two non-blocking Lucide module directive warnings |
| `npm test` | 18 of 18 passed | 10 API, 7 payment adapter and 1 contract test |
| `npm run test:browser` | 8 of 8 passed | Six combined demo checks plus two API-only and independent client checks |
| Physical store trial | Pending | Camera input, GPS and provider responses were simulated. No bank transfer or queue-time measurement took place. |
