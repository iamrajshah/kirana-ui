import React, { type PropsWithChildren } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ROUTES } from '@core/constants';
import { GettingStartedPage } from './GettingStartedPage';

const mocks = vi.hoisted(() => ({
  user: { id: 'clerk', tenant: { id: 'shop-a' }, roles: ['MANAGER'] } as {
    id: string;
    tenant: { id: string };
    roles: string[];
  } | null,
  allowed: [] as string[],
  push: vi.fn(),
}));
vi.mock('@core/auth/authSlice', () => ({
  selectCurrentUser: () => mocks.user,
  selectCommercialAccess: () => ({ state: 'ACTIVE' }),
}));
vi.mock('@core/hooks', () => ({ useAppSelector: (selector: () => unknown) => selector() }));
vi.mock('@core/navigation/navigation', () => ({
  getNavigationItems: () => mocks.allowed.map((href) => ({ href })),
}));
vi.mock('react-router-dom', () => ({ useHistory: () => ({ push: mocks.push }) }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: { done: number; total: number }) =>
      values ? values.done + '/' + values.total : key,
  }),
}));
vi.mock('@ionic/react', () => {
  const Container = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    IonPage: Container,
    IonContent: Container,
    IonHeader: Container,
    IonToolbar: Container,
    IonTitle: Container,
    IonCard: ({ children }: PropsWithChildren) => <article>{children}</article>,
    IonCardContent: Container,
    IonButton: ({ onClick, children }: PropsWithChildren<{ onClick: () => void }>) => (
      <button onClick={onClick}>{children}</button>
    ),
    IonCheckbox: ({
      checked,
      onIonChange,
      children,
    }: PropsWithChildren<{
      checked: boolean;
      onIonChange: (e: { detail: { checked: boolean } }) => void;
    }>) => (
      <label>
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onIonChange({ detail: { checked: e.target.checked } })}
        />
        {children}
      </label>
    ),
  };
});
const shopKey = 'kirana-onboarding:shop-a:clerk';
beforeEach(() => {
  localStorage.clear();
  mocks.user = { id: 'clerk', tenant: { id: 'shop-a' }, roles: ['MANAGER'] };
  mocks.allowed = [ROUTES.PRODUCTS, ROUTES.PAYMENTS];
  mocks.push.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('opens each allowed destination and tracks only the visible steps in progress', () => {
  localStorage.setItem(shopKey, JSON.stringify(['staff', 'products', 12]));
  render(<GettingStartedPage />);
  expect(screen.getByRole('status').textContent).toBe('1/2');
  expect(screen.queryByText('onboarding.steps.staff.title')).toBeNull();
  const rows = screen.getAllByRole('article');
  fireEvent.click(within(rows[0]).getByRole('button'));
  fireEvent.click(within(rows[1]).getByRole('button'));
  fireEvent.click(screen.getByRole('button', { name: 'onboarding.contactSupport' }));
  expect(mocks.push.mock.calls).toEqual([[ROUTES.PRODUCTS], [ROUTES.PAYMENTS], [ROUTES.ACCOUNT]]);
  fireEvent.click(within(rows[0]).getByRole('checkbox'));
  fireEvent.click(within(rows[1]).getByRole('checkbox'));
  expect(JSON.parse(localStorage.getItem(shopKey)!)).toEqual(['staff', 'payment']);
  expect(screen.getByRole('status').textContent).toBe('1/2');
});

it('separates checklist preferences when the shop or staff identity changes', () => {
  const view = render(<GettingStartedPage />);
  fireEvent.click(screen.getAllByRole('checkbox')[0]);
  mocks.user = { id: 'clerk', tenant: { id: 'shop-b' }, roles: ['MANAGER'] };
  view.rerender(<GettingStartedPage />);
  expect(screen.getByRole('status').textContent).toBe('0/2');
  fireEvent.click(screen.getAllByRole('checkbox')[1]);
  mocks.user = { id: 'other-clerk', tenant: { id: 'shop-a' }, roles: ['MANAGER'] };
  view.rerender(<GettingStartedPage />);
  expect(screen.getByRole('status').textContent).toBe('0/2');
  expect(JSON.parse(localStorage.getItem(shopKey)!)).toEqual(['products']);
});

it.each(['{bad', '{}', 'null'])(
  'keeps the checklist usable with a damaged device preference (%s)',
  (stored) => {
    localStorage.setItem(shopKey, stored);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Storage full');
    });
    render(<GettingStartedPage />);
    expect(screen.getByRole('status').textContent).toBe('0/2');
    fireEvent.click(screen.getAllByRole('checkbox')[0]);
    expect(screen.getByRole('status').textContent).toBe('1/2');
  }
);

it('still provides support when this role has no onboarding destinations', () => {
  mocks.user = null;
  mocks.allowed = [];
  render(<GettingStartedPage />);
  expect(screen.queryByRole('status')).toBeNull();
  expect(screen.queryByRole('checkbox')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'onboarding.contactSupport' }));
  expect(mocks.push).toHaveBeenCalledWith(ROUTES.ACCOUNT);
});
