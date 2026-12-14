import React, { type PropsWithChildren } from 'react';
import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { ReportsPage } from './ReportsPage';
type Payload = {
  data: unknown;
  summary?: Record<string, number>;
  meta?: { page: number; limit: number; total: number };
  pagination?: { page: number; limit: number; total: number; totalPages: number };
};
const api = vi.hoisted(() => ({
  reports: {} as Record<string, Payload[]>,
  loading: '',
  error: '',
  refetch: vi.fn(),
  print: vi.fn(),
  notify: vi.fn(),
  push: vi.fn(),
  complete: vi.fn(),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-router-dom', () => ({ useHistory: () => ({ push: api.push }) }));
vi.mock('./reportPrint', () => ({ printReport: api.print }));
vi.mock('@core/services/notificationService', () => ({ default: { handleApiError: api.notify } }));
vi.mock('@components/Navbar', () => ({ Navbar: () => null }));
vi.mock('@components', () => ({
  Loading: () => <span role="progressbar" />,
  EmptyState: ({ message }: { message: string }) => <p>{message}</p>,
}));
vi.mock('@components/SelectionControl', () => ({
  SelectionControl: ({ children }: PropsWithChildren) => (
    <select aria-label="Report controls">{children}</select>
  ),
  SelectionOption: ({ children, value }: PropsWithChildren<{ value: string }>) => (
    <option value={value}>{children}</option>
  ),
}));
vi.mock('@core/hooks', () => ({
  useAppSelector: (selector: (v: unknown) => unknown) =>
    selector({ auth: { user: { roles: ['OWNER'] }, sessionContext: null } }),
}));
vi.mock('@core/auth/authSlice', () => ({
  selectCurrentUser: () => ({ roles: ['OWNER'] }),
  selectCommercialAccess: () => ({ planCode: 'DEMO' }),
}));
vi.mock('@core/commercial/commercialAccess', () => ({ canUseCommercialFeature: () => true }));
vi.mock('@core/api/firmApi', () => ({
  useGetFirmsQuery: () => ({ data: { data: { firms: [] } } }),
}));
vi.mock('@core/api/reportsApi', () => {
  const hook = (name: string) => (args?: { page?: number }, options?: { skip?: boolean }) => ({
    data: options?.skip ? undefined : api.reports[name]?.[(args?.page ?? 1) - 1],
    currentData: options?.skip ? undefined : api.reports[name]?.[(args?.page ?? 1) - 1],
    isFetching: api.loading === name,
    isError: api.error === name,
    refetch: api.refetch,
  });
  return {
    useGetSalesReportQuery: hook('sales'),
    useGetOutstandingCustomersQuery: hook('customers'),
    useGetInventorySummaryQuery: hook('inventory'),
    useGetDailyCashbookQuery: hook('cashbook'),
    useGetProfitLossQuery: hook('profit'),
    useGetTopSellingQuery: hook('selling'),
    useGetSupplierOutstandingQuery: hook('outstanding'),
    useGetPurchaseRegisterQuery: hook('purchases'),
    useGetTopPayablesQuery: hook('payables'),
    useGetSupplierLedgerSummaryQuery: hook('ledger'),
    useGetPurchaseTrendQuery: hook('trends'),
  };
});
vi.mock('@ionic/react', () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    IonContent: Box,
    IonPage: Box,
    IonCard: Box,
    IonCardHeader: Box,
    IonCardTitle: Box,
    IonCardContent: Box,
    IonList: Box,
    IonItem: Box,
    IonLabel: Box,
    IonBadge: Box,
    IonIcon: () => null,
    IonInfiniteScrollContent: () => null,
    IonButton: ({
      children,
      onClick,
      disabled,
    }: PropsWithChildren<{ onClick: () => void; disabled?: boolean }>) => (
      <button onClick={onClick} disabled={disabled}>
        {children}
      </button>
    ),
    IonInfiniteScroll: ({
      onIonInfinite,
      disabled,
    }: {
      onIonInfinite: (e: unknown) => void;
      disabled: boolean;
    }) => (
      <button
        disabled={disabled}
        onClick={() => onIonInfinite({ target: { complete: api.complete } })}
      >
        Load next records
      </button>
    ),
  };
});
const row = {
  id: '3',
  variant_id: 'v',
  name: 'Supplier One',
  supplier_id: '3',
  supplier_name: 'Supplier One',
  product_name: 'Packing rice',
  sku: 'Rice SKU',
  total_sold: 8,
  total_revenue: 240,
  phone: '9000000099',
  total_invoices: 2,
  latest_invoice_date: '2026-01-03',
  last_transaction_date: '2026-01-04',
  outstanding_balance: 500,
  balance: 500,
  total_credit: 500,
  total_debit: 0,
};
const list = (key: string) =>
  within(screen.getByRole('navigation')).getByRole('button', { name: 'reports.' + key });
beforeEach(() => {
  vi.clearAllMocks();
  api.loading = '';
  api.error = '';
  api.reports = {
    customers: [
      {
        data: {
          customers: [
            {
              id: '1',
              name: 'Sample customer',
              email: 'fixture@example.test',
              outstanding_balance: 210,
            },
          ],
          summary: { total_outstanding: 210 },
        },
      },
    ],
    cashbook: [
      {
        data: {
          breakdown: [{ payment_mode: 'UPI', total_amount: 110, transaction_count: 2 }],
          summary: { total_collection: 110 },
        },
      },
    ],
    profit: [
      {
        data: {
          revenue: { gross_revenue: 550, gst_collected: 10, net_revenue: 540 },
          collections: { total_payments: 250, outstanding_amount: 300, collection_efficiency: 45 },
          summary: { cash_in_hand: 200, receivables: 350 },
        },
      },
    ],
    selling: [{ data: { products: [row] } }],
    payables: [{ data: [row] }],
    trends: [
      {
        data: [
          {
            month: 'August',
            year: 2026,
            purchase_count: 2,
            avg_purchase_value: 350,
            total_amount: 700,
          },
        ],
      },
    ],
    ledger: [
      { data: [row], meta: { page: 1, limit: 1, total: 2 } },
      {
        data: [
          {
            ...row,
            supplier_id: '4',
            supplier_name: 'Supplier Two',
            total_credit: 0,
            total_debit: 150,
            balance: -150,
          },
        ],
        meta: { page: 2, limit: 1, total: 2 },
      },
    ],
    outstanding: [
      { data: [row], pagination: { page: 1, limit: 1, total: 2, totalPages: 2 } },
      {
        data: [{ ...row, id: '4', name: 'Supplier Two' }],
        pagination: { page: 2, limit: 1, total: 2, totalPages: 2 },
      },
    ],
  };
});
afterEach(cleanup);
it.each([
  ['outstandingCustomers', 'fixture@example.test'],
  ['dailyCashbook', 'UPI'],
  ['profitAndLoss', '45%'],
  ['topSellingProducts', 'Packing rice'],
  ['topPayablesReport', 'Supplier One'],
  ['purchaseTrendReport', 'August 2026'],
])('renders populated %s data from the configured report endpoint', async (report, expected) => {
  render(<ReportsPage />);
  fireEvent.click(list(report));
  expect(await screen.findByText(expected)).toBeTruthy();
  expect(screen.getByText('commercial.demoDocumentMarker')).toBeTruthy();
});
it.each([
  ['supplierLedgerSummary', 'ledger'],
  ['supplierOutstandingReport', 'outstanding'],
])('shows the next page of %s without dropping existing suppliers', async (report, key) => {
  render(<ReportsPage />);
  fireEvent.click(list(report));
  expect(await screen.findByText('Supplier One')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Load next records' }));
  expect(await screen.findByText('Supplier Two')).toBeTruthy();
  expect(screen.getByText('Supplier One')).toBeTruthy();
  expect(api.complete).toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Load next records' }).hasAttribute('disabled')).toBe(
    true
  );
  expect(api.reports[key]).toHaveLength(2);
});
it('presents a printer failure and retries an unavailable report without discarding the selected report', async () => {
  api.error = 'profit';
  render(<ReportsPage />);
  fireEvent.click(list('profitAndLoss'));
  expect(screen.getByText('reports.loadFailed')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
  expect(api.refetch).toHaveBeenCalledOnce();
  fireEvent.click(list('dailyCashbook'));
  api.print.mockRejectedValueOnce(new Error('Printer unavailable'));
  fireEvent.click(screen.getByRole('button', { name: 'reports.printReport' }));
  await waitFor(() => expect(api.notify).toHaveBeenCalled());
  expect(api.print.mock.calls[0][0]).toBe('reports.dailyCashbook');
  fireEvent.click(screen.getByRole('button', { name: 'gstReports.title' }));
  expect(api.push).toHaveBeenCalled();
});
it.each([
  ['profitAndLoss', 'profit'],
  ['outstandingCustomers', 'customers'],
  ['dailyCashbook', 'cashbook'],
  ['topSellingProducts', 'selling'],
  ['topPayablesReport', 'payables'],
  ['purchaseTrendReport', 'trends'],
])('keeps print disabled while %s is loading', (report, key) => {
  api.loading = key;
  render(<ReportsPage />);
  fireEvent.click(list(report));
  expect(screen.getByRole('progressbar')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'reports.printReport' }).hasAttribute('disabled')).toBe(
    true
  );
});

