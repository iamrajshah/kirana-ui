import React, { type PropsWithChildren } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PaymentPage } from './PaymentPage';

const data = vi.hoisted(() => ({
  pending: vi.fn(),
  create: vi.fn(),
  reset: vi.fn(),
  loading: false,
  invoices: [
    {
      id: '1',
      invoice_number: 'TEA-1',
      total_amount: 60,
      balance_amount: 40,
      created_at: '2026-06-12',
      status: 'UNPAID',
    },
    {
      id: '2',
      invoice_number: 'TEA-2',
      total_amount: 80,
      balance_amount: 70,
      created_at: '2026-06-16',
      status: 'PARTIAL',
    },
  ],
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (s: string) => s }) }));
vi.mock('@components/Navbar', () => ({ Navbar: () => null }));
const customerQueries = vi.hoisted(() => vi.fn());
vi.mock('@core/api/customerApi', () => ({
  useGetCustomersQuery: (params: { skip: number; take: number; search: string }) => {
    customerQueries(params);
    return {
      currentData: {
        data:
          params.search === 'Remote'
            ? [{ id: '10', name: 'Remote shop', phone: '1234' }]
            : [{ id: '9', name: 'QA customer', phone: '0000' }],
      },
    };
  },
}));
vi.mock('@core/api/invoiceApi', () => ({
  useLazyGetPendingInvoicesByCustomerQuery: () => [
    data.pending,
    { data: { data: data.invoices }, isLoading: data.loading },
  ],
}));
vi.mock('./useCashierPayment', () => ({
  useCashierPayment: () => ({
    submit: async (request: unknown, finalize?: () => Promise<void>) => {
      if (finalize) await finalize();
      return data.create(request).unwrap();
    },
    notice: null,
    isLoading: false,
    error: undefined,
    reset: data.reset,
  }),
}));
vi.mock('@core/api/paymentApi', () => ({
  useCreatePaymentMutation: () => [data.create, { isLoading: false, reset: data.reset }],
}));
vi.mock('@components', () => ({
  Input: ({
    label,
    value,
    onChange,
    error,
    placeholder,
  }: {
    label: string;
    value: string;
    onChange: (s: string) => void;
    error?: string;
    placeholder?: string;
  }) => (
    <label>
      {label}
      <input
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
      />
      {error && <span role="alert">{error}</span>}
    </label>
  ),
  Select: ({
    onSearch,
    label,
    value,
    onChange,
    options,
    error,
  }: {
    onSearch?: (query: string) => void;
    label: string;
    value: string;
    onChange: (s: string) => void;
    options: Array<{ value: string; label: string }>;
    error?: string;
  }) => (
    <div>
      {onSearch && (
        <input aria-label="Find customer" onChange={(event) => onSearch(event.target.value)} />
      )}
      <label>
        {label}
        <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
          <option value="" />
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      {error && <span role="alert">{error}</span>}
    </div>
  ),
}));
vi.mock('@ionic/react', () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    IonPage: Box,
    IonContent: Box,
    IonCard: Box,
    IonCardContent: Box,
    IonCardHeader: Box,
    IonCardTitle: Box,
    IonList: Box,
    IonLabel: Box,
    IonItem: Box,
    IonBadge: Box,
    IonIcon: () => null,
    IonButton: ({ children, disabled, onClick }: React.ComponentProps<'button'>) => (
      <button type="button" disabled={disabled} onClick={onClick}>
        {children}
      </button>
    ),
    IonCheckbox: ({
      checked,
      onIonChange,
    }: {
      checked: boolean;
      onIonChange: (event: { detail: { checked: boolean } }) => void;
    }) => (
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onIonChange({ detail: { checked: event.target.checked } })}
      />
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
        <button type="button" onClick={onDidDismiss}>
          {message}
        </button>
      ) : null,
  };
});

const edit = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const record = () =>
  fireEvent.click(screen.getByRole('button', { name: 'payments.recordPayment' }));
