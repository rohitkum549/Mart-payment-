# SwiftCart · Proposed sequences

Archived draft for the original Supabase proposal. See the [current sequence diagrams](../platform-architecture.md) for the implemented flows.

## Shopper checkout

```mermaid
sequenceDiagram
    participant P0 as Shopper phone
    participant P1 as SwiftCart API
    participant P2 as Supabase
    participant P3 as UPI provider
    P0->>P1: Sign in
    P1->>P2: Verify user and grants
    P0->>P1: Find nearby marts
    P1->>P2: Rank active branches
    P1-->>P0: Show Marts 1, 2 and 3
    P0->>P1: Choose Mart 1
    P1->>P2: Verify visit and shelf
    P0->>P1: Scan two packs
    P1->>P2: Update owned cart
    P0->>P1: Confirm checkout
    P1->>P2: Reprice and hold stock
    P1->>P3: Create a server-priced UPI order
    P3-->>P1: Signed capture or verified payment lookup
    P1->>P2: Issue one exit pass
    P1-->>P0: Show bill and QR
```

## Return versus exit

```mermaid
sequenceDiagram
    participant P0 as Shopper
    participant P1 as SwiftCart API
    participant P2 as Area admin
    participant P3 as UPI provider
    P0->>P1: Request a return
    P1->>P2: Pause exit and notify
    P2-->>P1: Decide with reason
    P1-->>P0: If declined, restore QR
    P1->>P3: If approved, submit one refund for the original payment
    P3-->>P1: Confirm the matching refund or keep it under review
    P1-->>P0: Show updated bill
```
