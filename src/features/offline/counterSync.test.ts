import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Journal } from './counterJournal';
import { useCounterSync } from './counterSync';

const scenario = vi.hoisted(() => ({
  auth: {
    accessToken: 'token',
    user: { id: '7', tenant: { id: '12' } },
    sessionContext: { currentDeviceId: 'counter' },
  },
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
    injectEndpoints: () => ({
      endpoints: { offlineCounterRequest: { initiate: (args: unknown) => args } },
    }),
  },
}));
vi.mock('./counterTranslations', () => ({ default: { t: (key: string) => key } }));
vi.mock('./counterVault', () => ({
  billingStorage: { getItem: () => scenario.workspace },
  unlockCounterVault: async () => {},
  lockCounterVault() {},
  vaultReady: () => true,
}));
vi.mock('./counterJournal', () => ({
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