it.each([
  ['outstandingCustomers', 'reports.noOutstandingBalances'],
  ['dailyCashbook', 'reports.noCashbookData'],
  ['profitAndLoss', 'reports.noProfitLossData'],
  ['topSellingProducts', 'reports.noSalesData'],
  ['topPayablesReport', 'reports.noPayablesFound'],
  ['purchaseTrendReport', 'reports.noTrendData'],
  ['purchaseRegisterReport', 'reports.noPurchasesFound'],
  ['supplierOutstandingReport', 'reports.noOutstandingSuppliers'],
  ['supplierLedgerSummary', 'reports.noLedgerData'],
])('describes the empty %s report without retaining the previous report', (report, message) => {
  api.reports = {};
  render(<ReportsPage />);
  fireEvent.click(list(report));
  expect(screen.getByText(message)).toBeTruthy();
});

it.each([
  ['salesReport', 'sales'],
  ['inventorySummaryReport', 'inventory'],
  ['purchaseRegisterReport', 'purchases'],
  ['supplierOutstandingReport', 'outstanding'],
  ['supplierLedgerSummary', 'ledger'],
])('holds print during the first page of %s', (report, key) => {
  api.loading = key;
  render(<ReportsPage />);
  fireEvent.click(list(report));
  expect(screen.getByRole('progressbar')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'reports.printReport' }).hasAttribute('disabled')).toBe(
    true
  );
});

