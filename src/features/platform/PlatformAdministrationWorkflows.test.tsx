import React, { type PropsWithChildren } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { selectTestChoice } from '@components/selectTestChoice';
import { PlatformTenantsPage } from './PlatformTenantsPage';
import { PlatformLoginPage } from './PlatformLoginPage';
import { PlatformLeadPanel } from './PlatformLeadPanel';
import { ROUTES, STORAGE_KEYS } from '@core/constants';
const state = vi.hoisted(() => ({
  api: {
    login: vi.fn(),
    previewSubscriptionChange: vi.fn(),
    changeSubscription: vi.fn(),
    transitionSubscription: vi.fn(),
    listTenants: vi.fn(),
    listPlans: vi.fn(),
    createTenant: vi.fn(),
    getTenantDetails: vi.fn(),
    resetOwnerPassword: vi.fn(),
    listLeads: vi.fn(),
    getLeadDetails: vi.fn(),
    activateLead: vi.fn(),
    repairIdentityMembership: vi.fn(),
    reauthenticate: vi.fn(),
    previewDemoCleanup: vi.fn(),
    executeDemoCleanup: vi.fn(),
  },
  history: { replace: vi.fn() },
  theme: { theme: 'dark', toggleTheme: vi.fn() },
  t: (key: string) => key,
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: state.t }) }));
vi.mock('react-router', () => ({ useHistory: () => state.history }));
vi.mock('../../contexts/useTheme', () => ({ useTheme: () => state.theme }));
vi.mock('@core/api/platformApi', () => ({ platformApi: state.api }));
vi.mock('@components', () => ({
  Input: ({
    label,
    onChange,
    value,
    error,
    type,
  }: {
    label: string;
    onChange: (text: string) => void;
    value: string;
    error?: string;
    type?: string;
  }) => (
    <>
      <label>
        {label}
        <input type={type} value={value} onChange={(e) => onChange(e.target.value)} />
      </label>
      {error && <span>{error}</span>}
    </>
  ),
  Button: ({ children, type, disabled }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type={type} disabled={disabled}>
      {children}
    </button>
  ),
}));
vi.mock('@ionic/react', () => {
  const C = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    IonPage: C,
    IonContent: C,
    IonHeader: C,
    IonToolbar: C,
    IonTitle: C,
    IonButtons: C,
    IonBadge: C,
    IonCard: C,
    IonCardContent: C,
    IonIcon: () => null,
    IonProgressBar: () => null,
    IonButton: ({
      children,
      onClick,
      type = 'button',
      disabled,
      'aria-label': label,
    }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
      <button type={type} onClick={onClick} disabled={disabled} aria-label={label}>
        {children}
      </button>
    ),
    IonModal: ({ children, isOpen }: PropsWithChildren<{ isOpen: boolean }>) =>
      isOpen ? <div role="dialog">{children}</div> : null,
    IonToast: ({
      isOpen,
      onDidDismiss,
      message,
    }: {
      isOpen: boolean;
      onDidDismiss: () => void;
      message: string;
    }) =>
      isOpen ? (
        <div role="alert">
          {message}
          <button type="button" onClick={onDidDismiss}>
            Dismiss
          </button>
        </div>
      ) : null,
  };
});
const api = state.api;
const button = (name: string) => screen.getByRole('button', { name });
const change = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name, { exact: false }), { target: { value } });
const shop = {
  id: '11',
  name: 'West Shop',
  status: 'ACTIVE',
  createdAt: '2026-10-01',
  owner: null,
  counts: { users: 1, products: 2, invoices: 0 },
  onboarding: { percent: 25, steps: { productsAdded: true, firstSaleCompleted: false } },
};
const details = {
  ...shop,
  contact: { phone: '1200000000' },
  staff: [{ id: 's', roles: [], active: false, mustChangePassword: true, createdAt: '2026-10-01' }],
  commercial: null,
  auditHistory: [],
};
const lead = {
  id: 'L1',
  status: 'QUALIFIED',
  shopName: null,
  phone: null,
  email: 'counter@example.test',
  identity: { id: 'I1', name: null, provider: null },
  milestones: [],
  demo: null,
};
const leadDetail = {
  ...lead,
  identity: { ...lead.identity, providers: [] },
  deletionRequests: [],
  conversions: [],
};
beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  localStorage.setItem(STORAGE_KEYS.PLATFORM_ACCESS_TOKEN, 'fixture-token');
  api.listTenants.mockResolvedValue([shop]);
  api.getTenantDetails.mockResolvedValue(details);
  api.listPlans.mockResolvedValue([]);
  api.listLeads.mockResolvedValue([]);
  api.getLeadDetails.mockResolvedValue(leadDetail);
});
afterEach(cleanup);
it('displays platform sign-in field errors, recovers and stores the operator session under its own keys', async () => {
  localStorage.clear();
  api.login
    .mockRejectedValueOnce({ data: { errors: { email: ['Unknown operator'] } } })
    .mockResolvedValue({ accessToken: 'operator-session', admin: { id: 'a1' } });
  render(<PlatformLoginPage />);
  change('platform.email', 'ops@example.test');
  change('platform.password', 'fixture-secret');
  fireEvent.click(button('platform.signIn'));
  expect(await screen.findByText('Unknown operator')).toBeTruthy();
  expect(screen.getByRole('alert').textContent).toContain('platform.loginFailed');
  expect(localStorage.getItem(STORAGE_KEYS.PLATFORM_ACCESS_TOKEN)).toBeNull();
  fireEvent.click(button('Dismiss'));
  fireEvent.click(button('platform.signIn'));
  await waitFor(() => expect(state.history.replace).toHaveBeenCalledWith(ROUTES.PLATFORM_TENANTS));
  expect(api.login).toHaveBeenLastCalledWith('ops@example.test', 'fixture-secret');
  expect(localStorage.getItem(STORAGE_KEYS.PLATFORM_ACCESS_TOKEN)).toBe('operator-session');
  expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.PLATFORM_ADMIN)!)).toEqual({ id: 'a1' });
});
it('redirects an operator without a session, and clears only the operator session on logout', async () => {
  localStorage.clear();
  const initial = render(<PlatformTenantsPage />);
  await waitFor(() => expect(state.history.replace).toHaveBeenCalledWith(ROUTES.PLATFORM_LOGIN));
  expect(api.listTenants).not.toHaveBeenCalled();
  initial.unmount();
  localStorage.setItem(STORAGE_KEYS.PLATFORM_ACCESS_TOKEN, 'temporary');
  localStorage.setItem(STORAGE_KEYS.PLATFORM_ADMIN, 'operator');
  localStorage.setItem('staff-setting', 'preserved');
  render(<PlatformTenantsPage />);
  await screen.findByText(shop.name);
  fireEvent.click(button('platform.logout'));
  expect(localStorage.getItem(STORAGE_KEYS.PLATFORM_ADMIN)).toBeNull();
  expect(localStorage.getItem(STORAGE_KEYS.PLATFORM_ACCESS_TOKEN)).toBeNull();
  expect(localStorage.getItem('staff-setting')).toBe('preserved');
});
it('validates onboarding and shows the credentials for the created tenant once, then refreshes the current search', async () => {
  api.createTenant
    .mockRejectedValueOnce({ data: { errors: { email: ['Address in use'] } } })
    .mockResolvedValue({});
  render(<PlatformTenantsPage />);
  await screen.findByText('West Shop');
  change('platform.search', 'west');
  const search = screen.getByLabelText('platform.search').closest('form')!;
  fireEvent.submit(search);
  await waitFor(() => expect(api.listTenants).toHaveBeenLastCalledWith('west'));
  fireEvent.click(button('platform.createShop'));
  const dialog = screen.getByRole('dialog');
  const create = within(dialog).getByRole('button', { name: 'platform.createShop' });
  fireEvent.click(create);
  expect(await screen.findByText('platform.requiredFields')).toBeTruthy();
  expect(api.createTenant).not.toHaveBeenCalled();
  for (const [field, value] of Object.entries({
    shopName: 'East Shop',
    ownerName: 'Owner One',
    phone: '1000000000',
    loginEmail: 'east@example.test',
    temporaryPassword: 'fixture-password',
    gstNumber: ' 24AAAAA0000A1Z5 ',
  }))
    change('platform.' + field, value);
  fireEvent.click(create);
  expect(await screen.findByText('Address in use')).toBeTruthy();
  change('platform.loginEmail', 'other@example.test');
  fireEvent.click(create);
  expect(await screen.findByText('platform.shopCreated')).toBeTruthy();
  expect(api.createTenant).toHaveBeenLastCalledWith({
    shopName: 'East Shop',
    ownerName: 'Owner One',
    phone: '1000000000',
    email: 'other@example.test',
    temporaryPassword: 'fixture-password',
    gstNumber: '24AAAAA0000A1Z5',
  });
  expect(screen.getByText('fixture-password')).toBeTruthy();
  fireEvent.click(button('common.close'));
  expect(screen.queryByText('fixture-password')).toBeNull();
  expect(api.listTenants).toHaveBeenLastCalledWith('west');
});
it('surfaces directory and password-reset failures and releases the open tenant detail request', async () => {
  api.listTenants.mockRejectedValueOnce(new Error('Directory unavailable'));
  api.listPlans.mockRejectedValueOnce(new Error('plans unavailable'));
  api.resetOwnerPassword.mockRejectedValueOnce(new Error('Reset denied'));
  render(<PlatformTenantsPage />);
  expect(await screen.findByText('Directory unavailable')).toBeTruthy();
  expect(screen.getByText('platform.noShops')).toBeTruthy();
  fireEvent.click(button('Dismiss'));
  fireEvent.submit(screen.getByLabelText('platform.search').closest('form')!);
  await screen.findByText('West Shop');
  fireEvent.click(button('platform.viewDetails'));
  await screen.findByText('platform.inactive');
  const signal = api.getTenantDetails.mock.calls[0][1] as AbortSignal;
  fireEvent.click(button('platform.resetOwnerPassword'));
  expect(button('platform.confirmPasswordReset').hasAttribute('disabled')).toBe(true);
  change('platform.newTemporaryPassword', 'fixture-secret');
  fireEvent.click(button('platform.confirmPasswordReset'));
  await screen.findByText('Reset denied');
  fireEvent.click(button('common.cancel'));
  fireEvent.click(button('common.close'));
  expect(signal.aborted).toBe(true);
  expect(screen.queryByRole('dialog')).toBeNull();
});
it('searches prospects and recovers field validation before activating a lead with corrected business details', async () => {
  api.listLeads.mockResolvedValue([lead]);
  api.activateLead
    .mockRejectedValueOnce({ data: { errors: { shopName: ['Shop name unavailable'] } } })
    .mockResolvedValue({ idempotent: false });
  const activated = vi.fn();
  render(<PlatformLeadPanel plans={[]} onActivated={activated} />);
  change('platform.commercial.searchLeads', 'counter');
  fireEvent.click(button('platform.searchAction'));
  await waitFor(() => expect(api.listLeads).toHaveBeenLastCalledWith('counter'));
  fireEvent.click(button('platform.commercial.refresh'));
  fireEvent.click(await screen.findByRole('button', { name: /counter@example.test/ }));
  await screen.findByRole('heading', { name: 'platform.commercial.activityDetails' });
  fireEvent.click(button('platform.commercial.activate'));
  await screen.findByText('Shop name unavailable');
  for (const [field, value] of Object.entries({
    shopName: 'New Shop',
    ownerName: 'Owner',
    phone: '1000000001',
    loginEmail: 'new@example.test',
  }))
    change('platform.' + field, value);
  fireEvent.click(button('platform.commercial.activate'));
  expect(await screen.findByText('platform.commercial.activationComplete')).toBeTruthy();
  expect(activated).toHaveBeenCalledOnce();
  expect(api.listLeads).toHaveBeenLastCalledWith('counter');
  expect(api.activateLead).toHaveBeenLastCalledWith(
    'L1',
    expect.objectContaining({
      shopName: 'New Shop',
      ownerName: 'Owner',
      gstNumber: undefined,
      email: 'new@example.test',
    })
  );
});
it('requires a new authentication after cleanup preview and retries only the confirmed list of expired demos', async () => {
  api.previewDemoCleanup.mockRejectedValueOnce(new Error('Preview unavailable')).mockResolvedValue([
    { id: 'expired-1', tenantId: '101', status: 'EXPIRED' },
    { id: 'expired-2', tenantId: '202', status: 'EXPIRED' },
  ]);
  api.reauthenticate
    .mockRejectedValueOnce(new Error('Reauthentication required'))
    .mockResolvedValue({});
  api.executeDemoCleanup.mockResolvedValue({});
  render(<PlatformLeadPanel plans={[]} onActivated={vi.fn()} />);
  fireEvent.click(screen.getByText('platform.commercial.demoCleanup'));
  fireEvent.click(button('platform.commercial.previewCleanup'));
  expect(await screen.findByText('Preview unavailable')).toBeTruthy();
  fireEvent.click(button('platform.commercial.previewCleanup'));
  await screen.findByText(/expired-2/);
  const purge = button('platform.commercial.purge');
  expect(purge.hasAttribute('disabled')).toBe(true);
  change('platform.commercial.adminPassword', 'fixture-password');
  fireEvent.click(screen.getByLabelText('platform.commercial.confirmCleanup'));
  fireEvent.click(purge);
  await screen.findByText('Reauthentication required');
  expect(api.executeDemoCleanup).not.toHaveBeenCalled();
  fireEvent.click(purge);
  await screen.findByText('platform.commercial.cleanupComplete');
  expect(api.executeDemoCleanup).toHaveBeenCalledWith(['expired-1', 'expired-2']);
  expect(screen.queryByText(/expired-2/)).toBeNull();
});
it('applies a previewed plan to the selected shop and refreshes details only after the subscription mutation succeeds', async () => {
  api.listPlans.mockResolvedValue([{ code: 'PRO', name: 'Professional', version: 1 }]);
  api.previewSubscriptionChange
    .mockRejectedValueOnce(new Error('Preview expired'))
    .mockResolvedValue({ canActivate: true, conflicts: [] });
  api.changeSubscription.mockRejectedValueOnce(new Error('Update busy')).mockResolvedValue({});
  render(<PlatformTenantsPage />);
  await screen.findByText(shop.name);
  fireEvent.click(button('platform.viewDetails'));
  await screen.findByText('platform.staffAccounts');
  const dialog = within(screen.getByRole('dialog'));
  selectTestChoice(dialog.getByLabelText('platform.commercial.targetPlan'), 'PRO');
  selectTestChoice(dialog.getByLabelText('platform.commercial.billingCycle'), 'QUARTERLY');
  const preview = dialog.getByRole('button', { name: 'platform.commercial.previewChange' });
  fireEvent.click(preview);
  await screen.findByText('Preview expired');
  expect(api.changeSubscription).not.toHaveBeenCalled();
  fireEvent.click(preview);
  const apply = await dialog.findByRole('button', { name: 'platform.commercial.applyChange' });
  fireEvent.click(apply);
  await screen.findByText('Update busy');
  expect(api.getTenantDetails).toHaveBeenCalledTimes(1);
  fireEvent.click(apply);
  await waitFor(() => expect(api.getTenantDetails).toHaveBeenCalledTimes(2));
  expect(api.changeSubscription).toHaveBeenLastCalledWith('11', 'PRO', 'QUARTERLY');
  expect(api.listTenants).toHaveBeenCalledTimes(2);
});
it('preserves the last successful list on search errors and ignores late successes and failures after newer searches', async () => {
  const recent = { ...lead, shopName: 'Selected area shop' };
  let finishOld!: (rows: (typeof lead)[]) => void;
  let rejectOld!: (reason: Error) => void;
  const delayedRows = new Promise<(typeof lead)[]>((resolve) => {
    finishOld = resolve;
  });
  const delayedError = new Promise<(typeof lead)[]>((_resolve, reject) => {
    rejectOld = reject;
  });
  api.listLeads
    .mockResolvedValueOnce([lead])
    .mockReturnValueOnce(delayedRows)
    .mockReturnValueOnce(delayedError)
    .mockResolvedValueOnce([recent])
    .mockRejectedValueOnce({ status: 503 })
    .mockResolvedValue([recent]);
  render(<PlatformLeadPanel plans={[]} onActivated={vi.fn()} />);
  await screen.findByRole('button', { name: /counter@example.test/ });
  for (const query of ['old', 'stale', 'new']) {
    change('platform.commercial.searchLeads', query);
    fireEvent.click(button('platform.searchAction'));
  }
  await screen.findByRole('button', { name: /Selected area shop/ });
  await act(async () => {
    finishOld([]);
    rejectOld(new Error('stale failure'));
  });
  expect(screen.getByRole('button', { name: /Selected area shop/ })).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.click(button('platform.commercial.refresh'));
  expect((await screen.findByRole('alert')).textContent).toBe('platform.commercial.actionFailed');
  expect(screen.getByRole('button', { name: /Selected area shop/ })).toBeTruthy();
  fireEvent.click(button('platform.commercial.refresh'));
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  expect(api.listLeads).toHaveBeenLastCalledWith('new');
});
