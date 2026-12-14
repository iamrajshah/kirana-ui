import { useEffect, useState } from 'react';
import {
  readJournal,
  projection,
  type Journal,
  type Snapshot,
  type Line,
  type Entry,
  priceBill,
  changeJournal,
  issue,
} from './counterJournal';
import { useCounterKey, wake } from './counterSync';
import { vaultReady } from './counterVault';
import type { BillingSearchVariant } from '@core/api/productApi';
import type { BillingCartItem } from '../billing/billing.logic';
import { buildInvoiceItems } from '../billing/billing.logic';

export function useOfflineBilling(onlineOnly = false) {
  const scope = useCounterKey();
  const owner = onlineOnly ? '' : scope;
  const [journal, setJournal] = useState<Journal>();
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    let live = true,
      sequence = 0;
    const refresh = async () => {
      const n = ++sequence;
      setOnline(navigator.onLine);
      if (!owner || !vaultReady(owner)) return;
      try {
        const next = await readJournal(owner);
        if (live && n === sequence) setJournal(next);
      } catch {
        if (live && n === sequence) setJournal(undefined);
      }
    };
    void refresh();
    const events = ['online', 'offline', 'kirana-vault-ready', 'kirana-counter-change'];
    events.forEach((e) => window.addEventListener(e, refresh));
    return () => {
      live = false;
      events.forEach((e) => window.removeEventListener(e, refresh));
    };
  }, [owner]);
  const j = journal?.id === owner ? journal : undefined;
  const disconnected = !online || !!(j?.offlineSince && !j.recoveredAt);
  const active =
    !!j?.snapshot && (disconnected || !!j.offlineSince || j.entries.length > j.acknowledged);
  return { owner, j, active, disconnected };
}

export function counterCatalog(j: Journal): BillingSearchVariant[] {
  const quantities = projection(j.snapshot!, j.entries).stock;
  return j.snapshot!.products.map((p) => ({
    id: p.id,
    product_id: p.id,
    product_name: p.name,
    sku: p.sku ?? '',
    price: p.price / 100,
    mrp_price: p.mrp == null ? undefined : p.mrp / 100,
    gst_percent: p.gst / 100,
    hsn_code: p.hsn,
    available_quantity: quantities.get(p.id) ?? 0,
    low_stock_threshold: 0,
  }));
}

export function priceDraft(s: Snapshot, items: BillingCartItem[], discount: number) {
  const lines: Line[] = buildInvoiceItems(items).map((l) => {
    const product = s.products.find((p) => p.id === l.variant_id);
    if (!product) throw Error('This item is unavailable offline. Your bill is saved.');
    return {
      id: l.variant_id,
      quantity: l.quantity,
      unitPrice: Math.round(l.price * 100),
      discount: Math.round(l.discount_amount * 100),
    };
  });
  const billDiscount = Math.round(discount * 100);
  const priced = priceBill(s, lines, billDiscount);
  return {
    lines,
    billDiscount,
    total: priced.reduce((a, l) => a + l.total, 0),
    tax: priced.reduce((a, l) => a + l.tax, 0),
  };
}

export interface CheckoutDraft {
  items: BillingCartItem[];
  discount: number;
  customer: string | null;
  place: string;
  tender: 'cash' | 'credit' | 'electronic' | number;
}

type Receipt = { s: Snapshot; e: Entry };

export class ChangedReceipt extends Error {
  constructor(readonly receipt: Receipt) {
    super(
      'This receipt was already issued for a different bill. Your edited items are still here.'
    );
  }
}

function checkoutValues(s: Snapshot, draft: CheckoutDraft) {
  const amount = priceDraft(s, draft.items, draft.discount);
  let cash: number;
  if (draft.tender === 'credit') {
    cash = 0;
  } else if (typeof draft.tender === 'number') {
    cash = draft.tender;
  } else {
    cash = amount.total;
  }
  return {
    lines: amount.lines,
    total: amount.total,
    billDiscount: amount.billDiscount,
    customer: draft.customer,
    place: draft.place || undefined,
    cash,
    collectInvoice: null,
  };
}

export function issuedReceipt(
  j: Journal,
  intent: string,
  draft: CheckoutDraft
): Receipt | undefined {
  const batches = j.snapshot
    ? [{ snapshot: j.snapshot, entries: j.entries }, ...(j.archive ?? [])]
    : (j.archive ?? []);
  for (const { snapshot: s, entries } of batches) {
    const e = entries.find((row) => row.intent === intent);
    if (!e) continue;
    const receipt = { s, e };
    let proposed;
    try {
      proposed = checkoutValues(s, draft);
    } catch {
      throw new ChangedReceipt(receipt);
    }
    const lines = (values: Line[]) =>
      values.map((row) => [
        row.id,
        row.quantity,
        row.unitPrice ?? s.products.find((p) => p.id === row.id)?.price,
        row.discount ?? 0,
      ]);
    if (
      draft.tender === 'electronic' ||
      e.collectInvoice ||
      e.total !== proposed.total ||
      e.cash !== proposed.cash ||
      e.customer !== proposed.customer ||
      (e.place ?? '') !== (proposed.place ?? '') ||
      (e.billDiscount ?? 0) !== proposed.billDiscount ||
      JSON.stringify(lines(e.lines)) !== JSON.stringify(lines(proposed.lines))
    ) {
      throw new ChangedReceipt(receipt);
    }
    return receipt;
  }
}

export async function issueDraft(
  owner: string,
  grant: string,
  intent: string,
  draft: CheckoutDraft
) {
  let receipt: Receipt | undefined;
  const j = await changeJournal(owner, (current) => {
    receipt = issuedReceipt(current, intent, draft);
    if (receipt) return;
    const s = current.snapshot;
    if (!s || s.id !== grant) throw Error('Check offline billing readiness');
    if (intent.startsWith('online:') || current.onlineIntents?.includes(intent))
      throw Error('This checkout already contacted the server. Reconnect to confirm its result.');
    const values = checkoutValues(s, draft);
    issue(current, grant, current.entries.length + 1, { ...values, intent });
  });
  wake();
  return receipt ?? { s: j.snapshot!, e: j.entries.find((e) => e.intent === intent)! };
}
