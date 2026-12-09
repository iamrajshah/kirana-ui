# QA handoff · Offline billing in Kirana POS web

**8 December 2026 · Manual acceptance procedure**

Use this guide to decide whether a cashier can finish the same bill during an outage and trust the books after reconnection. Record the deployed POS revision, API deployment and migration receipt before testing. Run financial scenarios in a disposable shop with a known opening balance.

### Live web result

**Pass for the three-hour financial journey on 9 December 2026.**
Chrome used the deployed POS `125c99f` and Railway API `68207dd` with synthetic
data in an isolated seven-day trial. Browser network isolation ran from
15:54:27 to 19:07:22 IST (3 h 12 min 55 s). The browser received zero Railway
responses during the outage. No clock acceleration was used.

| QA receipt | What happened | Verified outcome |
| --- | --- | --- |
| K26-27-000515 | Paid the original draft in cash offline and reprinted | One ₹100 sale and one payment. Both copies agreed. |
| K26-27-000516 | Sold two units on Khata | ₹200 added to the customer's balance. |
| K26-27-000517 | Collected ₹100 at 90 minutes | Applied to 516 once. No additional invoice or stock movement. |
| K26-27-000518 | Took ₹100 cash during the retry of 515 | New bill succeeded while the acknowledgement was held. |

The test dropped the first acknowledgement after Railway committed the sale.
POS displayed four synced transactions and 193 minutes offline. Two API
readbacks verified three new invoices worth ₹400, three cash payments worth
₹300, stock 20 to 16 and Khata ₹500 to ₹600. The opening invoice stayed
unpaid. A second reconnect and a Chrome restart preserved all four receipt
numbers with zero pending. Closing released unused stock. No shift was created.

