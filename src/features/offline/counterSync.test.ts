import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Journal } from './counterJournal';
import {
  beginOnlineHandoff,
  endOnlineHandoff,
  finish,
  prepare,
  request,
  resumeCounter,
  updateCounterPreferences,
  useCounterSync,
  useBillingVault,
} from './counterSync';

const scenario = vi.hoisted(() => ({
  auth: {
    accessToken: 'token',
    user: { id: '7', tenant: { id: '12' } },
    sessionContext: { currentDeviceId: 'counter' },
  },
  unlock: vi.fn<() => Promise<void>>(),
  journal: {} as Journal,
  workspace: '' as string | null,
  read: vi.fn<() => Promise<Journal>>(),
  send: vi.fn<(arg: { path: string; body?: unknown }) => Promise<unknown>>(),
}));
vi.mock('@hooks/useAppSelector', () => ({
  useAppSelector: (select: (s: unknown) => unknown) => select({ auth: scenario.auth }),
}));
vi.mock('@core/auth/deviceIdentity', () => ({ isNativeMobile: () => false }));
vi.mock('@core/store', () => ({
  store: {
    getState: () => ({ auth: scenario.auth }),
    dispatch: (arg: { path: string }) => ({
      unwrap: async () => ({ data: await scenario.send(arg) }),
      reset() {},
    }),
  },
}));
vi.mock('@core/api/apiSlice', () => ({
  apiSlice: {
    util: { invalidateTags: (tags: string[]) => ({ tags }) },
    injectEndpoints: () => ({
      endpoints: { offlineCounterRequest: { initiate: (args: unknown) => args } },
    }),
  },
}));
vi.mock('./counterTranslations', () => ({ default: { t: (key: string) => key } }));
vi.mock('./counterVault', () => ({
  billingStorage: { getItem: () => scenario.workspace },
  unlockCounterVault: scenario.unlock,
  rememberCounterKey: vi.fn(),
  lockCounterVault() {},
  vaultReady: () => true,
}));
vi.mock('./counterJournal', async (original) => ({
  ...(await original<typeof import('./counterJournal')>()),
  readJournal: () => scenario.read(),
  changeJournal: async (_scope: string, change: (j: Journal) => void) => {
    change(scenario.journal);
    return scenario.journal;
  },
}));

let unmount: (() => void) | undefined;
afterEach(() => {
  unmount?.();
  unmount = undefined;
});
beforeEach(() => {
  scenario.unlock.mockReset().mockResolvedValue(undefined);
  scenario.journal = {
    id: '12/7/counter',
    onlineIntents: ['protected', 'old'],
    snapshot: { id: 'grant', expires: Date.now() + 60000, numbers: ['1', '2'] },
    entries: [{ seq: 1, intent: 'issued-key' }],
    acknowledged: 0,
    reconciled: { seq: 1, at: Date.now() },
  } as Journal;
  scenario.read.mockReset().mockImplementation(async () => scenario.journal);
  scenario.send.mockReset().mockImplementation(async ({ path }) => {
    if (path === 'status') return { id: 'grant', last_seq: 0 };
    if (path === 'grant/receipts') return { seq: 1 };
    if (path === 'settled-intents') return ['protected', 'old'];
    throw Error('unexpected request: ' + path);
  });
});

it.each(['{broken', '{"version":2,"bills":[]}', '{"version":1,"bills":[{}]}'])(
  'acknowledges pending receipts and retains obsolete or unreadable drafts (%s)',
  async (saved) => {
    scenario.workspace = saved;
    const receipt = structuredClone(scenario.journal.entries[0]);
    ({ unmount } = renderHook(useCounterSync));
    await waitFor(() => expect(scenario.journal.acknowledged).toBe(1));
    window.dispatchEvent(new Event('kirana-counter-sync'));
    await waitFor(() =>
      expect(
        scenario.send.mock.calls.filter(([{ path }]) => path === 'status').length
      ).toBeGreaterThan(1)
    );
    expect(scenario.send).toHaveBeenCalledWith({ path: 'grant/receipts', body: receipt });
    expect(scenario.send.mock.calls.some(([{ path }]) => path === 'settled-intents')).toBe(false);
    expect(scenario.journal.onlineIntents).toEqual(['protected', 'old']);
    expect(scenario.workspace).toBe(saved);
  }
);

