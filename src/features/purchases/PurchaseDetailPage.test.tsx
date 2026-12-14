import type { PropsWithChildren } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import PurchaseDetailPage from './PurchaseDetailPage';

const state = vi.hoisted(() => ({ id: '101', query: vi.fn() }));
vi.mock('react-router-dom', () => ({ useParams: () => ({ id: state.id }) }));
vi.mock('@core/api/purchaseApi', () => ({
  useGetPurchaseByIdQuery: (id: string, opts: unknown) => state.query(id, opts),
}));
vi.mock('@components/Navbar', () => ({ Navbar: () => null }));
vi.mock('@components', () => ({
  EmptyState: ({ message }: { message: string }) => <p>{message}</p>,
}));
vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (key: string, params?: { quantity: number; factor: number }) =>
      params ? `${params.quantity} units at ${params.factor}/box` : key,
  }),
}));
vi.mock('@ionic/react', () => {
  const Block = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    IonPage: Block,
    IonContent: Block,
    IonCard: Block,
    IonCardContent: Block,
    IonCardHeader: Block,
    IonCardTitle: Block,
    IonList: Block,
    IonItem: Block,
    IonLabel: Block,
    IonGrid: Block,
    IonRow: Block,
    IonCol: Block,
    IonSpinner: () => <div role="progressbar" />,
    IonBadge: ({ children, color }: PropsWithChildren<{ color: string }>) => (
      <span data-color={color}>{children}</span>
    ),
  };
});
const purchase = {
  invoice_number: 'SUP-101',
  invoice_date: '2026-12-01',
  created_at: '2026-11-30',
  status: 'PARTIAL',
  total_amount: 750,
  paid_amount: 250,
  firm: { display_name: 'Coastal Branch', legal_name: 'Coastal Ltd', code: 'E' },
  food_licence: {
    label: 'Stored licence',
    licence_number: '12345678901234',
    holder_name: 'Issued holder',
    premises_address: 'Old premises',
  },
  supplier: { name: 'Coastal Foods', phone: '9876543210' },
  items: [
    {
      product_name: 'Oil cases',
      sku: 'OIL',
      brand: 'Coastal',
      size: '1 L',
      units_per_purchase_unit: 10,
      purchase_unit_quantity: 2,
      purchase_unit_label: 'Box',
      purchase_unit_price: 300,
      quantity: 20,
      purchase_price: 30,
    },
    { product_name: 'Rice', size: '5 kg', quantity: 3, purchase_price: 50 },
    { brand: 'Generic', quantity: 1, purchase_price: 0 },
  ],
};
afterEach(() => {
  cleanup();
  state.query.mockReset();
  state.id = '101';
});
it('presents the issued firm/licence, case conversion, individual units and remaining supplier balance', () => {
  state.query.mockReturnValue({ currentData: { data: purchase }, isFetching: false });
  const { container } = render(<PurchaseDetailPage />);
  for (const label of [
    'Coastal Branch',
    'Stored licence',
    '12345678901234',
    'Issued holder',
    'Old premises',
    'Coastal Foods',
    '9876543210',
    '2 Box',
    '20 units at 10/box',
    'Rice',
    'invoiceDetail.unknownProduct',
  ]) {
    expect(container.textContent).toContain(label);
  }
  for (const value of [600, 150, 750, 250, 500])
    expect(container.textContent).toContain(`₹${value}`);
  expect(screen.getByText('PARTIAL').getAttribute('data-color')).toBe('warning');
});
it('never shows the previous supplier invoice while a new purchase is loading or is missing', () => {
  state.query.mockReturnValue({ data: { data: purchase }, currentData: { data: purchase } });
  const view = render(<PurchaseDetailPage />);
  expect(screen.getByText('Coastal Foods')).toBeTruthy();
  state.id = '202';
  state.query.mockReturnValue({
    data: { data: purchase },
    currentData: undefined,
    isFetching: true,
  });
  view.rerender(<PurchaseDetailPage />);
  expect(screen.getByRole('progressbar')).toBeTruthy();
  expect(screen.queryByText('Coastal Foods')).toBeNull();
  state.query.mockReturnValue({
    data: { data: purchase },
    error: { status: 404 },
    isFetching: false,
  });
  view.rerender(<PurchaseDetailPage />);
  expect(screen.getByText('purchases.purchaseNotFound')).toBeTruthy();
  state.id = 'create';
  view.rerender(<PurchaseDetailPage />);
  expect(state.query).toHaveBeenLastCalledWith('create', { skip: true });
});
it.each([
  ['PAID', 'success'],
  ['UNPAID', 'danger'],
  ['CANCELLED', 'medium'],
])('supports %s historical bills without optional supplier or line snapshots', (status, color) => {
  state.query.mockReturnValue({
    currentData: {
      data: {
        ...purchase,
        invoice_date: null,
        items: [],
        supplier: null,
        food_licence: null,
        firm: null,
        status,
      },
    },
    isFetching: true,
  });
  render(<PurchaseDetailPage />);
  expect(screen.getByText(status).getAttribute('data-color')).toBe(color);
  expect(screen.getByText('invoiceDetail.noItemsFound')).toBeTruthy();
  expect(screen.queryByText('purchases.supplierInformation')).toBeNull();
  expect(screen.queryByRole('progressbar')).toBeNull();
});
