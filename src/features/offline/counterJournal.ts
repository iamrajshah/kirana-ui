import { seal, unseal } from './counterVault';

export interface Product {
  id: string;
  name: string;
  sku: string | null;
  barcodes: string[];
  price: number;
  mrp: number | null;
  gst: number;
  hsn: string | null;
  unit: string | null;
  quantity: number;
}
export interface Snapshot {
  id: string;
  prepared: number;
  expires: number;
  seller: {
    supplier_name?: string;
    gstin?: string;
    state_code?: string;
    phone?: string;
    address_line1?: string;
    footer?: string;
  };
  mode: 'GST_TAX_INVOICE' | 'SIMPLE_RECEIPT';
  numbers: string[];
  products: Product[];
  customers: Array<{
    id: string;
    name: string;
    balance: number;
    phone?: string | null;
    state_code: string | null;
    gstin: string | null;
  }>;
  ledger?: Array<{ customerId: string; at: number; amount: number; description: string }>;
  debts: Array<{ number: string; customerId: string; due: number }>;
}
export interface Line {
  discount?: number;
  unitPrice?: number;
  id: string;
  quantity: number;
}
export interface Entry {
  intent?: string;
  billDiscount?: number;
  place?: string;
  seq: number;
  at: number;
  customer: string | null;
  lines: Line[];
  total: number;
  cash: number;
  collectInvoice: string | null;
}
export interface Journal {
  id: string;
  preparationId?: string;
  onlineIntents?: string[]; // Legacy journals only. New attempts are tagged on their own draft.
  paused?: boolean;
  recoveryHold?: boolean;
  handoff?: string;
  preferences?: { units: number; collectExisting: boolean };
  snapshot?: Snapshot;
  entries: Entry[];
  acknowledged: number;
  offlineSince?: number;
  recoveredAt?: number;
  outageStartSeq?: number;
  reconciled?: { seq: number; at: number; balances: Record<string, number> };
  error?: string;
  closing?: boolean;
  archive?: Array<{ snapshot: Snapshot; entries: Entry[] }>;
}
export const blank = (id: string): Journal => ({ id, entries: [], acknowledged: 0 });
let database: Promise<IDBDatabase> | undefined;
function openDb() {
  if (!database)
    database = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('kirana-offline-counter-v1', 2);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains('journals'))
          request.result.createObjectStore('journals', { keyPath: 'id' });
      };
      request.onblocked = () => {
        database = undefined;
        reject(new Error('Close other Kirana tabs to upgrade saved billing data'));
      };
      request.onsuccess = () => {
        request.result.onversionchange = () => {
          request.result.close();
          database = undefined;
        };
        resolve(request.result);
      };
      request.onerror = () => {
        database = undefined;
        reject(request.error);
      };
    });
  return database;
}
export type RecoveryFile = { id: string; sealed: string };
export async function savedCounterFiles(): Promise<RecoveryFile[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const query = db.transaction('journals').objectStore('journals').getAll();
    query.onsuccess = () =>
      resolve(
        query.result
          .filter((row) => typeof row.sealed === 'string')
          .map(({ id, sealed }) => ({ id, sealed }))
      );
    query.onerror = () => reject(query.error);
  });
}
export async function readJournal(id: string): Promise<Journal> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const r = db.transaction('journals').objectStore('journals').get(id);
    r.onsuccess = () => {
      try {
        if (!r.result) return resolve(blank(id));
        if (typeof r.result.sealed === 'string')
          return resolve(JSON.parse(unseal(id, 'journal', r.result.sealed)));
        // Upgrade an existing register inside a serialized read/write transaction.
        resolve(changeJournal(id, () => {}));
      } catch (error) {
        reject(error);
      }
    };
    r.onerror = () => reject(r.error);
  });
}
export async function changeJournal(
  id: string,
  change: (journal: Journal) => void
): Promise<Journal> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('journals', 'readwrite', { durability: 'strict' });
    const store = tx.objectStore('journals');
    const r = store.get(id);
    let result: Journal;
    let reason: unknown;
    r.onsuccess = () => {
      try {
        result = r.result?.sealed
          ? JSON.parse(unseal(id, 'journal', r.result.sealed))
          : (r.result ?? blank(id));
        change(result);
        store.put({ id, sealed: seal(id, 'journal', JSON.stringify(result)) });
      } catch (e) {
        reason = e;
        tx.abort();
      }
    };
    tx.oncomplete = () => {
      window.dispatchEvent(new CustomEvent('kirana-counter-change', { detail: id }));
      resolve(result);
    };
    tx.onabort = () =>
      reject(reason ?? tx.error ?? new Error('Receipt could not be saved on this counter'));
  });
}
export function priceLine(s: Snapshot, line: Line, allocatedDiscount = 0) {
  const p = s.products.find((item) => item.id === line.id);
  if (!p || !Number.isSafeInteger(line.quantity) || line.quantity < 1)
    throw Error('Choose a valid item and quantity');
  const discount = line.discount ?? 0;
  const rate = line.unitPrice ?? p.price;
  if (!Number.isSafeInteger(rate) || rate <= 0 || rate > 9999999999)
    throw Error('Check the selling price');
  const gross = rate * line.quantity;
  if (
    !Number.isSafeInteger(gross) ||
    !Number.isSafeInteger(discount) ||
    discount < 0 ||
    gross < discount + allocatedDiscount
  )
    throw Error('Check the item discount');
  const net = gross - discount - allocatedDiscount;
  const tax =
    s.mode === 'GST_TAX_INVOICE' ? Number((BigInt(net) * BigInt(p.gst) + 5000n) / 10000n) : 0;
  return { product: p, rate, net, tax, total: net + tax };
}
// Allocate bill discounts in paise using the same largest-remainder rule as calculateSaleQuote.
export function priceBill(s: Snapshot, lines: Line[], discount = 0) {
  const base = lines.map((line) => priceLine(s, line));
  if (!discount) return base;
  const sum = base.reduce((n, l) => n + BigInt(l.net), 0n);
  if (!Number.isSafeInteger(discount) || discount < 0 || BigInt(discount) > sum)
    throw Error('Check the bill discount');
  const shares = base.map((l, i) => {
    const weight = BigInt(discount) * BigInt(l.net);
    return { i, share: Number(weight / sum), remainder: weight % sum };
  });
  const left = discount - shares.reduce((n, r) => n + r.share, 0);
  [...shares]
    .sort((a, b) => {
      if (a.remainder === b.remainder) {
        return a.i - b.i;
      }
      if (a.remainder > b.remainder) {
        return -1;
      }
      return 1;
    })
    .slice(0, left)
    .forEach((row) => row.share++);
  return lines.map((line, i) => priceLine(s, line, shares[i].share));
}
function projectDebt(debts: Map<string, Snapshot['debts'][number]>, s: Snapshot, e: Entry) {
  if (e.collectInvoice) {
    const debt = debts.get(e.collectInvoice);
    if (debt) debt.due -= e.cash;
  } else if (e.total > e.cash) {
    const number = s.numbers[e.seq - 1];
    debts.set(number, { number, customerId: e.customer, due: e.total - e.cash });
  }
}

