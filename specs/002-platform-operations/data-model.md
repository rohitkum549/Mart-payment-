# Data model

Existing stores, users, shoppers, orders and route records remain authoritative. New tables extend them.

| Record | Invariant |
| --- | --- |
| Platform credentials and sessions | Separate from branch roles. Rotating credentials revokes sessions. |
| Application | A random receipt identifies one proposed store and manager. Only a pending proposal can be decided. |
| Branch policy | At most one rate and suspension flag per branch. |
| Order terms | One snapshot per checkout, including commission, net amount, hold deadline and resolution. A refund never rewrites the original amount. |
| Stock and movements | One count per tracked store and barcode. Keep a history of adjustments and holds. Release each hold at most once. |
| Recovery | At most one current digest per shopper. Rotate after every reset. |
| Activity | Record actor, event, object and timestamp without passwords or recovery codes. |
