# Payments and recovery

## Choose the deployment

| Mode | Setup | What an exit operator should know |
| --- | --- | --- |
| Demo | Default local app. No provider access needed. | The simulation issues a practice bill. No funds move. |
| Merchant test | Set `SWIFTCART_MODE=razorpay` with `rzp_test_` keys and a test webhook. | Exercise checkout and recovery in a separate test store. Test captures have no monetary value. |
| Merchant live | After approval, configure a separate environment with `SWIFTCART_MODE=razorpay`, live keys and a live webhook. | Accept goods only against a bill checked by the live store terminal. |

The platform uses Razorpay Route. Each participating retailer needs provider approval and a linked account. A platform operator maps each branch to a verified destination after checking ownership. Use a server-only setting like the following with your provider-issued test IDs.

```sh
export SWIFTCART_ROUTE_ACCOUNTS='{"FRESH":"acc_ReplaceWithTestID","DAILY":"acc_OtherTestID"}'
```

No shopper, label or store admin can select the destination. Missing configuration blocks new merchant orders. The Route instruction allocates the order amount less the frozen platform commission to the retailer. The default rate is zero. Confirm fees, available balance, settlement terms, regulatory obligations and refund liability with the provider before pilot payments. A successful capture confirms the customer’s payment. Bank settlement is asynchronous.

Separate test and live hostnames, infrastructure, staff logins and signage. Never change merchant ownership of a running database.

## Read-only merchant verification

Configure the target environment using [the pilot guide](pilot.md) and run `npm run merchant:check` or the Compose verification job. The check reads `GET /v1/orders?count=1` and `GET /v2/accounts/{id}` for every distinct configured linked account. It validates identity, Route type, activation, hold status and live acceptance when using live keys. Failure to read any required field blocks the check. This verifies API access only. Confirm UPI availability, signature delivery and settlement separately.

## Merchant test setup

1. Enable UPI and Route on the platform account and configure automatic capture. Verify the currently supported Android intent and QR options with Razorpay. Avoid building an app-side PIN entry form or relying on a manually typed transaction reference.
2. Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` in server environment settings. Use a distinct, high-entropy webhook signing secret. Only the key ID is public. Keep secrets out of browser variables, localStorage, Git and logs. Provider mode requires all three.
3. Serve over HTTPS. The browser loads the official Checkout script from `https://checkout.razorpay.com/v1/checkout.js`. The server needs HTTPS to `api.razorpay.com`. Allow the current provider's checkout resources, frames and UPI app transitions on test devices. Configure a publicly reachable HTTPS webhook in the matching Razorpay dashboard mode for `payment.captured`, `refund.created`, `refund.processed` and `refund.failed` at `/api/webhooks/razorpay`. Preserve the original request body and `X-Razorpay-Signature` header.
4. Provision a store, products and staff for this mode using [the server guide](server.md). Use the same configuration when starting the server. Run [the pilot gates](qa.md) including provider test payments, callback loss, network interruptions and repeated webhook delivery before any live deployment.

## Payment lifecycle

1. The shopper submits product barcodes, quantities, expected prices, location and a request ID. The service validates the branch and price list, calculates the total in paise and prepares a pending order. Reuse the request ID for retries of this basket.
2. The server creates an INR provider order with one linked transfer for the mart’s share, the local order ID as receipt and partial payments disabled. The order and destination are saved together locally. It checks the returned amount, currency, receipt and status before persisting the pending order. Only the resulting provider order ID and public key are needed to launch hosted checkout.
3. A checkout callback tells the browser to refresh. The server independently verifies a capture via the provider's order-payments endpoint or a signed webhook. Webhook verification compares HMAC-SHA256 over the exact bytes in constant time. Both paths require a captured UPI payment, INR, the expected order and full amount, and no indicated refund. The browser cannot declare a payment successful.
4. Only a confirmed payment against a valid hold can unlock the bill’s exit code. A capture after expiry or cancellation opens a refund case. The exit operator checks the goods against the database-backed bill and confirms once. An accepted payment means capture has been reported. The merchant separately tracks settlement and disputes.

## Pre-exit refunds