An earlier attempt stopped after Chrome's online flag reset. The two original
receipts synced once each before the fresh run. See the
[release record](https://github.com/iamrajshah/kirana-context/blob/main/test-runs/2026-12-09-offline-counter-release.md#live-financial-test)
for the monitoring gap and scope. The six-hour real-time run and
[physical thermal prints](thermal-printer-qa.md) remain separate checks.

### Blank worksheet for the next run

| Run detail | Fill in before testing |
| --- | --- |
| Tester, date, browser/version, operating system | |
| POS URL/build, API URL/build, QA shop, cashier and firm | |
| Outage start, reconnect time, last confirmed receipt time | |
| Printer/model or Save as PDF, paper width | |
| Evidence folder or ticket reference | |

### 1. Prepare a disposable counter

1. Have the local **built** POS and matching API running against a disposable MySQL database with the candidate migration `20261208130000_independent_web_counter` applied. The POS needs HTTPS or localhost for its service worker. Verify the POS is calling the QA API. A Vite development server or a production shop is unsuitable for this exercise.
2. Use a persistent browser profile, an eligible registered web cashier, and a shop with Billing, Payments and Customers/Khata enabled. Use fake customer details. Start with no shift open. Keep other users out of this shop during the main run so changes can be attributed to this till.
3. Use **Tea**, selling price **₹100**, MRP **₹120**, 20 saleable units, simple receipt mode and no tax or discounts for the main run. Create or ask for one QA customer with a single unpaid ₹500 invoice (`QA-OPEN` in the supplied fixture). Record opening stock, cash, invoice count and customer balance. The ₹500 invoice is already in the baseline.
4. Sign in online. Open **Billing** directly. Wait for **Ready for offline billing** without opening a shift or manually preparing a counter. Open **Receipts and collections**, note the allowance and its validity, then use **Back to billing**. Start the long run with more than six hours of validity left and at least four units of Tea allocated. If readiness fails, record the displayed reason and mark dependent steps **Blocked**.
5. Use separate fresh shops or resettable fixtures for the extra cases in section 5. Do the following main run without mixing in any other sale or collection.

### 2. Finish a live bill during a six-hour outage

| Step | Action | Expected result and evidence |
| --- | --- | --- |
| A1 | In **Billing**, search for Tea, add one, and leave the ₹100 walk-in bill open. Note its quantity and payable. | A single draft exists on the ordinary Billing page. |
| A2 | Record the time. Disconnect this QA browser from the network. In Chromium, Network → **Offline** also works for this tab. Keep the signed-in tab open. | The offline indicator appears with pending count and elapsed time. The item, quantity and ₹100 payable are still in the same draft. |
| A3 | At about hour three, choose **Pay cash** on that draft. Record the issued receipt number as **A**. | One receipt, total ₹100, cash ₹100, balance zero. The next bill starts empty. No shift or separate counter setup is requested. |
| A4 | Open **Print receipt**. Confirm the shop, number A, item, ₹100 total and ₹100 received. Save a PDF; print one physical copy if a printer is available. Reopen A and print it again. | The same number and amounts appear on both copies. Pending transactions remain at one. Record paper and PDF results separately. |
| A5 | On a new bill add two Tea. Choose **Add to Khata**, select the QA customer when prompted, then confirm. Record receipt **B**. | One ₹200 unpaid sale, no cash, customer balance ₹700 including the opening ₹500. The walk-in attempt did not create a separate bill. |
| A6 | Refresh **Billing** in the active tab while offline. Open **Receipts and collections**, record both numbers and refresh that page too. | Both routes reopen with the same two pending receipts and no new sale. Record a browser restart or discarded tab separately. |
| A7 | At about hour six, select the QA customer and receipt B under **Outstanding invoice**. Enter **100** in **Collection amount**, then choose **Record cash collection** once. Record collection receipt **C**. | Available balance goes from ₹700 to ₹600. B has ₹100 left. C is a collection against B, with no new sale and no stock movement. Three transactions await upload. |

Keep a real six-hour run on the clock for sign-off. A short smoke run or a controlled test clock is useful for iteration. Identify which method was used on the result sheet.

#### Check the offline page cache after a web release

Run `npm run build` followed by `npm run test:offline-shell` with Chrome installed. This checks the built service worker against the Pages redirect from `/index.html` to `/`. Run A6 in an authenticated QA shop too. The automated shell check uses an empty test page and does not exercise account data.

When upgrading an existing counter, first reconnect and confirm that no receipts are pending. Close all POS tabs, reopen online, and wait for offline readiness before disconnecting. Do not clear browser storage. If an offline reload fails, reconnect in the same browser profile and reconcile the original receipt numbers before attempting another sale.

### 3. Reconnect and keep selling

1. While still offline, start another ₹100 walk-in bill for one Tea. Keep the draft visible. For a repeatable overlap, have QA briefly delay receipt acknowledgements on the **local test fixture** before reconnecting. Ordinary network throttling may also leave the queue visible.
2. Reconnect. While earlier receipts are visibly pending or syncing, finish the new draft with **Pay cash**. Record receipt **D**. The cashier should get one ₹100 cash receipt and remain able to work. If the queue drained too quickly to witness the overlap, mark that step **Not observed** and repeat on a fresh fixture with controlled delay.
3. Wait for all four receipts to be confirmed. Capture the notification with the actual outage duration. Refresh and open **Receipts and collections** again. The expected count is **0 pending, 4 confirmed**. Record the four distinct receipt numbers.
4. With connectivity restored, open **Invoices**, **Payments**, **Inventory** and the customer's **Khata**. Compare their records with the table below. Have a second tester or developer independently check the QA database. The server verifier is `kirana-server/scripts/verify-offline-browser-balances.cjs` and accepts the path to the disposable seed fixture. Keep the fixture file private.

### 4. Reconcile the money and stock

| Measure | Expected in the main run | Actual |
| --- | --- | --- |
| New sales | A ₹100 paid, B ₹200 with ₹100 remaining, D ₹100 paid. Three new invoices, ₹400 gross. C points to B. | |
| Cash | A ₹100 + C ₹100 + D ₹100 = **₹300**, three distinct payment records. | |
| Customer Khata | ₹500 opening + ₹200 B − ₹100 C = **₹600**. The original ₹500 invoice is still unpaid. | |
| Physical Tea stock | 20 − 1 − 2 − 1 = **16**. C and both prints move zero units. The available offline allowance is a different figure. | |
| Posting and drawer | Four distinct counter postings in sequence. Zero shifts created. A second reconnect or reload does not change any total or count. | |

If a number differs, capture the receipt numbers, timestamps, amounts, pending count and build. Keep the original QA browser profile and journal available for reconciliation. Avoid creating replacement sales, re-entering collections or clearing site storage while the outcome is uncertain.

### 5. Regression and exception tracker

The last column records automated evidence separately from manual sign-off. Run each row independently on disposable data. Enter **Pass**, **Fail**, **Blocked** or **Not observed**, plus an evidence reference. Findings R1–R7 have details in the [code review](offline-billing-review-2026-12-08.md).

| ID | Steps | Pass condition | Manual result | 9 December automated evidence |
| --- | --- | --- | --- | --- |
| Q01 | Run sections 1–4 with browser offline. Repeat on a new fixture with Wi-Fi connected and only the local QA API unreachable. | Both outages are detected. Each run independently reconciles to the table above. | Not run | Partial. Live browser outage passed for 193 minutes. Six hours and API-only failure used controlled local tests. |
| Q02 | On another fixture, choose **Receipts and collections → Offline stock and collections** while online. Enable **Assign this firm’s existing unpaid invoices**, save and wait until ready. Repeat the main run, selecting QA-OPEN instead of B for C. | Opening invoice has ₹400 due; B has ₹200 due. Customer still owes ₹600. One collection, on QA-OPEN only. | Not run | Outside this run. |
| Q03 | Use the local browser verifier's lost-acknowledgement case. It withholds one successful response after the server commits. Finish another sale while retry is pending and reconnect twice. | One database posting per original receipt, exactly one stock/ledger/payment effect per intent. A network disconnect alone cannot establish that the server already committed. | Not run | Pass. The live retry preserved the original invoice and payment IDs while receipt 518 completed. Two subsequent reads agreed. |
| Q04 | With engineering assistance interrupt the UI after a ₹100 receipt is recorded but before the draft clears. Recover it. First retry unchanged. In a fresh run change the quantity to two before clicking Pay. | Unchanged retry retrieves A once. Changed draft is preserved and the cashier is explicitly told what was already issued. A ₹100 receipt cannot confirm a ₹200 draft. R1. | Not run | Outside this run. |
| Q05 | With the local API otherwise healthy, make offline storage unavailable on a fresh QA browser. Try a normal online cash sale. Repeat with only the vault service unavailable in the QA fixture. | The cashier can safely complete a known-new online sale or explicitly recover an uncertain payment. No plaintext draft, doubled sale or unexplained dead end. R2. | Not run | Outside this run. |
| Q06 | Use a fresh single-counter shop with 10 saleable units and default five-unit offline preparation. While connected, try selling six units in one normal bill. Separately check a second counter's available stock. | The issuing till can use its own units without allowing another counter to consume its reservation. Total sold never exceeds physical stock. R3. | Not run | Outside this run. |
| Q07 | In QA, record a valid offline cash sale. Before reconnecting, have an administrator disable Khata for the test shop. Reconnect and inspect recovery, then restore the test setting. | New unauthorized actions are refused. An authorized reconciliation process can account for the already-issued receipt exactly once and release any unused reservation. R4. | Not run | Outside this run. |
| Q08 | Print two offline test bills. First use two ₹100 items with MRPs ₹120 and ₹80. Then repeat with the second MRP unknown. Compare with the final online invoice/PDF. | First bill has zero total saving. Second omits the bill-level savings figure. Neither prints ₹20 saved. R5. | Not run | Outside this run. |
| Q09 | Once all receipts reconcile, choose **Finish counter and release unused stock**. Leave the POS online through two sync cycles. Try a read-only backup export of the QA shop. | After intentional release, an operator can keep the counter paused long enough to export and verify reservations are released. R6. | Not run | Partial. All 16 remaining units became available after close. Two-cycle pause and backup export were outside this run. |
| Q10 | In an isolated volume fixture complete a batch of ordinary online sales. Check out again after acknowledged sales are reconciled. Compare journal size and checkout latency across batches. | Resolved attempts have a bounded retention policy. A pending ambiguous attempt still survives restart. R7. | Not run | Outside this run. |
| Q11 | Offline, try walk-in credit, selling more than reserved stock and collecting more than the selected invoice's balance. Try an electronic tender requiring confirmation. Then enter one valid cash sale. | Clear guidance for each refusal; stock, receipt count, cash and Khata stay unchanged until the valid sale. | Not run | Outside this run. |
| Q12 | Offline, attach a named customer to a ₹100 sale. Open the payment choice, enter ₹40 cash, issue the bill and print. Reconnect. | Exactly ₹40 cash and ₹60 added to Khata, one unit sold, one invoice. The paper, PDF and server agree. | Not run | Outside this run. |
| Q13 | Repeat with a valid GST test firm. Use a two-item invoice with a line discount and a small bill discount that creates a paise remainder. Compare receipt lines and total with the final invoice. | Tax components, discount and payable agree to the paise. A reprint leaves all totals alone. | Not run | Outside this run. |
| Q14 | In the QA browser's storage inspector, look for a distinctive fake customer/product used in an offline draft and an issued receipt. Inspect the billing draft and counter journal records. After reconciling, sign out and sign in as a second QA cashier, then as the original. | The stored billing payloads contain ciphertext. The second cashier cannot see the first cashier’s receipts or draft. The authorized cashier can recover them. Printed PDFs are readable documents. | Not run | Partial. Draft and journal ciphertext checks passed. Cashier switching was outside this run. |
| Q15 | While offline, exhaust a small allowance or reach its test validity boundary. Separately, after issuing a receipt, close the browser completely and reopen first offline, then online as the same cashier. | An expired or exhausted allowance never issues more receipts. If a full restart loses the in-memory key, the UI explains how to reconnect. The original receipt reconciles intact. | Not run | Partial. Online restart recovered all four confirmations. Limit, expiry and offline restart checks were outside this run. |
| Q16 | On a fresh shop, open a shift, issue a cash receipt offline and reconnect. On a separate fixture use the legacy shift-linked scenario where a shift closes before a late receipt uploads. Retry upload. | The shift that covered the sale has the expected cash effect once. The cashier's counted closing cash is preserved. The no-shift run in section 4 also passes. | Not run | Only the no-shift baseline passed here. Shift-linked scenarios remain separate. |
| Q17 | Repeat the ordinary prepare, sale, print and reconnect smoke test on each supported web browser used at the counter. Record version, persistence permission, print destination and paper width. | Results identify browser support explicitly. A saved PDF and a physical print have distinct evidence. | Not run | Partial. Chrome reprint and 58 mm and 80 mm PDFs passed. [Physical paper](thermal-printer-qa.md) and other browsers remain open. |

### Owner-assisted settlement after loss of access

1. On the QA till, issue one ₹100 offline cash sale and record the receipt number. Withdraw that till from use. In **Receipts and collections → Recover saved receipts**, pause and download the encrypted file. If the original session has been revoked, download the saved encrypted receipts from Login on that same browser profile.
2. Use a current owner session for the same shop. Open **Recover saved receipts** from the counter or account export page and select the latest file. Check each receipt total and the already confirmed count against the till. Confirm that the original till has been withdrawn.
3. Approve once, then review and approve the same file again. Verify exactly one sale, one payment and one stock deduction. Confirm that the remaining allowance has been released. Verify another shop's owner cannot review the file.
4. Reconnect the original till, verify it remains paused and check the archived receipt. If the original session was revoked, use a current owner session to confirm the settlement on the server. Only resume a till that the owner intends to return to service.

### Browser storage unavailable

1. In a disposable browser profile, block only journal storage while the API is healthy. Try an ordinary cash sale. Open **Start a separate online bill**, re-enter the items and record the link.
2. Complete the new online sale, reopen its link and open the issued invoice. Confirm one invoice and one cash payment in the shop. Repeat with only the vault-key endpoint unavailable.
3. Restore storage, sign in as the original cashier and inspect previously saved receipts. Opening the separate workspace must preserve them.

### 6. Sign-off

Record each failed step, expected and actual values, affected receipt number, tester and follow-up owner. Keep business and device identifiers out of shared screenshots. Release sign-off needs the cash/stock/Khata reconciliation, recovery of uncertain outcomes, the outstanding review fixes and a repeat of the relevant failed cases on the candidate intended for deployment.
