import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { blank, type Journal, type Snapshot, type Entry } from './counterJournal';
import {
  prepare,
  request,
  finish,
  resumeCounter,
  updateCounterPreferences,
  beginOnlineHandoff,
  endOnlineHandoff,
  useBillingVault,
  useCounterSync,
  message,
} from './counterSync';
const fixture = vi.hoisted(() => ({
  auth: {
    user: { tenant: { id: 't' }, id: 's' },
    sessionContext: { currentDeviceId: 'd' },
    accessToken: 'session',
  },
  journal: null as Journal | null,
  send: vi.fn(),
  reset: vi.fn(),
  unlock: vi.fn(),
  remember: vi.fn(),
  notice: vi.fn(),
  online: true,
  persisted: true,
  persist: vi.fn(),
  native: false,
}));
vi.mock('@hooks/useAppSelector', () => ({
  useAppSelector: (select: (v: unknown) => unknown) => select({ auth: fixture.auth }),
}));
vi.mock('@core/auth/deviceIdentity', () => ({ isNativeMobile: () => fixture.native }));
vi.mock('@core/services/notificationService', () => ({
  notificationService: { success: fixture.notice },
}));
vi.mock('./counterTranslations', () => ({ default: { t: (s: string) => s } }));
vi.mock('./counterVault', () => ({
  billingStorage: { getItem: () => null },
  unlockCounterVault: fixture.unlock,
  lockCounterVault: vi.fn(),
  rememberCounterKey: fixture.remember,
  vaultReady: () => true,
}));
vi.mock('./counterJournal', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./counterJournal')>()),
  readJournal: async () => structuredClone(fixture.journal),
  changeJournal: async (_key: string, fn: (j: Journal) => void) => {
    fn(fixture.journal!);
    return structuredClone(fixture.journal!);
  },
}));
vi.mock('@core/api/apiSlice', () => ({
  apiSlice: {
    injectEndpoints: () => ({
      endpoints: { offlineCounterRequest: { initiate: (v: unknown) => v } },
    }),
    util: { invalidateTags: () => ({ type: 'invalidate' }) },
  },
}));
vi.mock('@core/store', () => ({
  store: {
    getState: () => ({ auth: fixture.auth }),
    dispatch: (arg: { path?: string; body?: unknown }) => ({
      unwrap: async () => ({ data: await fixture.send(arg) }),
      reset: fixture.reset,
    }),
  },
}));
const scope = 't/s/d';
const fresh = (): Snapshot => ({
  id: 'grant',
  prepared: Date.now() - 1000,
  expires: Date.now() + 600000,
  numbers: ['R1', 'R2'],
  seller: {},
  mode: 'SIMPLE_RECEIPT',
  products: [],
  customers: [],
  debts: [],
});
const receipt: Entry = {
  seq: 1,
  at: 10,
  total: 40,
  cash: 40,
  collectInvoice: null,
  customer: null,
  lines: [],
};
beforeEach(() => {
  vi.clearAllMocks();
  fixture.native = false;
  fixture.online = true;
  fixture.persisted = true;
  fixture.journal = blank(scope);
  fixture.persist.mockResolvedValue(true);
  fixture.unlock.mockResolvedValue(undefined);
  vi.stubGlobal('navigator', {
    get onLine() {
      return fixture.online;
    },
    storage: { persisted: async () => fixture.persisted, persist: fixture.persist },
    serviceWorker: { register: async () => ({}), ready: Promise.resolve({ active: {} }) },
  });
  fixture.send.mockImplementation(
    async ({ path, body }: { path: string; body: { id: string } }) => {
      if (path === 'prepare') return { ...fresh(), id: body.id };
      if (path === 'status') return { id: 'grant', last_seq: 0 };
      if (path.endsWith('/reconcile'))
        return { id: 'grant', seq: 0, cash: 0, ledger: {}, balances: {}, stock: {} };
      return {};
    }
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it('reserves a durable allowance once and retains its preparation key after a failed request', async () => {
  fixture.persisted = false;
  fixture.send.mockRejectedValueOnce(new Error('Network unavailable'));
  await expect(prepare(scope, 4, true)).rejects.toThrow('Network unavailable');
  const key = fixture.journal!.preparationId;
  expect(key).toBeTruthy();
  await prepare(scope, 4, true);
  expect(fixture.journal!.snapshot?.id).toBe(key);
  expect(fixture.journal!.preparationId).toBeUndefined();
  expect(fixture.send).toHaveBeenLastCalledWith({
    path: 'prepare',
    body: { id: key, units: 4, collectExisting: true, automatic: false },
  });
  expect(fixture.remember).toHaveBeenCalled();
  await expect(prepare(scope, 4, true)).rejects.toThrow('already prepared');
});
it('requires durable site storage and the signed-in counter scope', async () => {
  fixture.persisted = false;
  fixture.persist.mockResolvedValue(false);
  await expect(prepare(scope, 5, false)).rejects.toThrow('Allow persistent site storage');
  await expect(request('other', 'status')).rejects.toThrow('original counter');
  fixture.native = true;
  await expect(request(scope, 'status')).rejects.toThrow('original counter');
  expect(fixture.send).not.toHaveBeenCalled();
});
it('freezes an acknowledged register for online handoff, preserves a failed close, and archives only referenced records after acknowledgement', async () => {
  const s = fresh();
  s.products = [
    {
      id: 'p',
      name: 'Tea',
      price: 40,
      mrp: null,
      sku: null,
      barcodes: [],
      quantity: 3,
      gst: 0,
      hsn: null,
      unit: null,
    },
  ];
  s.customers = [{ id: 'other', name: 'Other', gstin: null, state_code: null, balance: 0 }];
  fixture.journal = {
    ...blank(scope),
    snapshot: s,
    acknowledged: 1,
    entries: [{ ...receipt, lines: [{ id: 'p', quantity: 1 }] }],
    reconciled: { at: Date.now(), seq: 1, balances: {} },
  };
  await expect(beginOnlineHandoff(scope, 'wrong', 'payment')).rejects.toThrow(
    'Wait for saved receipts'
  );
  await expect(beginOnlineHandoff(scope, s.id, 'payment')).resolves.toEqual({ id: s.id, seq: 1 });
  expect(fixture.journal.handoff).toBe('payment');
  endOnlineHandoff(s.id);
  fixture.send.mockRejectedValueOnce(new Error('acknowledgement lost'));
  await expect(finish(scope, true)).rejects.toThrow('acknowledgement lost');
  expect(fixture.journal.snapshot?.id).toBe(s.id);
  expect(fixture.journal.closing).toBe(true);
  await finish(scope, true);
  expect(fixture.journal.snapshot).toBeUndefined();
  const archived = fixture.journal.archive![0];
  expect(archived.entries[0].seq).toBe(1);
  expect(archived.snapshot.products).toEqual(s.products);
  expect(archived.snapshot.customers).toEqual([]);
  expect(fixture.journal.paused).toBe(true);
  await resumeCounter(scope);
  expect(fixture.journal.paused).toBeUndefined();
});
it('validates offline preferences and keeps an unsettled register open', async () => {
  fixture.journal = { ...blank(scope), snapshot: fresh(), entries: [receipt] };
  await expect(finish(scope)).rejects.toThrow('Sync every receipt');
  await expect(updateCounterPreferences(scope, 40, true)).rejects.toThrow(
    'offlineCounter.syncReceipts'
  );
  await expect(updateCounterPreferences(scope, 0, true)).rejects.toThrow(
    'offlineCounter.prepareOnline'
  );
  fixture.journal.entries = [];
  await updateCounterPreferences(scope, 13, true);
  expect(fixture.journal.preferences).toEqual({ units: 13, collectExisting: true });
  expect(fixture.journal.closing).toBe(true);
});
it('exposes the unlock failure and retries the same counter vault when requested', async () => {
  fixture.unlock.mockRejectedValueOnce({ data: { message: 'Refresh this session' } });
  const hook = renderHook(useBillingVault);
  await waitFor(() => expect(hook.result.current.error).toBe('Refresh this session'));
  act(() => hook.result.current.retry());
  await waitFor(() => expect(hook.result.current.ready).toBe(true));
  expect(hook.result.current.scope).toBe(scope);
  expect(message({ error: 'Offline' })).toBe('Offline');
  expect(message(null)).toBe('Could not contact the billing server');
});
it.each([
  'grant mismatch',
  'receipt mismatch',
  'retry later',
  'connection lost',
  'outage recovered',
  'totals differ',
  'settled recovery',
])('preserves journal state while synchronising %s', async (scenario) => {
  const journal = (fixture.journal = { ...blank(scope), snapshot: fresh() } as Journal);
  if (scenario === 'receipt mismatch') journal.entries = [receipt];
  if (scenario === 'outage recovered') journal.offlineSince = Date.now() - 70000;
  if (scenario === 'settled recovery') journal.recoveryHold = true;
  fixture.send.mockImplementation(async ({ path }: { path: string }) => {
    if (scenario === 'retry later') throw { status: 429, error: 'try later' };
    if (scenario === 'connection lost') throw new Error('connection lost');
    if (path === 'status')
      return { id: scenario === 'grant mismatch' ? 'other' : 'grant', last_seq: 0 };
    if (path.endsWith('/settlement')) return { closed: true, seq: 0 };
    if (path.endsWith('/receipts')) return { seq: 5 };
    if (path.endsWith('/reconcile'))
      return {
        id: 'grant',
        seq: 0,
        cash: scenario === 'totals differ' ? 999 : 0,
        balances: {},
        ledger: {},
        stock: {},
      };
  });
  renderHook(useCounterSync);
  if (scenario === 'outage recovered') {
    await waitFor(() => expect(fixture.notice).toHaveBeenCalledWith('offlineCounter.synced'));
    expect(journal.offlineSince).toBeUndefined();
  } else if (scenario === 'settled recovery') {
    await waitFor(() => expect(journal.archive).toHaveLength(1));
    expect(journal.snapshot).toBeUndefined();
  } else if (scenario === 'retry later' || scenario === 'connection lost') {
    await waitFor(() => expect(journal.offlineSince).toBeGreaterThan(0));
    expect(journal.error).toBeUndefined();
  } else {
    await waitFor(() => expect(journal.error).toBeTruthy());
    expect(journal.acknowledged).toBe(0);
  }
});

it.each([409, 503])('ignores a delayed %s failure from a replaced allowance', async (status) => {
  fixture.journal = { ...blank(scope), snapshot: fresh() };
  let rejectStatus!: (reason: unknown) => void;
  fixture.send.mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        rejectStatus = reject;
      })
  );
  renderHook(useCounterSync);
  await waitFor(() =>
    expect(fixture.send).toHaveBeenCalledWith({ path: 'status', body: undefined })
  );
  const replacement = {
    ...blank(scope),
    snapshot: { ...fresh(), id: 'replacement' },
    entries: [receipt],
    acknowledged: 0,
  };
  fixture.journal = replacement;
  await act(async () => {
    rejectStatus({ status, error: 'Old allowance ended' });
  });
  expect(fixture.journal).toEqual(replacement);
  expect(fixture.journal.error).toBeUndefined();
  expect(fixture.journal.offlineSince).toBeUndefined();
  expect(fixture.journal.entries).toEqual([receipt]);
});
it.each([
  'offline',
  'closing',
  'server error',
  'unreconciled',
  'unacknowledged',
  'recovery',
] as const)(
  'blocks reserved stock handoff while the current allowance has %s state',
  async (condition) => {
    const j: Journal = { ...blank(scope), snapshot: fresh() };
    const states = {
      offline: { offlineSince: Date.now() },
      closing: { closing: true },
      'server error': { error: 'bad reconciliation' },
      unreconciled: { entries: [receipt], acknowledged: 1 },
      unacknowledged: { entries: [receipt], acknowledged: 0 },
      recovery: { recoveryHold: true },
    };
    Object.assign(j, states[condition]);
    fixture.journal = j;
    await expect(beginOnlineHandoff(scope, 'grant', 'sale')).rejects.toThrow(
      'Wait for saved receipts'
    );
    expect(fixture.journal.handoff).toBeUndefined();
    expect(fixture.send).not.toHaveBeenCalled();
  }
);
it('retires an expired empty allowance only after successful reconciliation', async () => {
  const snapshot = fresh();
  snapshot.expires = Date.now() - 1000;
  const expired: Journal = { ...blank(scope), snapshot, paused: true };
  fixture.journal = expired;
  renderHook(useCounterSync);
  await waitFor(() => expect(expired.archive?.[0].snapshot.id).toBe('grant'));
  expect(fixture.send).toHaveBeenCalledWith({ path: 'grant/finish', body: { seq: 0 } });
  expect(expired.snapshot).toBeUndefined();
  expect(expired.archive?.[0].entries).toEqual([]);
});
it('retains an unsettled recovery copy with all receipt lines for support', async () => {
  const j: Journal = { ...blank(scope), snapshot: fresh(), entries: [receipt], recoveryHold: true };
  fixture.journal = j;
  fixture.send.mockResolvedValue({ closed: true, seq: 0 });
  renderHook(useCounterSync);
  await waitFor(() =>
    expect(fixture.send).toHaveBeenCalledWith({ path: 'grant/settlement', body: undefined })
  );
  expect(j.archive).toBeUndefined();
  expect(j.entries).toEqual([receipt]);
  expect(j.recoveryHold).toBe(true);
});

