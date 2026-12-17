# One SwiftCart API for multiple interfaces

Use a single running API process per platform deployment. It owns the SQLite database, branch access, staff permissions, prices, payment checks and exit approvals. A new interface can change its language, branding and layout without changing the checkout rules.

```mermaid
flowchart LR
  Shop["Shopper web app"] -->|"/api"| API["SwiftCart server"]
  Platform["Staff app · platform operator"] -->|"/api"| API
  Manager["Staff app · manager"] -->|"/api"| API
  Exit["Staff app · exit checker"] -->|"/api"| API
  Future["Future Android or kiosk client"] -.->|JSON| API
  API --> DB[(SQLite)]
  API <-->|"Merchant mode"| Payments["Razorpay"]
```

| Interface | What runs on the device | What the server enforces |
| --- | --- | --- |
| Shopper | Camera, GPS permission, shelf search, draft cart and hosted payment screen | Branch access, location checks, current prices, total, payment capture and bill ownership |
| Platform operator | Metrics, pending applications, commissions and branch availability | Separate operator role, application decisions, snapshot of the rate for each checkout |
| Store admin | Product and offer forms, QR labels, inventory, refunds, exit team and transfers | Staff login, branch identity, input validation and catalogue writes |
| Exit checker | Bill scan and physical item comparison | Paid status, matching branch and one-time confirmation |

The shopper and staff interfaces have independent entry points. The staff app loads the platform, admin or exit screen according to the logged-in role. The platform session has no store. Use the [operations contract](../specs/002-platform-operations/contracts/README.md) for applications, branch policy, stock, refunds and account recovery. The combined demo still includes all screens.

## Run the separate apps

After `npm ci`, run each command in its own terminal from the repository root.

| Command | Default port | What to open |
| --- | --- | --- |
| `npm run start:api` | 3000 | The root redirects to Swagger at `/docs/`. No web build is required. |
| `npm run dev:shop` | 5173 | The shopper app opens at `/` with no staff navigation. |
| `npm run dev:staff` | 5174 | The staff app opens at `/` with no shopper navigation. |

If the combined `npm start` server already runs on port 3000, use that API and start just the two clients. Avoid running two API processes against the same database. For a different upstream use, for example, `PORT=3100 npm run start:api`, then prefix each UI command with `SWIFTCART_API_TARGET=http://127.0.0.1:3100`. The target is the server origin without the `/api` suffix.

Use separate browser profiles or devices during a two-role demo. Browser cookies are scoped to hosts and paths, so two ports on the same host can share cookies. The UI builds do not grant permissions. All staff actions go through server-side role checks.

## Build and host

| Command | Output |
| --- | --- |
| `npm run build:shop` | `dist-shop/` |
| `npm run build:staff` | `dist-staff/` |
| `npm run build:clients` | Both of the above |
| `npm run build` | `dist/` for the combined demo |

Serve each static build at the root of its own HTTPS hostname. Forward that hostname’s `/api/` requests to the same backend. Browser clients use relative URLs and HTTP-only cookies. Vite supplies the proxy for development and local preview. Setting `SWIFTCART_API_TARGET` does not configure a production static host.

For example, the following Nginx location can sit inside each HTTPS virtual host when the API runs on the same machine. Configure each host’s static root, TLS and access controls separately.

```nginx
location /api/ {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_cache off;
}
```

Preserve cookies, request paths, the original signed webhook body and browser origin headers. Restrict access to the internal backend and Swagger. Keep any provider secrets on the server. The API rejects untrusted cross-origin browser calls. An unrestricted CORS policy could expose authenticated operations. Use separate hostnames, trusted hosts and HTTPS for merchant deployment. See [operations](server.md) and [payments](payments.md).

## Add another client

Any browser UI using TypeScript can import [the shared client](../shared/client.ts) without React. Start with a session. For a location-required visit, obtain permission and supply the current latitude, longitude and accuracy in metres.

```ts
import { swiftcart, type PositionFix } from './shared/client';

async function loadShelf(code: string, locate: () => Promise<PositionFix>) {
  const session = await swiftcart.session();
  if (!session.demo && !session.shopper) throw new Error('Sign in first');
  const position = session.requireLocation ? await locate() : undefined;
  const visit = await swiftcart.enterStore(code, position);
  return visit.store.products;
}
```

For a native Android client, implement the same [OpenAPI contract](openapi.yaml) with a persistent cookie jar. Keep one request ID for retries of an unchanged basket. Treat the server’s payment status as authoritative. The cart stays local. Call `swiftcart.authenticateShopper('login', username, password)` after establishing a session and refresh it to retrieve the shopper’s bills on this device. Demo guest history stays local to the guest cookie. Use `session.stores` for discovery and pass `offerCode` and the expected discounted unit price on any promoted line. Merchant selection and payment routing stay server-controlled.

## Verify the handoff

Run `npm run verify`. The [split deployment tests](../tests/clients.spec.js) use an isolated API process and two built interfaces. They verify that a manager’s price change reaches a shopper, a simulated purchase can be checked at the exit, and the shopper receives the final exit status. The tests also check that the API-only service does not serve the storefront and rejects direct cross-origin browser calls.
