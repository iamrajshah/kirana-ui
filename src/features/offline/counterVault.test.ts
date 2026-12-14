import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  billingStorage,
  lockCounterVault,
  vaultReady,
  seal,
  unlockCounterVault,
  unseal,
} from './counterVault';

const scope = '12/7/browser';
async function unlock(id = scope) {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      json: async () => ({ scope: id, key: btoa(String.fromCharCode(...bytes)) }),
    }))
  );
  await unlockCounterVault(id, 'qa');
}
beforeEach(() => {
  lockCounterVault();
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  lockCounterVault();
  vi.unstubAllGlobals();
});
describe('shared web counter encryption', () => {
  it('migrates the current cashier draft and pending payment before deleting their plaintext copies', async () => {
    const draft = 'kirana:bill-workspaces:v1:12:7';
    const cart = JSON.stringify({ customer: 'QA Khata', items: ['Tea'] });
    const pending = JSON.stringify({ tenantId: '12', userId: '7', payable: 100 });
    localStorage.setItem(draft, cart);
    localStorage.setItem('kirana_billing_pending_checkout', pending);
    await unlock();
    expect(localStorage.getItem(draft)).toBeNull();
    expect(localStorage.getItem('kirana_billing_pending_checkout')).toBeNull();
    expect(billingStorage.getItem(draft)).toBe(cart);
    expect(billingStorage.getItem('kirana_billing_pending_checkout')).toBe(pending);
    expect(JSON.stringify(localStorage)).not.toContain('QA Khata');
    lockCounterVault();
    expect(() => billingStorage.getItem(draft)).toThrow();
    await unlock('12/8/another-device');
    expect(billingStorage.getItem(draft)).toBeNull();
  });
  it('preserves unreadable legacy workspace bytes when unlocking the journal', async () => {
    const draft = 'kirana:bill-workspaces:v1:12:7';
    localStorage.setItem(draft, '{incomplete');
    await unlock();
    expect(billingStorage.getItem(draft)).toBe('{incomplete');
    expect(localStorage.getItem(draft)).toBeNull();
  });
  it('uses fresh nonces and rejects altered or relocated ciphertext', async () => {
    await unlock();
    const a = seal(scope, 'journal', 'QA customer');
    expect(seal(scope, 'journal', 'QA customer')).not.toBe(a);
    expect(() => unseal(scope, 'other', a)).toThrow();
    expect(() =>
      unseal(scope, 'journal', a.slice(0, -1) + (a.endsWith('0') ? '1' : '0'))
    ).toThrow();
    expect(() => unseal('another/cashier/browser', 'journal', a)).toThrow();
    lockCounterVault();
    expect(() => unseal(scope, 'journal', a)).toThrow();
  });
});

it.each([
  [{ ok: false }, 'Connect and sign in'],
  [{ ok: true, json: async () => ({ scope: 'other', key: 'AAAA' }) }, 'Invalid billing key'],
  [{ ok: true, json: async () => ({ scope, key: 'AAAA' }) }, 'Billing session changed'],
])('preserves unmodified drafts after an unsuccessful vault unlock', async (response, message) => {
  const draft = 'kirana:bill-workspaces:v1:12:7';
  localStorage.setItem(draft, 'draft contents');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => response)
  );
  await expect(unlockCounterVault(scope, 'qa')).rejects.toThrow(String(message));
  expect(vaultReady(scope)).toBe(false);
  expect(localStorage.getItem(draft)).toBe('draft contents');
});
it('coalesces simultaneous unlocks for the same cashier and keeps a different cashier’s pending payment intact', async () => {
  const pending = 'kirana_billing_pending_checkout';
  const foreign = JSON.stringify({ tenantId: '12', userId: '8', payable: 1500 });
  localStorage.setItem(pending, foreign);
  const key = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  const network = vi.fn(async () => ({ ok: true, json: async () => ({ scope, key }) }));
  vi.stubGlobal('fetch', network);
  await Promise.all([unlockCounterVault(scope, 'qa'), unlockCounterVault(scope, 'qa')]);
  await unlockCounterVault(scope, 'qa');
  expect(network).toHaveBeenCalledTimes(1);
  expect(vaultReady(scope)).toBe(true);
  expect(localStorage.getItem(pending)).toBe(foreign);
  expect(billingStorage.getItem(pending)).toBeNull();
  billingStorage.setItem('working', 'kept');
  expect(billingStorage.getItem('working')).toBe('kept');
  billingStorage.removeItem('working');
  expect(billingStorage.getItem('working')).toBeNull();
});
it('retains both versions when a legacy draft conflicts with the secure workspace', async () => {
  const draft = 'kirana:bill-workspaces:v1:12:7';
  await unlock();
  billingStorage.setItem(draft, 'sealed draft');
  localStorage.setItem(draft, 'different draft');
  lockCounterVault();
  // Reuse the mocked server key for this cashier.
  await expect(unlockCounterVault(scope, 'qa')).rejects.toThrow(
    'Two saved bills need reconciliation'
  );
  expect(localStorage.getItem(draft)).toBe('different draft');
  localStorage.removeItem(draft);
  await unlockCounterVault(scope, 'qa');
  expect(billingStorage.getItem(draft)).toBe('sealed draft');
});