it('retires only the server-confirmed keys outside saved bills', async () => {
  scenario.workspace = JSON.stringify({ version: 1, bills: [{ requestKey: 'online:protected' }] });
  scenario.journal.acknowledged = 1;
  ({ unmount } = renderHook(useCounterSync));
  await waitFor(() => expect(scenario.journal.onlineIntents).toEqual(['protected']));
  expect(scenario.send).toHaveBeenCalledWith({ path: 'settled-intents', body: { keys: ['old'] } });
});

it('reports an unreadable journal without retrying its failed read in the catch handler', async () => {
  scenario.read.mockRejectedValue(Error('storage unavailable'));
  const unavailable = vi.fn();
  window.addEventListener('kirana-counter-unavailable', unavailable);
  try {
    ({ unmount } = renderHook(useCounterSync));
    await waitFor(() => expect(unavailable).toHaveBeenCalledOnce());
    expect(scenario.read).toHaveBeenCalledTimes(1);
    expect(scenario.send).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener('kirana-counter-unavailable', unavailable);
  }
});

it.each([
  ['pending receipts', { acknowledged: 0 }],
  ['unreconciled receipts', { reconciled: undefined }],
  ['a recovery hold', { recoveryHold: true }],
  ['a frozen ledger', { closing: true }],
  ['a sync error', { error: 'reconciliation pending' }],
  ['an active outage', { offlineSince: 1 }],
  ['a missing grant', { snapshot: undefined }],
] as const)('retains the journal when a handoff is blocked by %s', async (_reason, changes) => {
  Object.assign(scenario.journal, { acknowledged: 1 }, changes);
  const before = structuredClone(scenario.journal);
  await expect(beginOnlineHandoff(before.id, 'grant', 'sale')).rejects.toThrow(
    'Wait for saved receipts'
  );
  expect(scenario.journal).toEqual(before);
  expect(scenario.send).not.toHaveBeenCalled();
});

it('allows only one online handoff for the grant and preserves the immutable intent', async () => {
  const journal = scenario.journal;
  journal.acknowledged = 1;
  try {
    await expect(beginOnlineHandoff(journal.id, 'grant', 'first')).resolves.toEqual({
      id: 'grant',
      seq: 1,
    });
    await expect(beginOnlineHandoff(journal.id, 'grant', 'second')).rejects.toThrow(
      'already has an online handoff'
    );
    expect(journal).toMatchObject({ handoff: 'first', closing: true, acknowledged: 1 });
  } finally {
    endOnlineHandoff('grant');
  }
});

it('keeps a lost finish frozen and archives it once the server acknowledges the same sequence', async () => {
  const journal = scenario.journal;
  const grant = journal.snapshot;
  if (!grant) throw new Error('Missing test grant');
  grant.products = [];
  grant.customers = [];
  journal.entries[0].lines = [];
  journal.acknowledged = 1;
  scenario.send.mockRejectedValueOnce(new Error('Lost acknowledgement')).mockResolvedValueOnce({});
  await expect(finish(journal.id, true)).rejects.toThrow('Lost acknowledgement');
  expect(journal).toMatchObject({
    snapshot: { id: 'grant' },
    paused: true,
    closing: true,
    acknowledged: 1,
  });
  await finish(journal.id);
  expect(scenario.send.mock.calls).toEqual(
    Array.from({ length: 2 }, () => [{ path: 'grant/finish', body: { seq: 1 } }])
  );
  expect(journal.snapshot).toBeUndefined();
  expect(journal.archive).toHaveLength(1);
  expect(journal.archive?.[0].entries[0].intent).toBe('issued-key');
  expect(journal.entries).toEqual([]);
  await resumeCounter(journal.id);
  expect(journal.paused).toBeUndefined();
});

it.each([0, -1, 101, 1.5])(
  'refuses an invalid offline allowance of %s before changing the journal',
  async (units) => {
    const before = structuredClone(scenario.journal);
    await expect(updateCounterPreferences(before.id, units, true)).rejects.toThrow(
      'offlineCounter.prepareOnline'
    );
    expect(scenario.journal).toEqual(before);
  }
);

it.each([
  { name: 'a missing grant', patch: { snapshot: undefined } },
  { name: 'pending reconciliation', patch: { reconciled: undefined } },
  { name: 'a reconciliation error', patch: { error: 'totals differ' } },
  { name: 'an active outage', patch: { offlineSince: 1 } },
])('keeps the journal intact during $name', async ({ patch }) => {
  const journal = Object.assign(scenario.journal, { acknowledged: 1 }, patch);
  const saved = structuredClone(journal);
  await expect(updateCounterPreferences(journal.id, 4, true)).rejects.toThrow(
    'offlineCounter.syncReceipts'
  );
  await expect(finish(journal.id, true)).rejects.toThrow('Sync every receipt');
  expect(journal).toEqual(saved);
  expect(scenario.send).not.toHaveBeenCalled();
});