it('keeps the active checkout handoff frozen when a second checkout requests the same allowance', async () => {
  const journal: Journal = { ...blank(scope), snapshot: fresh(), paused: true };
  fixture.journal = journal;
  await beginOnlineHandoff(scope, 'grant', 'first-online-bill');
  await expect(beginOnlineHandoff(scope, 'grant', 'another-bill')).rejects.toThrow(
    'handoff in progress'
  );
  try {
    const { result } = renderHook(useBillingVault);
    renderHook(useCounterSync);
    await waitFor(() => expect(result.current.ready).toBe(true));
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(journal.handoff).toBe('first-online-bill');
    expect(fixture.send).not.toHaveBeenCalled();
    await act(async () => {
      endOnlineHandoff('other-grant');
    });
    expect(journal.archive).toBeUndefined();
    await act(async () => {
      endOnlineHandoff('grant');
    });
    await waitFor(() => expect(journal.archive).toHaveLength(1));
    expect(fixture.send).toHaveBeenCalledExactlyOnceWith({
      path: 'grant/finish',
      body: { seq: 0 },
    });
  } finally {
    endOnlineHandoff('grant');
  }
});

it.each(['balanced', 'wrong ledger', 'wrong stock', 'wrong sequence', 'wrong grant'] as const)(
  'reconciles an uploaded split cash/credit receipt only against the matching allowance and amounts (%s)',
  async (outcome) => {
    const snapshot = fresh();
    snapshot.customers = [
      { id: 'buyer', name: 'Known buyer', balance: 100, state_code: null, gstin: null },
    ];
    snapshot.products = [
      {
        id: 'rice',
        name: 'Rice',
        sku: null,
        barcodes: [],
        price: 25,
        mrp: null,
        gst: 0,
        hsn: null,
        unit: null,
        quantity: 10,
      },
    ];
    const entry = {
      ...receipt,
      customer: 'buyer',
      lines: [{ id: 'rice', quantity: 2 }],
      total: 50,
      cash: 30,
    };
    const journal: Journal = { ...blank(scope), snapshot, entries: [entry] };
    fixture.journal = journal;
    fixture.send.mockImplementation(async ({ path }: { path: string }) => {
      if (path === 'status') return { id: 'grant', last_seq: 0 };
      if (path === 'grant/receipts') return { seq: 1 };
      if (path === 'grant/reconcile')
        return {
          id: outcome === 'wrong grant' ? 'retired' : 'grant',
          seq: outcome === 'wrong sequence' ? 0 : 1,
          cash: 30,
          ledger: { buyer: outcome === 'wrong ledger' ? 25 : 20 },
          stock: { rice: outcome === 'wrong stock' ? 7 : 8 },
          balances: { buyer: 120 },
        };
    });
    renderHook(useCounterSync);
    await waitFor(() =>
      expect(fixture.send).toHaveBeenCalledWith({ path: 'grant/reconcile', body: undefined })
    );
    expect(fixture.send).toHaveBeenCalledWith({ path: 'grant/receipts', body: entry });
    expect(journal.acknowledged).toBe(1);
    if (outcome === 'balanced') {
      await waitFor(() =>
        expect(journal.reconciled).toMatchObject({ seq: 1, balances: { buyer: 120 } })
      );
      expect(journal.error).toBeUndefined();
    } else if (outcome === 'wrong grant' || outcome === 'wrong sequence') {
      expect(journal.reconciled).toBeUndefined();
      expect(journal.error).toBeUndefined();
    } else {
      await waitFor(() => expect(journal.error).toContain('Counter totals differ'));
      expect(journal.reconciled).toBeUndefined();
    }
    expect(journal.entries).toEqual([entry]);
  }
);

