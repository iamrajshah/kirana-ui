import React, { type PropsWithChildren } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import SuppliersPage from './SuppliersPage';
import notificationService from '@core/services/notificationService';

const state = vi.hoisted(() => ({
  data: {
    data: [
      {
        id: 'supplier-1',
        name: 'Patel Traders',
        phone: '9876543210',
        email: null,
        address: null,
        balance: 120,
        default_purchase_firm_id: '2',
        balances_by_firm: [
          {
            firm_id: '2',
            balance: 120,
            firm: {
              id: '2',
              code: 'JT',
              legal_name: 'Jitendra Trading',
              display_name: 'Jitendra Trading',
              is_active: true,
              is_default_sales: false,
            },
          },
        ],
      },
    ],
    meta: { total: 1 },
  } as unknown,
  list: vi.fn(),
  refreshPage: vi.fn(),
  complete: vi.fn(),
  isError: false,
  refetch: vi.fn(),
  push: vi.fn(),
  makePayment: vi.fn<(payload: unknown) => { unwrap: () => Promise<void> }>(() => ({
    unwrap: () => Promise.resolve(),
  })),
  createSupplier: vi.fn(() => ({ unwrap: () => Promise.resolve() })),
  updateSupplier: vi.fn(() => ({ unwrap: () => Promise.resolve() })),
}));

