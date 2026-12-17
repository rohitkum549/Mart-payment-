# SwiftCart authenticated mart platform

The browser sends a scan and the latest cart version. The server identifies the shopper, checks their visit and prices the pack against the selected mart. A verified payment creates a single-use exit pass. A return request invalidates that pass before a reviewer can act.

The [OpenAPI contract](platform.openapi.yaml) covers 21 operations under `/api`. The local platform server serves Swagger UI at `/docs/` and the contract at `/openapi.yaml`. Run `node --test tests/platform-contract.test.js` after changing a route. The test compares Express registrations and documented paths, then checks access requirements and response shapes. Behavioural tests still need the database and Auth service.

## Service boundaries

| Component | Responsibility | External calls |
| --- | --- | --- |
| `web/src/platform` and `shared/platform.ts` | Sign-in, nearby marts, cart, checkout, bills and staff workspaces | Same-origin JSON API, browser location and camera permissions, hosted Razorpay Checkout |
| `server/platform/app.js` and `access.js` | Session cookie, origin checks, shared login limits, account and role checks | Supabase Auth over HTTPS for hosted projects |
| `database.js` | PostgreSQL connection pool, transaction-local role and identity, commit or rollback | Restricted PostgreSQL login |
| `stores.js`, `cart.js` and `admin.js` | Discovery, visits, price checks, staff assignment and catalogue updates | PostgreSQL and PostGIS |
| `orders.js`, `order-state.js` and `returns.js` | Inventory holds, payment verification, exit and return transitions | PostgreSQL and the adapter in `server/payments.js` |
| `pos.js` and `server/retailer.js` | Branch-scoped POS feed, replay-safe inventory and reservation checks | [Retailer bridge](platform-pos.md) |
| `settlements.js` and `reconcile.js` | Compare frozen transfer details to current provider reports | [Razorpay Route](platform-settlements.md) |
| `server/platform/index.js` | Startup checks, local docs, optional UI hosting, health endpoint and expired reservation sweep | PostgreSQL |

The platform uses the Supabase project for Auth and PostgreSQL. It has its own server entry point and data model. Existing SQLite pilot accounts, sessions and receipts are separate. No implicit fallback or data migration occurs.

## Data ownership

The [migrations](../supabase/migrations) install 15 tables in the dedicated `mart` schema. Use the [verification guide](mart-verification.md) to confirm the database, access and foreign keys. Supabase owns `auth.users`. The other tables in this diagram belong to the application. Keep `mart` out of the Supabase Data API's exposed schemas.

```mermaid
erDiagram
    AUTH_USERS ||--o| PROFILES : identifies
    PROFILES ||--o{ PORTAL_SESSIONS : opens
    AREAS o|--o{ PROFILES : scopes_admin
    MARTS o|--o{ PROFILES : assigns_operator
    AREAS ||--o{ MARTS : contains
    PROFILES o|--o{ MARTS : proposes
    MARTS ||--o{ PRODUCTS : prices
    PROFILES ||--o| VISITS : enters
    MARTS ||--o{ VISITS : hosts
    PROFILES ||--o{ CARTS : owns
    MARTS ||--o{ CARTS : scopes
    CARTS ||--o{ CART_ITEMS : contains
    PRODUCTS ||--o{ CART_ITEMS : identifies_pack
    PROFILES ||--o{ ORDERS : places
    MARTS ||--o{ ORDERS : fulfils
    ORDERS ||--o| RETURNS : has_case
    PROFILES o|--o{ RETURNS : reviews
    PROFILES o|--o{ AUDIT : acts
    MARTS ||--o| POS_SYNC : tracks
    POS_SYNC ||--o{ POS_EVENTS : streams
    ORDERS ||--o{ POS_EVENTS : emits
    ORDERS ||--o| ORDER_SETTLEMENTS : routes
    LOGIN_LIMITS {
        text key PK
        int attempts
        timestamptz resets_at
    }
```

- One shopper can keep a cart at each mart but can have only one current visit. Cart lines reference both `(user_id, code)` and `(code, barcode)` so a line cannot borrow another mart's product.
- The order freezes the name, address, pack details, quantities and prices in paise. Later catalogue edits leave the bill unchanged. A unique `(user_id, request_id)` protects checkout retries. Each payment reference, exit token and refund ID is unique when present.
- Auth stores passwords. The application stores a digest of the session token and hashes login-limit keys for IP and email. It does not save shopper GPS fixes or camera images. Mart coordinates are stored for discovery and radius checks.
- `audit` records important changes with the acting profile where available. A provider event or automatic cancellation may have no human actor. A return has at most one current case per order. Reopening a declined case replaces its previous reason and decision.