it.each(['offline', 'paused'] as const)(
  'prevents automatic allowance preparation while %s',
  async (reason) => {
    fixture.online = reason !== 'offline';
    fixture.journal = { ...blank(scope), paused: reason === 'paused' };
    const { result } = renderHook(useBillingVault);
    renderHook(useCounterSync);
    await waitFor(() => expect(result.current.ready).toBe(true));
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(fixture.send).not.toHaveBeenCalled();
    expect(fixture.journal.snapshot).toBeUndefined();
  }
);
it('reuses saved reserve settings when preparing a fresh allowance automatically', async () => {
  fixture.journal = { ...blank(scope), preferences: { units: 12, collectExisting: true } };
  renderHook(useCounterSync);
  await waitFor(() => expect(fixture.journal?.snapshot).toBeTruthy());
  expect(fixture.send).toHaveBeenCalledWith({
    path: 'prepare',
    body: { id: fixture.journal.snapshot!.id, units: 12, collectExisting: true, automatic: true },
  });
});
it('leaves a recovery hold pending while the original counter is offline', async () => {
  fixture.online = false;
  fixture.journal = { ...blank(scope), snapshot: fresh(), recoveryHold: true };
  const { result } = renderHook(useBillingVault);
  renderHook(useCounterSync);
  await waitFor(() => expect(result.current.ready).toBe(true));
  expect(fixture.journal.recoveryHold).toBe(true);
  expect(fixture.send).not.toHaveBeenCalled();
});
it('fails closed before reading a register if both requested and active counter scopes are empty', async () => {
  fixture.native = true;
  await expect(request('', 'status')).rejects.toThrow('original counter');
  expect(fixture.send).not.toHaveBeenCalled();
});
it.each(['missing worker', 'inactive worker', 'missing registration'])(
  'does not reserve stock with %s',
  async (reason) => {
    vi.stubGlobal('navigator', {
      storage: { persist: async () => true, persisted: async () => true },
      serviceWorker:
        reason === 'missing worker'
          ? undefined
          : {
              register: async () => (reason === 'missing registration' ? undefined : {}),
              ready: Promise.resolve({ active: reason === 'inactive worker' ? null : {} }),
            },
    });
    await expect(prepare(scope, 3, false)).rejects.toThrow(/offline billing|downloading/);
    expect(fixture.send).not.toHaveBeenCalled();
    expect(fixture.journal?.preparationId).toBeUndefined();
  }
);
