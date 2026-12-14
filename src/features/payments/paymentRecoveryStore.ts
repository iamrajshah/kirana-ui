export interface PendingPayment {
  scope: string;
  key: string;
  token: string;
  awaitingDraft?: boolean;
}

const databaseName = 'kirana-payment-recovery';
const storeName = 'pending';
const changeEvent = 'kirana-payment-recovery-changed';

function recoveryChannel() {
  try {
    return typeof BroadcastChannel === 'function' ? new BroadcastChannel(changeEvent) : undefined;
  } catch {
    return undefined;
  }
}

function announceChange() {
  window.dispatchEvent(new Event(changeEvent));
  const channel = recoveryChannel();
  if (!channel) return;
  try {
    channel.postMessage('changed');
  } catch {
    // Other tabs refresh on focus even when cross-tab messaging is unavailable.
  } finally {
    channel.close();
  }
}

export function subscribeToPendingPayments(listener: () => void) {
  const channel = recoveryChannel();
  if (channel) channel.onmessage = listener;
  window.addEventListener(changeEvent, listener);
  window.addEventListener('focus', listener);
  return () => {
    channel?.close();
    window.removeEventListener(changeEvent, listener);
    window.removeEventListener('focus', listener);
  };
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore(storeName, { keyPath: 'scope' });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

async function transaction<T>(
  scope: string,
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore, current: PendingPayment | undefined) => T
): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode, { durability: 'strict' });
      const store = tx.objectStore(storeName);
      const lookup = store.get(scope);
      let result: T;
      lookup.onsuccess = () => {
        result = operation(store, lookup.result as PendingPayment | undefined);
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () =>
        reject(tx.error ?? new Error('Payment recovery storage transaction failed'));
    });
  } finally {
    db.close();
  }
}

export const readPendingPayment = (scope: string) =>
  transaction(scope, 'readonly', (_store, current) => current);

export async function claimPendingPayment(record: PendingPayment) {
  const acquired = await transaction(record.scope, 'readwrite', (store, current) => {
    if (current) return false;
    store.add(record);
    return true;
  });
  if (acquired) announceChange();
  return acquired;
}

export async function markDraftReady(record: PendingPayment) {
  const updated = await transaction(record.scope, 'readwrite', (store, current) => {
    if (current?.key !== record.key || current.token !== record.token || !current.awaitingDraft)
      return false;
    store.put({ ...current, awaitingDraft: false });
    return true;
  });
  if (updated) announceChange();
  return updated;
}

export async function releasePendingPayment(record: PendingPayment, onlyBeforeSubmission = false) {
  const released = await transaction(record.scope, 'readwrite', (store, current) => {
    if (
      current?.key !== record.key ||
      current.token !== record.token ||
      (onlyBeforeSubmission && !current.awaitingDraft)
    )
      return false;
    store.delete(record.scope);
    return true;
  });
  if (released) announceChange();
  return released;
}