vi.mock('@core/commercial/useDeviceWriteAccess', () => ({ useDeviceWriteAccess: () => true }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-router', () => ({ useHistory: () => ({ push: state.push }) }));
vi.mock('@core/hooks', () => ({ useAppSelector: () => ({ roles: ['OWNER'] }) }));
vi.mock('@core/auth/authSlice', () => ({ selectCurrentUser: vi.fn() }));
vi.mock('@components/Navbar', () => ({ Navbar: () => null }));
vi.mock('@core/api/supplierApi', () => ({
  useGetSuppliersQuery: state.list,
  useLazyGetSuppliersQuery: () => [state.refreshPage],
  useCreateSupplierMutation: () => [state.createSupplier, { isLoading: false }],
  useUpdateSupplierMutation: () => [state.updateSupplier, { isLoading: false }],
  useMakeSupplierPaymentMutation: () => [state.makePayment, { isLoading: false }],
}));
vi.mock('@core/api/firmApi', () => ({
  useGetFirmsQuery: () => ({ data: { data: { firms: [] } } }),
}));
vi.mock('@core/services/notificationService', () => ({
  default: { warning: vi.fn(), success: vi.fn(), handleApiError: vi.fn() },
}));
vi.mock('../../components', () => ({
  SearchBar: ({ onChange }: { onChange: (value: string) => void }) => (
    <input aria-label="search" onChange={(event) => onChange(event.target.value)} />
  ),
  Input: ({
    label,
    value,
    onChange,
    error,
  }: {
    error?: string;
    label: string;
    value?: string;
    onChange?: (value: string) => void;
  }) => (
    <>
      <input
        aria-label={label}
        value={value ?? ''}
        onChange={(event) => onChange?.(event.target.value)}
      />
      {error && <span>{error}</span>}
    </>
  ),
  Button: ({ children, onClick }: PropsWithChildren<{ onClick?: () => void }>) => (
    <button onClick={onClick}>{children}</button>
  ),
}));
vi.mock('@ionic/react', () => {
  const Container = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    IonPage: Container,
    IonContent: Container,
    IonList: Container,
    IonItem: Container,
    IonLabel: Container,
    IonText: Container,
    IonFab: Container,
    IonFabButton: ({
      children,
      onClick,
      ...props
    }: PropsWithChildren<{ onClick?: () => void; 'aria-label'?: string }>) => (
      <button onClick={onClick} aria-label={props['aria-label']}>
        {children}
      </button>
    ),
    IonIcon: Container,
    IonSpinner: Container,
    IonRefresher: ({ onIonRefresh }: { onIonRefresh: (e: unknown) => void }) => (
      <button onClick={() => onIonRefresh({ detail: { complete: state.complete } })}>
        Refresh records
      </button>
    ),
    IonRefresherContent: Container,
    IonButtons: Container,
    IonModal: ({ children, isOpen }: PropsWithChildren<{ isOpen?: boolean }>) =>
      isOpen ? <div>{children}</div> : null,
    IonHeader: Container,
    IonToolbar: Container,
    IonTitle: Container,
    IonItemSliding: Container,
    IonItemOptions: Container,
    IonSelect: Container,
    IonSelectOption: Container,
    IonInfiniteScroll: ({
      disabled,
      onIonInfinite,
    }: {
      disabled: boolean;
      onIonInfinite: (e: unknown) => void;
    }) => (
      <button
        disabled={disabled}
        onClick={() => onIonInfinite({ target: { complete: state.complete } })}
      >
        Next suppliers
      </button>
    ),
    IonInfiniteScrollContent: Container,
    IonButton: ({ children, onClick }: PropsWithChildren<{ onClick?: () => void }>) => (
      <button onClick={onClick}>{children}</button>
    ),
    IonItemOption: ({ children, onClick }: PropsWithChildren<{ onClick?: () => void }>) => (
      <button onClick={onClick}>{children}</button>
    ),
  };
});

beforeEach(() => {
  state.data = {
    data: [
      {
        id: 'supplier-1',
        name: 'Patel Traders',
        phone: '9876543210',
        email: null,
        address: null,
        balance: 120,
        default_purchase_firm_id: '2',
        balances_by_firm: [
          {
            firm_id: '2',
            balance: 120,
            firm: {
              id: '2',
              code: 'JT',
              legal_name: 'Jitendra Trading',
              display_name: 'Jitendra Trading',
              is_active: true,
              is_default_sales: false,
            },
          },
        ],
      },
    ],
    meta: { total: 1 },
  };
  const empty = { data: [], meta: { total: 0 } };
  state.list.mockReset().mockImplementation(({ search }) => ({
    currentData: search ? empty : state.data,
    isLoading: false,
    isFetching: false,
    isError: state.isError,
    refetch: state.refetch,
  }));
  state.refreshPage.mockReset().mockResolvedValue({});
  state.complete.mockClear();
  state.isError = false;
  state.refetch.mockClear();
  state.push.mockClear();
  state.makePayment.mockClear();
  state.createSupplier.mockClear();
  state.updateSupplier.mockClear();
});
afterEach(cleanup);

it('shows named supplier actions and opens payment for the selected supplier', () => {
  render(<SuppliersPage />);
  fireEvent.click(screen.getByRole('button', { name: 'suppliers.viewLedger' }));
  expect(state.push).toHaveBeenCalledWith('/suppliers/supplier-1/ledger');
  fireEvent.click(screen.getByRole('button', { name: 'suppliers.makePayment' }));
  expect(screen.getByText('suppliers.outstandingBalance')).toBeTruthy();
});

it('offers retry when suppliers cannot be loaded', () => {
  state.data = undefined;
  state.isError = true;
  render(<SuppliersPage />);
  expect(screen.getByText('suppliers.loadError')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
  expect(state.refetch).toHaveBeenCalledTimes(1);
});

it('restores suppliers immediately after clearing a no-result search', () => {
  render(<SuppliersPage />);
  const search = screen.getByRole('textbox', { name: 'search' });
  fireEvent.change(search, { target: { value: 'missing' } });
  expect(screen.queryByText('Patel Traders')).toBeNull();
  fireEvent.change(search, { target: { value: '' } });
  expect(screen.getByText('Patel Traders')).toBeTruthy();
});

it('records a supplier-list payment against the preselected firm', () => {
  render(<SuppliersPage />);
  fireEvent.click(screen.getByRole('button', { name: 'suppliers.makePayment' }));
  fireEvent.change(screen.getByLabelText('suppliers.amountLabel'), { target: { value: '100' } });
  fireEvent.click(screen.getByRole('button', { name: 'suppliers.ledger.recordPayment' }));
  expect(state.makePayment).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'supplier-1', firm_id: 2, amount: 100 })
  );
});

it('offers payment for a positive firm balance even when an advance offsets the aggregate', () => {
  state.data = {
    data: [
      {
        id: 'supplier-1',
        name: 'Patel Traders',
        phone: '9876543210',
        email: null,
        address: null,
        balance: 0,
        default_purchase_firm_id: '2',
        balances_by_firm: [
          {
            firm_id: '2',
            balance: 120,
            firm: {
              id: '2',
              code: 'JT',
              legal_name: 'Jitendra Trading',
              display_name: 'Jitendra Trading',
              is_active: true,
              is_default_sales: false,
            },
          },
          {
            firm_id: '3',
            balance: -120,
            firm: {
              id: '3',
              code: 'JY',
              legal_name: 'Jayesh Trading',
              display_name: 'Jayesh Trading',
              is_active: true,
              is_default_sales: false,
            },
          },
        ],
      },
    ],
    meta: { total: 1 },
  };
  render(<SuppliersPage />);
  expect(screen.getByRole('button', { name: 'suppliers.makePayment' })).toBeTruthy();
  expect(screen.getByText(/Jitendra Trading/)).toBeTruthy();
  expect(screen.getByText(/Jayesh Trading/)).toBeTruthy();
});

