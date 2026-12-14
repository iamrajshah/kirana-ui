import { act, waitFor, within } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

const startup = vi.hoisted(() => ({
  native: false,
  language: Promise.resolve(),
  root: undefined as Root | undefined,
}));
vi.mock('./App', () => ({ default: () => <main>Shop counter</main> }));
vi.mock('@core/auth/deviceIdentity', () => ({ isNativeMobile: () => startup.native }));
vi.mock('@core/i18n', () => ({
  default: { t: () => 'Loading' },
  get languageReady() {
    return startup.language;
  },
}));
vi.mock('@core/workspace/WorkspaceGate', () => ({
  WorkspaceGate: ({ children }: PropsWithChildren) => (
    <section aria-label="Counter workspace">{children}</section>
  ),
}));
vi.mock('react-dom/client', async (original) => {
  const real = await original<typeof import('react-dom/client')>();
  return {
    ...real,
    createRoot: (node: Element) => {
      startup.root = real.createRoot(node);
      return startup.root;
    },
  };
});
afterEach(() => {
  act(() => startup.root?.unmount());
  startup.root = undefined;
  document.getElementById('root')?.remove();
  vi.resetModules();
});

it.each([false, true])(
  'waits for language readiness before mounting the appropriate workspace (native=%s)',
  async (native) => {
    startup.native = native;
    let ready!: () => void;
    startup.language = new Promise<void>((done) => {
      ready = done;
    });
    const node = document.createElement('div');
    node.id = 'root';
    document.body.appendChild(node);
    await act(async () => {
      await import('./main');
    });
    expect(node.childElementCount).toBe(0);
    await act(async () => {
      ready();
    });
    await waitFor(() => expect(within(node).getByRole('main').textContent).toBe('Shop counter'));
    expect(Boolean(within(node).queryByRole('region', { name: 'Counter workspace' }))).toBe(
      !native
    );
  }
);
