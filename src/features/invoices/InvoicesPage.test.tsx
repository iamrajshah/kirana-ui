import React, { type PropsWithChildren } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { InvoicesPage } from './InvoicesPage';

const query = vi.hoisted(() => ({
  data: undefined as unknown,
  pages: new Map<number, unknown>(),
  requested: vi.fn(),
  isLoading: false,
  isError: false,
  refetch: vi.fn(),
  complete: vi.fn(),
}));
const push = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));
vi.mock('react-router-dom', () => ({ useHistory: () => ({ push }) }));
vi.mock('@core/api/invoiceApi', () => ({
  useGetInvoicesQuery: ({ skip }: { skip: number }) => {
    query.requested(skip);
    return {
      ...query,
      currentData: query.pages.size ? query.pages.get(skip) : query.data,
      isFetching: false,
    };
  },
}));
vi.mock('@components/Navbar', () => ({ Navbar: () => null }));
vi.mock('@components', () => ({
  SearchBar: ({ value, onChange }: { value: string; onChange: (value: string) => void }) => (
    <input aria-label="search" value={value} onChange={(event) => onChange(event.target.value)} />
  ),
  Button: ({ children, onClick }: PropsWithChildren<{ onClick?: () => void }>) => (
    <button onClick={onClick}>{children}</button>
  ),
  EmptyState: ({ message }: { message: string }) => <div>{message}</div>,
  Loading: () => <div>loading</div>,
}));
vi.mock('@ionic/react', () => {
  const Container = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    IonPage: Container,
    IonContent: Container,
    IonList: Container,
    IonBadge: Container,
    IonCard: ({ children, onClick }: PropsWithChildren<{ onClick?: () => void }>) => (
      <button onClick={onClick}>{children}</button>
    ),
    IonCardContent: Container,
    IonIcon: Container,
    IonInfiniteScroll: ({
      disabled,
      onIonInfinite,
    }: {
      disabled: boolean;
      onIonInfinite: (event: unknown) => void;
    }) => (
      <button
        disabled={disabled}
        onClick={() => onIonInfinite({ target: { complete: query.complete } })}
      >
        scroll
      </button>
    ),
    IonInfiniteScrollContent: Container,
    IonSegment: ({
      onIonChange,
      children,
    }: PropsWithChildren<{ onIonChange: (event: { detail: { value: string } }) => void }>) => (
      <div>
        {children}
        <button onClick={() => onIonChange({ detail: { value: 'PAID' } })}>paid only</button>
      </div>
    ),
    IonSegmentButton: Container,
    IonLabel: Container,
  };
});

beforeEach(() => {
  query.data = undefined;
  query.pages.clear();
  query.requested.mockClear();
  query.complete.mockReset();
  query.isError = false;
  query.isLoading = false;
  query.refetch.mockClear();
  push.mockClear();
});
afterEach(cleanup);

it('offers a retry when invoices cannot be loaded', () => {
  query.isError = true;
  render(<InvoicesPage />);
  expect(screen.getByText('invoices.loadError')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
  expect(query.refetch).toHaveBeenCalledTimes(1);
});

it('keeps invoice drill-down from a readable record', () => {
  query.data = {
    data: [
      {
        id: 'invoice-1',
        invoice_number: 'INV-101',
        created_at: '2026-10-12T09:00:00Z',
        status: 'UNPAID',
        total_amount: 150,
        paid_amount: 0,
        customer: { name: 'Asha Stores', phone: '9876543210' },
      },
    ],
    pagination: { total: 1 },
  };
  render(<InvoicesPage />);
  fireEvent.click(screen.getByRole('button', { name: /INV-101/ }));
  expect(push).toHaveBeenCalledWith('/invoices/invoice-1');
});

const invoice = (index: number, status = 'DRAFT') => ({
  id: String(index),
  invoice_number: 'INV-' + index,
  status,
  created_at: '2026-10-12T09:00:00Z',
  total_amount: 100,
  paid_amount: status === 'PAID' ? 100 : 30,
});
const firstPage = () => ({
  data: Array.from({ length: 50 }, (_, index) => invoice(index)),
  pagination: { skip: 0, take: 50, total: 51 },
});

it.each(['number', 'status'])('finds an invoice outside the first page by %s', (filter) => {
  query.pages.set(0, firstPage());
  query.pages.set(50, {
    data: [invoice(50, 'PAID')],
    pagination: { skip: 50, take: 50, total: 51 },
  });
  render(<InvoicesPage />);
  if (filter === 'number')
    fireEvent.change(screen.getByLabelText('search'), { target: { value: 'INV-50' } });
  else fireEvent.click(screen.getByRole('button', { name: 'paid only' }));
  expect(screen.getByText('invoices.noInvoicesSearch')).toBeTruthy();
  expect(query.requested).not.toHaveBeenCalledWith(50);
  fireEvent.click(screen.getByRole('button', { name: 'common.next' }));
  expect(screen.getByText('invoices.paidCheck')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /INV-50/ }));
  expect(push).toHaveBeenCalledWith('/invoices/50');
  expect(screen.queryByRole('button', { name: 'common.next' })).toBeNull();
});

it('retains previous invoices when the next page fails and retries the same offset', () => {
  query.pages.set(0, firstPage());
  const view = render(<InvoicesPage />);
  fireEvent.click(screen.getByRole('button', { name: 'scroll' }));
  expect(query.requested).toHaveBeenLastCalledWith(50);
  query.isError = true;
  view.rerender(<InvoicesPage />);
  expect(query.complete).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
  expect(query.refetch).toHaveBeenCalledOnce();
  expect(screen.getByText('INV-0')).toBeTruthy();
  query.isError = false;
  query.pages.set(50, {
    data: [invoice(49), invoice(50, 'PARTIAL')],
    pagination: { skip: 50, take: 50, total: 51 },
  });
  view.rerender(<InvoicesPage />);
  expect(screen.getAllByText('INV-49')).toHaveLength(1);
  expect(screen.getByText('INV-50')).toBeTruthy();
  expect(screen.getByText(/invoices.due/)).toBeTruthy();
});

it('shows loading and the unfiltered empty state separately', () => {
  query.isLoading = true;
  const view = render(<InvoicesPage />);
  expect(screen.getByText('loading')).toBeTruthy();
  query.isLoading = false;
  view.rerender(<InvoicesPage />);
  expect(screen.getByText('invoices.noInvoicesFound')).toBeTruthy();
});