it('captures supplier GST identity and state when creating a supplier', async () => {
  render(<SuppliersPage />);
  fireEvent.click(screen.getAllByRole('button', { name: 'suppliers.addSupplier' })[0]);
  fireEvent.change(screen.getByLabelText('suppliers.supplierName'), {
    target: { value: 'Gemini Oils' },
  });
  fireEvent.change(screen.getByLabelText('suppliers.supplierPhone'), {
    target: { value: '9876543211' },
  });
  fireEvent.change(screen.getByLabelText('suppliers.gstin'), {
    target: { value: '27ABCDE1234F1Z5' },
  });
  fireEvent.change(screen.getByLabelText('suppliers.supplierState'), {
    target: { value: 'Maharashtra' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));

  await vi.waitFor(() =>
    expect(state.createSupplier).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Gemini Oils',
        phone: '9876543211',
        gstin: '27ABCDE1234F1Z5',
        state: 'Maharashtra',
        state_code: '27',
      })
    )
  );
});

it('preloads GST identity for supplier editing', () => {
  state.data = {
    data: [
      {
        id: 'supplier-1',
        name: 'Patel Traders',
        phone: '9876543210',
        email: null,
        address: null,
        gstin: '24ABCDE1234F1Z5',
        state: 'Gujarat',
        state_code: '24',
        balance: 0,
        default_purchase_firm_id: null,
        balances_by_firm: [],
      },
    ],
    meta: { total: 1 },
  };
  render(<SuppliersPage />);
  fireEvent.click(screen.getAllByRole('button', { name: 'common.edit' })[0]);
  expect((screen.getByLabelText('suppliers.gstin') as HTMLInputElement).value).toBe(
    '24ABCDE1234F1Z5'
  );
  expect((screen.getByLabelText('suppliers.supplierState') as HTMLInputElement).value).toBe(
    'Gujarat'
  );
  expect((screen.getByLabelText('suppliers.stateCode') as HTMLInputElement).value).toBe('24');
});

