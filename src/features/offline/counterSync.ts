import i18n from './counterTranslations';
import { useEffect, useState } from 'react';
import {
  billingStorage,
  unlockCounterVault,
  lockCounterVault,
  rememberCounterKey,
  vaultReady,
} from './counterVault';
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
  type Journal,
} from './counterJournal';

const api = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    offlineCounterRequest: builder.mutation<{ data: unknown }, { path: string; body?: unknown }>({
      query: ({ path, body }) => {
        const requestTimeout = () => {
          if (path === 'recovery/approve') {
            return 120000;
          }
          if (path === 'prepare') {
            return 65000;
          }
          return 15000;
        };
        return {
          url: '/offline-counter/' + path,
          method: body === undefined ? 'GET' : 'POST',
          body,
          suppressErrorToast: true,
          timeout: requestTimeout(),
          cache: 'no-store',
        };
      },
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
export async function request<T>(owner: string, path: string, body?: unknown) {
  if (!owner || ownerKey(store.getState().auth) !== owner)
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
export async function prepare(
  key: string,
  units: number,
  collectExisting: boolean,
  automatic = false
) {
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
  rememberCounterKey(ready.active);
  const journal = await changeJournal(key, (j) => {
    if (j.snapshot) throw Error('Counter is already prepared');
    j.preparationId ??= crypto.randomUUID();
  });
  const snapshot = await request<Snapshot>(key, 'prepare', {
    id: journal.preparationId,
    units,
    collectExisting,
    automatic,
  });
  await changeJournal(key, (j) => {
    if (!j.snapshot && j.preparationId === snapshot.id) {
      j.snapshot = snapshot;
      j.entries = [];
      j.acknowledged = 0;
      delete j.preparationId;
    }
  });
  store.dispatch(apiSlice.util.invalidateTags(['Inventory']));
  wake();
}
export function wake() {
  window.dispatchEvent(new Event('kirana-counter-sync'));
}
const onlineHandoffs = new Set<string>();

export async function beginOnlineHandoff(key: string, id: string, intent: string) {
  if (onlineHandoffs.has(id)) throw Error('This counter already has an online handoff in progress');
  onlineHandoffs.add(id);
  try {
    const j = await changeJournal(key, (v) => {
      if (
        v.snapshot?.id !== id ||
        v.recoveryHold ||
        v.closing ||
        v.error ||
        v.offlineSince ||
        v.entries.length !== v.acknowledged ||
        (v.entries.length && v.reconciled?.seq !== v.acknowledged)
      )
        throw Error('Wait for saved receipts to sync before using reserved stock online');
      v.closing = true;
      v.handoff = intent;
    });
    return { id, seq: j.acknowledged };
  } catch (error) {
    onlineHandoffs.delete(id);
    throw error;
  }
}
export function endOnlineHandoff(grantId: string) {
  if (onlineHandoffs.delete(grantId)) wake();
}

export async function finish(key: string, pause = false) {
  const journal = await changeJournal(key, (j) => {
    if (
      !j.snapshot ||
      j.entries.length !== j.acknowledged ||
      j.error ||
      (j.offlineSince && !j.closing) ||
      (j.entries.length > 0 && j.reconciled?.seq !== j.entries.length)
    )
      throw Error('Sync every receipt before finishing');
    j.closing = true;
    if (pause) j.paused = true;
  });
  // A lost finish acknowledgement leaves the register frozen. Retry the same close.
  await request(key, journal.snapshot!.id + '/finish', { seq: journal.entries.length });
  await archiveFinished(key, journal.snapshot!.id, journal.entries.length);
}
async function archiveFinished(key: string, id: string, seq: number) {
  await changeJournal(key, (j) => {
    if (j.snapshot?.id !== id || j.entries.length !== seq) return;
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
    delete j.handoff;
    delete j.recoveryHold;
    delete j.error;
    delete j.offlineSince;
    delete j.recoveredAt;
    delete j.outageStartSeq;
    j.entries = [];
    j.acknowledged = 0;
  });
  store.dispatch(apiSlice.util.invalidateTags(['Inventory']));
}
export async function resumeCounter(key: string) {
  await changeJournal(key, (j) => {
    delete j.paused;
  });
  wake();
}
export async function updateCounterPreferences(
  key: string,
  units: number,
  collectExisting: boolean
) {
  if (!navigator.onLine || !Number.isInteger(units) || units < 1 || units > 100)
    throw Error(i18n.t('offlineCounter.prepareOnline'));
  await changeJournal(key, (j) => {
    if (
      !j.snapshot ||
      j.closing ||
      j.error ||
      j.offlineSince ||
      j.acknowledged !== j.entries.length ||
      (j.entries.length > 0 && j.reconciled?.seq !== j.entries.length)
    )
      throw Error(i18n.t('offlineCounter.syncReceipts'));
    j.preferences = { units, collectExisting };
    // Freeze this allowance atomically with the change. Preserve all four financial
    // effects and the same settings if the close acknowledgement is lost.
    j.closing = true;
  });
  wake();
}

export function useBillingVault() {
  const scope = useCounterKey();
  const token = useAppSelector((state) => state.auth.accessToken);
  const [attempt, retry] = useState(0);
  const [status, setStatus] = useState({ scope: '', error: '' });
  useEffect(() => {
    if (!scope || !token) return;
    let active = true;
    const start = () => {
      unlockCounterVault(scope, token)
        .then(() => {
          if (active) setStatus({ scope, error: '' });
        })
        .catch((e) => {
          if (active) setStatus({ scope: '', error: message(e) });
        });
    };
    start();
    window.addEventListener('online', start);
    return () => {
      active = false;
      window.removeEventListener('online', start);
    };
  }, [scope, token, attempt]);
  return {
    scope,
    ready: status.scope === scope && vaultReady(scope),
    error: status.error,
    retry: () => retry((v) => v + 1),
  };
}
window.addEventListener('kirana-lock-counter', lockCounterVault);

function legacyCleanupCandidates(scope: string, intents: string[]): string[] {
  const [shop, user] = scope.split('/');
  try {
    const saved = billingStorage.getItem(
      'kirana:bill-workspaces:v1:' + encodeURIComponent(shop) + ':' + encodeURIComponent(user)
    );
    if (saved === null) return intents;
    const workspace = JSON.parse(saved);
    if (workspace?.version !== 1 || !Array.isArray(workspace.bills)) return [];
    const referenced = new Set<string>();
    for (const bill of workspace.bills) {
      if (typeof bill?.requestKey !== 'string' || !bill.requestKey) return [];
      referenced.add(bill.requestKey.replace(/^online:/, ''));
    }
    return intents.filter((id) => !referenced.has(id));
  } catch {
    // Keep every legacy marker if this counter cannot verify the saved draft keys.
    return [];
  }
}

async function reconcileReceipts(key: string, grant: string, j: Journal) {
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
}

async function closeSpentAllowance(key: string) {
  // Replace a spent or expired allowance only after every issued receipt balances.
  const current = await readJournal(key);
  if (
    current.snapshot &&
    !current.error &&
    current.entries.length === current.acknowledged &&
    current.reconciled?.seq === current.acknowledged &&
    (current.snapshot.expires <= Date.now() ||
      current.entries.length >= current.snapshot.numbers.length)
  ) {
    await finish(key);
    return true;
  }
  return false;
}

async function recordSyncFailure(key: string, j: Journal | undefined, e: unknown) {
  if (!j?.snapshot) {
    window.dispatchEvent(
      new CustomEvent('kirana-counter-unavailable', { detail: { key, reason: message(e) } })
    );
    return;
  }
  const grant = j.snapshot.id;
  const status = (e as { status?: number | string } | null)?.status;
  await changeJournal(key, (current) => {
    if (current.snapshot?.id !== grant) return;
    if (typeof status === 'number' && status >= 400 && status < 500 && status !== 429) {
      current.error = message(e);
      return;
    }
    current.offlineSince ??= Date.now();
    current.outageStartSeq ??= current.acknowledged;
    delete current.recoveredAt;
  });
}

async function settleClosedCounter(key: string, j: Journal) {
  if (navigator.onLine) {
    const status = await request<{ closed: boolean; seq: number }>(
      key,
      j.snapshot.id + '/settlement'
    );
    if (status.closed && status.seq === j.entries.length)
      await archiveFinished(key, j.snapshot.id, status.seq);
  }
}

export function useCounterSync() {
  const vault = useBillingVault();
  const key = vault.ready ? vault.scope : '';
  useEffect(() => {
    if (!key) return;
    let stopped = false,
      running = false,
      again = false,
      failures = 0;
    let timer: ReturnType<typeof setTimeout>;
    let legacyCursor = 0;
    async function uploadOutstandingReceipts(grant: string) {
      for (let i = 0; i < 25 && !stopped; i++) {
        const j = await readJournal(key);
        if (j.snapshot?.id !== grant || j.closing || j.error) return false;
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
      return true;
    }

    async function retireSettledIntents(j: Journal) {
      if (navigator.onLine && j.entries.length === j.acknowledged && j.onlineIntents?.length) {
        const candidates = legacyCleanupCandidates(key, j.onlineIntents);
        const batch = candidates.slice(legacyCursor, legacyCursor + 100);
        legacyCursor = legacyCursor + 100 >= candidates.length ? 0 : legacyCursor + 100;
        if (batch.length) {
          const settled = new Set(
            await request<string[]>(key, 'settled-intents', { keys: batch }).catch(() => [])
          );
          if (settled.size)
            j = await changeJournal(key, (v) => {
              const retired = new Set(
                legacyCleanupCandidates(
                  key,
                  batch.filter((id) => settled.has(id))
                )
              );
              v.onlineIntents = v.onlineIntents?.filter((id) => !retired.has(id));
            });
        }
      }
      return j;
    }

    async function prepareAvailableCounter(j: Journal) {
      if (navigator.onLine && !j.paused) {
        await prepare(
          key,
          j.preferences?.units ?? 5,
          j.preferences?.collectExisting ?? false,
          true
        );
      }
    }

    async function verifyActiveGrant(grant: string, j: Journal) {
      if (!navigator.onLine) throw new TypeError('Offline');
      const head = await request<{ id: string; last_seq: number } | null>(key, 'status');
      if (stopped) return false;
      if (head?.id !== grant)
        throw Object.assign(Error('This counter needs reconciliation with the server'), {
          status: 409,
        });
      if (j.offlineSince && !j.recoveredAt)
        await changeJournal(key, (v) => {
          if (v.snapshot?.id === grant && v.offlineSince) v.recoveredAt ??= Date.now();
        });
      return true;
    }

    function scheduleNextRun() {
      if (!stopped) {
        clearTimeout(timer);
        const retryDelay = () => {
          if (again) {
            return 0;
          }
          if (failures) {
            return Math.min(60000, 2500 * 2 ** Math.min(5, failures));
          }
          return 20000;
        };
        timer = setTimeout(start, retryDelay());
        again = false;
      }
    }

    async function run() {
      if (stopped) return;
      if (running) {
        again = true;
        return;
      }
      running = true;
      let j: Journal | undefined;
      try {
        j = await readJournal(key);
        j = await retireSettledIntents(j);
        if (!j.snapshot) {
          await prepareAvailableCounter(j);
          return;
        }
        if (j.recoveryHold) {
          await settleClosedCounter(key, j);
          return;
        }
        if (j.closing) {
          if (j.handoff && onlineHandoffs.has(j.snapshot.id)) return;
          await finish(key);
          again = true;
          return;
        }
        const grant = j.snapshot.id;
        if (!(await verifyActiveGrant(grant, j))) return;
        if (!(await uploadOutstandingReceipts(grant))) return;
        j = await readJournal(key);
        if (j.entries.length > j.acknowledged) {
          again = true;
          return;
        }
        await reconcileReceipts(key, grant, j);
        if (await closeSpentAllowance(key)) again = true;
        failures = 0;
      } catch (e) {
        if (stopped) return;
        failures++;
        await recordSyncFailure(key, j, e);
      } finally {
        running = false;
        scheduleNextRun();
      }
    }
    const start = () => {
      clearTimeout(timer);
      void run().catch((e) => {
        if (!stopped)
          window.dispatchEvent(
            new CustomEvent('kirana-counter-unavailable', {
              detail: { key, reason: message(e) },
            })
          );
      });
    };
    start();
    const reconnect = () => {
      failures = 0;
      start();
    };
    window.addEventListener('online', reconnect);
    window.addEventListener('offline', start);
    window.addEventListener('kirana-counter-sync', start);
    window.addEventListener('focus', start);
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener('online', reconnect);
      window.removeEventListener('offline', start);
      window.removeEventListener('kirana-counter-sync', start);
      window.removeEventListener('focus', start);
    };
  }, [key]);
  return null;
}
