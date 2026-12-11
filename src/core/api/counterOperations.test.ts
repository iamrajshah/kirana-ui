import { configureStore } from '@reduxjs/toolkit';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiSlice } from './apiSlice';
import { invoiceApi } from './invoiceApi';
import { shiftApi } from './shiftApi';
import { reportsApi } from './reportsApi';
import { paymentApi } from './paymentApi';
import { supplierApi } from './supplierApi';
import { customerApi } from './customerApi';
import { storefrontOrderApi } from './storefrontOrderApi';

interface WireRequest {
  path: string;
  method: string;
  params: Record<string, string>;
  body?: unknown;
  key: string | null;
}
const calls: WireRequest[] = [];
const makeStore = () =>
  configureStore({
    reducer: { [apiSlice.reducerPath]: apiSlice.reducer },
    middleware: (defaults) => defaults().concat(apiSlice.middleware),
  });
let store: ReturnType<typeof makeStore>;
beforeEach(() => {
  store = makeStore();
  calls.length = 0;
  const NativeRequest = Request;
  vi.stubGlobal(
    'Request',
    class extends NativeRequest {
      constructor(input: RequestInfo | URL, init?: RequestInit) {
        super(input, init ? { ...init, signal: undefined } : init);
      }
    }
  );
  vi.stubGlobal('fetch', async (request: Request) => {
    const url = new URL(request.url);
    const text = await request.text();
    calls.push({
      path: url.pathname.replace(/^\/api\/v1/, ''),
      method: request.method,
      params: Object.fromEntries(url.searchParams),
      key: request.headers.get('idempotency-key'),
      body: text ? JSON.parse(text) : undefined,
    });
    return Response.json({ success: true, data: { id: 'returned-id' } });
  });
});
afterEach(() => {
  store.dispatch(apiSlice.util.resetApiState());
  vi.unstubAllGlobals();
});
function last(method: string, path: string, body?: unknown) {
  expect(calls.at(-1)).toEqual(expect.objectContaining({ method, path, body }));
}
function query(path: string, params: Record<string, string> = {}) {
  last('GET', path);
  expect(calls.at(-1)?.params).toEqual(params);
}