vi.mock('@components/SelectionControl', async () => {
  const ionic = await import('@ionic/react');
  return { SelectionControl: ionic.IonSelect, SelectionOption: ionic.IonSelectOption };
});
it('keeps the same supplier payment intent on retry, blocks overpayment, and coalesces a double click', async () => {
  render(<SuppliersPage />);
  fireEvent.click(screen.getByRole('button', { name: 'suppliers.makePayment' }));
  const amount = screen.getByLabelText('suppliers.amountLabel');
  const submit = screen.getByRole('button', { name: 'suppliers.ledger.recordPayment' });
  fireEvent.change(amount, { target: { value: '121' } });
  fireEvent.click(submit);
  expect(notificationService.warning).toHaveBeenCalledWith('suppliers.paymentExceedsFirmBalance');
  expect(state.makePayment).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'suppliers.ledger.payFull' }));
  expect((amount as HTMLInputElement).value).toBe('120');
  fireEvent.change(screen.getByLabelText('suppliers.notesOptional'), {
    target: { value: ' Settlement ' },
  });
  let rejectPayment!: (e: Error) => void;
  const inFlight = new Promise<void>((_resolve, reject) => {
    rejectPayment = reject;
  });
  state.makePayment.mockReturnValueOnce({ unwrap: () => inFlight });
  fireEvent.click(submit);
  fireEvent.click(submit);
  expect(state.makePayment).toHaveBeenCalledOnce();
  const uncertain = new Error('Confirmation delayed');
  rejectPayment(uncertain);
  await vi.waitFor(() =>
    expect(notificationService.handleApiError).toHaveBeenCalledWith(uncertain)
  );
  fireEvent.click(submit);
  await vi.waitFor(() =>
    expect(notificationService.success).toHaveBeenCalledWith('suppliers.paymentRecordedSuccess')
  );
  expect(state.makePayment.mock.calls[1][0]).toEqual(state.makePayment.mock.calls[0][0]);
  expect(state.makePayment.mock.calls[0][0]).toMatchObject({
    id: 'supplier-1',
    firm_id: 2,
    amount: 120,
    description: 'Settlement',
    idempotency_key: expect.any(String),
  });
});
it('shows every invalid contact field and preserves the supplier edit through GST and server validation', async () => {
  render(<SuppliersPage />);
  fireEvent.click(screen.getAllByRole('button', { name: 'common.edit' })[0]);
  const input = (key: string, value: string) =>
    fireEvent.change(screen.getByLabelText('suppliers.' + key), { target: { value } });
  const save = screen.getByRole('button', { name: 'common.save' });
  input('supplierName', '1');
  input('supplierPhone', '1');
  input('supplierEmail', 'incomplete');
  fireEvent.click(save);
  for (const key of ['validName', 'validPhone', 'validEmail'])
    expect(screen.getByText('validation.' + key)).toBeTruthy();
  input('supplierName', ' Trading Company ');
  input('supplierPhone', '9876543210');
  input('supplierEmail', 'ap@example.test');
  input('supplierAddress', ' Ring Road ');
  input('gstin', 'invalid');
  fireEvent.click(save);
  expect(screen.getByRole('alert').textContent).toBe('suppliers.invalidGstin');
  input('gstin', '24ABCDE1234F1Z5');
  input('stateCode', '99');
  fireEvent.click(save);
  expect(screen.getByRole('alert').textContent).toBe('suppliers.invalidStateCode');
  input('stateCode', '');
  fireEvent.click(save);
  expect(screen.getByRole('alert').textContent).toBe('suppliers.stateCodeRequiredForGstin');
  input('stateCode', '27');
  fireEvent.click(save);
  expect(screen.getByRole('alert').textContent).toBe('suppliers.gstinStateMismatch');
  expect(state.updateSupplier).not.toHaveBeenCalled();
  input('stateCode', '24');
  input('supplierState', ' Gujarat ');
  const unavailable = new Error('Update unavailable');
  state.updateSupplier.mockReturnValueOnce({ unwrap: () => Promise.reject(unavailable) });
  fireEvent.click(save);
  await vi.waitFor(() =>
    expect(notificationService.handleApiError).toHaveBeenCalledWith(unavailable)
  );
  fireEvent.click(save);
  await vi.waitFor(() => expect(screen.queryByLabelText('suppliers.supplierName')).toBeNull());
  expect(state.updateSupplier).toHaveBeenLastCalledWith({
    id: 'supplier-1',
    name: 'Trading Company',
    phone: '9876543210',
    email: 'ap@example.test',
    address: 'Ring Road',
    gstin: '24ABCDE1234F1Z5',
    state: 'Gujarat',
    state_code: '24',
    default_purchase_firm_id: 2,
  });
});
it('searches the entire supplier directory from page one and uses only the active page response', async () => {
  const initial = Array.from({ length: 50 }, (_, i) => ({
    id: String(i + 1),
    name: 'Supplier ' + (i + 1),
    phone: '9000000000',
    balance: 0,
  }));
  const distant = { id: '51', name: 'Distant supplier', phone: '9100000099', balance: 0 };
  const first = { data: initial, meta: { total: 51 } },
    second = { data: [distant], meta: { total: 51 } },
    match = { data: [distant], meta: { total: 1 } };
  type Arg = { page: number; search?: string };
  let pending = false;
  let failed = false;
  function result(arg: Arg) {
    if (pending || failed) return undefined;
    if (arg.search) return match;
    return arg.page === 1 ? first : second;
  }
  state.list.mockImplementation((arg: Arg) => ({
    data: first,
    currentData: result(arg),
    isLoading: false,
    isFetching: pending,
    isError: failed,
    refetch: state.refetch,
  }));
  const view = render(<SuppliersPage />);
  expect(screen.queryByText('Distant supplier')).toBeNull();
  const search = screen.getByLabelText('search');
  pending = true;
  fireEvent.change(search, { target: { value: '  9100000099 ' } });
  expect(state.list).toHaveBeenLastCalledWith({ page: 1, limit: 50, search: '9100000099' });
  expect(screen.queryByText('Supplier 1')).toBeNull();
  pending = false;
  view.rerender(<SuppliersPage />);
  await screen.findByText('Distant supplier');
  expect(screen.getByRole('button', { name: 'Next suppliers' }).hasAttribute('disabled')).toBe(
    true
  );
  fireEvent.change(search, { target: { value: '' } });
  await screen.findByText('Supplier 1');
  pending = true;
  fireEvent.click(screen.getByRole('button', { name: 'Next suppliers' }));
  expect(state.list).toHaveBeenLastCalledWith({ page: 2, limit: 50 });
  expect(screen.queryByText('Distant supplier')).toBeNull();
  pending = false;
  failed = true;
  view.rerender(<SuppliersPage />);
  fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
  expect(state.refetch).toHaveBeenCalledOnce();
  failed = false;
  view.rerender(<SuppliersPage />);
  await screen.findByText('Distant supplier');
  expect(screen.getAllByRole('article')).toHaveLength(51);
  fireEvent.click(screen.getByRole('button', { name: 'Refresh records' }));
  await vi.waitFor(() => expect(state.refreshPage).toHaveBeenCalledWith({ page: 1, limit: 50 }));
  expect(screen.queryByText('Distant supplier')).toBeNull();
});
