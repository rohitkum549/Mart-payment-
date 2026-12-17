# Database contract

The [migration set](../../supabase/migrations) defines the schema, constraints, indexes, triggers and row-level policies. The [relationship diagram](../../docs/platform-architecture.md) shows the cardinalities.

| Entity | Key and scope | Invariant |
| --- | --- | --- |
| `auth.users` | Supabase-managed UUID | The identity and confirmed email are verified at sign-in |
| `profiles` | UUID references Auth | One shopper identity with at most one optional staff assignment |
| `portal_sessions` | SHA-256 digest | A single active portal per session. Reassignment revokes staff sessions |
| `login_limits` | Hashed address or email | Failed and successful attempts share a ten-minute window per key |
| `areas` | Name | A trusted operator provisions the areas available for admin assignment |
| `marts` | Branch code | One area, generated geographic point, radius, approval status and optional proposer |
| `products` | Branch and barcode | Price in paise, stock, optional store-specific promotion and active status |
| `visits` | Shopper UUID | One current branch and expiry per shopper |
| `carts` | Shopper and branch | Monotonic revision prevents conflicting scans and edits |
| `cart_items` | Shopper, branch and barcode | Composite foreign keys to the cart and store product. Frozen unit price and offer are checked at checkout |
| `orders` | UUID | Unique shopper request ID, immutable item snapshot, payment and gate references, timestamps for expiry and one stock release |
| `returns` | Order UUID | One case, reason, reviewer, decision, external hold flag and unique refund reference |
| `pos_sync` | Mart code | Latest accepted inventory revision and digest for safe retries |
| `pos_events` | Cursor | Sale or return per order, published under the branch lock |
| `order_settlements` | Order UUID | Frozen Route recipient, amount, transfer reference and observation state |
| `audit` | Generated ID | Actor, event, subject and time for privileged actions. Never put credentials or QR contents here |

Application tables live in `mart`. All 15 use row-level security. No browser role receives direct grants. The server sets the non-owner role `mart_api` and transaction-local identity and portal context. System transactions handle authentication and order transitions with explicit caller checks in the payment engine. No transaction context survives release of a pooled connection.

Use the [seed](../../supabase/seed.sql) only with disposable or development data. The migration supports an existing PostGIS extension in public or extensions. It installs the extension in extensions when missing. The API issues indexed geographic searches and holds product locks in barcode order at checkout.
