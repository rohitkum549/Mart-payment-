# Quickstart

1. From the repository root use Node 24.11 or newer and run `npm ci` and `npm run verify`.
2. Run `SWIFTCART_DB=:memory: npm start` and open `/#device`. The [practice sheet](../../docs/demo-codes.pdf) contains the milk barcode and FreshMart entrance code.
3. Follow the [HTTPS rehearsal and deployment guide](../../docs/pilot.md). Review [POS exchange](contracts/README.md) and [payment verification](../../docs/payments.md) before connecting another system.

The tests use local fixtures. Field acceptance requires separate device, vendor, bank and host evidence in the [task list](tasks.md).
