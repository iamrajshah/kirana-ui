import React, { type PropsWithChildren } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { ProfilePage, ShopSettingsPage } from './ProfilePage';
import { DeviceSecurityCard } from './DeviceSecurityCard';
import { ChangePasswordPage } from './ChangePasswordPage';
import { selectTestChoice } from '@components/selectTestChoice';
const mocks = vi.hoisted(() => ({
  profile: vi.fn(),
  password: vi.fn(),
  devices: vi.fn(),
  refetch: vi.fn(),
  logout: vi.fn(),
  revoke: vi.fn(),
  language: vi.fn(),
  theme: vi.fn(),
  dispatch: vi.fn(),
  replace: vi.fn(),
  roles: ['OWNER'],
  t: (key: string) => key,
}));
const user = {
  id: 'u1',
  name: 'Owner',
  phone: '1000000000',
  email: 'owner@example.test',
  roles: mocks.roles,
};
vi.mock('@core/api/userApi', () => ({
  useGetUsersQuery: () => ({
    data: {
      data: [
        { id: 'u1', name: 'Owner', is_active: true },
        { id: 'u2', name: 'Cashier', is_active: true },
        { id: 'u3', name: 'Past staff', is_active: false },
      ],
    },
  }),
  useUpdateProfileMutation: () => [mocks.profile, {}],
  useChangePasswordMutation: () => [mocks.password, {}],
}));
vi.mock('@core/api/authApi', () => ({
  useGetDevicesQuery: mocks.devices,
  useLogoutMutation: () => [mocks.logout, {}],
  useRevokeDeviceMutation: () => [mocks.revoke, {}],
}));
vi.mock('@hooks/useAppDispatch', () => ({ useAppDispatch: () => mocks.dispatch }));
vi.mock('react-router', () => ({ useHistory: () => ({ replace: mocks.replace }) }));
vi.mock('@core/hooks', () => ({
  useAppDispatch: () => mocks.dispatch,
  useAppSelector: (fn: (state: unknown) => unknown) => fn({ auth: { user } }),
}));
vi.mock('@core/auth/authSlice', () => ({
  selectCommercialAccess: () => null,
  selectCurrentUser: () => user,
  logout: () => ({ type: 'logout' }),
}));
vi.mock('@core/commercial', () => ({ canUseCommercialFeature: () => true }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: mocks.t, i18n: { language: 'en', changeLanguage: mocks.language } }),
}));
vi.mock('../../contexts/useTheme', () => ({
  useTheme: () => ({ theme: 'dark', toggleTheme: mocks.theme }),
}));
vi.mock('./DocumentSettingsCard', () => ({ DocumentSettingsCard: () => null }));
vi.mock('./FirmSettingsCard', () => ({ FirmSettingsCard: () => null }));
vi.mock('./StorefrontSettingsCard', () => ({ StorefrontSettingsCard: () => null }));
vi.mock('../food-licences/FoodLicenceSettingsCard', () => ({
  FoodLicenceSettingsCard: () => null,
}));
vi.mock('@components/Input', () => ({
  Input: ({
    label,
    onChange,
    value,
    error,
    disabled,
  }: {
    label: string;
    onChange: (v: string) => void;
    value: string;
    error?: string;
    disabled?: boolean;
  }) => (
    <>
      <label>
        {label}
        <input value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} />
      </label>
      {error && <span>{error}</span>}
    </>
  ),
}));
vi.mock('@ionic/react', () => {
  const C = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    IonPage: C,
    IonHeader: C,
    IonToolbar: C,
    IonTitle: C,
    IonButtons: C,
    IonContent: C,
    IonCard: C,
    IonCardTitle: C,
    IonCardHeader: C,
    IonCardContent: C,
    IonItem: C,
    IonList: C,
    IonLabel: C,
    IonIcon: () => null,
    IonSpinner: () => <span role="status">loading</span>,
    IonBackButton: () => null,
    IonButton: ({ children, onClick, disabled }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
      <button type="button" onClick={onClick} disabled={disabled}>
        {children}
      </button>
    ),
    IonToggle: ({ children, onIonChange }: PropsWithChildren<{ onIonChange: () => void }>) => (
      <button type="button" onClick={onIonChange}>
        {children}
      </button>
    ),
    IonToast: ({
      isOpen,
      message,
      onDidDismiss,
    }: {
      isOpen: boolean;
      message: string;
      onDidDismiss: () => void;
    }) =>
      isOpen ? (
        <div role="status">
          {message}
          <button type="button" onClick={onDidDismiss}>
            Close notice
          </button>
        </div>
      ) : null,
  };
});
const btn = (name: string) => screen.getByRole('button', { name });
const field = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  mocks.devices.mockReturnValue({ data: { data: [] }, refetch: mocks.refetch });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it('submits only changed profile fields, guards duplicate requests, and recovers from a rejected update', async () => {
  render(<ProfilePage />);
  const save = btn('profile.updateProfile');
  fireEvent.click(save);
  await screen.findByText('foundation.profile.noChanges');
  fireEvent.click(btn('Close notice'));
  field('profile.phone', ' ');
  field('profile.name', ' ');
  fireEvent.click(save);
  await screen.findByText('foundation.profile.oneFieldRequired');
  expect(mocks.profile).not.toHaveBeenCalled();
  fireEvent.click(btn('Close notice'));
  field('profile.name', ' Owner ');
  field('profile.phone', ' 2000000000 ');
  let complete!: () => void;
  const response = new Promise<void>((resolve) => {
    complete = resolve;
  });
  mocks.profile.mockReturnValueOnce({ unwrap: () => response });
  fireEvent.click(save);
  fireEvent.click(save);
  expect(mocks.profile).toHaveBeenCalledExactlyOnceWith({ phone: '2000000000' });
  await act(async () => complete());
  await screen.findByText('profile.updatedSuccess');
  fireEvent.click(btn('Close notice'));
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.profile.mockReturnValueOnce({
    unwrap: () => Promise.reject({ data: { message: 'Telephone already used' } }),
  });
  field('profile.name', ' Shop owner ');
  fireEvent.click(save);
  await screen.findByText('Telephone already used');
  expect(log).toHaveBeenCalled();
  expect(mocks.profile).toHaveBeenLastCalledWith({ name: 'Shop owner', phone: '2000000000' });
});
it('persists the selected language, changes theme, and moves focus with wrapping keyboard navigation', () => {
  const personal = render(<ProfilePage />);
  selectTestChoice(screen.getByLabelText('profile.selectLanguage'), 'gu');
  expect(mocks.language).toHaveBeenCalledWith('gu');
  expect(localStorage.getItem('i18nextLng')).toBe('gu');
  fireEvent.click(btn('profile.darkMode'));
  expect(mocks.theme).toHaveBeenCalledOnce();
  personal.unmount();
  render(<ShopSettingsPage />);
  const tabs = screen.getAllByRole('tab');
  const first = tabs[0];
  const last = tabs[tabs.length - 1];
  fireEvent.keyDown(first, { key: 'ArrowLeft' });
  expect(document.activeElement).toBe(last);
  fireEvent.keyDown(last, { key: 'ArrowRight' });
  expect(document.activeElement).toBe(first);
  fireEvent.keyDown(first, { key: 'End' });
  expect(last.getAttribute('aria-selected')).toBe('true');
  fireEvent.keyDown(last, { key: 'Escape' });
  expect(document.activeElement).toBe(last);
});
it('gives separate password corrections and keeps the local session after a rejected password change', async () => {
  render(<ChangePasswordPage />);
  const save = btn('profile.changePassword');
  fireEvent.click(save);
  for (const text of [
    'foundation.password.currentRequired',
    'foundation.password.newRequired',
    'validation.confirmRequired',
  ])
    expect(screen.getByText(text)).toBeTruthy();
  field('profile.currentPasswordLabel', 'Example123');
  field('profile.newPasswordLabel', 'short');
  field('profile.confirmPasswordLabel', 'different');
  fireEvent.click(save);
  expect(screen.getByText('foundation.password.requirementsFailed')).toBeTruthy();
  expect(screen.getByText('foundation.password.mismatch')).toBeTruthy();
  field('profile.newPasswordLabel', 'Example123');
  field('profile.confirmPasswordLabel', 'Example123');
  fireEvent.click(save);
  expect(screen.getByText('foundation.password.different')).toBeTruthy();
  expect(mocks.password).not.toHaveBeenCalled();
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.password.mockReturnValue({
    unwrap: () => Promise.reject({ data: { message: 'Current password incorrect' } }),
  });
  field('profile.newPasswordLabel', 'Replacement456');
  field('profile.confirmPasswordLabel', 'Replacement456');
  fireEvent.click(save);
  expect(await screen.findByText('Current password incorrect')).toBeTruthy();
  expect(mocks.dispatch).not.toHaveBeenCalled();
  expect(log).toHaveBeenCalled();
});
it('revokes another staff device without signing out the operator and refreshes that staff member’s devices', async () => {
  mocks.devices.mockImplementation((arg?: { userId: string }) => ({
    data: {
      data: arg
        ? [
            {
              id: 'd2',
              name: 'Cashier phone',
              platform: 'ANDROID',
              current: true,
              lastSeenAt: '2026-10-01',
            },
          ]
        : [],
    },
    refetch: mocks.refetch,
  }));
  const denied = { data: { message: 'Revoke unavailable' } };
  mocks.revoke
    .mockReturnValueOnce({ unwrap: () => Promise.reject(denied) })
    .mockReturnValue({ unwrap: () => Promise.resolve() });
  render(<DeviceSecurityCard />);
  expect(screen.getByText('security.noDevices')).toBeTruthy();
  selectTestChoice(screen.getByRole('combobox'), 'u2');
  expect(screen.getByText('Cashier phone')).toBeTruthy();
  expect(screen.queryByText('security.thisDevice')).toBeNull();
  expect(screen.queryByRole('button', { name: 'security.logoutAll' })).toBeNull();
  fireEvent.click(btn('security.revokeDevice'));
  await screen.findByText('Revoke unavailable');
  expect(mocks.refetch).not.toHaveBeenCalled();
  fireEvent.click(btn('security.revokeDevice'));
  await screen.findByText('security.deviceRevoked');
  expect(mocks.revoke).toHaveBeenLastCalledWith('d2');
  expect(mocks.refetch).toHaveBeenCalledOnce();
  expect(mocks.dispatch).not.toHaveBeenCalled();
  expect(mocks.devices).toHaveBeenCalledWith({ userId: 'u2' }, { skip: false });
});
it('keeps the operator logged in after a failed all-device logout and ends the session on confirmation', async () => {
  mocks.logout
    .mockReturnValueOnce({ unwrap: () => Promise.reject({ data: { message: 'Try again later' } }) })
    .mockReturnValue({ unwrap: () => Promise.resolve() });
  render(<DeviceSecurityCard />);
  fireEvent.click(btn('security.logoutAll'));
  await screen.findByText('Try again later');
  expect(mocks.replace).not.toHaveBeenCalled();
  fireEvent.click(btn('security.logoutAll'));
  await act(async () => {});
  expect(mocks.logout).toHaveBeenLastCalledWith({ scope: 'all' });
  expect(mocks.replace).toHaveBeenCalledWith('/login');
});
