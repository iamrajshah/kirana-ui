import React, { type PropsWithChildren } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import SupplierLedgerPage from './SupplierLedgerPage';
const state = vi.hoisted(() => ({
  push: vi.fn(),
  warn: vi.fn(),
  notice: vi.fn(),
  error: vi.fn(),
  refetch: vi.fn(),
  payment: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  deactivate: vi.fn(),
  primary: vi.fn(),
  readable: true,
  loading: false,
  manage: true,
  balance: 300,
}));
const firm = {
  id: '4',
  code: 'LOCAL',
  display_name: 'Local firm',
  legal_name: 'Local firm',
  is_active: true,
};
const bank = { id: 'b1', bank_name: 'Fixture Bank', is_primary: true };
const supplier = {
  id: '8',
  name: 'Test supplier',
  phone: '9990000001',
  email: 's@example.test',
  address: 'Test address',
  is_active: true,
  default_purchase_firm_id: '4',
  balances_by_firm: [
    { firm_id: '4', balance: 300, firm },
    { firm_id: '5', balance: -100, firm: { ...firm, id: '5', is_active: false } },
  ],
};
const entries = [
  {
    id: 'a',
    ref_type: 'PURCHASE',
    ref_id: 'invoice-4',
    description: 'Goods purchased',
    credit: 400,
    debit: 0,
    firm,
    created_at: '2026-01-01',
  },
  {
    id: 'b',
    ref_type: 'PAYMENT',
    ref_id: 'payment-2',
    credit: 0,
    debit: 100,
    description: 'Cash paid',
    created_at: '2026-01-02',
  },
  { id: 'c', ref_type: 'OPENING', credit: 50, debit: 0, created_at: '2025-12-30' },
];
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-router', () => ({
  useParams: () => ({ id: '8' }),
  useHistory: () => ({ push: state.push }),
}));
vi.mock('../../core/hooks', () => ({ useAppSelector: () => ({ roles: ['OWNER'] }) }));
vi.mock('../../core/auth/authSlice', () => ({ selectCurrentUser: vi.fn() }));
vi.mock('../../core/permissions/permissions', () => ({ hasPermission: () => state.manage }));
vi.mock('@core/services/notificationService', () => ({
  default: { success: state.notice, warning: state.warn, handleApiError: state.error },
}));
vi.mock('@core/api/firmApi', () => ({
  useGetFirmsQuery: () => ({ data: { data: { firms: [firm] } } }),
}));
vi.mock('../../core/api/supplierApi', () => ({
  useGetSupplierByIdQuery: () => ({
    data: { data: state.readable ? supplier : null },
    isLoading: state.loading,
  }),
  useGetSupplierLedgerQuery: () => ({
    data: {
      data: { entries, summary: { balance: state.balance, totalCredit: 450, totalDebit: 100 } },
    },
    refetch: state.refetch,
  }),
  useGetBankAccountsQuery: () => ({ data: { data: [bank] } }),
  useMakeSupplierPaymentMutation: () => [state.payment, {}],
  useCreateBankAccountMutation: () => [state.create, {}],
  useUpdateBankAccountMutation: () => [state.update, {}],
  useDeleteBankAccountMutation: () => [state.deactivate],
  useSetPrimaryBankAccountMutation: () => [state.primary],
}));
vi.mock('../../components', () => ({
  Input: ({
    value,
    label,
    onChange,
  }: {
    value: string;
    label: string;
    onChange: (v: string) => void;
  }) => <input aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />,
  EmptyState: ({ message }: { message: string }) => <p>{message}</p>,
  Button: ({
    children,
    onClick,
    disabled,
  }: PropsWithChildren<{ onClick: () => void; disabled?: boolean }>) => (
    <button onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
}));
vi.mock('@components/SelectionControl', () => ({
  SelectionOption: ({ children, value }: PropsWithChildren<{ value: string }>) => (
    <option value={value}>{children}</option>
  ),
  SelectionControl: ({
    children,
    value,
    onIonChange,
    ...props
  }: PropsWithChildren<{
    value: string;
    onIonChange: (e: { detail: { value: string } }) => void;
    'aria-label'?: string;
  }>) => (
    <select
      aria-label={props['aria-label']}
      value={value}
      onChange={(e) => onIonChange({ detail: { value: e.target.value } })}
    >
      {children}
    </select>
  ),
}));
type BankAction = (b: typeof bank) => void;
vi.mock('./components', () => ({
  PrimaryBankAccountCard: ({
    onManageClick,
    onAddClick,
  }: {
    onManageClick: () => void;
    onAddClick: () => void;
  }) => (
    <>
      <button onClick={onManageClick}>Manage accounts</button>
      <button onClick={onAddClick}>Add account</button>
    </>
  ),
  BankAccountModal: ({
    isOpen,
    onClose,
    onAddClick,
    onEditClick,
    onDeleteClick,
    onSetPrimaryClick,
  }: {
    isOpen: boolean;
    onClose: () => void;
    onAddClick: () => void;
    onEditClick: BankAction;
    onDeleteClick: BankAction;
    onSetPrimaryClick: BankAction;
  }) =>
    isOpen ? (
      <section>
        <button onClick={onClose}>Close accounts</button>
        <button onClick={onAddClick}>New account</button>
        <button onClick={() => onEditClick(bank)}>Edit fixture</button>
        <button onClick={() => onDeleteClick(bank)}>Deactivate fixture</button>
        <button onClick={() => onSetPrimaryClick(bank)}>Set primary</button>
      </section>
    ) : null,
  BankAccountFormModal: ({
    isOpen,
    onSubmit,
    onClose,
  }: {
    isOpen: boolean;
    onSubmit: (value: { bank_name: string }) => void;
    onClose: () => void;
  }) =>
    isOpen ? (
      <section>
        <button onClick={() => onSubmit({ bank_name: 'Test bank' })}>Submit account</button>
        <button onClick={onClose}>Cancel account</button>
      </section>
    ) : null,
}));
vi.mock('@ionic/react', () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    IonPage: Box,
    IonHeader: Box,
    IonToolbar: Box,
    IonTitle: Box,
    IonContent: Box,
    IonButtons: Box,
    IonBackButton: () => null,
    IonCard: Box,
    IonCardHeader: Box,
    IonCardTitle: Box,
    IonCardContent: Box,
    IonList: Box,
    IonItem: ({
      children,
      button,
      onClick,
    }: PropsWithChildren<{ button?: boolean; onClick?: () => void }>) =>
      button ? <button onClick={onClick}>{children}</button> : <div>{children}</div>,
    IonLabel: Box,
    IonSpinner: () => <span role="progressbar" />,
    IonRefresher: Box,
    IonRefresherContent: Box,
    IonBadge: Box,
    IonFab: Box,
    IonFabButton: ({ onClick }: { onClick: () => void }) => (
      <button onClick={onClick}>Open payment</button>
    ),
    IonIcon: () => null,
    IonGrid: Box,
    IonRow: Box,
    IonCol: Box,
    IonModal: ({ isOpen, children }: PropsWithChildren<{ isOpen: boolean }>) =>
      isOpen ? <div role="dialog">{children}</div> : null,
    IonButton: ({
      children,
      onClick,
      disabled,
    }: PropsWithChildren<{ onClick?: () => void; disabled?: boolean }>) => (
      <button onClick={onClick} disabled={disabled}>
        {children}
      </button>
    ),
    IonAlert: ({
      isOpen,
      buttons,
    }: {
      isOpen: boolean;
      buttons: { text: string; handler: () => void }[];
    }) =>
      isOpen ? (
        <div role="alertdialog">
          {buttons.map((b) => (
            <button key={b.text} onClick={b.handler}>
              {b.text}
            </button>
          ))}
        </div>
      ) : null,
  };
});
beforeEach(() => {
  vi.clearAllMocks();
  state.manage = true;
  state.loading = false;
  state.readable = true;
  state.balance = 300;
  for (const fn of [state.payment, state.create, state.update, state.deactivate, state.primary])
    fn.mockReturnValue({ unwrap: async () => ({}) });
});
afterEach(cleanup);
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
it('shows a purchase reference and posts an exact, firm-bound supplier payment only after a valid amount is entered', async () => {
  render(<SupplierLedgerPage />);
  fireEvent.click(screen.getByRole('button', { name: /invoice-4/ }));
  expect(state.push).toHaveBeenCalledWith('/purchases/invoice-4');
  expect(screen.getByText('s@example.test', { exact: false })).toBeTruthy();
  click('Open payment');
  const dialog = within(screen.getByRole('dialog'));
  const amount = dialog.getByLabelText('suppliers.ledger.amount');
  fireEvent.change(amount, { target: { value: '301' } });
  click('suppliers.ledger.recordPayment');
  expect(state.warn).toHaveBeenCalledWith('suppliers.paymentExceedsFirmBalance');
  expect(state.payment).not.toHaveBeenCalled();
  click('suppliers.ledger.payFull');
  fireEvent.change(dialog.getByLabelText('suppliers.ledger.notesOptional'), {
    target: { value: 'Cash at counter' },
  });
  state.payment.mockReturnValueOnce({ unwrap: () => Promise.reject(new Error('receipt lost')) });
  click('suppliers.ledger.recordPayment');
  await waitFor(() => expect(state.error).toHaveBeenCalled());
  click('suppliers.ledger.recordPayment');
  await waitFor(() =>
    expect(state.notice).toHaveBeenCalledWith('suppliers.paymentRecordedSuccess')
  );
  expect(state.payment.mock.calls[0][0]).toEqual(state.payment.mock.calls[1][0]);
  expect(state.payment).toHaveBeenLastCalledWith(
    expect.objectContaining({ id: '8', firm_id: 4, amount: 300, description: 'Cash at counter' })
  );
});
it('keeps account forms and actions scoped to the selected supplier and reports mutation failures', async () => {
  render(<SupplierLedgerPage />);
  click('Add account');
  click('Submit account');
  await waitFor(() =>
    expect(state.create).toHaveBeenCalledWith({ supplierId: '8', bank_name: 'Test bank' })
  );
  await screen.findByText('Edit fixture');
  click('Edit fixture');
  click('Submit account');
  await waitFor(() =>
    expect(state.update).toHaveBeenCalledWith({
      supplierId: '8',
      bankAccountId: 'b1',
      bank_name: 'Test bank',
    })
  );
  await screen.findByText('Set primary');
  state.primary.mockReturnValueOnce({
    unwrap: () => Promise.reject(new Error('selection conflict')),
  });
  click('Set primary');
  await waitFor(() => expect(state.error).toHaveBeenCalled());
  click('Set primary');
  await waitFor(() => expect(state.notice).toHaveBeenCalledWith('suppliers.primaryAccountUpdated'));
  click('Deactivate fixture');
  const confirm = within(screen.getByRole('alertdialog'));
  fireEvent.click(confirm.getByRole('button', { name: 'common.cancel' }));
  expect(state.deactivate).not.toHaveBeenCalled();
  click('Deactivate fixture');
  const actions = within(screen.getByRole('alertdialog')).getAllByRole('button');
  fireEvent.click(actions[actions.length - 1]);
  await waitFor(() =>
    expect(state.deactivate).toHaveBeenCalledWith({ supplierId: '8', bankAccountId: 'b1' })
  );
});
it('handles an absent supplier, a pending load and a negative firm balance', () => {
  state.readable = false;
  state.loading = true;
  const page = render(<SupplierLedgerPage />);
  expect(screen.getByRole('progressbar')).toBeTruthy();
  state.loading = false;
  page.rerender(<SupplierLedgerPage />);
  expect(screen.getByText('suppliers.ledger.supplierNotFound')).toBeTruthy();
  state.readable = true;
  state.manage = false;
  state.balance = -80;
  page.rerender(<SupplierLedgerPage />);
  expect(screen.getAllByText(/suppliers.ledger.advance/).length).toBeGreaterThan(0);
  expect(screen.queryByRole('button', { name: 'Open payment' })).toBeNull();
});

