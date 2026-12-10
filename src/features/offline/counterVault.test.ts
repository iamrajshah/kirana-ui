import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { billingStorage, lockCounterVault, seal, unlockCounterVault, unseal } from './counterVault';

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
