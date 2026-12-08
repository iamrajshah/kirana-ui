import i18n from './counterTranslations';
import React, { useEffect, useRef, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Link } from 'react-router-dom';
import { IonPage, IonContent } from '@ionic/react';
import {
  blank,
  changeJournal,
  readJournal,
  issue,
  priceLine,
  projection,
  type Journal,
  type Entry,
  type Snapshot,
  type Line,
} from './counterJournal';
import { finish, prepare, useCounterKey, wake, message } from './counterSync';
import './counter.css';

const money = (paise: number) => '₹' + (paise / 100).toFixed(2);
function parseCash(text: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(text)) throw Error(i18n.t('offlineCounter.badCash'));
  return Math.round(Number(text) * 100);
}
export function CounterReceipt({ s, e }: { s: Snapshot; e: Entry }) {
  const customer = s.customers.find((c) => c.id === e.customer);
  const priced = e.lines.map((line) => ({ ...priceLine(s, line), quantity: line.quantity }));
  const intra = (customer?.state_code ?? s.seller.state_code) === s.seller.state_code;
  const gst = priced.reduce((sum, line) => sum + line.tax, 0);
  const central = priced.reduce((sum, line) => sum + Math.floor(line.tax / 2), 0);
  const savings = priced.reduce(
    (sum, line) =>
      sum +
      (line.product.mrp === null ? 0 : Math.max(0, line.product.mrp * line.quantity - line.total)),
    0
  );
  return (
    <article aria-label={i18n.t('offlineCounter.issuedReceipt')}>
      <h2>{s.seller.supplier_name}</h2>
      <p>
        {s.seller.address_line1} {s.seller.phone}
      </p>
      <h3>
        {e.collectInvoice
          ? i18n.t('offlineCounter.collectionReceipt')
          : s.mode === 'GST_TAX_INVOICE'
            ? i18n.t('offlineCounter.taxInvoice')
            : i18n.t('offlineCounter.salesReceipt')}
      </h3>
      <p>
        {s.numbers[e.seq - 1]} ·{' '}
        {new Date(e.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
      </p>
      {s.mode === 'GST_TAX_INVOICE' && (
        <p>
          {' '}
          {i18n.t('offlineCounter.gstin')} {s.seller.gstin} {i18n.t('offlineCounter.supply')}{' '}
          {customer?.state_code ?? s.seller.state_code}
        </p>
      )}
      <p>
        {customer?.name ?? i18n.t('offlineCounter.walkInCustomer')} {customer?.gstin}
      </p>
      {e.collectInvoice ? (
        <p>
          {i18n.t('offlineCounter.paymentFor')} {e.collectInvoice}
        </p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>{i18n.t('offlineCounter.item')}</th>
              <th>{i18n.t('offlineCounter.qty')}</th>
              <th>{i18n.t('offlineCounter.rate')}</th>
              <th>{i18n.t('offlineCounter.tax')}</th>
              <th>{i18n.t('offlineCounter.amount')}</th>
            </tr>
          </thead>
          <tbody>
            {e.lines.map((line) => {
              const { product, tax, total } = priceLine(s, line);
              return (
                <tr key={line.id}>
                  <td>
                    {product.name}
                    {s.mode === 'GST_TAX_INVOICE' && (
                      <small>
                        {' '}
                        {i18n.t('offlineCounter.hsn')} {product.hsn} {i18n.t('offlineCounter.gst')}{' '}
                        {product.gst / 100}%
                      </small>
                    )}
                  </td>
                  <td>{line.quantity}</td>
                  <td>{money(product.price)}</td>
                  <td>{money(tax)}</td>
                  <td>{money(total)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {gst > 0 && (
        <p>
          {intra ? (
            <>
              {' '}
              {i18n.t('offlineCounter.cgst')} {money(central)} {i18n.t('offlineCounter.sgst')}{' '}
              {money(gst - central)}
            </>
          ) : (
            <>
              {i18n.t('offlineCounter.igst')} {money(gst)}
            </>
          )}
        </p>
      )}
      {savings > 0 && (
        <p>
          {i18n.t('offlineCounter.savings')} {money(savings)}
        </p>
      )}
      <p>
        {' '}
        {i18n.t('offlineCounter.total')} <b>{money(e.total)}</b>
      </p>
      <p>
        {' '}
        {i18n.t('offlineCounter.cashReceived')} <b>{money(e.cash)}</b>
      </p>
      {e.total > e.cash && (
        <p>
          {' '}
          {i18n.t('offlineCounter.addedKhata')} <b>{money(e.total - e.cash)}</b>
        </p>
      )}
      {s.seller.footer && <p>{s.seller.footer}</p>}
    </article>
  );
}
function printReceipt(s: Snapshot, e: Entry) {
  document.querySelector('iframe[data-counter-print]')?.remove();
  const frame = document.createElement('iframe');
  frame.dataset.counterPrint = 'true';
  frame.title = i18n.t('offlineCounter.printable');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0';
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
  };
  frame.srcdoc =
    '<!doctype html><html><head><meta charset="utf-8"><title>Kirana counter receipt</title><style>body{font:12px system-ui;color:#111}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:3px}small{display:block}@page{margin:7mm}</style></head><body>' +
    renderToStaticMarkup(<CounterReceipt s={s} e={e} />) +
    '</body></html>';
  document.body.appendChild(frame);
}
export default function CounterPage() {
  const key = useCounterKey();
  return <CounterWorkspace key={key} owner={key} />;
}
function CounterWorkspace({ owner: key }: { owner: string }) {
  const [j, setJ] = useState<Journal>(blank(''));
  const [busy, setBusy] = useState(false),
    lock = useRef(false);
  const [error, setError] = useState(''),
    [units, setUnits] = useState('5'),
    [existing, setExisting] = useState(false);
  const [customer, setCustomer] = useState(''),
    [search, setSearch] = useState(''),
    [cart, setCart] = useState<Line[]>([]);
  const [tender, setTender] = useState('cash'),
    [part, setPart] = useState(''),
    [invoice, setInvoice] = useState(''),
    [collection, setCollection] = useState('');
  const [receipt, setReceipt] = useState<{ s: Snapshot; e: Entry } | null>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let active = true;
    const read = () => {
      if (key)
        void readJournal(key)
          .then((v) => {
            if (active) setJ(v);
          })
          .catch((e) => {
            if (active) setError(message(e));
          });
    };
    read();
    window.addEventListener('kirana-counter-change', read);
    const interval = setInterval(() => setNow(Date.now()), 15000);
    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener('kirana-counter-change', read);
    };
  }, [key]);
  const s = j.id === key ? j.snapshot : undefined;
  const totals = s ? projection(s, j.entries, j.reconciled) : null;
  const sum = s ? cart.reduce((n, l) => n + priceLine(s, l).total, 0) : 0;
  const matches =
    s?.products
      .filter((p) =>
        (p.name + ' ' + (p.sku ?? '') + ' ' + p.barcodes.join(' '))
          .toLowerCase()
          .includes(search.trim().toLowerCase())
      )
      .slice(0, 25) ?? [];
  async function perform(fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  function add(id: string) {
    const previous = cart.find((l) => l.id === id)?.quantity ?? 0;
    if (previous >= (totals?.stock.get(id) ?? 0)) {
      setError(i18n.t('offlineCounter.stockLimit'));
      return;
    }
    setCart((v) =>
      v.some((l) => l.id === id)
        ? v.map((l) => (l.id === id ? { ...l, quantity: l.quantity + 1 } : l))
        : [...v, { id, quantity: 1 }]
    );
    setSearch('');
    setError('');
  }
  async function save(isCollection: boolean) {
    if (!s) return;
    const amount = isCollection ? parseCash(collection) : sum;
    const cash =
      isCollection || tender === 'cash' ? amount : tender === 'credit' ? 0 : parseCash(part);
    const next = await changeJournal(key, (v) =>
      issue(v, s.id, j.entries.length + 1, {
        total: amount,
        cash,
        lines: isCollection ? [] : cart,
        customer: customer || null,
        collectInvoice: isCollection ? invoice : null,
      })
    );
    setReceipt({ s, e: next.entries[next.entries.length - 1] });
    if (isCollection) {
      setCollection('');
      setInvoice('');
    } else {
      setCart([]);
      setTender('cash');
      setPart('');
    }
    wake();
  }
  const eligible = totals?.debts.filter((d) => d.customerId === customer) ?? [];
  return (
    <IonPage>
      <IonContent>
        <main className="offline-counter">
          <Link to="/billing">{i18n.t('offlineCounter.back')}</Link>
          <h1>{i18n.t('offlineCounter.title')}</h1>
          {(error || j.error) && <p role="alert">{error || j.error}</p>}
          {!key ? (
            <p>{i18n.t('offlineCounter.signIn')}</p>
          ) : !s ? (
            <section>
              <h2>{i18n.t('offlineCounter.prepareOnline')}</h2>
              <p> {i18n.t('offlineCounter.reserveHelp')} </p>
              <label>
                {' '}
                {i18n.t('offlineCounter.reserveUnits')}{' '}
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={units}
                  onChange={(e) => setUnits(e.target.value)}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={existing}
                  onChange={(e) => setExisting(e.target.checked)}
                />{' '}
                {i18n.t('offlineCounter.reserveDebts')}{' '}
              </label>
              <button
                disabled={busy || !key}
                onClick={() => perform(() => prepare(key, Number(units), existing))}
              >
                {' '}
                {i18n.t('offlineCounter.prepare')}{' '}
              </button>
            </section>
          ) : (
            <>
              <section aria-live="polite">
                <strong>
                  {j.closing
                    ? i18n.t('offlineCounter.finishing')
                    : j.error
                      ? i18n.t('offlineCounter.review')
                      : j.offlineSince && !j.recoveredAt
                        ? i18n.t('offlineCounter.duration', {
                            minutes: Math.max(0, Math.floor((now - j.offlineSince) / 60000)),
                          })
                        : j.entries.length > j.acknowledged
                          ? i18n.t('offlineCounter.syncing')
                          : i18n.t('offlineCounter.ready')}
                </strong>
                <p>
                  {i18n.t('offlineCounter.progress', {
                    pending: j.entries.length - j.acknowledged,
                    confirmed: j.acknowledged,
                    amount: money(totals.cash),
                  })}
                </p>
                <small>
                  {j.reconciled && (
                    <>
                      {i18n.t('offlineCounter.lastChecked')}{' '}
                      {new Date(j.reconciled.at).toLocaleTimeString()} ·{' '}
                    </>
                  )}{' '}
                  {i18n.t('offlineCounter.prepared')} {new Date(s.prepared).toLocaleString()}{' '}
                  {i18n.t('offlineCounter.validUntil')} {new Date(s.expires).toLocaleString()}
                </small>
                {j.error && (
                  <button
                    onClick={() =>
                      perform(async () => {
                        await changeJournal(key, (v) => {
                          delete v.error;
                        });
                        wake();
                      })
                    }
                  >
                    {' '}
                    {i18n.t('offlineCounter.retry')}{' '}
                  </button>
                )}
              </section>
              <section>
                <label>
                  {' '}
                  {i18n.t('offlineCounter.customer')}{' '}
                  <select
                    aria-label={i18n.t('offlineCounter.customer')}
                    value={customer}
                    onChange={(e) => {
                      setCustomer(e.target.value);
                      setInvoice('');
                    }}
                  >
                    <option value="">{i18n.t('offlineCounter.walkIn')}</option>
                    {s.customers.map((c) => (
                      <option value={c.id} key={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                {customer && (
                  <p>
                    {' '}
                    {i18n.t('offlineCounter.balance')}{' '}
                    <strong>{money(totals.balances.get(customer) ?? 0)}</strong>
                  </p>
                )}
                <label>
                  {' '}
                  {i18n.t('offlineCounter.search')}{' '}
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const p =
                          matches.find((p) => p.barcodes.includes(search) || p.sku === search) ??
                          matches[0];
                        if (p) add(p.id);
                      }
                    }}
                  />
                </label>
                <div className="counter-products">
                  {matches.map((p) => (
                    <button key={p.id} disabled={!totals.stock.get(p.id)} onClick={() => add(p.id)}>
                      {p.name} · {money(p.price)} · {totals.stock.get(p.id)}{' '}
                      {i18n.t('offlineCounter.left')}{' '}
                    </button>
                  ))}
                </div>
                {cart.map((l) => (
                  <p key={l.id}>
                    {s.products.find((p) => p.id === l.id)?.name} × {l.quantity} ·{' '}
                    {money(priceLine(s, l).total)}{' '}
                    <button onClick={() => setCart(cart.filter((x) => x.id !== l.id))}>
                      {' '}
                      {i18n.t('offlineCounter.remove')}{' '}
                    </button>
                  </p>
                ))}
                <p>
                  {' '}
                  {i18n.t('offlineCounter.total')} <strong>{money(sum)}</strong>
                </p>
                <label>
                  {' '}
                  {i18n.t('offlineCounter.payment')}{' '}
                  <select
                    aria-label={i18n.t('offlineCounter.payment')}
                    value={tender}
                    onChange={(e) => setTender(e.target.value)}
                  >
                    <option value="cash">{i18n.t('offlineCounter.cash')}</option>
                    <option value="credit">{i18n.t('offlineCounter.credit')}</option>
                    <option value="mixed">{i18n.t('offlineCounter.mixed')}</option>
                  </select>
                </label>
                {tender === 'mixed' && (
                  <label>
                    {' '}
                    {i18n.t('offlineCounter.cashReceived')}{' '}
                    <input
                      inputMode="decimal"
                      value={part}
                      onChange={(e) => setPart(e.target.value)}
                    />
                  </label>
                )}
                <button
                  disabled={busy || !cart.length || j.closing || !!j.error}
                  onClick={() => perform(() => save(false))}
                >
                  {' '}
                  {i18n.t('offlineCounter.issue')}{' '}
                </button>
              </section>
              {customer && (
                <section>
                  <h2>{i18n.t('offlineCounter.collect')}</h2>
                  <details>
                    <summary>{i18n.t('offlineCounter.ledger')}</summary>
                    <p> {i18n.t('offlineCounter.ledgerHelp')} </p>
                    {(s.ledger ?? [])
                      .filter((row) => row.customerId === customer)
                      .map((row, i) => (
                        <p key={i}>
                          {new Date(row.at).toLocaleDateString()} · {row.description} ·{' '}
                          {money(row.amount)}
                        </p>
                      ))}
                    {j.entries
                      .filter((row) => row.customer === customer)
                      .map((row) => (
                        <p key={row.seq}>
                          {s.numbers[row.seq - 1]} ·{' '}
                          {row.collectInvoice
                            ? i18n.t('offlineCounter.collection')
                            : i18n.t('offlineCounter.sale')}{' '}
                          · {money((row.collectInvoice ? 0 : row.total) - row.cash)}
                        </p>
                      ))}
                  </details>
                  <label>
                    {' '}
                    {i18n.t('offlineCounter.unpaid')}{' '}
                    <select
                      aria-label={i18n.t('offlineCounter.unpaid')}
                      value={invoice}
                      onChange={(e) => setInvoice(e.target.value)}
                    >
                      <option value="">{i18n.t('offlineCounter.pickInvoice')}</option>
                      {eligible.map((d) => (
                        <option key={d.number} value={d.number}>
                          {d.number} · {money(d.due)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {' '}
                    {i18n.t('offlineCounter.collectAmount')}{' '}
                    <input
                      inputMode="decimal"
                      value={collection}
                      onChange={(e) => setCollection(e.target.value)}
                    />
                  </label>
                  <button
                    disabled={busy || !invoice || !collection || j.closing || !!j.error}
                    onClick={() => perform(() => save(true))}
                  >
                    {' '}
                    {i18n.t('offlineCounter.record')}{' '}
                  </button>
                </section>
              )}
              <section>
                <h2>{i18n.t('offlineCounter.issued')}</h2>
                {j.entries
                  .slice()
                  .reverse()
                  .map((e) => (
                    <button key={e.seq} onClick={() => setReceipt({ s, e })}>
                      {s.numbers[e.seq - 1]} · {money(e.total)} ·{' '}
                      {e.seq <= j.acknowledged
                        ? i18n.t('offlineCounter.confirmed')
                        : i18n.t('offlineCounter.pending')}
                    </button>
                  ))}
              </section>
              <button
                disabled={
                  busy ||
                  !!j.error ||
                  !!j.offlineSince ||
                  j.entries.length !== j.acknowledged ||
                  (j.entries.length > 0 && j.reconciled?.seq !== j.entries.length)
                }
                onClick={() => perform(() => finish(key))}
              >
                {' '}
                {i18n.t('offlineCounter.finish')}{' '}
              </button>
            </>
          )}
          {j.id === key &&
            j.archive?.map((a) => (
              <details key={a.snapshot.id}>
                <summary>
                  {' '}
                  {i18n.t('offlineCounter.receiptsFrom')}{' '}
                  {new Date(a.snapshot.prepared).toLocaleDateString()}
                </summary>
                {a.entries.map((e) => (
                  <button key={e.seq} onClick={() => setReceipt({ s: a.snapshot, e })}>
                    {a.snapshot.numbers[e.seq - 1]}
                  </button>
                ))}
              </details>
            ))}
          {receipt && (
            <section>
              <CounterReceipt s={receipt.s} e={receipt.e} />
              <button onClick={() => printReceipt(receipt.s, receipt.e)}>
                {i18n.t('offlineCounter.print')}
              </button>
              <button onClick={() => setReceipt(null)}>{i18n.t('offlineCounter.close')}</button>
            </section>
          )}
        </main>
      </IonContent>
    </IonPage>
  );
}
