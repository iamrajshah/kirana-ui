import { selectTestChoice } from '@components/selectTestChoice';
import React, { type PropsWithChildren } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CustomersPage } from './CustomersPage';
import notificationService from '@core/services/notificationService';

const query = vi.hoisted(() => ({
  data: {
    data: [
      {
        id: 'customer-1',
        name: 'Asha Stores',
        phone: '9876543210',
        email: '',
        credit_balance: 120,
        is_active: true,
        created_at: '2026-10-12',
      },
    ],
    meta: { total: 1 },
  } as unknown,
  isError: false,
  failAtSkip: null as number | null,
  refetch: vi.fn(),
  args: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
}));

vi.mock('@core/commercial/useDeviceWriteAccess', () => ({ useDeviceWriteAccess: () => true }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-router', () => ({ useHistory: () => ({ push: vi.fn() }) }));
vi.mock('@core/hooks', () => ({ useAppSelector: () => ({ roles: ['OWNER'] }) }));
vi.mock('@core/auth/authSlice', () => ({ selectCurrentUser: vi.fn() }));
vi.mock('@core/api/customerApi', () => ({
  useGetCustomersQuery: (args: unknown) => {
    query.args(args);
    const failed = query.isError || query.failAtSkip === (args as { skip: number }).skip;
    return {
      ...query,
      currentData: failed ? undefined : query.data,
      isError: failed,
      isLoading: false,
      isFetching: false,
    };
  },
  useCreateCustomerMutation: () => [query.create, { isLoading: false }],
  useUpdateCustomerMutation: () => [query.update, { isLoading: false }],
}));
vi.mock('@core/services/notificationService', () => ({
  default: { success: vi.fn(), handleApiError: vi.fn() },
}));
vi.mock('@components/Navbar', () => ({ Navbar: () => null }));
vi.mock('@components', () => ({
  SearchBar: ({ onChange }: { onChange: (value: string) => void }) => (
    <input aria-label="search" onChange={(event) => onChange(event.target.value)} />
  ),
  Input: ({
    label,
    value,
    onChange,
    error,
  }: {
    label: string;
    value: string;
    onChange: (v: string) => void;
    error?: string;
  }) => (
    <>
      <input aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
      {error && <span>{error}</span>}
    </>
  ),
  Button: ({ children, onClick }: PropsWithChildren<{ onClick?: () => void }>) => (
    <button onClick={onClick}>{children}</button>
  ),
  EmptyState: ({ message, action }: { message: string; action?: React.ReactNode }) => (
    <div>
      {message}
      {action}
    </div>
  ),
  Loading: () => <div>loading</div>,
}));
vi.mock('@ionic/react', () => {
  const Container = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    IonPage: Container,
    IonContent: Container,
    IonList: Container,
    IonLabel: Container,
    IonItem: ({ children, onClick }: PropsWithChildren<{ onClick?: () => void }>) => (
      <div onClick={onClick}>{children}</div>
    ),
    IonButton: ({ children, onClick }: PropsWithChildren<{ onClick?: () => void }>) => (
      <button onClick={onClick}>{children}</button>
    ),
    IonIcon: Container,
    IonFab: Container,
    IonFabButton: Container,
    IonModal: ({ children, isOpen }: PropsWithChildren<{ isOpen?: boolean }>) =>
      isOpen ? <div>{children}</div> : null,
    IonButtons: Container,
    IonToast: Container,
    IonHeader: Container,
    IonToolbar: Container,
    IonTitle: Container,
    IonItemSliding: Container,
    IonItemOptions: Container,
    IonItemOption: Container,
    IonInfiniteScroll: ({
      children,
      onIonInfinite,
      disabled,
    }: PropsWithChildren<{ onIonInfinite?: (event: CustomEvent) => void; disabled?: boolean }>) => (
      <button
        aria-label="load-more"
        disabled={disabled}
        onClick={() => onIonInfinite?.({ target: { complete: vi.fn() } } as unknown as CustomEvent)}
      >
        {children}
      </button>
    ),
    IonInfiniteScrollContent: Container,
  };
});

beforeEach(() => {
  query.data = {
    data: [
      {
        id: 'customer-1',
        name: 'Asha Stores',
        phone: '9876543210',
        email: '',
        credit_balance: 120,
        is_active: true,
        created_at: '2026-10-12',
      },
    ],
    meta: { total: 1 },
  };
  query.isError = false;
  query.create.mockReset().mockReturnValue({ unwrap: () => Promise.resolve() });
  query.update.mockReset().mockReturnValue({ unwrap: () => Promise.resolve() });
  query.failAtSkip = null;
  query.refetch.mockClear();
  query.args.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('shows a visible customer edit action without requiring a swipe', async () => {
  render(<CustomersPage />);
  fireEvent.click(screen.getByRole('button', { name: 'common.edit' }));
  expect(await screen.findByText('customers.editCustomer')).toBeTruthy();
});

it('filters customers locally before sending the debounced search to the API', () => {
  vi.useFakeTimers();
  render(<CustomersPage />);
  fireEvent.change(screen.getByRole('textbox', { name: 'search' }), {
    target: { value: 'asha' },
  });
  expect(screen.getByText('Asha Stores')).toBeTruthy();
  expect(query.args.mock.calls.every(([args]) => !('search' in (args as object)))).toBe(true);
  expect(query.args).toHaveBeenLastCalledWith({
    skip: 0,
    take: 50,
    sort: 'OUTSTANDING_DESC',
  });

  act(() => vi.advanceTimersByTime(300));
  expect(query.args).toHaveBeenLastCalledWith({
    skip: 0,
    take: 50,
    search: 'asha',
    sort: 'OUTSTANDING_DESC',
  });
});

it('loads customers in 50-row pages', async () => {
  query.data = {
    data: [
      {
        id: 'customer-1',
        name: 'Asha Stores',
        phone: '9876543210',
        email: '',
        credit_balance: 120,
        is_active: true,
        created_at: '2026-10-12',
      },
    ],
    meta: { total: 100 },
  };
  render(<CustomersPage />);

  fireEvent.click(screen.getByRole('button', { name: 'load-more' }));
  await waitFor(() =>
    expect(query.args).toHaveBeenLastCalledWith({
      skip: 50,
      take: 50,
      sort: 'OUTSTANDING_DESC',
    })
  );
});

it('requests a fresh first page when customer sorting changes', async () => {
  render(<CustomersPage />);

  selectTestChoice(screen.getByLabelText('customers.sortLabel'), 'NAME_ASC');

  await waitFor(() =>
    expect(query.args).toHaveBeenLastCalledWith({ skip: 0, take: 50, sort: 'NAME_ASC' })
  );
});

it('keeps loaded customers visible and offers retry when a later page fails', async () => {
  query.data = {
    data: [
      {
        id: 'customer-1',
        name: 'Asha Stores',
        phone: '9876543210',
        email: '',
        credit_balance: 120,
        is_active: true,
        created_at: '2026-10-12',
      },
    ],
    meta: { total: 100 },
  };
  query.failAtSkip = 50;
  render(<CustomersPage />);

  fireEvent.click(screen.getByRole('button', { name: 'load-more' }));
  expect(await screen.findByText('common.loadMoreError')).toBeTruthy();
  expect(screen.getByText('Asha Stores')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
  expect(query.refetch).toHaveBeenCalledTimes(1);
});

it('distinguishes a failed fetch from an empty customer search and offers retry', () => {
  query.data = undefined;
  query.isError = true;
  render(<CustomersPage />);
  expect(screen.getByText('customers.loadError')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
  expect(query.refetch).toHaveBeenCalledTimes(1);
});
it('creates a customer with a normalized tax identity and opening balance after correcting every contact validation error', async () => {
  render(<CustomersPage />);
  fireEvent.click(screen.getByRole('button', { name: 'customers.addCustomer' }));
  const save = screen.getByRole('button', { name: 'common.save' });
  const change = (key: string, value: string) =>
    fireEvent.change(screen.getByLabelText(key), { target: { value } });
  change('customers.customerEmail', 'invalid');
  change('customers.creditBalance', '-3');
  fireEvent.click(save);
  for (const key of ['validName', 'validPhone', 'validEmail', 'nonNegativeAmount'])
    expect(screen.getByText('validation.' + key)).toBeTruthy();
  expect(query.create).not.toHaveBeenCalled();
  change('customers.customerName', 'New customer');
  change('customers.customerPhone', '9000000000');
  change('customers.customerEmail', 'customer@example.test');
  change('customers.creditBalance', '12.75');
  fireEvent.click(screen.getByText('taxFields.customerDetails'));
  for (const [key, value] of Object.entries({
    gstin: '24abcde1234f1z5',
    addressLine1: ' Ring Road ',
    addressLine2: ' ',
    city: ' Surat ',
    state: 'Gujarat',
    stateCode: '24',
    postalCode: '395001',
  }))
    change('taxFields.' + key, value);
  fireEvent.click(save);
  await waitFor(() =>
    expect(notificationService.success).toHaveBeenCalledWith('customers.customerCreated')
  );
  expect(query.create).toHaveBeenCalledWith({
    name: 'New customer',
    phone: '9000000000',
    email: 'customer@example.test',
    opening_balance: 12.75,
    gstin: '24ABCDE1234F1Z5',
    address_line1: 'Ring Road',
    address_line2: null,
    city: 'Surat',
    state: 'Gujarat',
    state_code: '24',
    postal_code: '395001',
  });
});
it('reveals tax validation and retries edits without changing an existing customer opening balance', async () => {
  render(<CustomersPage />);
  fireEvent.click(screen.getAllByRole('button', { name: 'common.edit' })[0]);
  expect(screen.queryByLabelText('customers.creditBalance')).toBeNull();
  const error = { data: { errors: { gstin: ['State mismatch'] } } };
  query.update.mockReturnValueOnce({ unwrap: () => Promise.reject(error) });
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
  await waitFor(() => expect(notificationService.handleApiError).toHaveBeenCalledWith(error));
  expect(screen.getByText('taxFields.customerDetails').parentElement?.hasAttribute('open')).toBe(
    true
  );
  fireEvent.change(screen.getByLabelText('customers.customerName'), {
    target: { value: 'Updated customer' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
  await waitFor(() =>
    expect(notificationService.success).toHaveBeenCalledWith('customers.customerUpdated')
  );
  expect(query.update).toHaveBeenLastCalledWith({
    id: 'customer-1',
    name: 'Updated customer',
    phone: '9876543210',
    email: undefined,
    address_line1: null,
    address_line2: null,
    city: null,
    state: null,
    state_code: null,
    postal_code: null,
    gstin: null,
  });
});
