import React, { type PropsWithChildren } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { selectTestChoice } from '@components/selectTestChoice';
import PurchasesPage from './PurchasesPage';

const state = vi.hoisted(() => ({
  data: {
    data: [
      {
        id: 'purchase-1',
        invoice_number: 'INV-1',
        invoice_date: '2026-10-12',
        total_amount: 150,
        paid_amount: 50,
        status: 'PARTIAL',
        suppliers: { name: 'Patel Traders' },
      },
    ],
  } as unknown,
  firms: [] as { id: string; display_name: string }[],
  query: vi.fn(),
  complete: vi.fn(),
  isError: false,
  refetch: vi.fn(),
  push: vi.fn(),
}));

vi.mock('@core/commercial/useDeviceWriteAccess', () => ({ useDeviceWriteAccess: () => true }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-router', () => ({ useHistory: () => ({ push: state.push }) }));
vi.mock('@core/hooks', () => ({ useAppSelector: () => ({ roles: ['OWNER'] }) }));
vi.mock('@core/auth/authSlice', () => ({
  selectCurrentUser: vi.fn(),
  selectCommercialAccess: vi.fn(),
}));
vi.mock('@components/Navbar', () => ({ Navbar: () => null }));
vi.mock('../../core/api/purchaseApi', () => ({
  useGetPurchasesQuery: (filters: unknown) => {
    state.query(filters);
    return { ...state, isLoading: false };
  },
}));
vi.mock('@core/api/firmApi', () => ({
  useGetFirmsQuery: () => ({ data: { data: { firms: state.firms } } }),
}));
vi.mock('@ionic/react', () => {
  const Container = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    IonPage: Container,
    IonContent: Container,
    IonList: Container,
    IonCardHeader: Container,
    IonCardTitle: Container,
    IonCardContent: Container,
    IonBadge: Container,
    IonIcon: Container,
    IonSpinner: Container,
    IonRefresher: ({
      onIonRefresh,
    }: {
      onIonRefresh: (e: { detail: { complete: () => void } }) => Promise<void>;
    }) => (
      <button onClick={() => void onIonRefresh({ detail: { complete: state.complete } })}>
        refresh register
      </button>
    ),
    IonRefresherContent: Container,
    IonText: Container,
    IonFab: Container,
    IonFabButton: Container,
    IonToolbar: Container,
    IonSelect: Container,
    IonSelectOption: Container,
    IonCard: ({ children, onClick }: PropsWithChildren<{ onClick?: () => void }>) => (
      <button onClick={onClick}>{children}</button>
    ),
    IonSearchbar: ({
      onIonInput,
    }: {
      onIonInput: (event: { detail: { value: string } }) => void;
    }) => (
      <input
        aria-label="search"
        onChange={(event) => onIonInput({ detail: { value: event.target.value } })}
      />
    ),
    IonButton: ({ children, onClick }: PropsWithChildren<{ onClick?: () => void }>) => (
      <button onClick={onClick}>{children}</button>
    ),
  };
});

beforeEach(() => {
  state.data = {
    data: [
      {
        id: 'purchase-1',
        invoice_number: 'INV-1',
        invoice_date: '2026-10-12',
        total_amount: 150,
        paid_amount: 50,
        status: 'PARTIAL',
        suppliers: { name: 'Patel Traders' },
      },
    ],
  };
  state.firms = [];
  state.query.mockClear();
  state.complete.mockClear();
  state.isError = false;
  state.refetch.mockClear();
  state.push.mockClear();
});
afterEach(cleanup);

it('shows a visible create purchase action and keeps the purchase detail link', () => {
  render(<PurchasesPage />);
  fireEvent.click(screen.getByRole('button', { name: 'purchases.createPurchase' }));
  expect(state.push).toHaveBeenCalledWith('/purchases/create');
  fireEvent.click(screen.getByRole('button', { name: /INV-1/ }));
  expect(state.push).toHaveBeenCalledWith('/purchases/purchase-1');
});

it('offers retry when purchases cannot be loaded', () => {
  state.data = undefined;
  state.isError = true;
  render(<PurchasesPage />);
  expect(screen.getByText('purchases.loadError')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
  expect(state.refetch).toHaveBeenCalledTimes(1);
});

it('can search by supplier when an older purchase has no invoice number', () => {
  state.data = {
    data: [
      {
        id: 'purchase-1',
        invoice_number: null,
        invoice_date: '2026-10-12',
        total_amount: 150,
        paid_amount: 50,
        status: 'PARTIAL',
        suppliers: { name: 'Patel Traders' },
      },
    ],
  };
  render(<PurchasesPage />);
  fireEvent.change(screen.getByRole('textbox', { name: 'search' }), { target: { value: 'Patel' } });
  expect(screen.getByText('Patel Traders')).toBeTruthy();
});

it('filters received invoices by firm, preserves their licence identity, and clears an empty search', () => {
  state.firms = [{ id: '2', display_name: 'Test firm' }];
  state.data = {
    data: ['PAID', 'UNPAID', 'DRAFT'].map((status, i) => ({
      id: String(i),
      invoice_number: 'REC-' + i,
      invoice_date: '2026-12-12',
      status,
      total_amount: 30,
      paid_amount: status === 'PAID' ? 30 : 0,
      firm: { display_name: 'Test firm' },
      food_licence: { label: 'Main shop', licence_number: 'TEST-123' },
      suppliers: null,
    })),
  };
  render(<PurchasesPage />);
  selectTestChoice(screen.getByRole('combobox', { name: 'purchases.filterByFirm' }), '2');
  expect(state.query).toHaveBeenLastCalledWith({ firm_id: '2' });
  for (const status of ['PAID', 'UNPAID', 'DRAFT']) expect(screen.getByText(status)).toBeTruthy();
  expect(screen.getAllByText(/TEST-123/)).toHaveLength(3);
  const search = screen.getByRole('textbox', { name: 'search' });
  fireEvent.change(search, { target: { value: 'missing invoice' } });
  expect(screen.getByText('purchases.noPurchasesFound')).toBeTruthy();
  fireEvent.change(search, { target: { value: '' } });
  expect(screen.getByText('REC-1')).toBeTruthy();
  selectTestChoice(screen.getByRole('combobox', { name: 'purchases.filterByFirm' }), '');
  expect(state.query).toHaveBeenLastCalledWith({});
});
it('completes pull to refresh after the purchase request finishes even when the register is empty', async () => {
  state.data = { data: [] };
  let finish!: () => void;
  state.refetch.mockReturnValueOnce(
    new Promise<void>((done) => {
      finish = done;
    })
  );
  render(<PurchasesPage />);
  expect(screen.getByText('purchases.noPurchases')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'refresh register' }));
  expect(state.complete).not.toHaveBeenCalled();
  finish();
  await waitFor(() => expect(state.complete).toHaveBeenCalledOnce());
});
