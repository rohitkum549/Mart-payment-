# SwiftCart • product design

## Goal

A shopper in an enrolled Indian supermarket scans packaged groceries on Android, reviews the store's own prices, pays once, and shows an itemised bill at one staffed exit. Start with a responsive website for Chrome on Android. A printed QR and the same URL on a staff tablet avoid app installation. Cash, variable-weight goods without a fixed pack barcode, returns and restricted goods stay with the cashier.

## Screens and navigation

Mobile, top to bottom

    SwiftCart                 Bills    Staff
    [store] FreshMart · location    Change
    ┌────────────────────────────────────┐
    │ Scan. Pay. Go.          groceries  │
    │ [Scan item] [Enter barcode]        │
    └────────────────────────────────────┘
    Store catalogue           search
    All items | Fruits | Dairy | ...  →
    [photo]     [photo]
    name        name
    pack        pack
    ₹price [+]  ₹price [+]
    ─── sticky cart · count · ₹total ───
            ↓
    quantities ± / remove · total incl. tax
            ↓
    review → UPI → payment status → itemised bill + QR
            ↓
    exit staff looks up QR → matches goods → checks out once

Desktop uses the same hierarchy with a four-column shelf and a sticky basket to the right. Forest green, lime scan action, white cards, dark type. Keep the camera optional, use plain-language failures, keyboard-operable controls and visible totals. Items can be found by barcode, name or category. History is accessible without location so a shopper can recover a bill. A first visit opens the mart directory. Merchant mode requires a shopper account, an enrolled branch and a location check.

- Entry / change. Choose the branch by name or address, scan the entrance QR or type the displayed code. Request location for store entry, local range monitoring during shopping and checkout. A failed switch preserves the old cart. Warn before abandoning items.
- Scan. Stop the rear camera on the first read. Add one pack at the current branch price. Open the basket on phones and update the side panel on desktop. Place the latest pack first with its quantity, unit price and line total. **Scan next item** starts a new scan. A second scan of the same pack increases its quantity on the existing line.
- Offer QR. A public offer applies to all packs on its product line. Create the first pack if necessary. Rescanning the offer never increments quantity. A second item QR still adds one unit. The branch and server-side catalogue determine the offer and expiry.
- Barcode lookup. Match the exact code first. If the camera reports UPC-A and the code has no match, try its equivalent EAN-13 with one leading zero. Preserve typed codes exactly. An unknown barcode or a basket limit leaves quantities unchanged and displays the reason.
- Checkout. The server checks prices and location again. Show the final amount before authorising. Never ask for a UPI PIN in this app. Keep pending payments recoverable after reload. Separate simulated success from bank-confirmed payment.
- Bill. Show store, time, payment reference, line items, total and a random QR with a text fallback. Refresh status after exit. A shopper can print the bill.
- Staff portal. Store-scoped login. Admin sees entrance signage and editable product list. Exit operator scans a bill, counts physical packs against each line, then explicitly confirms. Show a clear stop on wrong store, unpaid or previously used bills.

## Onboarding and trust

The platform operator verifies the retailer, branch address, settlement account and store coordinates before provisioning a branch and individual staff credentials. A public application grants no login until the platform approves it. See the [operations screens](operations.md#access-and-screens). Manager prints entrance signage, loads barcodes with tax-inclusive prices and tests one basket with the exit operator. Shoppers register with a username and password. Their bills follow the account across devices. Demo guests should save receipts before signing in or clearing site data.

The store QR identifies a branch. The server supplies the linked payment account from operator configuration. Browser GPS is a convenience check and can be spoofed. Keep physical staff inspection. Store, prices, totals, receipt status and staff permissions are server-owned. Only enrolled stores have catalogues. Never infer prices from a barcode alone.

## Mobile screen guide

These are captures from an isolated demonstration. The exit code in this example has already been consumed. Use the [printable sample codes](demo-codes.pdf) for an interactive rehearsal.

| Mart directory | Shop | Review |
| --- | --- | --- |
| ![Choose a mart](screens/directory.png) | ![Shop at FreshMart](screens/shop.png) | ![Two packs after applying the QR offer](screens/cart.png) |

| Payment | Bill | Staff check |
| --- | --- | --- |
| ![Confirm a simulated UPI payment](screens/checkout.png) | ![Paid bill and exit QR](screens/bill.png) | ![Staff check two items](screens/verify.png) |

[Store administration](screens/admin.png) · [Printable shelf labels in the admin portal](screens/shelf.png)

## Payment and release sequence

```mermaid
sequenceDiagram
  participant S as Shopper
  participant A as SwiftCart API
  participant P as Payment provider
  participant E as Exit operator
  S->>A: GET session
  S->>A: POST shopper (sign in or register)
  S->>A: POST store (branch and location)
  A-->>S: Catalogue, boundary and visit expiry
  loop While shopping
    S->>S: Scan pack and update local cart
  end
  S->>A: POST orders (items, expected prices, location, request ID)
  A->>A: Check branch, position, items and prices
  A->>P: Create INR order with linked account transfer
  P-->>A: Provider order ID
  A-->>S: Pending order and itemised amount
  S->>A: Recheck before payment with same request ID
  S->>P: Approve in hosted UPI checkout
  alt Webhook arrives
    P->>A: Signed capture notification
  else Notification delayed
    S->>A: GET order status
    A->>P: Verify payment for this order
    P-->>A: Capture details
  end
  A->>A: Check order, method, amount, currency and captured status
  S->>A: GET order
  A-->>S: Paid bill and exit code
  S->>E: Present QR and goods
  E->>A: POST exit (inspect)
  A-->>E: Verified quantities and total
  E->>E: Compare goods with bill
  E->>A: POST exit (confirm)
  A-->>E: Exit recorded once
  Note over A,P: Reconciliation runs independently of exit
  A->>P: Fetch transfers for captured payment
  P-->>A: Recipient, amount, transfer and settlement status
```

If capture cannot be verified, the server withholds the code. Pending stock holds expire after 15 minutes. A late capture enters refund review. A refund request blocks exit immediately. A price change blocks the pending checkout until reviewed. Inspection does not consume the code. Only the staff confirmation changes the paid order to exited.
