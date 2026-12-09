# Thermal printer check for offline receipts

**Manual test OFF-08 / KRN-141.** Use a QA shop. The 9 December Chrome run verified PDF output on 58 mm and 80 mm pages. Both paper checks remain open. Test only the widths your printer supports and record each separately.

## Check the printer without making a sale

1. Load the roll and check the printer driver’s paper width. Print a test page from the computer. Check the feed and the cutter if fitted.
2. Open the saved QA cash PDF for that width. Select the thermal printer, roll paper, portrait, one copy and actual size (100%). Disable browser headers and footers if offered. Check the preview for clipping. If the printable area is narrower, try **Fit to printable area** and note the scale.
3. Print once. Check the shop, receipt number, date, product, quantity, rate, tax, rightmost amount and rupee symbol. The sample ending **515** shows one item, ₹20 saved, ₹100 total and ₹100 received. A wrapped name is fine if all characters and columns remain legible. Check the last line clears the tear bar or cutter.

## Check the POS print button

Printing the PDF above checks the driver. This second check exercises the browser print dialog that Kirana opens. A short offline interval is enough.

1. Sign in online to an active **QA shop** in a regular Chrome profile. Verify the shop name. Open **Billing** and wait for **Ready for offline billing**. Check zero pending receipts. Do not use a real customer's account.
2. If that browser already has QA receipts, open **Receipts and collections**. Choose a number under **Issued receipts** or expand **Receipts from** for an archived counter. Record its status. You can reuse the cash, credit and collection receipts without posting any new transactions. If they are absent, use the short test below.
3. With the QA tab open, open Chrome DevTools, select **Network** and change the throttling menu to **Offline**. Keep the computer connected to the local network for a network printer. Wait for the POS offline indicator. Open a saved receipt and click **Print receipt**. Check the printer settings again, since the PDF viewer and browser can have different defaults.
4. Print the same receipt a second time. Check the same number, lines, totals and pending count. Cancel another print dialog and reopen the same receipt. A cancellation or empty roll must never prompt you to record the sale again. If nothing prints, check the operating system print queue before requesting another copy.
5. Check a Khata bill for ₹200 and ₹0 received at issue. Check the separate ₹100 cash collection for its own number and **Payment for** followed by the Khata invoice number. Confirm no item or amount is cut off.
6. Switch Network back to **No throttling** before closing DevTools. Keep the tab open until the pending count is zero. Reopen the same receipts and verify their numbers and totals. Reprinting alone must leave sales, payments, stock and Khata unchanged.

### If there are no saved receipts

Use a fresh, isolated QA shop with a synthetic customer. While online, prepare a simple receipt item with MRP ₹120, rate ₹100, no tax or discount and at least three units reserved. Record the starting stock and customer balance. If the item was just added, check that it is in the current allowance before disconnecting.

1. Disconnect the tab as above. Sell one unit with **Pay cash**. Print and reprint that receipt. Only one sale should be pending.
2. Bill two more units to the QA customer with **Add to Khata**. Print the unpaid receipt. Two transactions should be pending.
3. In **Receipts and collections**, choose the QA customer and that unpaid invoice. Enter ₹100 and select **Record cash collection** once. Print the collection receipt. Three transactions should be pending.
4. Reconnect and wait for zero pending. Expect **two invoices totalling ₹300, two cash payments totalling ₹200, three fewer units and ₹100 more due**. This short printer test omits the additional sale used in the three-hour outage test.

## Record the result

| Roll | Printer, connection, OS and browser | Scale and receipt numbers | Text, totals, feed and cut | Reprint and balances | Result |
| --- | --- | --- | --- | --- | --- |
| 58 mm | | | | | Not run |
| 80 mm | | | | | Not run |

Record the date, tester and a redacted photo in the [regression tracker](https://github.com/iamrajshah/kirana-context/blob/main/test-runs/evidence/2026-11-30/Kirana-Manual-Regression-Tracker.csv) under **KRN-141**. Mark an unsupported width or missing cutter as not applicable. If totals differ, keep the original browser profile and receipt numbers, stop entering transactions and reconcile before retrying.
