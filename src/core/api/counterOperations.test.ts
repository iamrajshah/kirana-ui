import { configureStore } from '@reduxjs/toolkit';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiSlice } from './apiSlice';
import { invoiceApi } from './invoiceApi';
import { shiftApi } from './shiftApi';
import { reportsApi } from './reportsApi';
import { paymentApi } from './paymentApi';
import { supplierApi } from './supplierApi';
import { customerApi } from './customerApi';
import { productApi } from './productApi';
import { createImportFormData, importExportApi } from './importExportApi';
import { lifecycleApi } from './lifecycleApi';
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
let respond: () => Response;
beforeEach(() => {
  store = makeStore();
  calls.length = 0;
  respond = () => Response.json({ success: true, data: { id: 'returned-id' } });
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
      body:
        text && request.headers.get('content-type')?.includes('application/json')
          ? JSON.parse(text)
          : text || undefined,
    });
    return respond();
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

it('looks up, corrects and labels catalog variants using the staff routes and preserves zero inputs', async () => {
  const catalog = productApi.endpoints;
  await store
    .dispatch(catalog.getProducts.initiate({ search: 'rice' }, { subscribe: false }))
    .unwrap();
  query('/products', { search: 'rice' });
  await store.dispatch(catalog.getProductById.initiate('12', { subscribe: false })).unwrap();
  query('/products/12');
  await store
    .dispatch(catalog.searchVariants.initiate({ search: ' dal ' }, { subscribe: false }))
    .unwrap();
  query('/products/search', { q: 'dal' });
  await store
    .dispatch(catalog.searchVariants.initiate({ search: '' }, { subscribe: false }))
    .unwrap();
  query('/products/catalog');
  await store
    .dispatch(catalog.lookupBarcode.initiate('8900000000000', { subscribe: false }))
    .unwrap();
  query('/products/barcode/8900000000000/lookup');
  await store
    .dispatch(catalog.scanBarcode.initiate('8900000000000', { subscribe: false }))
    .unwrap();
  query('/products/barcode/8900000000000');
  await store.dispatch(catalog.generateStoreBarcode.initiate({ variantId: '9' })).unwrap();
  last('POST', '/products/barcode/generate', { variantId: '9' });
  await store
    .dispatch(
      catalog.updateVariant.initiate({ id: '9', data: { gst_percent: 0, mrp_price: null } })
    )
    .unwrap();
  last('PATCH', '/variants/9', { gst_percent: 0, mrp_price: null });
  const cost = {
    purchase_price: 0,
    additional_cost_per_unit: 0,
    source: 'MANUAL_CORRECTION' as const,
    reason: 'Supplier correction',
  };
  await store.dispatch(catalog.updateVariantPurchaseCost.initiate({ id: '9', ...cost })).unwrap();
  last('PATCH', '/variants/9/purchase-cost', cost);
  respond = () => Response.json({ data: [{ variant_id: '9', purchase_price: '0.00' }] });
  expect(
    (
      await store
        .dispatch(catalog.getProductPurchaseCosts.initiate('12', { subscribe: false }))
        .unwrap()
    ).data[0].variant_id
  ).toBe('9');
});
it('checks scope and review before committing a master import in bounded batches', async () => {
  const jobs = importExportApi.endpoints;
  const file = new File(['name,price\nRice,20'], 'items.csv', { type: 'text/csv' });
  await store
    .dispatch(
      jobs.uploadImportFile.initiate({
        file,
        type: 'PRODUCT',
        sellingPriceBasis: 'INCLUSIVE',
        autoCreateCategories: true,
      })
    )
    .unwrap();
  expect(calls.at(-1)).toMatchObject({ method: 'POST', path: '/import/upload' });
  expect(String(calls.at(-1)?.body)).toContain('INCLUSIVE');
  expect(String(calls.at(-1)?.body)).toContain('name="file"');
  const uploaded = createImportFormData(file, 'PRODUCT').get('file') as File;
  expect(uploaded.name).toBe('items.csv');
  expect(uploaded.size).toBe(file.size);
  await store
    .dispatch(
      jobs.getImportJobs.initiate({ page: 2, limit: 35, type: 'PRODUCT' }, { subscribe: false })
    )
    .unwrap();
  query('/import', { page: '2', limit: '35', type: 'PRODUCT' });
  await store.dispatch(jobs.getImportJob.initiate('22', { subscribe: false })).unwrap();
  query('/import/22');
  await store.dispatch(jobs.commitImportJob.initiate('22')).unwrap();
  last('POST', '/import/22/commit', { batchSize: 50 });
  respond = () => Response.json({ message: 'Job not ready' }, { status: 409 });
  await expect(store.dispatch(jobs.commitImportJob.initiate('22')).unwrap()).rejects.toMatchObject({
    status: 409,
  });
});
it('returns file URLs on successful downloads and preserves an error body without creating a file', async () => {
  const jobs = importExportApi.endpoints;
  const files = vi.fn(() => 'blob:fixture-export');
  vi.stubGlobal(
    'URL',
    class extends URL {
      static readonly createObjectURL = files;
    }
  );
  const requests = [
    {
      path: '/import/templates/PRODUCT',
      fetch: () =>
        store
          .dispatch(
            jobs.downloadImportTemplate.initiate({
              type: 'PRODUCT',
              profile: 'MARGBOOKS',
              format: 'EXCEL',
            })
          )
          .unwrap(),
      params: { profile: 'MARGBOOKS', format: 'EXCEL' },
    },
    {
      path: '/import/22/review',
      fetch: () => store.dispatch(jobs.downloadImportReview.initiate('22')).unwrap(),
      params: {},
    },
    {
      path: '/import/export/ledger',
      fetch: () => store.dispatch(jobs.exportData.initiate({ type: 'ledger' })).unwrap(),
      params: { format: 'CSV' },
    },
  ];
  for (const item of requests) {
    respond = () =>
      new Response('fixture spreadsheet', {
        headers: { 'content-type': 'application/octet-stream' },
      });
    await expect(item.fetch()).resolves.toBe('blob:fixture-export');
    last('GET', item.path);
    expect(calls.at(-1)?.params).toEqual(item.params);
    respond = () => new Response('shop export unavailable', { status: 409 });
    await expect(item.fetch()).rejects.toMatchObject({
      status: 409,
      data: 'shop export unavailable',
    });
  }
  expect(files).toHaveBeenCalledTimes(requests.length);
});
it('uses the public legal version, account consent state and owner-supported account requests', async () => {
  const lifecycle = lifecycleApi.endpoints;
  respond = () =>
    Response.json({
      data: { plans: [], legal: { termsVersion: '2026-01', privacyVersion: '2026-01' } },
    });
  expect(
    (
      await store
        .dispatch(lifecycle.getPublicProduct.initiate(undefined, { subscribe: false }))
        .unwrap()
    ).legal.termsVersion
  ).toBe('2026-01');
  query('/public/product');
  await store
    .dispatch(
      lifecycle.getPublicProduct.initiate({ suppressErrorToast: true }, { subscribe: false })
    )
    .unwrap();
  query('/public/product');
  respond = () => Response.json({ data: { consents: [], deletionRequest: null } });
  expect(
    await store
      .dispatch(lifecycle.getAccountSummary.initiate(undefined, { subscribe: false }))
      .unwrap()
  ).toEqual({ consents: [], deletionRequest: null });
  query('/account');
  respond = () => Response.json({ data: { id: 'support', status: 'REQUESTED' } });
  const help = { subject: 'Lost device', message: 'Recover access for the owner' };
  expect((await store.dispatch(lifecycle.createSupportRequest.initiate(help)).unwrap()).id).toBe(
    'support'
  );
  last('POST', '/account/support', help);
  const reason = { reason: 'Close training registration' };
  await store.dispatch(lifecycle.requestAccountDeletion.initiate(reason)).unwrap();
  last('POST', '/account/deletion-request', reason);
});
