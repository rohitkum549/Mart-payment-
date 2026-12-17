# Technical decisions

| Decision | Reason | Validation |
| --- | --- | --- |
| Keep platform identity separate from branch identity | A branch manager must never gain platform permission by changing a request field. Existing staff role constraints can stay intact. | Role denial tests and atomic branch creation |
| Keep one service with local transactions | The stock movement, order and rate snapshot must succeed or fail together. No database lock should span a provider call. | Race two orders for one pack. Close and reopen the database. |
| Freeze the net transfer in integer paise | Historical terms must survive rate changes, and the recipient must come from the server. | Compare the outgoing Route payload and incoming transfer to the frozen amount. |
| Record refund processing before submission | A lost response cannot safely be treated as a failure. Retry by reading the original receipt only. | Lose the response, return a mismatched amount, then confirm the matching refund. Count POSTs. |
| Use a saved recovery key | A randomly issued one-time secret allows self-service without a messaging provider. A customer must keep the key before losing the password. | Reuse fails, old devices lose access and bill history persists. |

## References and remaining checks

- [GitHub Spec Kit](https://github.com/github/spec-kit) supplied the feature, plan and task workflow. CLI version 1.5.1 was used in an isolated project. Versioned artifacts live here.
- [SQLite transactions](https://sqlite.org/lang_transaction.html) describe immediate write transactions. Repeat contention and backup tests with pilot volumes.
- [Razorpay Route](https://razorpay.com/docs/payments/route/) and [refund APIs](https://razorpay.com/docs/api/refunds/) are the provider references. Confirm linked account activation, supported reversals, receipts, charge allocation and settlement status on the merchant’s test account. Local fixtures cannot establish provider acceptance.
- [OWASP Forgot Password Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html) covers reset handling and session invalidation. Review offline key storage and support for customers who lose both credentials before deployment.
