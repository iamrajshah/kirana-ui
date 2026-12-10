import i18n from './counterTranslations';
import React, { useEffect, useRef, useState } from 'react';
import { vaultReady } from './counterVault';
import { CounterRecovery } from './CounterRecovery';
import { CounterReceipt } from './CounterReceipt';
import { printReceipt } from './printReceipt';
import { Link, useHistory, useLocation } from 'react-router-dom';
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
import {
  resumeCounter,
  finish,
  updateCounterPreferences,
  useCounterKey,
  wake,
  message,
} from './counterSync';
import './counter.css';

const money = (paise: number) => '₹' + (paise / 100).toFixed(2);
function parseCash(text: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(text)) throw Error(i18n.t('offlineCounter.badCash'));
  return Math.round(Number(text) * 100);
}
export default function CounterPage() {
  const key = useCounterKey();
  return <CounterWorkspace key={key} owner={key} />;
}
function CounterWorkspace({ owner: key }: Readonly<{ owner: string }>) {
  const history = useHistory();
  const location = useLocation<{ fromBilling?: boolean }>();
  const [j, setJ] = useState<Journal>(blank(''));
  const [busy, setBusy] = useState(false),
    lock = useRef(false);
  const [units, setUnits] = useState('5');
  const [collectExisting, setCollectExisting] = useState(false);
  useEffect(() => {
    setUnits(String(j.preferences?.units ?? 5));
    setCollectExisting(j.preferences?.collectExisting ?? false);
  }, [j.id, j.preferences?.units, j.preferences?.collectExisting]);
  const [error, setError] = useState('');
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
      if (key && vaultReady(key))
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
    window.addEventListener('kirana-vault-ready', read);
    const interval = setInterval(() => setNow(Date.now()), 15000);
    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener('kirana-counter-change', read);
      window.removeEventListener('kirana-vault-ready', read);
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
          <Link
            to="/billing"
            onClick={(event) => {
              if (location.state?.fromBilling) {
                event.preventDefault();
                history.goBack();
              }
            }}
          >
            {i18n.t('offlineCounter.back')}
          </Link>
          <h1>{i18n.t('offlineCounter.records')}</h1>
          {key && <CounterRecovery />}
          {(error || j.error) && <p role="alert">{error || j.error}</p>}
          {!key ? (
            <p>{i18n.t('offlineCounter.signIn')}</p>
          ) : !s ? (
            <section>
              <p role="status">
                {i18n.t(j.paused ? 'offlineCounter.paused' : 'offlineCounter.preparing')}
              </p>
              <button
                disabled={busy || !key}
                onClick={() => (j.paused ? perform(() => resumeCounter(key)) : wake())}
              >
                {i18n.t(j.paused ? 'offlineCounter.resume' : 'common.retry')}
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
              <details>
                <summary>{i18n.t('offlineCounter.preferences')}</summary>
                <p>{i18n.t('offlineCounter.reserveHelp')}</p>
                <label>
                  {i18n.t('offlineCounter.reserveUnits')}
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={units}
                    onChange={(event) => setUnits(event.target.value)}
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={collectExisting}
                    onChange={(event) => setCollectExisting(event.target.checked)}
                  />
                  {i18n.t('offlineCounter.reserveDebts')}
                </label>
                <button
                  disabled={
                    busy ||
                    !navigator.onLine ||
                    !!j.offlineSince ||
                    !!j.error ||
                    j.closing ||
                    j.entries.length !== j.acknowledged ||
                    !Number.isInteger(Number(units)) ||
                    Number(units) < 1 ||
                    Number(units) > 100 ||
                    (Number(units) === (j.preferences?.units ?? 5) &&
                      collectExisting === (j.preferences?.collectExisting ?? false))
                  }
                  onClick={() =>
                    perform(() => updateCounterPreferences(key, Number(units), collectExisting))
                  }
                >
                  {i18n.t('common.save')}
                </button>
              </details>
              <button
                disabled={
                  busy ||
                  !!j.error ||
                  !!j.offlineSince ||
                  j.entries.length !== j.acknowledged ||
                  (j.entries.length > 0 && j.reconciled?.seq !== j.entries.length)
                }
                onClick={() => perform(() => finish(key, true))}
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