it('archives only recent receipts and the product and buyer facts required to reprint them', async () => {
  const journal = scenario.journal;
  const grant = journal.snapshot!;
  const product = {
    id: 'rice',
    name: 'Rice',
    sku: null,
    barcodes: [],
    price: 2500,
    mrp: null,
    gst: 0,
    hsn: null,
    unit: null,
    quantity: 2,
  };
  const buyer = { id: 'buyer', name: 'Buyer', balance: 0, state_code: null, gstin: null };
  grant.products = [product, { ...product, id: 'unused' }];
  grant.customers = [buyer, { ...buyer, id: 'unused' }];
  grant.debts = [{ number: 'old-credit', customerId: buyer.id, due: 500 }];
  grant.ledger = [{ customerId: buyer.id, at: Date.now(), amount: 500, description: 'Opening' }];
  const old = { ...grant, id: 'expired', expires: Date.now() - 31 * 86400000 };
  journal.archive = [
    { snapshot: old, entries: [] },
    { snapshot: { ...grant, id: 'recent' }, entries: [] },
  ];
  journal.entries = [
    {
      seq: 1,
      at: Date.now(),
      intent: 'receipt-1',
      lines: [{ id: product.id, quantity: 1 }],
      customer: buyer.id,
      cash: 0,
      total: 2500,
      collectInvoice: null,
    },
  ];
  journal.acknowledged = 1;
  scenario.send.mockResolvedValueOnce({});
  await finish(journal.id, true);
  expect(journal.archive?.map(({ snapshot }) => snapshot.id)).toEqual(['recent', 'grant']);
  expect(journal.archive?.[1]).toMatchObject({
    snapshot: { products: [product], customers: [buyer], debts: [], ledger: [] },
    entries: [{ intent: 'receipt-1', total: 2500 }],
  });
  expect(journal.snapshot).toBeUndefined();
  expect(journal.paused).toBe(true);
});

it('changes the offline allowance only after all saved receipts reconcile', async () => {
  const journal = scenario.journal;
  await expect(updateCounterPreferences(journal.id, 20, true)).rejects.toThrow(
    'offlineCounter.syncReceipts'
  );
  expect(journal.preferences).toBeUndefined();
  journal.acknowledged = journal.entries.length;
  await updateCounterPreferences(journal.id, 20, true);
  expect(journal).toMatchObject({
    preferences: { units: 20, collectExisting: true },
    closing: true,
  });
});

it('rejects requests for another signed-in counter before contacting the API', async () => {
  await expect(request('12/other/counter', 'status')).rejects.toThrow('original counter account');
  expect(scenario.send).not.toHaveBeenCalled();
});

it('requires durable local storage before reserving offline stock', async () => {
  await expect(prepare(scenario.journal.id, 2, false)).rejects.toThrow('durable offline billing');
  expect(scenario.send).not.toHaveBeenCalled();
});