## Sign-in and permissions

```mermaid
sequenceDiagram
    actor Person
    participant API as SwiftCart API
    participant Auth as Supabase Auth
    participant DB as PostgreSQL
    Person->>API: POST /session with email, password, action and portal
    API->>DB: Check per-IP and per-email limits
    API->>Auth: Register shopper or exchange password for token
    alt Email confirmation required
        Auth-->>API: Registration accepted without a token
        API-->>Person: Verify email and sign in
    else Token issued
        API->>Auth: Verify token with GET /user
        Auth-->>API: Verified UUID and confirmed email
        API->>DB: Upsert identity and check active assignment
        alt Portal allowed
            API->>DB: Bind token digest, profile, portal and expiry
            API-->>Person: HttpOnly cookie and session details
        else Disabled account or wrong portal
            API-->>Person: Deny access
        end
    end
    Person->>API: Protected request with cookie
    API->>DB: Load unexpired session and current profile
    API->>Auth: Recheck identity and confirmed email
    API->>DB: Execute authorised operation in scoped transaction
    API-->>Person: Return scoped result
```

Self-registration creates a shopper. Staff first register and sign in as shoppers. A super admin can then assign one staff role to a registered email via `PUT /staff`. An operator with database authority must provision the initial super admin. The API cannot create or replace a super admin. Staff choose their assigned workspace on sign-in. They can also sign in separately as shoppers.

| Portal | Scope and permitted actions |
| --- | --- |
| Shopper | Own visits, carts, checkouts and bills. Cancel unpaid orders or request a full return before exit. |
| Area admin | Propose a mart in the assigned area and decide another shopper's return there. Cannot change catalogue, stock or staff. |
| Super admin | Activate or reject proposals, suspend or reopen marts, assign or revoke staff. Product edits require a catalogue assignment. |
| Catalogue | Maintain packs, prices, offers and stock at one mart. Existing products require a current revision to avoid overwriting a concurrent sale. |
| Exit checker | Inspect and consume another shopper's eligible pass at one mart. Receives only bill ID, mart code, items, total and status. |

A session expires after at most one hour. Changing a staff assignment revokes existing staff sessions. Disabling an account revokes all its sessions. Sign-out removes the session digest, clears the cookie and requests sign-out at Supabase.

The API sets `mart_api` and transaction-local `app.user_id` and `app.role` after verifying the caller. Row-level security checks the stored profile and scope. A server-only system context handles identity and cross-table payment transitions. It must perform explicit ownership, assignment and state checks. **Treat the runtime database login as a trusted server secret.** It can set this context. A client must never receive it or submit arbitrary SQL.

## Two packs in Kolkata

The fictional [sample data](../supabase/seed.sql) puts FreshMart, Daily Mart and City Grocers near 22.5726° N, 88.3639° E. At FreshMart a banana pack costs ₹48 and milk costs ₹32. Scanning the SAVE8 offer after adding both brings the total from ₹80 to ₹72, with two packs still in the cart.

```mermaid
sequenceDiagram
    actor Shopper
    participant API as SwiftCart API
    participant DB as PostgreSQL
    participant Pay as Razorpay
    actor Gate as Exit checker
    Shopper->>API: POST /nearby with location
    API->>DB: Find up to 20 active marts within 5 km
    API-->>Shopper: Rank by distance
    Shopper->>API: POST /visit for KOL1 with fresh location
    API->>DB: Check radius, renew visit and retrieve owned cart
    API-->>Shopper: Shelf and current cart version
    loop Each intentional scan
        Shopper->>API: PUT /cart with label, location and version
        API->>DB: Check visit, lock cart and resolve local pack or offer
        API-->>Shopper: Updated quantity, total and version
    end
    Shopper->>API: POST /orders with request ID, version, total and location
    API->>DB: Reprice, lock stock, freeze lines, reserve and clear cart
    DB-->>API: Commit pending order
    API->>Pay: Create INR order for configured mart account
    API->>DB: Save provider order ID
    API-->>Shopper: Open hosted UPI checkout
    Shopper->>Pay: Approve payment
    alt Signed capture
        Pay->>API: POST /webhooks/razorpay
    else Missed notification
        Shopper->>API: GET /orders/{id}
        API->>Pay: Look up capture for the stored order
        Pay-->>API: Payment details
    end
    API->>DB: Check matching payment and lock reservation
    alt Valid capture before expiry
        API->>DB: Mark paid and generate exit token
        Shopper->>API: GET /orders/{id}
        API-->>Shopper: Bill and exit QR
        Shopper->>Gate: Show QR and packs
        Gate->>API: POST /exit with confirm false
        API-->>Gate: Items and total for this mart
        Gate->>API: Match goods and submit confirm true
        API->>DB: Lock and mark paid bill exited once
        API-->>Gate: Exit confirmed
    else Late capture
        API->>DB: Release stock once and request mandatory refund
    end
```

