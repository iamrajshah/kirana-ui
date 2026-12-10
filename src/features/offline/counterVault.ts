import { gcm } from '@noble/ciphers/aes.js';
import { bytesToHex, hexToBytes } from '@noble/ciphers/utils.js';
import { currentDeviceProfile } from '@core/commercial/deviceAccess';
import { API_BASE_URL } from '@core/constants';
import { isNativeMobile } from '@core/auth/deviceIdentity';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const sessionKey = 'kirana:counter-tab';
let active: { scope: string; bytes: Uint8Array } | undefined;
let opening: { scope: string; promise: Promise<void> } | undefined;
let generation = 0;

export function vaultReady(scope: string) {
  return !!scope && active?.scope === scope;
}

export function lockCounterVault() {
  document.querySelector('iframe[data-counter-print]')?.remove();
  generation++;
  active?.bytes.fill(0);
  active = undefined;
  opening = undefined;
  try {
    const tab = sessionStorage.getItem(sessionKey);
    if (tab) navigator.serviceWorker?.controller?.postMessage({ vault: 'forget', tab });
    sessionStorage.removeItem(sessionKey);
  } catch {
    /* Memory was already locked. */
  }
}

function cipher(scope: string, record: string, iv: Uint8Array) {
  if (!active || active.scope !== scope) throw Error('Sign in to unlock saved billing data');
  return gcm(active.bytes, iv, encoder.encode(JSON.stringify([scope, record, 1])));
}

export function seal(scope: string, record: string, clear: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return (
    'kv1.' +
    bytesToHex(iv) +
    '.' +
    bytesToHex(cipher(scope, record, iv).encrypt(encoder.encode(clear)))
  );
}

export function unseal(scope: string, record: string, value: string) {
  const [format, iv, data] = value.split('.');
  if (format !== 'kv1' || iv.length !== 24) throw Error('Saved billing data could not be verified');
  return decoder.decode(cipher(scope, record, hexToBytes(iv)).decrypt(hexToBytes(data)));
}

function tabId() {
  let tab = sessionStorage.getItem(sessionKey);
  if (!tab) {
    tab = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
    sessionStorage.setItem(sessionKey, tab);
  }
  return tab;
}

// The service worker holds a reload capability only in RAM. Its termination or an explicit
// sign-out requires a fresh authenticated unlock. No decrypting key is saved to browser storage.
function recall(tab: string, scope: string): Promise<string | undefined> {
  const worker = navigator.serviceWorker?.controller;
  if (!worker) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const done = (value?: string) => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(value);
    };
    const timer = setTimeout(() => done(), 500);
    channel.port1.onmessage = (e) => done(typeof e.data === 'string' ? e.data : undefined);
    worker.postMessage({ vault: 'recall', scope, tab }, [channel.port2]);
  });
}

export function rememberCounterKey(worker?: ServiceWorker | null) {
  if (active && worker)
    worker.postMessage({
      vault: 'remember',
      scope: active.scope,
      tab: tabId(),
      value: bytesToHex(active.bytes),
    });
}

// Browsers may stop a worker after a short idle period. Wake it with the active
// tab's key during an ordinary reload, even after several hours without traffic.
window.addEventListener('pagehide', () => rememberCounterKey(navigator.serviceWorker?.controller));
export function unlockCounterVault(scope: string, token: string) {
  if (vaultReady(scope)) return Promise.resolve();
  if (opening?.scope === scope) return opening.promise;
  if (active || opening) lockCounterVault();
  const current = ++generation;
  const promise = (async () => {
    const tab = tabId();
    let bytes: Uint8Array;
    const cached = await recall(tab, scope);
    if (cached) bytes = hexToBytes(cached);
    else {
      const response = await fetch(API_BASE_URL + '/offline-counter/vault-key', {
        method: 'POST',
        cache: 'no-store',
        signal: AbortSignal.timeout(10000),
        headers: {
          Authorization: 'Bearer ' + token,
          'x-pos-device-profile': currentDeviceProfile(),
        },
      });
      if (!response.ok) throw Error('Connect and sign in to unlock saved billing data');
      const data = await response.json();
      if (data.scope !== scope || typeof data.key !== 'string') throw Error('Invalid billing key');
      bytes = Uint8Array.from(atob(data.key), (c) => c.charCodeAt(0));
    }
    if (current !== generation || bytes.length !== 32) {
      bytes.fill(0);
      throw Error('Billing session changed');
    }
    active = { scope, bytes };
    rememberCounterKey(navigator.serviceWorker?.controller);
    migrateDrafts(scope);
    window.dispatchEvent(new Event('kirana-vault-ready'));
  })().catch((e) => {
    if (generation === current) lockCounterVault();
    throw e;
  });
  opening = { scope, promise };
  return promise;
}

function secureName(name: string) {
  if (!active) throw Error('Sign in to unlock saved billing data');
  return 'kirana:sealed:' + active.scope + ':' + name;
}

export const billingStorage = {
  getItem(name: string) {
    if (isNativeMobile()) return localStorage.getItem(name);
    const value = localStorage.getItem(secureName(name));
    return value === null ? null : unseal(active!.scope, name, value);
  },
  setItem(name: string, clear: string) {
    if (isNativeMobile()) {
      localStorage.setItem(name, clear);
      return;
    }
    const target = secureName(name);
    localStorage.setItem(target, seal(active!.scope, name, clear));
  },
  removeItem(name: string) {
    localStorage.removeItem(isNativeMobile() ? name : secureName(name));
  },
};

function migrateDrafts(scope: string) {
  const [tenant, staff] = scope.split('/');
  const workspace =
    'kirana:bill-workspaces:v1:' + encodeURIComponent(tenant) + ':' + encodeURIComponent(staff);
  for (const name of [
    workspace,
    'kirana_billing_completion_invoice',
    'kirana_billing_pending_checkout',
  ]) {
    const existing = billingStorage.getItem(name); // Authenticate existing ciphertext before mounting an editable form.
    const clear = localStorage.getItem(name);
    if (clear === null) continue;
    const parsed = JSON.parse(clear);
    if (
      name !== workspace &&
      (String(parsed.userId) !== staff || String(parsed.tenantId) !== tenant)
    )
      continue;
    if (existing !== null && existing !== clear) throw Error('Two saved bills need reconciliation');
    billingStorage.setItem(name, clear);
    if (billingStorage.getItem(name) !== clear) throw Error('Could not secure saved billing data');
    localStorage.removeItem(name);
  }
}