it.each([
  ['cash', { cash: 1500, stock: { tea: 1 }, ledger: { buyer: 1000 } }],
  ['stock', { cash: 1000, stock: { tea: 2 }, ledger: { buyer: 1000 } }],
  ['customer balance', { cash: 1000, stock: { tea: 1 }, ledger: { buyer: 0 } }],
  ['matching books', { cash: 1000, stock: { tea: 1 }, ledger: { buyer: 1000 } }],
] as const)(
  'reconciles paid cash, sold stock and outstanding credit independently (%s)',
  async (label, totals) => {
    const journal = scenario.journal;
    const snapshot = journal.snapshot!;
    snapshot.products = [
      {
        id: 'tea',
        name: 'Tea',
        sku: null,
        barcodes: [],
        price: 2000,
        mrp: null,
        gst: 0,
        hsn: null,
        unit: null,
        quantity: 2,
      },
    ];
    snapshot.customers = [{ id: 'buyer', name: 'Asha', balance: 0, state_code: null, gstin: null }];
    snapshot.debts = [];
    journal.entries = [
      {
        seq: 1,
        at: Date.now(),
        customer: 'buyer',
        cash: 1000,
        total: 2000,
        lines: [{ id: 'tea', quantity: 1 }],
        collectInvoice: null,
      },
    ];
    const receipt = structuredClone(journal.entries);
    journal.acknowledged = 1;
    journal.onlineIntents = [];
    delete journal.reconciled;
    scenario.send.mockImplementation(async ({ path }) => {
      if (path === 'status') return { id: 'grant', last_seq: 1 };
      if (path === 'grant/reconcile')
        return { id: 'grant', seq: 1, balances: { buyer: 1000 }, ...totals };
      throw Error('Unexpected reconciliation request');
    });
    ({ unmount } = renderHook(useCounterSync));
    if (label === 'matching books') {
      await waitFor(() =>
        expect(journal.reconciled).toMatchObject({ seq: 1, balances: { buyer: 1000 } })
      );
      expect(journal.error).toBeUndefined();
    } else {
      await waitFor(() => expect(journal.error).toContain('totals differ'));
      expect(journal.reconciled).toBeUndefined();
    }
    expect(journal.entries).toEqual(receipt);
    expect(scenario.send.mock.calls.map(([r]) => r.path)).not.toContain('grant/receipts');
  }
);
it('keeps a receipt unacknowledged when the server acknowledges a different sequence', async () => {
  scenario.workspace = null;
  const journal = scenario.journal;
  const receipts = structuredClone(journal.entries);
  scenario.send.mockImplementation(async ({ path }) =>
    path === 'status' ? { id: 'grant', last_seq: 0 } : { seq: 3 }
  );
  ({ unmount } = renderHook(useCounterSync));
  await waitFor(() => expect(journal.error).toContain('acknowledgement differs'));
  expect(journal.acknowledged).toBe(0);
  expect(journal.entries).toEqual(receipts);
});

it('unlocks the till after a retry and ignores a late unlock from the previous login', async () => {
  scenario.unlock.mockRejectedValueOnce({ data: { message: 'Repeat sign-in' } });
  const view = renderHook(useBillingVault);
  try {
    await waitFor(() => expect(view.result.current.error).toBe('Repeat sign-in'));
    expect(view.result.current.ready).toBe(false);
    act(() => view.result.current.retry());
    await waitFor(() => expect(view.result.current.ready).toBe(true));
    let finishPrevious!: () => void;
    scenario.unlock.mockImplementationOnce(
      () =>
        new Promise<void>((done) => {
          finishPrevious = done;
        })
    );
    act(() => window.dispatchEvent(new Event('online')));
    scenario.auth.accessToken = '';
    view.rerender();
    await act(async () => finishPrevious());
    expect(view.result.current.scope).toBe('');
    expect(scenario.unlock).toHaveBeenCalledTimes(3);
  } finally {
    view.unmount();
    scenario.auth.accessToken = 'token';
  }
});

it('reserves stock only after storage is durable and the installed offline shell is active', async () => {
  const journal = scenario.journal;
  delete journal.snapshot;
  const persisted = vi.fn().mockResolvedValue(false);
  const persist = vi.fn().mockResolvedValue(false);
  const worker = {
    register: vi.fn().mockResolvedValue({}),
    ready: Promise.resolve({ active: null as object | null }),
  };
  const nav = Object.create(navigator, {
    storage: { value: { persisted, persist } },
    serviceWorker: { value: worker },
  }) as Navigator;
  vi.stubGlobal('navigator', nav);
  try {
    await expect(prepare(journal.id, 3, true)).rejects.toThrow('Allow persistent');
    expect(worker.register).not.toHaveBeenCalled();
    persist.mockResolvedValue(true);
    await expect(prepare(journal.id, 3, true)).rejects.toThrow('still downloading');
    expect(scenario.send).not.toHaveBeenCalled();
    worker.ready = Promise.resolve({ active: {} });
    scenario.send.mockImplementationOnce(async ({ body }) => ({
      id: (body as { id: string }).id,
      numbers: ['001'],
      products: [],
    }));
    await prepare(journal.id, 3, true);
    expect(scenario.send).toHaveBeenCalledWith({
      path: 'prepare',
      body: { id: journal.snapshot!.id, units: 3, collectExisting: true, automatic: false },
    });
    expect(journal.preparationId).toBeUndefined();
    expect(journal.entries).toEqual([]);
    expect(journal.acknowledged).toBe(0);
    await expect(prepare(journal.id, 3, true)).rejects.toThrow('already prepared');
    expect(scenario.send).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});
