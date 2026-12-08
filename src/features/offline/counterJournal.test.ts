import { describe, it, expect } from 'vitest';
import { blank, issue, projection, priceBill, priceLine, type Snapshot } from './counterJournal';
const s: Snapshot = {
  id: 'test',
  prepared: 100,
  expires: 100 + 12 * 3600000,
  mode: 'SIMPLE_RECEIPT',
  seller: { supplier_name: 'QA' },
  numbers: ['R1', 'R2', 'R3'],
  products: [
    {
      id: '7',
      name: 'Tea',
      sku: null,
      barcodes: [],
      price: 10000,
      mrp: 12000,
      hsn: null,
      gst: 500,
      unit: null,
      quantity: 8,
    },
  ],
  customers: [{ id: '9', name: 'QA', balance: 50000, state_code: null, gstin: null }],
  debts: [{ number: 'OPEN', customerId: '9', due: 50000 }],
};
const credit = {
  customer: '9',
  lines: [{ id: '7', quantity: 2 }],
  cash: 0,
  total: 20000,
  collectInvoice: null,
};
describe('offline cashier journal', () => {
  it('keeps a single posting through 3h and 6h outages, double submit and clock rollback', () => {
    const j = { ...blank('qa'), snapshot: s };
    issue(j, 'test', 1, credit, s.prepared + 3 * 3600000);
    expect(() => issue(j, 'test', 1, credit, s.prepared + 3 * 3600000)).toThrow();
    expect(() => issue(j, 'test', 2, credit, s.prepared)).toThrow();
    issue(
      j,
      'test',
      2,
      { customer: '9', lines: [], cash: 30000, total: 30000, collectInvoice: 'OPEN' },
      s.prepared + 6 * 3600000
    );
    const view = projection(s, j.entries);
    expect(view.balances.get('9')).toBe(40000);
    expect(view.cash).toBe(30000);
    expect(view.stock.get('7')).toBe(6);
    expect(view.debts).toEqual([
      { number: 'OPEN', customerId: '9', due: 20000 },
      { number: 'R1', customerId: '9', due: 20000 },
    ]);
  });
  it('rejects closed grants, unauthorised customer, excessive quantity, excess collection and walk-in credit', () => {
    const j = { ...blank('qa'), snapshot: s };
    for (const [value, time] of [
      [credit, s.expires],
      [{ ...credit, customer: 'other' }, 101],
      [{ ...credit, customer: null }, 101],
      [{ ...credit, lines: [{ id: '7', quantity: 9 }], total: 90000 }, 101],
      [{ ...credit, lines: [], collectInvoice: 'OPEN', total: 60000, cash: 60000 }, 101],
    ] as const)
      expect(() => issue(j, 'test', 1, value as typeof credit, time)).toThrow();
    expect(j.entries).toHaveLength(0);
  });
  it('retains a negotiated unit rate and allocates an odd paise discount before GST', () => {
    const second = { ...s.products[0], id: '8' };
    const snapshot: Snapshot = { ...s, mode: 'GST_TAX_INVOICE', products: [...s.products, second] };
    const priced = priceBill(
      snapshot,
      [
        { id: '7', quantity: 2, unitPrice: 120, discount: 40 },
        { id: '8', quantity: 1, unitPrice: 200 },
      ],
      1
    );
    expect(priced.map(({ rate, net, tax, total }) => [rate, net, tax, total])).toEqual([
      [120, 199, 10, 209],
      [200, 200, 10, 210],
    ]);
  });
  it('rounds GST on the complete line in paise', () => {
    expect(
      priceLine(
        { ...s, mode: 'GST_TAX_INVOICE', products: [{ ...s.products[0], price: 1010, gst: 500 }] },
        { id: '7', quantity: 3 }
      ).total
    ).toBe(3182);
  });
});
