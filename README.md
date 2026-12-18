# SwiftCart

## Authenticated platform with Supabase

**Connecting your own Supabase project?** Follow the [IDE and SQL Editor guide](supabase/README.md). The [single SQL installer](supabase/mart-setup.sql) sets up an empty `mart` schema. The [read-only inventory](supabase/verify.sql) checks existing tables, policies and relationships.

Start here for customer registration, separate staff logins, nearby Kolkata marts, account-specific carts, barcode and QR scanning, payment, exit checks and return review. Use Node 24.11+, Bash and Docker Compose v2.

```sh
npm ci
npm run platform:local
```

Open [SwiftCart](http://127.0.0.1:3000/) and create a shopper account. The local platform uses Supabase Auth, PostgreSQL and PostGIS with fictional marts and simulated payments. For FreshMart set a development GPS fix of 22.5726, 88.3639. See [onboarding and hosted setup](docs/platform-setup.md) for the first super admin and staff assignments.

[Verification report and screenshots](specs/004-supabase-platform/tasks.md) · [Architecture and sequences](docs/platform-architecture.md) · [21-operation OpenAPI contract](docs/platform.openapi.yaml) · [Kolkata practice labels](docs/kolkata-codes.pdf)

[Verify the mart schema and login](docs/mart-verification.md) · [Phone test](docs/platform-device.md) · [POS setup](docs/platform-pos.md) · [Settlement checks](docs/platform-settlements.md)

[Implementation plan](specs/004-supabase-platform/plan.md) · [Database contract](specs/004-supabase-platform/data.md) · [Archived design proposal and pilot label](docs/archive/README.md)

## Earlier SQLite pilot

The following instructions and `npm start` refer to the earlier SQLite pilot. It uses separate accounts, storage, roles and API routes. Keep it isolated from the authenticated platform.

A mobile web self-checkout for Indian grocery stores. Join an enrolled branch, scan packaged items, review the store’s prices, pay by UPI and show one digital bill to an exit checker. Shoppers sign in to keep bills across devices. The local demo also allows guests. The storefront, staff portal, API, database and documentation live in this repository.

**Start with demo mode.** The two example stores and their prices are fictional. Simulated payments move no money. Real retailers must supply their own catalogue and complete merchant onboarding before processing payments.

[Architecture, tasks and costs](docs/marketplace.md) · [Progress and fixes](docs/status.md) · [Mobile screen guide](docs/design.md#mobile-screen-guide) · [Delivery plan](docs/plan.md) · [Swagger contract](docs/openapi.yaml) · [Demo codes](docs/demo-codes.pdf)

## Store pilot

[Five-part implementation plan](specs/003-store-pilot/plan.md) · [Build and field tasks](specs/003-store-pilot/tasks.md) · [Android checks and deployment guide](docs/pilot.md) · [POS bridge](specs/003-store-pilot/contracts/README.md)

Open `/#device` for the [camera and location checks](docs/screens/device.png). Use `npm run merchant:check` with a configured account for the read-only Razorpay verification. Follow the [container rehearsal](docs/pilot.md#rehearse-without-a-merchant-account) to test the HTTPS app, POS exchange, worker, backup and restore without a merchant account.

## Run

Use Node.js 24.11 or later and npm. From this repository root run

```sh
npm ci
npm run build
npm start
```

The service listens locally on port 3000. Open `/` for the shop, `/#bills` for this browser’s orders, `/#staff` for staff tools or `/docs/` for interactive Swagger. Use HTTPS for phone access and grant camera and location permissions as needed. A plain LAN address may block browser features. For hot reload, keep the API running and run `npm run dev` in another terminal.

## Run separate interfaces

Use `npm run start:api` to run only the API and Swagger. In separate terminals run `npm run dev:shop` and `npm run dev:staff` for the two interfaces. They can also use the API already running under `npm start`. See [one API for multiple interfaces](docs/clients.md) for builds, hosting and the shared TypeScript client.

## Try a complete purchase

1. Open the [printable entrance and pack codes](docs/demo-codes.pdf) on another screen or print the sheet. Sign in or create a shopper account, or continue as a demo guest. Choose FreshMart in the directory, scan the entrance QR or type `FRESH`.
2. Tap **Scan item** and scan the bananas (`2000000000015`). On a phone, [the cart](docs/screens/cart.png) opens with the scanned pack at the top. It costs ₹48 at FreshMart and ₹54 at Daily Mart. If the camera is unavailable, type the barcode.
3. Tap **Scan next item** for each additional pack. At FreshMart, scan the bananas again and then milk (`2000000000022`). Check that you have two banana packs and one milk pack for ₹128. Choose **Proceed to pay**, review the amount and simulate UPI payment. Save or print the bill. The QR contains a one-use random code.
4. On a second browser open **Staff portal** and choose **Exit staff** for the same branch. Scan the bill QR or type its text code. Match every line against the physical items and confirm once. A second scan should be refused.
5. Sign out and choose **Admin** to print the entrance sign or add, edit and hide products. Rejoin the store to refresh prices. A stale basket is checked again at checkout.

### Two-item offer demo

Use page 2 of the [practice sheet](docs/demo-codes.pdf) with a fresh demo database. On an existing installation run `SWIFTCART_DB=:memory: npm start` for an isolated demo. On upgrade, the sample offer is added only to an unchanged legacy demo pack. Existing edits are preserved.

| Scan | Cart | Total |
| --- | --- | --- |
| FreshMart entrance | Empty | ₹0 |
| Banana item QR | One pack | ₹48 |
| Milk item QR | Two packs | ₹80 |
| Banana offer QR | Same two packs, ₹8 saved | ₹72 |
| Same offer again | No additional units | ₹72 |

Simulate payment. The store admin can open **Mart transfers** and select **View report**. The transfer is marked simulated. The exit checker should match two packs at ₹72.

To rehearse the location requirement without payment credentials start with `SWIFTCART_DEMO_GPS=1 npm start`. FreshMart’s sample centre is 12.9784, 77.6408 with a 150 m radius. Use browser developer tools to emulate a position here and outside the radius. The default demo skips this requirement. Merchant mode always requires location.

## Run a mart

Open **Staff → Register a mart or track application**. Use a separate browser profile for **Platform dashboard** to approve the retailer and set commission. Sign in as the manager to maintain inventory, review refunds and issue exit logins. Shoppers can create a recovery key from **My account**. The [operator walkthrough](docs/operations.md) includes the demo logins, screenshots, upgrade rules and payment limits.

## Architecture and API

React and TypeScript run in the browser. ZXing reads frames locally. One Express service serves the compiled UI and 25 operations backed by SQLite. A branch catalogue arrives in one response. Scans, filters and quantity changes need no separate requests. The server rechecks the basket against current prices, computes the amount in paise and records the order for safe retries.

| Method and path under `/api` | Responsibility |
| --- | --- |
| GET `/session` | Return shopper, mart directory, order history and staff context |
| POST and DELETE `/shopper` | Register, sign in or sign out |
| GET `/settlements` | Admin report of the latest 50 paid orders for this branch |
| POST `/store` | Resolve branch code and check range. Use `checkOnly` to test the boundary without opening a visit |
| POST `/orders` | Check active visit and location, validate products and create or resume checkout |
| GET `/orders/{id}` | Refresh an owned order and recover a missed payment confirmation |
| POST `/orders/{id}/simulate` | Complete a demo payment only |
| POST `/webhooks/razorpay` | Verify signed payment capture and refund events |
| POST and DELETE `/staff` | Sign in and sign out |
| PUT `/products/{barcode}` | Maintain a pack and its optional offer in the admin’s branch |
| POST `/exit` | Inspect an eligible paid bill or consume the exit code atomically |
| GET `/platform` | Platform overview, applications, activity and branch figures |
| POST `/applications` | Propose a branch and its manager account |
| GET and PUT `/applications/{id}` | Track via a private receipt or decide as a platform operator |
| PUT `/branches/{code}` | Configure availability and commission |
| POST `/attendants` | Create an exit login for the manager’s branch |
| PUT `/stock/{barcode}` | Update available packs with a reason and expected count |
| GET `/refunds` | Show this manager’s open refund cases |
| POST `/orders/{id}/action` | Cancel, request a full refund, approve, decline or check provider status |
| POST `/recovery` | Issue a key or reset a shopper password and rotate the key |
| GET and PUT `/pos/{code}` | Read branch sale and return events or synchronise catalogue and stock with the retailer |

## Repository map

| Path | Contents |
| --- | --- |
| [docs/design.md](docs/design.md) and [docs/plan.md](docs/plan.md) | Screen flows, research, project milestones and pilot criteria |
| [specs/002-platform-operations](specs/002-platform-operations) and [operator guide](docs/operations.md) | Spec Kit specification, plan, data model, tasks, rollout and six operations workflows |
| [docs/openapi.yaml](docs/openapi.yaml) | OpenAPI 3 contract, also served at `/openapi.yaml` |
| [web/src](web/src), [web/staff](web/staff) and [web/public](web/public) | Shopper, staff, payment screens, scanner, styles and generated grocery artwork |
| [server](server) and [shared](shared) | API, persistence, CLI, payment adapter, shared API client and radius calculation |
| [docs/server.md](docs/server.md) and [docs/payments.md](docs/payments.md) | Branch setup, account provisioning, GPS, Razorpay credentials and reconciliation |
| [tests](tests) and [docs/qa.md](docs/qa.md) | Contract, API, payment and browser tests plus field checklist |
| [ops/paperclip](ops/paperclip) and [docs/paperclip.md](docs/paperclip.md) | Optional six-role project package and eight dependent tasks |
| [scripts](scripts) | Browser selection, sample labels, POS file bridge and deployment rehearsal |
| [compose.yaml](compose.yaml) and [ops/deploy](ops/deploy) | Service, worker, TLS proxy and merchant environment template |

## Verification

```sh
npm run verify
```

The Node tests include contract validation and compare documented routes with Express. The browser command rebuilds the combined, shopper and staff apps, then runs Chromium against isolated in-memory databases. The [scan-to-cart checks](docs/qa.md#scan-to-cart) feed barcode images through the scanner and verify the basket and checkout. Set `CHROMIUM_PATH` to a local executable, use the detected Linux Chromium, or install the Playwright browser with `npx playwright install chromium`. Run `npm run labels` to regenerate the PDF. Test credentials and provider transports are local fixtures.

## Before a real store pilot

Complete [the field checks](docs/qa.md) and [payment onboarding](docs/payments.md) on isolated merchant test infrastructure. This design uses a single Node API and one Razorpay platform with an approved Route linked account for each retailer. Confirm the [routing and reconciliation setup](docs/payments.md) before using merchant mode. A merchant must verify physical devices, location accuracy, POS price and stock sync, payment recovery, tax invoices, refunds and staff exceptions. Screenshots alone are never proof of payment. The app cannot confirm unscanned items or prevent location spoofing. Retain the staffed check and a cashier fallback.
