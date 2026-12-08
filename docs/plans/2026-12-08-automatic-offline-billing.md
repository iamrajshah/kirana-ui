# Offline billing in Kirana POS web

## Using the counter

Sign in online on the registered web counter. Preparation starts in the background. Opening and closing a cash shift are optional. The cashier can start an ordinary bill, attach a customer, edit quantities, and keep the same bill open when connectivity changes. The status above Billing shows when this browser is ready. First-time preparation needs eligible stock, the required shop permissions, and persistent browser storage.

During an outage, use Pay cash or Add to Khata on Billing. A named customer can also pay part in cash and leave the balance on Khata. Receipts and collections shows issued receipts, allocated debts and the customer’s cached balance with local entries applied. Open a receipt there to print it again. Card and UPI transactions that require online confirmation need connectivity. If a checkout had already reached the server before the connection dropped, the cashier must confirm its original outcome before reissuing it.

## What is saved

| Location | Contents |
| --- | --- |
| IndexedDB | An encrypted journal, including catalogue and customer snapshots, stock assigned to the counter, receipt numbers, posted and pending entries, and recent receipt archives. |
| Browser local storage | Encrypted bill drafts and payment-recovery records. Kirana’s existing login session is managed separately. |
| Service worker cache | Static application files for the offline web interface. The worker can also hold the active tab’s unlock capability in memory across a refresh. |
| Server | The authoritative MySQL records and a device secret used to derive the signed-in cashier’s encryption key. |

Local billing records use AES-256-GCM with a new random nonce per write. Record type, tenant, user and registered device are authenticated. Copying the encrypted billing records shows ciphertext. A signed-in cashier can view the data they are entitled to see and printed or exported receipts contain their normal details. A complete browser-profile compromise, an unlocked POS, and clearing site storage before upload are outside the storage protection. Sign-out locks the cashier’s records. If browser memory is lost, the same cashier can unlock saved receipts again by signing in online. Legacy records are secured as their owner returns.

## Stock, timing and reconciliation

By default a snapshot reserves up to five units per eligible item and at most half of its available stock, together with a block of receipt numbers. Its authorization lasts up to twelve hours, subject to subscription and financial-year boundaries. The same stock is excluded from other counters’ online availability. Billing checks remaining quantities, credit ownership and receipt limits before issuing a receipt. Cash collections work against this counter’s issued credit bills and any explicitly assigned older debts. The initial setup leaves existing unpaid bills available to other counters. In Receipts and collections, the cashier can optionally change the per-item limit or assign the firm’s existing invoices. Saving these settings replaces the allowance online after all issued receipts reconcile.

Each sale or collection commits to the encrypted local journal before the UI confirms it. Reprints reuse the issued number. While the app is open, the counter checks the API on connectivity changes and periodically while online. The normal successful check interval is twenty seconds. Failed requests back off to at most a minute. Once it can reach the API, the counter submits receipts in order and continues accepting new ones while it catches up. MySQL posts invoice, stock, payment and ledger changes transactionally. The server recognizes retried receipt identities. The app shows the outage duration and a confirmation after the backlog and totals reconcile. A mismatch preserves the receipts for investigation.

The app refreshes customer balances during reconciliation, at least every two minutes while connected. Catalogue and prices come from the prepared snapshot and refresh when a new allowance is issued. New or depleted items can need connectivity. If an optional cash shift was closed before upload, payments recorded during that shift update its expected cash and variance while preserving the amount actually counted.

## Reproducing the browser check

Use a disposable MySQL database. Apply the checked-in migrations and start the local API and built POS against it. Seed an isolated fixture with the server script `scripts/seed-offline-browser.cjs`. Run `scripts/verify-offline-counter.browser.cjs` in POS against that fixture with Chromium and persistent site storage. The test uses a shared test clock, real connectivity changes, a browser refresh, the print action and PDF rendering. It drops an HTTP response after the server commits and adds a further sale while the retry is outstanding. The server script `scripts/verify-offline-browser-balances.cjs` independently checks stock, payments, invoices, ledger and shift counts in MySQL.

For a repeatable six-hour run, initialize a temporary file with `0` and set `OFFLINE_TEST_CLOCK` to its absolute path in both processes. Start the disposable API with `NODE_ENV=test node --require ./scripts/offline-browser-test-clock.cjs --import tsx src/server.ts`. Set `POS_TEST_URL`, `POS_TEST_API` (including `/api/v1`), and `OFFLINE_TEST_SHOP` (the generated private fixture) for the browser script. URLs must use 127.0.0.1. Set `OFFLINE_TEST_TRANSPORT=api` to simulate an unreachable API with Wi-Fi still connected, or `OFFLINE_TEST_ASSIGN_DEBT=1` to exercise collecting an older invoice. For the older-invoice run, also pass `--existing-debt` after the fixture path when checking the balances. The verifier checks the invoice that actually received the payment. Use a fresh disposable shop and browser context for each run.

## Local verification, 8 December 2026

Chromium used the normal Billing page and a disposable MySQL shop. In one run the browser went offline. In another the network interface stayed online while the API was unreachable. Browser and server clocks were advanced to the three- and six-hour checkpoints. The test exercised the receipt print action and generated a PDF. Physical printer output still needs a counter-side check.

| Check | Observed outcome |
| --- | --- |
| Cashier begins a bill online and completes it offline | The original draft produced one ₹100 cash receipt with zero shifts opened. |
| Khata and collections | A ₹200 credit sale and ₹100 cash collection survived the outage. Separate runs collected against a new offline invoice and an older assigned invoice. |
| Lost acknowledgement and concurrent billing | The server committed a receipt before the connection was dropped. Its retry and an additional ₹100 cash sale produced exactly four posting records. |
| Independent MySQL totals | Three newly issued invoices. Three payments totalling ₹300. Stock fell from 20 to 16. Both the customer balance and ledger ended at ₹600 from an opening ₹500. |
| Encrypted persistence and access | Durable billing records contained ciphertext. The active cashier recovered saved receipts after a refresh offline and a fresh tab online. An anonymous vault-key request returned HTTP 401. Unit tests rejected a changed ciphertext and access under another cashier’s scope. |
| Legacy drawer closure | A disposable database test closed a previously linked shift, synchronized a late receipt, and retried it. Expected cash and variance updated once, and counted cash was preserved. |

### Release verification fixtures

Run the built web client and API on loopback against a disposable database. Seed a separate shop for each run. Set `OFFLINE_TEST_SHOP` to its private fixture file. Run the POS browser verifier once for a total disconnect, then with `OFFLINE_TEST_TRANSPORT=api` and `OFFLINE_TEST_ASSIGN_DEBT=1`. Follow each run with the server balance verifier, passing `--existing-debt` for the second. For the recovery and degraded-storage run, set `OFFLINE_TEST_RELEASE_CASES=1`, `OFFLINE_TEST_SERVER_ROOT` to the server checkout and `DATABASE_URL` to the disposable database. Verify this third shop with `--release-cases`. Use the same controlled clock file in the browser harness and the test API; run these cases consecutively.
