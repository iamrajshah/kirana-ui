import React, { type PropsWithChildren } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { CustomerLedgerPage } from './CustomerLedgerPage';
const f = vi.hoisted(() => ({ get: vi.fn(), ledger: vi.fn(), push: vi.fn() }));
vi.mock('react-router', () => ({
  useParams: () => ({ id: 'c1' }),
  useHistory: () => ({ push: f.push }),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@core/api/customerApi', () => ({
  useGetCustomerByIdQuery: f.get,
  useGetCustomerLedgerQuery: f.ledger,
}));
vi.mock('@components', () => ({
  EmptyState: ({ message }: { message: string }) => <div>{message}</div>,
}));
vi.mock('@ionic/react', () => {
  const C = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    IonPage: C,
    IonContent: C,
    IonCard: C,
    IonCardHeader: C,
    IonCardTitle: C,
    IonCardContent: C,
    IonBackButton: () => null,
    IonHeader: C,
    IonToolbar: C,
    IonTitle: C,
    IonButtons: C,
    IonList: C,
    IonLabel: C,
    IonGrid: C,
    IonCol: C,
    IonRow: C,
    IonItem: ({ children, onClick }: PropsWithChildren<{ onClick?: () => void }>) => (
      <div onClick={onClick}>{children}</div>
    ),
    IonBadge: ({ color, children }: PropsWithChildren<{ color: string }>) => (
      <span data-color={color}>{children}</span>
    ),
  };
});
const entry = (type: string, amount: number, ref: string | null = null) => ({
  id: type + amount,
  entry_type: type,
  amount,
  reference_id: ref,
  description: type + ' entry ' + amount,
  created_at: '2026-12-01',
});
beforeEach(() => {
  vi.resetAllMocks();
  f.get.mockReturnValue({
    data: {
      data: {
        id: 'c1',
        name: 'Counter customer',
        phone: '9000000000',
        email: 'account@example.test',
      },
    },
  });
  f.ledger.mockReturnValue({});
});
afterEach(cleanup);
it('shows both sides of a customer ledger, absolute credit amounts, and opens the original bill only for an invoice reference', () => {
  const ledger = [
    entry('OPENING_BALANCE', 20),
    entry('INVOICE', 150, 'B100'),
    entry('ADJUSTMENT', 12),
    entry('UNCLASSIFIED', 5),
    entry('PAYMENT', -125, 'P5'),
    entry('CREDIT_NOTE', -25),
    entry('INVOICE', -100, 'B50'),
  ];
  f.ledger.mockReturnValue({
    data: { data: { ledger, summary: { totalDebit: 187, totalCredit: 250, balance: -63 } } },
  });
  render(<CustomerLedgerPage />);
  expect(f.get).toHaveBeenCalledWith('c1');
  expect(f.ledger).toHaveBeenCalledWith({ id: 'c1' });
  expect(screen.getByText('account@example.test')).toBeTruthy();
  expect(screen.getByText('OPENING BALANCE').getAttribute('data-color')).toBe('medium');
  expect(screen.getByText('PAYMENT').getAttribute('data-color')).toBe('success');
  expect(screen.getByText('CREDIT NOTE').getAttribute('data-color')).toBe('warning');
  expect(screen.getByText('ADJUSTMENT').getAttribute('data-color')).toBe('tertiary');
  expect(screen.getByText('UNCLASSIFIED').getAttribute('data-color')).toBe('medium');
  fireEvent.click(screen.getByText('PAYMENT entry -125'));
  expect(f.push).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('INVOICE entry 150'));
  fireEvent.click(screen.getByText('INVOICE entry -100'));
  expect(f.push.mock.calls).toEqual([['/invoices/B100'], ['/invoices/B50']]);
  expect(document.querySelector('.summary-value.balance.credit')?.textContent).toContain('63');
  expect(document.querySelector('.credit-amount')?.textContent).toContain('125');
});
it('distinguishes loading, missing customer, empty, and debit-only or credit-only histories without a summary', () => {
  f.get.mockReturnValueOnce({ isLoading: true });
  const view = render(<CustomerLedgerPage />);
  expect(screen.getByRole('status').textContent).toBe('common.loading');
  f.get.mockReturnValueOnce({});
  view.rerender(<CustomerLedgerPage />);
  expect(screen.getByText('customers.ledger.customerNotFound')).toBeTruthy();
  view.rerender(<CustomerLedgerPage />);
  expect(screen.getByText('customers.ledger.noTransactions')).toBeTruthy();
  f.ledger.mockReturnValue({ data: { data: { ledger: [entry('INVOICE', 20)] } } });
  view.rerender(<CustomerLedgerPage />);
  expect(screen.getByText('customers.ledger.noCreditEntries')).toBeTruthy();
  fireEvent.click(screen.getByText('INVOICE entry 20'));
  expect(f.push).not.toHaveBeenCalled();
  f.ledger.mockReturnValue({ data: { data: { ledger: [entry('PAYMENT', -10)] } } });
  view.rerender(<CustomerLedgerPage />);
  expect(screen.getByText('customers.ledger.noDebitEntries')).toBeTruthy();
});
