import i18n from './counterTranslations';
import { useEffect } from 'react';
import { useAppSelector } from '@hooks/useAppSelector';
import { store } from '@core/store';
import { apiSlice } from '@core/api/apiSlice';
import { isNativeMobile } from '@core/auth/deviceIdentity';
import { notificationService } from '@core/services/notificationService';
import {
  projection,
  changeJournal,
  readJournal,
  type Entry,
  type Snapshot,
} from './counterJournal';

const api = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    offlineCounterRequest: builder.mutation<{ data: unknown }, { path: string; body?: unknown }>({
      query: ({ path, body }) => ({
        url: '/offline-counter/' + path,
        method: body === undefined ? 'GET' : 'POST',
        body,
        suppressErrorToast: true,
        timeout: path === 'prepare' ? 65000 : 15000,
        cache: 'no-store',
      }),
    }),
  }),
});
function ownerKey(auth: ReturnType<typeof store.getState>['auth']) {
  const { user, sessionContext } = auth;
  if (
    !user?.tenant?.id ||
    !sessionContext?.currentDeviceId ||
    !auth.accessToken ||
    isNativeMobile()
  )
    return '';
  return [user.tenant.id, user.id, sessionContext.currentDeviceId].join('/');
}
export const useCounterKey = () => useAppSelector((state) => ownerKey(state.auth));
async function request<T>(owner: string, path: string, body?: unknown) {
  if (ownerKey(store.getState().auth) !== owner)
    throw Error('Sign in to the original counter account');
  const task = store.dispatch(api.endpoints.offlineCounterRequest.initiate({ path, body }));
  try {
    const response = await task.unwrap();
    return response.data as T;
  } finally {
    task.reset();
  }
}
export function message(e: unknown) {
  const error = e as { data?: { message?: string }; message?: string; error?: string };
  return (
    error?.data?.message || error?.message || error?.error || 'Could not contact the billing server'
  );
}
export async function prepare(key: string, units: number, collectExisting: boolean) {
  if (!navigator.serviceWorker || !navigator.storage?.persist)
    throw Error('This browser cannot prepare durable offline billing');
  const persistent = (await navigator.storage.persisted()) || (await navigator.storage.persist());
  if (!persistent)
    throw Error('Allow persistent site storage for this counter before taking offline payments');
  const reg = await navigator.serviceWorker.register('/counter-sw.js');
  const ready = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(Error('Offline application files could not be prepared')), 60000)
    ),
  ]);
  if (!reg || !ready.active) throw Error('Offline application is still downloading');
  const journal = await changeJournal(key, (j) => {
    if (j.snapshot) throw Error('Counter is already prepared');
    j.preparationId ??= crypto.randomUUID();
  });
  const snapshot = await request<Snapshot>(key, 'prepare', {
    id: journal.preparationId,
    units,
    collectExisting,
  });
  await changeJournal(key, (j) => {
    if (!j.snapshot && j.preparationId === snapshot.id) {
      j.snapshot = snapshot;
      j.entries = [];
      j.acknowledged = 0;
      delete j.preparationId;
    }
  });
  wake();
}
export function wake() {
  window.dispatchEvent(new Event('kirana-counter-sync'));
}
export async function finish(key: string) {
  const journal = await changeJournal(key, (j) => {
    if (
      !j.snapshot ||
      j.entries.length !== j.acknowledged ||
      j.error ||
      j.offlineSince ||
      (j.entries.length > 0 && j.reconciled?.seq !== j.entries.length)
    )
      throw Error('Sync every receipt before finishing');
    j.closing = true;
  });
  // A lost finish acknowledgement leaves the register frozen. Retry the same close.
  await request(key, journal.snapshot!.id + '/finish', { seq: journal.entries.length });
  await changeJournal(key, (j) => {
    if (j.snapshot?.id !== journal.snapshot!.id) return;
    const referencedProducts = new Set(j.entries.flatMap((e) => e.lines.map((l) => l.id)));
    const referencedCustomers = new Set(j.entries.map((e) => e.customer));
    const retained = (j.archive ?? []).filter(
      (a) => a.snapshot.expires >= Date.now() - 30 * 86400000
    );
    j.archive = [
      ...retained,
      {
        snapshot: {
          ...j.snapshot,
          products: j.snapshot.products.filter((p) => referencedProducts.has(p.id)),
          customers: j.snapshot.customers.filter((c) => referencedCustomers.has(c.id)),
          ledger: [],
          debts: [],
        },
        entries: j.entries,
      },
    ];
    delete j.snapshot;
    delete j.reconciled;
    delete j.closing;
    delete j.error;
    delete j.offlineSince;
    delete j.recoveredAt;
    delete j.outageStartSeq;
    j.entries = [];
    j.acknowledged = 0;
  });
}
export function useCounterSync() {
  const key = useCounterKey();
  useEffect(() => {
    if (!key) return;
    let stopped = false,
      running = false,
      again = false,
      failures = 0;
    let timer: ReturnType<typeof setTimeout>;
    async function run() {
      if (stopped) return;
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        let j = await readJournal(key);
        if (!j.snapshot || j.closing) return;
        if (!navigator.onLine) throw new TypeError('Offline');
        const head = await request<{ id: string; last_seq: number } | null>(key, 'status');
        if (stopped) return;
        if (head?.id !== j.snapshot.id)
          throw Object.assign(Error('This counter needs reconciliation with the server'), {
            status: 409,
          });
        if (j.offlineSince && !j.recoveredAt)
          await changeJournal(key, (v) => {
            v.recoveredAt = Date.now();
          });
        const grant = j.snapshot.id;
        for (let i = 0; i < 25 && !stopped; i++) {
          j = await readJournal(key);
          if (j.snapshot?.id !== grant || j.closing || j.error) return;
          const entry: Entry | undefined = j.entries[j.acknowledged];
          if (!entry) break;
          const ack = await request<{ seq: number }>(key, grant + '/receipts', entry);
          if (ack.seq !== entry.seq)
            throw Object.assign(Error('Server acknowledgement differs from the receipt'), {
              status: 409,
            });
          await changeJournal(key, (v) => {
            if (v.snapshot?.id === grant && v.acknowledged === entry.seq - 1)
              v.acknowledged = entry.seq;
          });
        }
        j = await readJournal(key);
        if (j.entries.length > j.acknowledged) {
          again = true;
          return;
        }
        if (
          !j.reconciled ||
          j.reconciled.seq !== j.acknowledged ||
          j.offlineSince ||
          Date.now() - j.reconciled.at > 120000
        ) {
          const result = await request<{
            id: string;
            seq: number;
            cash: number;
            stock: Record<string, number>;
            balances: Record<string, number>;
            ledger: Record<string, number>;
          }>(key, grant + '/reconcile');
          let notice = '';
          await changeJournal(key, (v) => {
            if (v.snapshot?.id !== result.id || v.error || v.acknowledged !== result.seq) return;
            const posted = projection(v.snapshot, v.entries.slice(0, result.seq));
            if (
              posted.cash !== result.cash ||
              v.snapshot.customers.some(
                (c) => (posted.balances.get(c.id) ?? 0) - c.balance !== (result.ledger[c.id] ?? 0)
              ) ||
              Array.from(posted.stock).some(([id, n]) => n !== (result.stock[id] ?? 0))
            ) {
              v.error =
                'Counter totals differ from server postings. Keep the receipts for reconciliation.';
              return;
            }
            v.reconciled = { seq: result.seq, at: Date.now(), balances: result.balances };
            if (v.entries.length !== result.seq || !v.offlineSince || !v.recoveredAt) return;
            const minutes = Math.max(0, Math.floor((v.recoveredAt - v.offlineSince) / 60000));
            notice = i18n.t('offlineCounter.synced', {
              count: v.acknowledged - (v.outageStartSeq ?? 0),
              minutes,
            });
            delete v.offlineSince;
            delete v.recoveredAt;
            delete v.outageStartSeq;
          });
          if (notice) notificationService.success(notice);
        }
        failures = 0;
      } catch (e) {
        if (stopped) return;
        failures++;
        const status = (e as { status?: number | string }).status;
        if (typeof status === 'number' && status >= 400 && status < 500 && status !== 429) {
          await changeJournal(key, (j) => {
            j.error = message(e);
          });
        } else {
          await changeJournal(key, (j) => {
            if (!j.snapshot) return;
            j.offlineSince ??= Date.now();
            j.outageStartSeq ??= j.acknowledged;
            delete j.recoveredAt;
          });
        }
      } finally {
        running = false;
        if (!stopped) {
          clearTimeout(timer);
          timer = setTimeout(
            start,
            again ? 0 : failures ? Math.min(60000, 2500 * 2 ** Math.min(5, failures)) : 20000
          );
          again = false;
        }
      }
    }
    const start = () => {
      clearTimeout(timer);
      void run().catch(() => {});
    };
    start();
    window.addEventListener('online', start);
    window.addEventListener('offline', start);
    window.addEventListener('kirana-counter-sync', start);
    window.addEventListener('focus', start);
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener('online', start);
      window.removeEventListener('offline', start);
      window.removeEventListener('kirana-counter-sync', start);
      window.removeEventListener('focus', start);
    };
  }, [key]);
  return null;
}