it('retains invoice versions during held-bill handoffs, edits and cancellation', async () => {
  const api = invoiceApi.endpoints;
  const version = { id: '42', expected_version: 3 };
  await store.dispatch(api.getHeldBills.initiate({ take: 25 }, { subscribe: false })).unwrap();
  query('/invoices/held', { take: '25' });
  await store
    .dispatch(api.claimHeldBill.initiate({ ...version, counter_label: 'Desk 1' }))
    .unwrap();
  last('POST', '/invoices/held/42/claim', { expected_version: 3, counter_label: 'Desk 1' });
  await store.dispatch(api.renewHeldBill.initiate(version)).unwrap();
  last('POST', '/invoices/held/42/renew', { expected_version: 3 });
  await store.dispatch(api.releaseHeldBill.initiate(version)).unwrap();
  last('POST', '/invoices/held/42/release', { expected_version: 3 });
  await store
    .dispatch(api.takeoverHeldBill.initiate({ ...version, counter_label: 'Desk 2' }))
    .unwrap();
  last('POST', '/invoices/held/42/takeover', { expected_version: 3, counter_label: 'Desk 2' });
  const edit = {
    expected_version: 4,
    items: [{ variant_id: '22', quantity: 2 }],
    customer_id: '9',
  };
  await store.dispatch(api.updateInvoice.initiate({ id: '42', data: edit })).unwrap();
  last('PUT', '/invoices/42', edit);
  await store
    .dispatch(
      api.cancelInvoice.initiate({ id: '42', expected_version: 5, reason: 'Duplicate draft' })
    )
    .unwrap();
  last('POST', '/invoices/42/cancel', { expected_version: 5, reason: 'Duplicate draft' });
});
it('keeps invoice and payment idempotency keys, tender amounts, and customer allocations on the wire', async () => {
  const api = invoiceApi.endpoints;
  const items = [{ variant_id: '12', quantity: 2, price: 50 }];
  const key = 'counter-fixture-intent';
  const cashier = { customer_id: '9', items, idempotency_key: key };
  await store.dispatch(api.createInvoice.initiate(cashier)).unwrap();
  last('POST', '/invoices', cashier);
  expect(calls.at(-1)?.key).toBe(key);
  await store.dispatch(api.createInvoice.initiate({ items })).unwrap();
  expect(calls.at(-1)?.key).toBeNull();
  const pay = paymentApi.endpoints;
  const allocation = {
    customer_id: '9',
    amount: 100,
    payment_mode: 'CASH' as const,
    invoice_allocations: [
      { invoice_id: '42', amount: 70 },
      { invoice_id: '43', amount: 30 },
    ],
    idempotency_key: 'collect-1',
  };
  await store.dispatch(pay.createPayment.initiate(allocation)).unwrap();
  last('POST', '/payments', allocation);
  expect(calls.at(-1)?.key).toBe('collect-1');
  const split = {
    invoice_id: '42',
    tenders: [
      { payment_mode: 'CASH' as const, amount: 40 },
      { payment_mode: 'UPI' as const, amount: 60, reference_note: 'fixture-transfer' },
    ],
    idempotency_key: 'split-1',
  };
  await store.dispatch(pay.createSplitPayment.initiate(split)).unwrap();
  last('POST', '/payments/split', split);
  expect(calls.at(-1)?.key).toBe('split-1');
  await store
    .dispatch(api.getPendingInvoicesByCustomer.initiate('9', { subscribe: false }))
    .unwrap();
  query('/invoices/customers/9/pending-invoices');
  await store.dispatch(api.getInvoiceById.initiate('42', { subscribe: false })).unwrap();
  query('/invoices/42');
  await store
    .dispatch(
      api.getInvoices.initiate({ skip: 10, take: 5, status: 'DRAFT' }, { subscribe: false })
    )
    .unwrap();
  query('/invoices', { skip: '10', take: '5', status: 'DRAFT' });
  await store.dispatch(pay.getPayments.initiate(undefined, { subscribe: false })).unwrap();
  query('/payments');
});
it('sends the counted drawer amount only on shift close and assigns adjustments to the chosen shift', async () => {
  const api = shiftApi.endpoints;
  await store.dispatch(api.getCurrentShift.initiate(undefined, { subscribe: false })).unwrap();
  query('/shifts/current');
  await store.dispatch(api.getShifts.initiate(undefined, { subscribe: false })).unwrap();
  query('/shifts');
  const opening = { opening_cash: 500, counter_label: 'North', opening_note: 'Change float' };
  await store.dispatch(api.openShift.initiate(opening)).unwrap();
  last('POST', '/shifts', opening);
  await store
    .dispatch(
      api.addShiftAdjustment.initiate({
        id: '7',
        type: 'CASH_OUT',
        amount: 10,
        note: 'Delivery change',
      })
    )
    .unwrap();
  last('POST', '/shifts/7/adjustments', { type: 'CASH_OUT', amount: 10, note: 'Delivery change' });
  await store
    .dispatch(api.closeShift.initiate({ id: '7', counted_cash: 490, closing_note: 'Balanced' }))
    .unwrap();
  last('POST', '/shifts/7/close', { counted_cash: 490, closing_note: 'Balanced' });
});
it('looks up parties, paginates firm-scoped supplier balances and preserves payment intent identity', async () => {
  const supplier = supplierApi.endpoints;
  await store
    .dispatch(
      supplier.getSuppliers.initiate({ search: '91000', page: 2, limit: 5 }, { subscribe: false })
    )
    .unwrap();
  query('/suppliers', { search: '91000', page: '2', limit: '5' });
  await store.dispatch(supplier.getSupplierById.initiate('7', { subscribe: false })).unwrap();
  query('/suppliers/7');
  await store
    .dispatch(supplier.createSupplier.initiate({ name: 'Wholesale', state_code: '27' }))
    .unwrap();
  last('POST', '/suppliers', { name: 'Wholesale', state_code: '27' });
  await store
    .dispatch(supplier.updateSupplier.initiate({ id: '7', default_purchase_firm_id: 2 }))
    .unwrap();
  last('PATCH', '/suppliers/7', { default_purchase_firm_id: 2 });
  await store
    .dispatch(supplier.addSupplierOpeningBalance.initiate({ id: '7', firm_id: 2, amount: 120 }))
    .unwrap();
  last('POST', '/suppliers/7/opening-balance', { firm_id: 2, amount: 120 });
  await store
    .dispatch(supplier.getSupplierLedger.initiate({ id: '7', firm_id: '2' }, { subscribe: false }))
    .unwrap();
  query('/suppliers/7/ledger', { page: '1', limit: '50', firm_id: '2' });
  await store
    .dispatch(
      supplier.getSupplierLedger.initiate({ id: '7', page: 3, limit: 10 }, { subscribe: false })
    )
    .unwrap();
  query('/suppliers/7/ledger', { page: '3', limit: '10' });
  const money = {
    firm_id: 2,
    amount: 50,
    payment_mode: 'CASH' as const,
    idempotency_key: 'supplier-fixture',
  };
  await store.dispatch(supplier.makeSupplierPayment.initiate({ id: '7', ...money })).unwrap();
  last('POST', '/suppliers/7/payments', money);
  const customer = customerApi.endpoints;
  const contact = { name: 'Test customer', phone: '9999999999' };
  await store.dispatch(customer.createCustomer.initiate(contact)).unwrap();
  last('POST', '/customers', contact);
  await store.dispatch(customer.updateCustomer.initiate({ id: '9', city: 'Pune' })).unwrap();
  last('PATCH', '/customers/9', { city: 'Pune' });
  await store.dispatch(customer.getCustomerById.initiate('9', { subscribe: false })).unwrap();
  query('/customers/9');
  await store
    .dispatch(customer.getCustomerLedger.initiate({ id: '9' }, { subscribe: false }))
    .unwrap();
  query('/customers/9/ledger', { page: '1', limit: '50' });
});
it('keeps supplier bank details scoped to the chosen supplier and bank account', async () => {
  const api = supplierApi.endpoints;
  const key = { supplierId: '7', bankAccountId: '2' };
  await store.dispatch(api.getBankAccounts.initiate('7', { subscribe: false })).unwrap();
  query('/suppliers/7/bank-accounts');
  const bank = {
    account_holder_name: 'Fixture',
    bank_name: 'Fixture bank',
    account_number: '12345678',
    ifsc_code: 'DEMO0000001',
    account_type: 'CURRENT',
  };
  await store.dispatch(api.createBankAccount.initiate({ supplierId: '7', ...bank })).unwrap();
  last('POST', '/suppliers/7/bank-accounts', bank);
  await store.dispatch(api.updateBankAccount.initiate({ ...key, branch_name: 'Pune' })).unwrap();
  last('PUT', '/suppliers/7/bank-accounts/2', { branch_name: 'Pune' });
  await store.dispatch(api.setPrimaryBankAccount.initiate(key)).unwrap();
  last('POST', '/suppliers/7/bank-accounts/2/set-primary');
  await store.dispatch(api.deleteBankAccount.initiate(key)).unwrap();
  last('DELETE', '/suppliers/7/bank-accounts/2');
});
it('moves a shopper order to the selected state and manages offers through the staff API', async () => {
  const api = storefrontOrderApi.endpoints;
  await store
    .dispatch(api.getIncomingStorefrontOrders.initiate(undefined, { subscribe: false }))
    .unwrap();
  query('/orders/incoming');
  await store
    .dispatch(api.updateStorefrontOrderStatus.initiate({ id: '2', status: 'ACCEPTED' }))
    .unwrap();
  last('PATCH', '/orders/2/status', { status: 'ACCEPTED' });
  await store.dispatch(api.getStorefrontOffers.initiate(undefined, { subscribe: false })).unwrap();
  query('/storefront-offers');
  const offer = { title: 'Weekend tea', product_id: '11', is_active: true };
  await store.dispatch(api.createStorefrontOffer.initiate(offer)).unwrap();
  last('POST', '/storefront-offers', offer);
  await store
    .dispatch(api.updateStorefrontOffer.initiate({ id: '6', data: { is_active: false } }))
    .unwrap();
  last('PATCH', '/storefront-offers/6', { is_active: false });
  await store.dispatch(api.deleteStorefrontOffer.initiate('6')).unwrap();
  last('DELETE', '/storefront-offers/6');
});

