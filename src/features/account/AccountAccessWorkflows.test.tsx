// @vitest-environment jsdom
import React, { type PropsWithChildren, type ButtonHTMLAttributes } from 'react';
import { MemoryRouter, Route } from 'react-router-dom';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RestrictedPage } from './RestrictedPage';
import { AccountExportPage } from './AccountExportPage';
import { TrialCountdownBanner } from '../../components/TrialCountdownBanner';
const state = vi.hoisted(() => ({
  ios: false,
  native: false,
  loading: false,
  download: vi.fn(),
  poll: vi.fn(),
  user: { roles: ['OWNER'] } as { roles: string[] } | null,
  access: { state: 'READ_ONLY', planCode: 'PRO' } as {
    state: string;
    planCode: string;
    demoExpiresAt?: string;
  } | null,
}));
vi.mock('@ionic/react', () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    IonPage: Box,
    IonContent: Box,
    IonSpinner: () => null,
    IonButton: ({ children, disabled, onClick }: ButtonHTMLAttributes<HTMLButtonElement>) => (
      <button disabled={disabled} onClick={onClick}>
        {children}
      </button>
    ),
    IonIcon: () => null,
  };
});
vi.mock('@components/Navbar', () => ({ Navbar: () => null }));
vi.mock('@core/auth/deviceIdentity', () => ({ isNativeMobile: () => state.native }));
vi.mock('@core/constants/storeBuild', () => ({
  get isIOSStoreBuild() {
    return state.ios;
  },
}));
vi.mock('@core/hooks', () => ({ useAppSelector: (cb: () => unknown) => cb() }));
vi.mock('@core/auth/authSlice', () => ({
  selectCurrentUser: () => state.user,
  selectCommercialAccess: () => state.access,
}));
vi.mock('@core/api/subscriptionApi', () => ({
  useGetCommercialAccessQuery: (...args: unknown[]) => state.poll(...args),
}));
vi.mock('@core/api/tenantBackupApi', () => ({
  useDownloadTenantBackupMutation: () => [
    () => ({ unwrap: () => state.download() }),
    { isLoading: state.loading },
  ],
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? key + ' ' + Object.values(values).join(' ') : key,
  }),
}));
vi.mock('./ProvisioningRecoveryPage', () => ({
  ProvisioningRecoveryPage: () => <h1>Setting up shop</h1>,
}));
vi.mock('../offline/CounterRecovery', () => ({
  CounterRecovery: () => <section aria-label="Offline counter files" />,
}));
function restricted() {
  return render(
    <MemoryRouter initialEntries={['/restricted']}>
      <Route path="/restricted" component={RestrictedPage} />
      <Route path="/dashboard">
        <h1>Dashboard</h1>
      </Route>
    </MemoryRouter>
  );
}
beforeEach(() => {
  Object.assign(state, {
    ios: false,
    native: false,
    access: { state: 'READ_ONLY', planCode: 'PRO' },
    user: { roles: ['OWNER'] },
    loading: false,
  });
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it.each(['ACTIVE', 'TRIALING'])(
  'restores dashboard access when the subscription becomes %s',
  (status) => {
    state.access = { state: status, planCode: 'PRO' };
    restricted();
    expect(screen.getByRole('heading', { name: 'Dashboard' })).toBeTruthy();
    expect(state.poll).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({ refetchOnReconnect: true, pollingInterval: 30000 })
    );
  }
);
it('keeps a provisioning merchant inside setup recovery', () => {
  state.access = { state: 'PROVISIONING', planCode: 'DEMO' };
  restricted();
  expect(screen.getByRole('heading', { name: 'Setting up shop' })).toBeTruthy();
  expect(screen.queryByRole('link')).toBeNull();
});
it.each([
  [false, true, 'restricted.ownerDescription'],
  [true, true, 'restricted.storeDescription'],
  [false, false, 'restricted.staffDescription'],
] as const)('shows actions matching store build %s and owner role %s', (ios, owner, copy) => {
  state.ios = ios;
  state.user = { roles: [owner ? 'OWNER' : 'CASHIER'] };
  restricted();
  expect(screen.getByText(copy)).toBeTruthy();
  const links = screen.queryAllByRole('link').map((link) => link.getAttribute('href'));
  expect(links.includes('/account/renewal')).toBe(owner && !ios);
  expect(links.includes('/account/export')).toBe(owner);
});
it('downloads the selected shop backup once, cleans the object URL, and offers web-only offline recovery', async () => {
  const clicks: string[] = [];
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement
  ) {
    clicks.push(this.download);
    expect(this.href).toBe('blob:backup');
  });
  const revoke = vi.fn();
  vi.stubGlobal(
    'URL',
    class extends URL {
      static readonly revokeObjectURL = revoke;
    }
  );
  state.download.mockResolvedValue('blob:backup');
  render(<AccountExportPage />);
  expect(screen.getByRole('region', { name: 'Offline counter files' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'accountExport.download' }));
  await waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:backup'));
  expect(click).toHaveBeenCalledOnce();
  expect(clicks[0]).toMatch(/^kirana-backup-\d{4}-\d{2}-\d{2}\.json$/);
  expect(document.querySelector('[download]')).toBeNull();
});
it('displays a failed native export and prevents a second download while busy', async () => {
  state.native = true;
  state.download.mockRejectedValue({ data: { message: 'Export paused' } });
  const v = render(<AccountExportPage />);
  expect(screen.queryByRole('region', { name: 'Offline counter files' })).toBeNull();
  fireEvent.click(screen.getByRole('button'));
  expect((await screen.findByRole('alert')).textContent).toBe('Export paused');
  state.loading = true;
  v.rerender(<AccountExportPage />);
  expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(true);
});
it('announces the final hours of a trial as time passes and stops its timer when unmounted', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-11T05:00:00Z'));
  state.access = { state: 'TRIALING', planCode: 'DEMO', demoExpiresAt: '2026-12-12T07:03:00Z' };
  const view = render(
    <MemoryRouter>
      <TrialCountdownBanner />
    </MemoryRouter>
  );
  expect(screen.getByText('trialBanner.daysHours 1 2')).toBeTruthy();
  expect(screen.getByRole('status').getAttribute('aria-live')).toBe('off');
  act(() => vi.advanceTimersByTime(24 * 3600000));
  expect(screen.getByText('trialBanner.hoursMinutes 2 3')).toBeTruthy();
  expect(screen.getByRole('status').getAttribute('aria-live')).toBe('polite');
  act(() => vi.advanceTimersByTime(124 * 60000));
  expect(screen.getByText('trialBanner.expired')).toBeTruthy();
  view.unmount();
  expect(vi.getTimerCount()).toBe(0);
});
it('hides a nontrial banner and uses the account-only link label on the store build', () => {
  const view = render(
    <MemoryRouter>
      <TrialCountdownBanner />
    </MemoryRouter>
  );
  expect(screen.queryByRole('status')).toBeNull();
  state.ios = true;
  state.access = {
    state: 'TRIALING',
    planCode: 'DEMO',
    demoExpiresAt: new Date(Date.now() + 600000).toISOString(),
  };
  view.rerender(
    <MemoryRouter>
      <TrialCountdownBanner />
    </MemoryRouter>
  );
  expect(screen.getByRole('link', { name: 'account.title' }).getAttribute('href')).toBe('/account');
});
