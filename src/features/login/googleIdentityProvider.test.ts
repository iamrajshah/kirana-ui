// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';

const accounts = () => ({
  id: {
    initialize: vi.fn(),
    renderButton: vi.fn(),
    prompt: vi.fn(),
    cancel: vi.fn(),
  },
});

describe('WebGoogleIdentityProvider', () => {
  afterEach(() => {
    document
      .querySelectorAll('script[data-kirana-google-identity]')
      .forEach((node) => node.remove());
    delete window.google;
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('removes a failed script and succeeds on a later render', async () => {
    const { WebGoogleIdentityProvider } = await import('./googleIdentityProvider');
    const firstError = vi.fn();
    new WebGoogleIdentityProvider('client-id').render(document.createElement('div'), {
      onCredential: vi.fn(),
      onCancel: vi.fn(),
      onError: firstError,
    });
    const failedScript = document.querySelector<HTMLScriptElement>(
      'script[data-kirana-google-identity]'
    );
    expect(failedScript).toBeTruthy();
    failedScript?.dispatchEvent(new Event('error'));
    await vi.waitFor(() => expect(firstError).toHaveBeenCalledWith('Google sign-in unavailable'));
    expect(document.querySelector('script[data-kirana-google-identity]')).toBeNull();

    const googleAccounts = accounts();
    const secondError = vi.fn();
    const target = document.createElement('div');
    new WebGoogleIdentityProvider('client-id').render(target, {
      onCredential: vi.fn(),
      onCancel: vi.fn(),
      onError: secondError,
    });
    const replacement = document.querySelector<HTMLScriptElement>(
      'script[data-kirana-google-identity]'
    );
    expect(replacement).toBeTruthy();
    expect(replacement).not.toBe(failedScript);
    window.google = { accounts: googleAccounts };
    replacement?.dispatchEvent(new Event('load'));

    await vi.waitFor(() => expect(googleAccounts.id.initialize).toHaveBeenCalledTimes(1));
    expect(googleAccounts.id.renderButton).toHaveBeenCalledWith(target, expect.any(Object));
    expect(secondError).not.toHaveBeenCalled();
  });

  it('shares one pending script and ignores Google returning to a view after sign-out or unmount', async () => {
    const { WebGoogleIdentityProvider } = await import('./googleIdentityProvider');
    const script = document.createElement('script');
    script.dataset.kiranaGoogleIdentity = 'true';
    document.head.append(script);
    const callbacks = () => ({ onCredential: vi.fn(), onCancel: vi.fn(), onError: vi.fn() });
    const first = callbacks();
    const second = callbacks();
    const provider = new WebGoogleIdentityProvider('client-id');
    const closeFirst = provider.render(document.createElement('div'), first);
    const closeSecond = provider.render(document.createElement('div'), second);
    closeFirst();
    const google = accounts();
    window.google = { accounts: google };
    script.dispatchEvent(new Event('load'));
    await vi.waitFor(() => expect(google.id.initialize).toHaveBeenCalledTimes(1));
    const options = google.id.initialize.mock.calls[0][0];
    options.callback({});
    expect(second.onError).toHaveBeenCalledWith('Google did not return a credential');
    options.callback({ credential: 'synthetic' });
    expect(second.onCredential).toHaveBeenCalledExactlyOnceWith({
      credential: 'synthetic',
      source: 'web',
    });
    window.dispatchEvent(new Event('resize'));
    expect(google.id.renderButton).toHaveBeenCalledTimes(1);
    closeSecond();
    options.callback({ credential: 'obsolete' });
    expect(second.onCredential).toHaveBeenCalledTimes(1);
    expect(first.onCredential).not.toHaveBeenCalled();
  });

  it('cleans up a script that loads without the expected provider and leaves an unmounted screen alone', async () => {
    const { WebGoogleIdentityProvider } = await import('./googleIdentityProvider');
    const callbacks = { onCredential: vi.fn(), onCancel: vi.fn(), onError: vi.fn() };
    const close = new WebGoogleIdentityProvider('client-id').render(
      document.createElement('div'),
      callbacks
    );
    const script = document.querySelector<HTMLScriptElement>('script[data-kirana-google-identity]');
    close();
    script?.dispatchEvent(new Event('load'));
    await vi.waitFor(() =>
      expect(document.querySelector('script[data-kirana-google-identity]')).toBeNull()
    );
    expect(callbacks.onError).not.toHaveBeenCalled();
  });

  it('bounds a script load that never settles', async () => {
    vi.useFakeTimers();
    const { WebGoogleIdentityProvider } = await import('./googleIdentityProvider');
    const onError = vi.fn();
    new WebGoogleIdentityProvider('client-id').render(document.createElement('div'), {
      onCredential: vi.fn(),
      onCancel: vi.fn(),
      onError,
    });

    await vi.advanceTimersByTimeAsync(10_000);

    expect(onError).toHaveBeenCalledWith('Google sign-in unavailable');
    expect(document.querySelector('script[data-kirana-google-identity]')).toBeNull();
    vi.useRealTimers();
  });

  it('renders the explicit button without starting One Tap or reporting a cold-load cancellation', async () => {
    const googleAccounts = accounts();
    window.google = { accounts: googleAccounts };
    const { WebGoogleIdentityProvider } = await import('./googleIdentityProvider');
    const onCancel = vi.fn();
    const target = document.createElement('div');
    Object.defineProperty(target, 'clientWidth', { value: 278 });

    new WebGoogleIdentityProvider('client-id').render(target, {
      onCredential: vi.fn(),
      onCancel,
      onError: vi.fn(),
    });

    await vi.waitFor(() => expect(googleAccounts.id.renderButton).toHaveBeenCalledTimes(1));
    expect(googleAccounts.id.renderButton).toHaveBeenCalledWith(
      target,
      expect.objectContaining({ width: 278 })
    );
    expect(googleAccounts.id.prompt).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('rerenders the Google button at the current width after an orientation resize', async () => {
    const googleAccounts = accounts();
    window.google = { accounts: googleAccounts };
    let resize: (() => void) | null = null;
    const observe = vi.fn();
    const disconnect = vi.fn();
    class ResizeObserverMock {
      constructor(callback: ResizeObserverCallback) {
        resize = () => callback([], this as unknown as ResizeObserver);
      }
      observe = observe;
      unobserve = vi.fn();
      disconnect = disconnect;
    }
    vi.stubGlobal('ResizeObserver', ResizeObserverMock);
    const { WebGoogleIdentityProvider } = await import('./googleIdentityProvider');
    const target = document.createElement('div');
    let width = 400;
    Object.defineProperty(target, 'clientWidth', { get: () => width });

    const cleanupProvider = new WebGoogleIdentityProvider('client-id').render(target, {
      onCredential: vi.fn(),
      onCancel: vi.fn(),
      onError: vi.fn(),
    });
    await vi.waitFor(() =>
      expect(googleAccounts.id.renderButton).toHaveBeenLastCalledWith(
        target,
        expect.objectContaining({ width: 400 })
      )
    );

    width = 278;
    resize?.();

    await vi.waitFor(() =>
      expect(googleAccounts.id.renderButton).toHaveBeenLastCalledWith(
        target,
        expect.objectContaining({ width: 278 })
      )
    );
    expect(googleAccounts.id.renderButton).toHaveBeenCalledTimes(2);
    expect(observe).toHaveBeenCalledWith(target);

    cleanupProvider();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});

describe('NativeGoogleCredentialProvider', () => {
  it('returns a native credential with the Android source', async () => {
    const { NativeGoogleCredentialProvider } = await import('./googleIdentityProvider');
    const target = document.createElement('div');
    const onCredential = vi.fn();
    new NativeGoogleCredentialProvider(() => Promise.resolve('android-id-token')).render(target, {
      onCredential,
      onCancel: vi.fn(),
      onError: vi.fn(),
    });

    target.querySelector('button')?.click();

    await vi.waitFor(() =>
      expect(onCredential).toHaveBeenCalledWith({
        credential: 'android-id-token',
        source: 'android',
      })
    );
  });

  it('treats an explicit native cancellation as cancellation', async () => {
    const { NativeGoogleCredentialProvider } = await import('./googleIdentityProvider');
    const target = document.createElement('div');
    const onCancel = vi.fn();
    const onError = vi.fn();
    new NativeGoogleCredentialProvider(() =>
      Promise.reject({ code: 'GOOGLE_SIGN_IN_CANCELLED' })
    ).render(target, {
      onCredential: vi.fn(),
      onCancel,
      onError,
    });

    target.querySelector('button')?.click();

    await vi.waitFor(() => expect(onCancel).toHaveBeenCalledTimes(1));
    expect(onError).not.toHaveBeenCalled();
  });

  it('keeps missing credentials and provider errors as failures', async () => {
    const { NativeGoogleCredentialProvider } = await import('./googleIdentityProvider');
    const target = document.createElement('div');
    const onCancel = vi.fn();
    const onError = vi.fn();
    new NativeGoogleCredentialProvider(() =>
      Promise.reject({ code: 'GOOGLE_SIGN_IN_FAILED' })
    ).render(target, {
      onCredential: vi.fn(),
      onCancel,
      onError,
    });

    target.querySelector('button')?.click();

    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith('Google sign-in unavailable'));
    expect(onCancel).not.toHaveBeenCalled();
  });
});

describe('native iOS sign-in lifecycle', () => {
  it('prevents repeated taps and ignores completion after unmount', async () => {
    const { NativeGoogleCredentialProvider } = await import('./googleIdentityProvider');
    const target = document.createElement('div');
    let finish!: (value: string) => void;
    const request = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        })
    );
    const onCredential = vi.fn();
    const cleanup = new NativeGoogleCredentialProvider(request, 'ios').render(target, {
      onCredential,
      onCancel: vi.fn(),
      onError: vi.fn(),
    });
    const button = target.querySelector('button')!;
    button.click();
    button.click();
    expect(request).toHaveBeenCalledTimes(1);
    expect(button.disabled).toBe(true);
    cleanup();
    finish('ios-token');
    await Promise.resolve();
    expect(onCredential).not.toHaveBeenCalled();
  });
});