it('applies the selected firm, period and pagination to business reports and keeps inventory and customer-wide summaries unfiltered', async () => {
  const api = reportsApi.endpoints;
  const scope = { firmId: '2', scope: 'FIRM' as const };
  const subscribe = { subscribe: false };
  await store
    .dispatch(
      api.getSalesReport.initiate(
        { ...scope, from: '2026-11-01', to: '2026-11-30', groupBy: 'week' },
        subscribe
      )
    )
    .unwrap();
  query('/reports/sales', { ...scope, from: '2026-11-01', to: '2026-11-30', groupBy: 'week' });
  await store.dispatch(api.getOutstandingCustomers.initiate(undefined, subscribe)).unwrap();
  query('/reports/outstanding-customers');
  await store.dispatch(api.getInventorySummary.initiate(undefined, subscribe)).unwrap();
  query('/reports/inventory-summary');
  await store
    .dispatch(api.getDailyCashbook.initiate({ ...scope, date: '2026-11-12' }, subscribe))
    .unwrap();
  query('/reports/daily-cashbook', { ...scope, date: '2026-11-12' });
  await store.dispatch(api.getProfitLoss.initiate({ scope: 'CONSOLIDATED' }, subscribe)).unwrap();
  query('/reports/profit-loss', { scope: 'CONSOLIDATED' });
  await store.dispatch(api.getTopSelling.initiate({ ...scope, limit: 5 }, subscribe)).unwrap();
  query('/reports/top-selling', { ...scope, limit: '5' });
  await store
    .dispatch(
      api.getSupplierOutstanding.initiate(
        { ...scope, page: 2, limit: 50, minAmount: 100 },
        subscribe
      )
    )
    .unwrap();
  query('/reports/supplier-outstanding', { ...scope, page: '2', limit: '50', minAmount: '100' });
  await store
    .dispatch(
      api.getPurchaseRegister.initiate(
        { ...scope, supplierId: '33', status: 'FINALIZED' },
        subscribe
      )
    )
    .unwrap();
  query('/reports/purchase-register', { ...scope, supplierId: '33', status: 'FINALIZED' });
  await store.dispatch(api.getTopPayables.initiate(scope, subscribe)).unwrap();
  query('/reports/top-payables', scope);
  await store
    .dispatch(
      api.getSupplierLedgerSummary.initiate({ ...scope, supplierId: '33', page: 2 }, subscribe)
    )
    .unwrap();
  query('/reports/supplier-ledger-summary', { ...scope, supplierId: '33', page: '2' });
  await store.dispatch(api.getPurchaseTrend.initiate({ ...scope, months: 3 }, subscribe)).unwrap();
  query('/reports/purchase-trend', { ...scope, months: '3' });
  await store
    .dispatch(
      api.getSupplierPaymentHistory.initiate(
        { supplierId: '33', limit: 5, from: '2026-11-01' },
        subscribe
      )
    )
    .unwrap();
  query('/reports/supplier/33/payment-history', { limit: '5', from: '2026-11-01' });
});
