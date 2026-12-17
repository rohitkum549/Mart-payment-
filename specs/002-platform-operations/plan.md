# Implementation plan · Marketplace operations

## Summary

Build on the existing Node 24, Express, SQLite WAL, TypeScript and React apps. Keep the shared API and independent staff client. Use GitHub Spec Kit 1.5.1 to generate feature and plan templates, resolve the task template and run prerequisites. Keep CLI assets in ignored scratch storage. Version the filled feature files here.

## Service and data boundaries

```mermaid
flowchart LR
  Retailer -->|application and receipt| Registry
  Platform -->|decision, access and fee| Registry
  Registry --> DB[(SQLite)]
  Shopper -->|basket| Orders
  Manager -->|stock adjustments| Stock
  Orders -->|reserve or release| Stock
  Stock --> DB
  Orders -->|gross and net| Route[Razorpay Route]
  Route -->|verified capture| Orders
  Shopper -->|cancel or request| Cases[Order actions]
  Manager -->|review| Cases
  Cases -->|full refund or status lookup| Route
  Cases --> DB
  Exit -->|verify paid and eligible| Orders
  Orders --> DB
  Shopper -->|password or recovery key| Identity
  Identity --> DB
```

## Delivery order and constraints

1. Prepare API and failure tests. Apply additive migrations without changing old order and role constraints. Keep branch and platform credentials separate.
2. Build the operator console, public intake, atomic approval, manager and exit onboarding. Restrict live approval to marts with a configured linked account.
3. Freeze fee terms per order. Reserve stock transactionally with order insertion. Sweep expired holds during requests. Handle cancellation before accepting any late capture. Separate refund status from provider settlement.
4. Add account recovery and test old-session invalidation. Update role-specific interfaces and Swagger. Run all suites and inspect actual layouts.

Use SQLite transactions for local state and never hold a transaction over upstream HTTPS. Reserve the refund attempt before contacting the provider. Treat ambiguous outcomes as requiring reconciliation. Keep credentials, bank details and payment tokens outside the review queue.

## Rollout and costs

Local QA requires no new paid service. Recovery uses saved codes without SMS. Confirm processor refund and reversal charges, provider activation, fee taxation and retail agreement before enabling real refunds. Back up the database and rehearse an upgrade before deployment. See [operator guide](../../docs/operations.md) and [marketplace estimates](../../docs/marketplace.md).
