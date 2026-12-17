# Operations contract

The [OpenAPI file](../../../docs/openapi.yaml) is the executable contract. Reuse session and staff sign-in. Add these operations under /api.

| Method | Path | Authority |
| --- | --- | --- |
| GET | /platform | Platform operator only |
| POST | /applications | Retailer |
| GET | /applications/{id} | Private receipt holder |
| PUT | /applications/{id} | Platform operator |
| PUT | /branches/{code} | Platform operator |
| POST | /attendants | Branch admin |
| PUT | /stock/{barcode} | Branch admin |
| GET | /refunds | Branch admin |
| POST | /orders/{id}/action | Shopper for own orders or branch admin for refund review |
| POST | /recovery | Shopper with current password or recovery key |