it('computes cashbook and outstanding totals for legacy day reports without a summary', () => {
  api.reports.customers = [
    {
      data: [
        { id: '8', name: 'Monthly buyer', outstanding_balance: 220 },
        { id: '9', name: 'Cleared buyer', outstanding_balance: 0 },
      ],
    },
  ];
  api.reports.cashbook = [
    {
      data: {
        breakdown: [
          { payment_mode: 'UPI', total_amount: 50, transaction_count: 2 },
          { payment_mode: 'CASH', total_amount: 0, transaction_count: 0 },
        ],
      },
    },
  ];
  api.reports.profit = [{ data: {} }];
  render(<ReportsPage />);
  fireEvent.click(list('outstandingCustomers'));
  expect(screen.getByText(/reports.totalOutstanding ₹220/)).toBeTruthy();
  fireEvent.click(list('dailyCashbook'));
  expect(screen.getAllByText('₹50').length).toBeGreaterThan(0);
  expect(screen.getByText(/reports.totalTransactions 2/)).toBeTruthy();
  fireEvent.click(list('profitAndLoss'));
  expect(screen.getByText('0%')).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/NaN|undefined/);
});

it('refreshes the current supplier page without duplicating its rows or carried balance', async () => {
  const view = render(<ReportsPage />);
  fireEvent.click(list('supplierOutstandingReport'));
  await screen.findByText('Supplier One');
  fireEvent.click(screen.getByRole('button', { name: 'Load next records' }));
  await screen.findByText('Supplier Two');
  api.reports.outstanding[1] = {
    ...api.reports.outstanding[1],
    data: [{ ...row, id: '4', name: 'Revised supplier', outstanding_balance: 300 }],
  };
  view.rerender(<ReportsPage />);
  expect(screen.queryByText('Supplier Two')).toBeNull();
  expect(screen.getAllByText('Revised supplier')).toHaveLength(1);
  expect(screen.getAllByText('Supplier One')).toHaveLength(1);
  expect(screen.getByText('₹800')).toBeTruthy();
  fireEvent.click(list('dailyCashbook'));
  fireEvent.click(list('supplierOutstandingReport'));
  expect(screen.getByText('Supplier One')).toBeTruthy();
  expect(screen.queryByText('Revised supplier')).toBeNull();
});

it('retains purchase page one on scroll and uses historical summary names without double-counting', async () => {
  const purchase = {
    id: '1',
    invoice_number: 'PUR-1',
    supplier_name: 'Trade supplier',
    supplier_phone: '',
    invoice_date: '2026-11-03',
    item_count: 2,
    status: 'PARTIAL',
    total_amount: 120,
    pending_amount: 20,
  };
  api.reports.purchases = [
    {
      data: [purchase],
      summary: { total_count: 2, total_pending: 20, total_paid: 0, total_amount: 0 },
      pagination: { page: 1, totalPages: 2, total: 2, limit: 1 },
    },
    {
      data: [{ ...purchase, id: '2', invoice_number: 'PUR-2', status: 'PAID', pending_amount: 0 }],
      summary: {},
      pagination: { page: 2, totalPages: 2, total: 2, limit: 1 },
    },
  ];
  render(<ReportsPage />);
  fireEvent.click(list('purchaseRegisterReport'));
  await screen.findByText('PUR-1');
  expect(screen.getByText('PARTIAL')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Load next records' }));
  await screen.findByText('PUR-2');
  expect(screen.getByText('PUR-1')).toBeTruthy();
  expect(screen.getByText('PAID')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Load next records' }).hasAttribute('disabled')).toBe(
    true
  );
});

it('accounts for each supplier in the legacy first page before a count is available', () => {
  api.reports.outstanding = [{ data: [row] }];
  api.reports.payables = [
    {
      data: Array.from({ length: 4 }, (_, i) => ({ ...row, id: String(i), name: 'Supplier ' + i })),
    },
  ];
  render(<ReportsPage />);
  fireEvent.click(list('supplierOutstandingReport'));
  expect(
    screen.getByText('reports.totalSuppliersWithOutstanding').nextElementSibling?.textContent
  ).toBe('1');
  fireEvent.click(list('topPayablesReport'));
  expect(screen.getByText('Supplier 3')).toBeTruthy();
});