Follow the [refund desk procedure](operations.md#refund-desk) to rehearse full pre-exit refunds in demo mode and then on an authorised provider test account. The switch `SWIFTCART_REFUNDS` defaults to off for merchant deployments. Settlement status and refund status are separate. A successful provider refund does not prove that the retailer’s transfer has reversed.

## Reconcile transfers

Run `npm run reconcile` with the matching platform key, secret, webhook secret, mode and database. Compose runs `node server/reconcile.js --watch` with a 60-second pause between passes. Each pass checks up to 50 unresolved payment or refund cases and 50 transfers. It prioritises the oldest checks, including previously settled transfers for reversal detection. The job only makes GET requests. It may update local orders, release confirmed returns and publish POS events. It never creates a charge, refund or transfer. Monitor the time between passes and adjust capacity to provider limits and transaction volume.

Cancelled orders are polled for the first 24 hours after creation. Later signed captures still trigger refund review. Pending and ambiguous refunds are polled when provider refunds are enabled. A matching signed refund for an approved case can complete it even if the initial response was lost. A signed external or partial refund flags a manual exception and blocks an unused bill without assuming physical goods were returned. Resolve exceptions against provider and stock records under operator supervision. There is no automatic override.

Investigate `alert: true` and nonzero one-shot exits. Aggregate transfer counters use the `transfer_` prefix. A reversal is a prompt to reconcile the retailer allocation, including expected reversals after returns.

| Report state | Meaning and action |
| --- | --- |
| simulated / legacy | Demo, or older order without a recorded route. Review legacy orders separately. |
| pending / processed | The transfer is awaited or processed. Check again for settlement. |
| held / settled | Provider reports a hold or settlement. Reconcile settled amounts to the bank statement. |
| review / failed / reversed | Check for mismatched details, a failure or reversal. Investigate before sending money or refunding. |
| lookup_error in job output | Last known state retained. Check network, credentials and provider response. |

The **Mart transfers** report is restricted to the signed-in admin’s branch. It displays up to 50 captured orders in descending payment time. The check timestamp records the last attempt. Use provider records for full accounting. Changing the configuration applies to new orders. Reconcile existing orders against their original beneficiary and resolve any pending checkouts before changing ownership or platform credentials.

## Exceptions to rehearse

- **Uncertain result or interrupted checkout.** Recover the existing order and refresh its status. Avoid submitting a second payment. If status remains pending, a manager should reconcile the order and payment IDs against the matching merchant dashboard.
- **Provider outage, invalid signature or stale credentials.** Keep the basket with staff until resolved. Check provider status and webhook delivery reports. Rotating the webhook secret can invalidate delayed events signed with the prior secret. Reconcile affected orders against the provider API.
- **Wrong amount, other method, partial refund or dispute.** Escalate for merchant review. The integration checks capture evidence at issuance. Signed external refund notices trigger manual review. Disputes and bank account reconciliation require separate controls. Establish a manual hold and refund process before a pilot.
- **Accounting.** The printable bill documents the basket. Have the merchant validate GST invoice requirements, records retention and POS stock adjustments before using it for business reporting.

## Evidence and references

Run `node --test tests/payments.test.js tests/marketplace.test.js` for offline checks of the outgoing requests, response matching, signature verification and failure paths. These use a fake provider transport. They cannot validate a particular merchant account, Android handoff or actual bank settlement.

Route request fields and the transfer lookup path were checked against [Razorpay’s Node SDK 2.9.8](https://www.npmjs.com/package/razorpay/v/2.9.8), specifically `dist/types/orders.d.ts`, `dist/types/transfers.d.ts` and `dist/resources/payments.js`. Validate current [Route product terms and activation](https://razorpay.com/docs/payments/route/) with the provider. All local tests use fixtures.

The integration follows Razorpay's [order request and response examples](https://github.com/razorpay/razorpay-node/blob/master/documents/order.md), [payment lookup path](https://github.com/razorpay/razorpay-node/blob/master/lib/resources/orders.js) and [webhook signature helper](https://github.com/razorpay/razorpay-node/blob/master/lib/utils/razorpay-utils.js). Check current [Checkout setup](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) and [webhook validation](https://razorpay.com/docs/webhooks/validate-test/) when configuring a merchant.
