# Marketplace checkout design and delivery plan

A shopper with a SwiftCart account chooses a participating branch, scans two packs, pays once and shows one bill. A branch employee compares the packs to the server’s paid record before releasing the shopper. The platform routes the mart’s share to that branch’s verified linked account. Every participating mart must supply its catalogue, prices, geofence, operators and payment onboarding.

## Work and acceptance criteria

Use a feature branch per independently reviewable change. This vertical slice is `feature/marketplace-checkout`, based on `feature/scan-to-cart` (fab937c). Keep the scan changes when merging. Run the server, contract and browser suites on the combined branch. Keep production switches and secrets outside Git.

| Task | Boundary | Acceptance check |
| --- | --- | --- |
| M1 | Shopper identity | Register, sign out and sign back in on another device. Recover only this account’s bills. Guest demo and staff sessions stay separate. |
| M2 | Mart directory and visit | Select a listed branch or scan its entrance QR. Enforce the branch radius when required. A switch requires confirmation if the cart contains goods. |
| M3 | Shelf labels and offers | Admin prints a branch-specific item or offer QR. Item scans add one. Scanning the same offer twice never adds a second pack. Reject foreign, withdrawn and expired offers. |
| M4 | Order and payment | Freeze current prices, quantities, offer and branch. One platform order carries the net amount to the linked retailer. Never accept a destination from a shopper or branch admin. |
| M5 | Exit and accounting | One confirmed capture unlocks one exit. Two simultaneous checks can release the goods once. Store admins can track only their own transfers. |
| M6 | Pilot | Rehearse Android camera, GPS, provider test authorisation, failed routing, settlement, reversals, POS stock and tax handling with an enrolled retailer before real money. |

## Screens and example

1. **Choose your mart** shows account access, branch names, addresses, search and entrance scanning. The guest shortcut is for the demo. Registered shoppers can retrieve bills across devices.
2. **Shop** shows the current branch. Use the rear camera to read a retail barcode, item QR or offer QR. A typed code is the fallback. The cart shows the latest pack, quantity, offer and total. Scan the next item or pay.
3. **Review and pay** shows the server-priced lines. Example at FreshMart, bananas ₹48 and milk ₹32 cost ₹80. The banana offer lowers that pack to ₹40. The shopper pays ₹72 for two packs.
4. **Paid bill** shows both packs and a single-use QR. Pending payments have no exit code. **Exit staff** inspect branch, count and quantities, then confirm once. A mismatch goes to a staffed desk.
5. **Store admin** edits the product and optional lower offer price, code and expiry. Print the two shelf labels. Check the transfer report separately from customer payment and exit.

## Service boundaries and data flow

One Node service hosts the following modules. A single database transaction can commit local records together. A separate worker process can run the reconciliation command on a schedule. The web clients can be deployed together or separately behind a same-origin API proxy.

```mermaid
flowchart LR
  Phone[Shopper web app] -->|cookie and HTTPS| Identity[Sessions and directory]
  Phone -->|branch and position| Shelf[Visit and catalogue]
  Shelf -->|packs and offers| Phone
  Admin[Branch admin] -->|catalogue edits| Shelf
  Phone -->|items and expected prices| Orders[Orders and bills]
  Orders -->|platform order and linked transfer| PSP[Razorpay Route]
  Phone -->|hosted UPI approval| PSP
  PSP -->|signed capture| Orders
  Orders -->|capture lookup| PSP
  PSP -->|linked settlement| Mart[Retailer account]
  Guard[Exit terminal] -->|inspect then consume token| Orders
  Worker[Reconciliation CLI] -->|read transfers| PSP
  Worker --> Ledger[(Order routes)]
  Orders --> Ledger
  Ledger -->|branch report| Admin
  Identity --> SQL[(SQLite)]
  Shelf --> SQL
  Orders --> SQL
```

| Direction | Interface and trust boundary | Failure behaviour |
| --- | --- | --- |
| Inbound shopper | Session and account cookies, branch selection, coordinates, barcodes, quantities and expected unit prices | Validate on the server. Require current visit and matching catalogue at checkout. Client GPS can be spoofed. |
| Local scanner | Barcode or `SC1:ITEM:BRANCH:BARCODE` or `SC1:OFFER:BRANCH:BARCODE:CODE` | Never navigate to scanned URLs. No image upload or per-scan call. Apply a public offer to every unit on one line. If the line is absent, add one unit. |
| Inbound staff | Separate role cookie for catalogue, branch reports and single-use exit | Derive the branch from staff credentials. No payment routing configuration from this UI. |
| Outbound platform | Create one INR order with one linked-account transfer. Hosted checkout handles UPI credentials. | Missing mapping blocks new orders. Preserve the original order and destination for reconciliation. Never initiate another transfer on a status check. |
| Inbound provider | Signed raw webhook or authenticated payment lookup | Match provider order, amount, currency, UPI method and capture state. Repeated capture cannot mint another exit or transfer. |
| Outbound reconciliation | Query transfers for each captured payment and compare source, amount and recipient with the frozen route | Keep exceptions visible. A successful exit does not imply bank settlement. Investigate missing, failed or reversed transfers with the provider. |

## Cost and commercial assumptions

At the default 0% commission the whole price is allocated to the mart. [Platform operations](operations.md) adds per-branch commissions, refund controls and stock holds. The platform needs a provider agreement covering fees and balances. Confirm marketplace eligibility, linked account verification, settlement timing and who bears charges before enabling payments. The app never uses a personal UPI account as an intermediary.

| Cost | Planning basis in INR | When incurred |
| --- | --- | --- |
| Local demo, scanner, QR labels, SQLite | ₹0 incremental cloud or gateway spend assumed on an existing development machine | Development |
| Pilot hosting, backups and monitoring | Example monthly allowances of ₹1,500 + ₹500 + ₹500 = ₹2,500 | Monthly, replace with vendor quotes |
| Domain, TLS, device, printing and store network | Use actual annual domain cost divided by 12, certificate terms, hardware quotes and label counts | Setup and renewals |
| Collection, routing, taxes, refund and dispute costs | Provider quote per successful payment, transfer and exception. Confirm GST and who absorbs each charge. | Variable |
| Engineering and operations | Design, integration, POS onboarding, staff training, Android QA, support, security and legal review hours × agreed rates | Setup and ongoing |
| Identity and fraud | No SMS service in this build. Budget recovery, verification, abuse prevention and audits before launch. | Pilot and ongoing |

For 1,000 purchases at ₹300, gross captured volume is ₹300,000. At the default zero commission, the mart allocation is ₹300,000 before refunds. At 2.50% it becomes ₹292,500 and the platform allocation is ₹7,500 before costs. For sensitivity only, a hypothetical combined 1% transaction charge costs ₹3,000. With the example ₹2,500 fixed allowance that is ₹5.50 per purchase before taxes, labour and exceptions. These numbers are planning scenarios, not a provider tariff. No paid infrastructure or transfer is required for local tests.

## Operational limits

SQLite WAL and one app process suit an isolated pilot. Before horizontal scaling move order creation and idempotency to durable jobs and a shared transactional database. A crash after upstream order creation and before local commit needs reconciliation by receipt. Monitor unresolved orders, missing routes, held and reversed transfers, exit mismatches and p95 scan-to-cart time. Never record raw QR tokens, credentials or shopper coordinates in logs. Back up the database before upgrading, test restoration in isolation, and keep old receipts accessible. Plan support for lost recovery keys, retention, disputes and returns after exit before launch.