export function projection(s: Snapshot, entries: Entry[], checkpoint?: Journal['reconciled']) {
  const stock = new Map(s.products.map((p) => [p.id, p.quantity]));
  const balances = new Map(s.customers.map((c) => [c.id, checkpoint?.balances[c.id] ?? c.balance]));
  const debts = new Map(s.debts.map((d) => [d.number, { ...d }]));
  let cash = 0;
  for (const e of entries) {
    cash += e.cash;
    for (const l of e.lines) stock.set(l.id, (stock.get(l.id) ?? 0) - l.quantity);
    if (!e.customer) continue;
    if (!checkpoint || e.seq > checkpoint.seq)
      balances.set(
        e.customer,
        (balances.get(e.customer) ?? 0) + (e.collectInvoice ? 0 : e.total) - e.cash
      );
    projectDebt(debts, s, e);
  }
  return { stock, balances, debts: [...debts.values()].filter((d) => d.due > 0), cash };
}
type NewEntry = Omit<Entry, 'seq' | 'at'>;

function validateCollection(input: NewEntry, totals: ReturnType<typeof projection>) {
  const debt = totals.debts.find(
    (d) => d.number === input.collectInvoice && d.customerId === input.customer
  );
  if (!debt || input.lines.length || input.cash !== input.total || input.cash > debt.due)
    throw Error('Check the outstanding invoice and amount');
}

function validateSale(s: Snapshot, input: NewEntry, totals: ReturnType<typeof projection>) {
  if (!input.customer && input.total !== input.cash)
    throw Error('Select a customer to put a balance on Khata');
  if (input.lines.length > 500)
    throw Error('Use a second receipt for more than 500 different items');
  if (new Set(input.lines.map((l) => l.id)).size !== input.lines.length)
    throw Error('Combine duplicate items');
  const total = priceBill(s, input.lines, input.billDiscount).reduce((sum, l) => sum + l.total, 0);
  for (const l of input.lines) {
    if (l.quantity > (totals.stock.get(l.id) ?? 0))
      throw Error('Quantity exceeds the stock reserved for this counter');
  }
  if (total !== input.total) throw Error('Review the bill total before issuing');
}

export function issue(
  j: Journal,
  grant: string,
  expectedSeq: number,
  input: NewEntry,
  now = Date.now()
) {
  const s = j.snapshot;
  if (!s || s.id !== grant || j.closing || j.recoveryHold || j.error)
    throw Error('Check counter status before issuing another receipt');
  if (now < s.prepared || now >= s.expires || now < (j.entries[j.entries.length - 1]?.at ?? 0))
    throw Error('Counter time or authorisation has expired');
  const seq = j.entries.length + 1;
  if (seq !== expectedSeq || seq > s.numbers.length)
    throw Error('Check the latest receipt before taking payment again');
  const totals = projection(s, j.entries);
  if (input.customer && !s.customers.some((c) => c.id === input.customer))
    throw Error('Select a prepared customer');
  if (
    !Number.isSafeInteger(input.cash) ||
    input.cash < 0 ||
    !Number.isSafeInteger(input.total) ||
    input.total <= 0 ||
    input.total > 9999999999 ||
    input.cash > input.total
  )
    throw Error('Check the amount received');
  if (input.collectInvoice) validateCollection(input, totals);
  else validateSale(s, input, totals);
  j.entries.push({ ...input, seq, at: now });
}