it('cancels bank account edits without changing supplier details and retains the form when saving fails', async () => {
  render(<SupplierLedgerPage />);
  click('Manage accounts');
  click('Close accounts');
  expect(screen.queryByText('Submit account')).toBeNull();
  click('Manage accounts');
  click('Edit fixture');
  click('Cancel account');
  expect(state.update).not.toHaveBeenCalled();
  click('Add account');
  state.create.mockReturnValueOnce({ unwrap: () => Promise.reject(new Error('Connection lost')) });
  click('Submit account');
  await waitFor(() => expect(state.error).toHaveBeenCalled());
  expect(screen.getByRole('button', { name: 'Submit account' })).toBeTruthy();
  click('Submit account');
  await screen.findByText('Close accounts');
  click('Deactivate fixture');
  let dialog = within(screen.getByRole('alertdialog'));
  state.deactivate.mockReturnValueOnce({ unwrap: () => Promise.reject(new Error('Retry later')) });
  const confirm = dialog.getAllByRole('button').at(-1)!;
  fireEvent.click(confirm);
  await waitFor(() => expect(state.deactivate).toHaveBeenCalledTimes(1));
  dialog = within(screen.getByRole('alertdialog'));
  fireEvent.click(dialog.getByRole('button', { name: 'common.cancel' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

it('clears the previous payment amount when the firm is picked and records the selected payment mode', async () => {
  render(<SupplierLedgerPage />);
  click('Open payment');
  const dialog = within(screen.getByRole('dialog'));
  const amount = dialog.getByLabelText('suppliers.ledger.amount') as HTMLInputElement;
  fireEvent.change(amount, { target: { value: '90' } });
  const firm = dialog.getByLabelText('suppliers.paymentFirm');
  fireEvent.change(firm, { target: { value: '4' } });
  expect(amount.value).toBe('');
  const mode = dialog.getAllByRole('combobox').find((el) => el !== firm)!;
  fireEvent.change(mode, { target: { value: 'BANK' } });
  fireEvent.change(amount, { target: { value: '18.50' } });
  click('suppliers.ledger.recordPayment');
  await waitFor(() =>
    expect(state.payment).toHaveBeenCalledWith(
      expect.objectContaining({ id: '8', firm_id: 4, amount: 18.5, payment_mode: 'BANK' })
    )
  );
});
