import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const key = 'tenant/cashier/counter';
const databaseName = 'kirana-offline-counter-v1';
type JournalModule = typeof import('./counterJournal');
let journal: JournalModule;
let lockVault: () => void;
const open = (version: number) =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(databaseName, version);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains('journals'))
        req.result.createObjectStore('journals', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
async function seed(version: number, rows: unknown[]) {
  const db = await open(version);
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('journals', 'readwrite');
      for (const row of rows) tx.objectStore('journals').put(row);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal('indexedDB', new IDBFactory());
  localStorage.clear();
  sessionStorage.clear();
  const secret = crypto.getRandomValues(new Uint8Array(32));
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      json: async () => ({ scope: key, key: btoa(String.fromCharCode(...secret)) }),
    }))
  );
  const vault = await import('./counterVault');
  await vault.unlockCounterVault(key, 'fixture-session');
  lockVault = vault.lockCounterVault;
  journal = await import('./counterJournal');
});
afterEach(() => {
  lockVault();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it('serializes overlapping journal changes and rolls back a rejected operator action without emitting a false success', async () => {
  expect(await journal.readJournal(key)).toEqual(journal.blank(key));
  const listener = vi.fn();
  window.addEventListener('kirana-counter-change', listener);
  try {
    const append = (id: string) =>
      journal.changeJournal(key, (state) => {
        state.onlineIntents = [...(state.onlineIntents ?? []), id];
      });
    await Promise.all([append('cash-a'), append('cash-b')]);
    expect((await journal.readJournal(key)).onlineIntents).toEqual(['cash-a', 'cash-b']);
    await expect(
      journal.changeJournal(key, (state) => {
        state.acknowledged = 999;
        throw new Error('reject change');
      })
    ).rejects.toThrow('reject change');
    const saved = await journal.readJournal(key);
    expect(saved.acknowledged).toBe(0);
    expect(listener).toHaveBeenCalledTimes(2);
    const [file] = await journal.savedCounterFiles();
    expect(file.id).toBe(key);
    expect(new Set(Object.keys(file))).toEqual(new Set(['id', 'sealed']));
    expect(file.sealed).not.toContain('cash-a');
    lockVault();
    await expect(journal.readJournal(key)).rejects.toThrow();
    expect(await journal.savedCounterFiles()).toEqual([file]);
  } finally {
    window.removeEventListener('kirana-counter-change', listener);
  }
});
it('migrates a legacy register transactionally and exports only sealed registers from a mixed store', async () => {
  await seed(1, [
    { ...journal.blank(key), paused: true, onlineIntents: ['unposted'] },
    { ...journal.blank('other/counter'), paused: true },
  ]);
  expect(await journal.savedCounterFiles()).toEqual([]);
  expect(await journal.readJournal(key)).toMatchObject({
    id: key,
    paused: true,
    onlineIntents: ['unposted'],
  });
  const exported = await journal.savedCounterFiles();
  expect(exported.map((f) => f.id)).toEqual([key]);
  expect(exported[0].sealed).not.toContain('unposted');
  expect(await journal.readJournal('new/counter')).toEqual(journal.blank('new/counter'));
});
it('allows the requested schema update after closing an obsolete connection', async () => {
  await journal.readJournal(key);
  const newer = await open(3);
  expect(newer.version).toBe(3);
  newer.close();
  await expect(journal.readJournal(key)).rejects.toMatchObject({ name: 'VersionError' });
});
it('reports an open older tab blocking the schema update and retries when the older tab is closed', async () => {
  const old = await open(1);
  try {
    await expect(journal.readJournal(key)).rejects.toThrow('Close other Kirana tabs');
  } finally {
    old.close();
  }
  expect(await journal.readJournal(key)).toEqual(journal.blank(key));
});
