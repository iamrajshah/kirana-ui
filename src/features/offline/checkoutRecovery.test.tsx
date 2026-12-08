import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { blank, type Snapshot, type Entry } from './counterJournal';
import { CounterReceipt } from './CounterReceipt';
import { issuedReceipt, type CheckoutDraft } from './useOfflineBilling';

vi.mock('./counterSync', () => ({ wake: vi.fn(), useCounterKey: vi.fn() }));
vi.mock('./counterTranslations', () => ({ default: { t: (name: string) => name } }));

const product = {
  id: '1',
  name: 'Tea',
  sku: null,
  barcodes: [],
  price: 10000,
  mrp: 12000,
  hsn: null,
  gst: 0,
  unit: null,
  quantity: 8,
};
const snapshot: Snapshot = {
  id: 'counter',
  prepared: 1,
  expires: 90000,
  numbers: ['R1'],
  mode: 'SIMPLE_RECEIPT',
  seller: {},
  products: [product],
  customers: [],
  debts: [],
};
const sale: Entry = {
  seq: 1,
  at: 5,
  intent: 'request',
  customer: null,
  lines: [{ id: '1', quantity: 1, unitPrice: 10000 }],
  cash: 10000,
  total: 10000,
  collectInvoice: null,
};
const draft: CheckoutDraft = {
  items: [
    {
      variant_id: '1',
      product_name: 'Tea',
      sku: '',
      quantity: 1,
      unit_price: 100,
      discount_type: 'amount',
      discount_amount: 0,
    },
  ],
  discount: 0,
  customer: null,
  place: '',
  tender: 'cash',
};
describe.each([true, false])('replaying a bill (archived=%s)', (archived) => {
  const j = archived
    ? { ...blank('owner'), archive: [{ snapshot, entries: [sale] }] }
    : { ...blank('owner'), snapshot, entries: [sale] };
  it('returns the issued receipt only for the same financial intent', () => {
    expect(issuedReceipt(j, 'request', draft)?.e).toBe(sale);
    for (const other of [
      { items: [{ ...draft.items[0], quantity: 2 }] },
      { customer: '9' },
      { place: '27' },
      { tender: 'credit' as const },
      { tender: 'electronic' as const },
      { discount: 5 },
    ])
      expect(() => issuedReceipt(j, 'request', { ...draft, ...other })).toThrow('already issued');
    expect(issuedReceipt(j, 'different', draft)).toBeUndefined();
  });
});
it.each([
  [8000, false],
  [null, false],
  [12000, true],
])('receipt applies whole-bill savings with second MRP %s', (mrp, show) => {
  const s = {
    ...snapshot,
    products: [product, { ...product, id: '2', mrp: mrp as number | null }],
  };
  const e = {
    ...sale,
    total: 20000,
    cash: 20000,
    lines: [...sale.lines, { id: '2', quantity: 1 }],
  };
  const html = renderToStaticMarkup(<CounterReceipt s={s} e={e} />);
  expect(html.includes('offlineCounter.savings')).toBe(show);
  if (show) expect(html).toContain('₹40.00');
});