Discovery alone grants no shelf access. The reported distance plus GPS uncertainty must fit inside the mart radius. Each cart change and checkout needs an active visit and a new fix. The two-hour visit can be renewed with `POST /visit`. Browser coordinates can be spoofed, so staff still check the physical packs. The price and stock are authoritative on the server. A conflicting cart version or price returns HTTP 409 and requires a fresh review.

Never treat a browser payment callback as proof of capture. The API verifies a signed webhook over the original bytes or queries the provider. It checks the provider order, captured INR amount and UPI method. The merchant path requests a Route transfer to the account configured for the mart. Settlement needs separate provider reconciliation. Demo payments use `POST /orders/{id}/simulate` and move no money.

## Return or exit

```mermaid
sequenceDiagram
    actor Shopper
    participant API as SwiftCart API
    participant DB as PostgreSQL
    actor Admin as Area admin
    participant Pay as Razorpay
    Shopper->>API: Request return with reason
    API->>DB: Lock owned order
    alt Already exited
        API-->>Shopper: Reject pre-exit return
    else Paid before exit
        API->>DB: Record request and invalidate QR in one transaction
        Admin->>API: GET /refunds
        API-->>Admin: Open cases for other shoppers in assigned area
        Admin->>API: Approve or decline with reason
        API->>DB: Lock order and recheck scope and decision eligibility
        alt Declined
            API->>DB: Restore paid state with a new token
        else Approved
            API->>DB: Commit processing state
            API->>Pay: Request one full refund and reverse transfer
            alt Matching processed refund
                API->>DB: Mark refunded and release stock once
            else Pending or uncertain
                API->>DB: Keep processing or flag for review
                Admin->>API: Check status
                API->>Pay: Look up original refund
                Pay-->>API: Return current provider status
                API->>DB: Reconcile under order lock
            end
        end
        Shopper->>API: Refresh bill
        API-->>Shopper: Current state and eligible token
    end
```

The first committed exit or return request wins. An inspection alone does not consume the pass. Declining a normal return creates a fresh token. Cancellation or expiry releases the reservation. If the money arrives afterwards, a reviewer cannot decline that refund. A signed refund event can resolve a pending provider call. An unexpected external refund requires manual investigation and blocks an unused pass. Keep provider refunds disabled until the merchant is authorised to reverse transfers. This workflow covers full pre-exit returns. Post-exit returns and partial refunds need a separate retailer process.

## Capacity and next checks

The pilot targets 10–100 people. The following steps define a path to larger workloads. They do not establish capacity for a million users.

| Stage | What to measure or change |
| --- | --- |
| Pilot | Check real Android camera and GPS behaviour on-site. Measure sign-in, scan and checkout latency, lock conflicts, hold expiry backlog, webhook delay and unresolved refunds. Rehearse account revocation and database restore. |
| Multiple API replicas | Budget PostgreSQL connections across processes, monitor pool wait time and Auth request limits. Use the shared login counters, unique checkout IDs and database row locks. Watch for hot product rows and competing sweepers. |
| Larger catalogues and queues | Add cursor pagination for staff, shelf, bill history and returns. The current visit loads an active shelf and the staff console loads its scoped lists. Bills show the latest 30 and return reviews show the oldest 100. Verify PostGIS and order query plans using representative data. |
| Before a million-user launch | Define peak concurrent checkouts and scans per second from field data. Load-test simultaneous stock claims, retries, payment outages and failover. Introduce durable reconciliation jobs for stranded payments and refunds, then measure recovery time. Keep money-changing retries idempotent. Enforce privileged MFA, review audit retention and test disaster recovery before rollout. |