beforeEach(() => {
  vi.clearAllMocks();
  data.loading = false;
  data.create.mockReturnValue({ unwrap: async () => ({}) });
});
afterEach(cleanup);

it('allocates the tender to selected invoices in order, preserves its reference and resets only after success', async () => {
  render(<PaymentPage />);
  record();
  expect(screen.getAllByRole('alert').map((e) => e.textContent)).toEqual(
    expect.arrayContaining(['payments.invalidAmount', 'payments.selectCustomerError'])
  );
  expect(data.create).not.toHaveBeenCalled();
  edit('payments.selectCustomerLabel *', '9');
  expect(data.pending).toHaveBeenCalledWith('9');
  const checks = screen.getAllByRole('checkbox');
  checks.forEach((c) => fireEvent.click(c));
  edit('payments.totalPaymentAmountLabel *', '65');
  record();
  expect(data.create).not.toHaveBeenCalled();
  expect(screen.getByText('foundation.payments.allocationExceedsPayment')).toBeTruthy();
  fireEvent.click(screen.getByText('payments.autoAllocate'));
  expect(
    screen
      .getAllByLabelText('payments.allocatedAmountLabel')
      .map((el) => (el as HTMLInputElement).value)
  ).toEqual(['40', '25']);
  edit('payments.paymentModeLabel *', 'UPI');
  edit('payments.referenceNumberLabel', 'REF-123');
  record();
  await screen.findByText('payments.paymentRecorded');
  expect(data.create).toHaveBeenCalledOnce();
  expect(data.create).toHaveBeenCalledWith({
    customer_id: '9',
    amount: 65,
    payment_mode: 'UPI',
    reference_note: 'REF-123',
    idempotency_key: expect.any(String),
    invoice_allocations: [
      { invoice_id: '1', amount: 40 },
      { invoice_id: '2', amount: 25 },
    ],
  });
  expect((screen.getByLabelText('payments.selectCustomerLabel *') as HTMLSelectElement).value).toBe(
    ''
  );
  expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  fireEvent.click(screen.getByText('payments.paymentRecorded'));
  expect(screen.queryByText('payments.paymentRecorded')).toBeNull();
});

it('replays an unchanged failed payment with its original key and accepts a manually reduced allocation', async () => {
  data.create.mockReturnValueOnce({
    unwrap: async () => {
      throw { data: { message: 'Response lost' } };
    },
  });
  render(<PaymentPage />);
  edit('payments.selectCustomerLabel *', '9');
  const checks = screen.getAllByRole('checkbox');
  checks.forEach((c) => fireEvent.click(c));
  fireEvent.click(checks[1]);
  edit('payments.allocatedAmountLabel', '18');
  edit('payments.totalPaymentAmountLabel *', '20');
  edit('payments.paymentModeLabel *', 'CARD');
  record();
  fireEvent.click(await screen.findByText('Response lost'));
  const first = data.create.mock.calls[0][0];
  expect(first.invoice_allocations).toEqual([{ invoice_id: '1', amount: 18 }]);
  edit('payments.referenceNumberLabel', 'new-reference');
  record();
  fireEvent.click(await screen.findByText('payments.retryOriginalPayment'));
  expect(data.create).toHaveBeenCalledTimes(1);
  edit('payments.referenceNumberLabel', '');
  record();
  await waitFor(() => expect(data.create).toHaveBeenCalledTimes(2));
  expect(data.create.mock.calls[1][0]).toEqual(first);
  await screen.findByText('payments.paymentRecorded');
});

it('queries the server for customer matches outside the initial allocation list with a supported page size', async () => {
  render(<PaymentPage />);
  expect(customerQueries).toHaveBeenCalledWith({ skip: 0, take: 50, search: '' });
  fireEvent.change(screen.getByLabelText('Find customer'), { target: { value: 'Remote' } });
  await screen.findByRole('option', { name: /Remote shop/ });
  expect(customerQueries).toHaveBeenCalledWith({ skip: 0, take: 50, search: 'Remote' });
});
