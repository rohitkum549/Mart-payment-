# Authenticated mart platform

## Scope and build order

Use a dedicated API entry point and Vite mode so the SQLite pilot, field rehearsals and databases remain available for comparison. The new entry point exclusively uses Supabase Auth and pooled PostgreSQL. No guest checkout, SQLite fallback or service-role token in the client. One integration branch with child branches for each workstream.

1. Identity and data. Migrate a dedicated private schema with PostGIS, role-scoped access policies and constraints. Exercise it as a non-owner. Verify email identities against Supabase Auth on each request.
2. Store operations. Rank nearby active marts using GPS, explicitly enter within the radius, validate each pack and maintain an account-specific cart with optimistic concurrency.
3. Orders. Lock and reprice the cart. Reserve stock, verify payment independently and allow only one successful exit or pre-exit return. Keep network calls outside transactions.
4. Shopper and staff clients. Separate sign-in portals. Test three shoppers in Kolkata, one assigned admin, a super admin, catalogue operator and exit checker. Use generated camera frames and mocked GPS in browser tests. Record physical device trials separately.
5. Contract and review. Validate Swagger, test negative access, concurrency and provider failures, review screens and document setup, migration and outstanding external acceptance.

## Implementation references

- The [client types](../../shared/platform.ts) and [OpenAPI contract](../../docs/platform.openapi.yaml) define request and response fields for all 21 operations.
- The [database contract](data.md) records ownership, keys and access boundaries. The [architecture](../../docs/platform-architecture.md) describes identity, store operations, payment verification, exit checks and returns.
- The [task report](tasks.md) lists acceptance results, screen examples and the external checks required before rollout.
