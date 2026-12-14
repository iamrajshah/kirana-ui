import React, { type PropsWithChildren } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import StorefrontOrdersPage from './StorefrontOrdersPage';

const state = vi.hoisted(() => ({
  search: '',
  deviceWrite: true,
  ordersFailed: false,
  offersFailed: false,
  ordersLoading: false,
  offersLoading: false,
  updateStatus: vi.fn(),
  complete: vi.fn(),
  offers: [] as Array<Record<string, unknown>>,
  createOffer: vi.fn(),
  updateOffer: vi.fn(),
  deleteOffer: vi.fn(),
  refetchOrders: vi.fn(),
  refetchOffers: vi.fn(),
  push: vi.fn(),
  orders: [] as Array<Record<string, unknown>>,
}));

vi.mock('@core/commercial/useDeviceWriteAccess', () => ({
  useDeviceWriteAccess: () => state.deviceWrite,
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-router-dom', () => ({
  useHistory: () => ({ push: state.push }),
  useLocation: () => ({ search: state.search }),
}));
vi.mock('@core/hooks', () => ({
  useAppSelector: () => ({ tenant: { id: '2', name: 'Kirana Demo Store' } }),
}));
vi.mock('@core/auth/authSlice', () => ({ selectCurrentUser: vi.fn() }));
vi.mock('@components/Navbar', () => ({ Navbar: () => null }));
vi.mock('@components', () => ({
  EmptyState: ({ message }: { message: string }) => <p>{message}</p>,
  Loading: () => <p>loading</p>,
}));
vi.mock('@core/api/productApi', () => ({
  useGetProductByIdQuery: (id: string) =>
    id === '42' ? { currentData: { data: { id: '42', name: 'Near-expiry tea' } } } : {},
  useGetProductsQuery: () => ({ data: { data: [{ id: 'product-1', name: 'Tea' }] } }),
}));
vi.mock('@core/api/storefrontOrderApi', () => ({
  useGetIncomingStorefrontOrdersQuery: () => ({
    data: { data: state.orders },
    isLoading: state.ordersLoading,
    isError: state.ordersFailed,
    refetch: state.refetchOrders,
  }),
  useGetStorefrontOffersQuery: () => ({
    data: {
      data: state.offers,
    },
    isLoading: state.offersLoading,
    isError: state.offersFailed,
    refetch: state.refetchOffers,
  }),
  useUpdateStorefrontOrderStatusMutation: () => [state.updateStatus, { isLoading: false }],
  useCreateStorefrontOfferMutation: () => [state.createOffer, { isLoading: false }],
  useUpdateStorefrontOfferMutation: () => [state.updateOffer],
  useDeleteStorefrontOfferMutation: () => [state.deleteOffer],
}));
vi.mock('@ionic/react', () => {
  const Container = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    IonPage: Container,
    IonContent: Container,
    IonCard: Container,
    IonCardContent: Container,
    IonChip: Container,
    IonLabel: Container,
    IonSegmentButton: Container,
    IonRefresher: ({ onIonRefresh }: { onIonRefresh: (event: unknown) => void }) => (
      <button onClick={() => onIonRefresh({ detail: { complete: state.complete } })}>
        refresh
      </button>
    ),
    IonRefresherContent: Container,
    IonSegment: ({
      children,
      onIonChange,
    }: PropsWithChildren<{ onIonChange: (event: { detail: { value: string } }) => void }>) => (
      <div>
        <button onClick={() => onIonChange({ detail: { value: 'offers' } })}>show-offers</button>
        {children}
      </div>
    ),
    IonInput: ({
      label,
      value,
      onIonInput,
    }: {
      label: string;
      value: string;
      onIonInput: (event: { detail: { value: string } }) => void;
    }) => (
      <input
        aria-label={label}
        value={value}
        onChange={(event) => onIonInput({ detail: { value: event.target.value } })}
      />
    ),
    IonTextarea: ({
      label,
      value,
      onIonInput,
    }: {
      label: string;
      value: string;
      onIonInput: (event: { detail: { value: string } }) => void;
    }) => (
      <textarea
        aria-label={label}
        value={value}
        onChange={(event) => onIonInput({ detail: { value: event.target.value } })}
      />
    ),
    IonToggle: ({
      children,
      checked,
      onIonChange,
    }: PropsWithChildren<{
      checked: boolean;
      onIonChange: (event: { detail: { checked: boolean } }) => void;
    }>) => (
      <label>
        {children}
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => onIonChange({ detail: { checked: event.target.checked } })}
        />
      </label>
    ),
    IonButton: ({
      children,
      onClick,
      type,
      disabled,
    }: PropsWithChildren<{ onClick?: () => void; type?: 'submit'; disabled?: boolean }>) => (
      <button type={type} disabled={disabled} onClick={onClick}>
        {children}
      </button>
    ),
  };
});

beforeEach(() => {
  state.createOffer.mockReset();
  state.createOffer.mockReturnValue({ unwrap: () => Promise.resolve() });
  state.updateOffer.mockReset();
  state.deleteOffer.mockReset();
  state.push.mockReset();
  state.orders = [];
  state.offers = [
    { id: 'offer-1', title: 'Tea-time offer', is_active: true, product: { name: 'Tea' } },
  ];
  state.deviceWrite = true;
  state.ordersFailed = false;
  state.offersFailed = false;
  state.ordersLoading = false;
  state.offersLoading = false;
  state.updateStatus.mockReset().mockReturnValue({ unwrap: () => Promise.resolve() });
  state.updateOffer.mockReturnValue({ unwrap: () => Promise.resolve() });
  state.deleteOffer.mockReturnValue({ unwrap: () => Promise.resolve() });
  state.complete.mockReset();
  state.refetchOrders.mockReset();
  state.refetchOffers.mockReset();
  Reflect.deleteProperty(navigator, 'share');
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
});
afterEach(cleanup);

it('lets a shop publish and manage customer storefront offers', async () => {
  render(<StorefrontOrdersPage />);
  fireEvent.click(screen.getByRole('button', { name: 'show-offers' }));

  expect(screen.getByText('Tea-time offer')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('storefrontOrders.offerEditor.name'), {
    target: { value: 'Weekend offer' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'storefrontOrders.offerEditor.create' }));

  await waitFor(() =>
    expect(state.createOffer).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Weekend offer', is_active: true })
    )
  );
  fireEvent.click(screen.getByRole('button', { name: 'storefrontOrders.offerEditor.unpublish' }));
  expect(state.updateOffer).toHaveBeenCalledWith({ id: 'offer-1', data: { is_active: false } });
  fireEvent.click(screen.getByRole('button', { name: 'common.delete' }));
  expect(state.deleteOffer).toHaveBeenCalledWith('offer-1');
});

it('shows the tenant storefront link and lets staff copy it', async () => {
  render(<StorefrontOrdersPage />);

  const link = screen.getByRole('link', { name: 'https://kirana-customer.pages.dev/shop/shop-2' });
  expect(link.getAttribute('href')).toBe('https://kirana-customer.pages.dev/shop/shop-2');

  fireEvent.click(screen.getByRole('button', { name: 'storefrontOrders.share.copy' }));

  await waitFor(() =>
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      'https://kirana-customer.pages.dev/shop/shop-2'
    )
  );
});

it('routes a ready unpaid order to its bill before completion', () => {
  state.orders = [
    {
      id: '16',
      status: 'READY',
      total_amount: 299,
      fulfillment_type: 'PICKUP',
      invoice_id: '277',
      invoice_status: 'DRAFT',
      order_items: [],
    },
  ];

  render(<StorefrontOrdersPage />);
  fireEvent.click(screen.getByRole('button', { name: 'storefrontOrders.actions.COLLECT_PAYMENT' }));

  expect(state.push).toHaveBeenCalledWith('/invoices/277?returnTo=%2Fstorefront-orders&orderId=16');
  expect(screen.queryByRole('button', { name: 'storefrontOrders.actions.COMPLETED' })).toBeNull();
});

it('carries an expiry product into an offer draft without publishing', async () => {
  state.search = '?offerProduct=42';
  try {
    render(<StorefrontOrdersPage />);
    fireEvent.change(screen.getByLabelText('storefrontOrders.offerEditor.name'), {
      target: { value: 'Review tea offer' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'storefrontOrders.offerEditor.create' }));
    await waitFor(() =>
      expect(state.createOffer).toHaveBeenCalledWith(
        expect.objectContaining({ product_id: '42', is_active: false })
      )
    );
  } finally {
    state.search = '';
  }
});

const order = (status: string, invoiceStatus = 'DRAFT') => ({
  id: '7',
  status,
  total_amount: '320.00',
  fulfillment_type: 'DELIVERY',
  invoice_id: '77',
  invoice_status: invoiceStatus,
  contact_name: 'Asha',
  contact_phone: '9000000001',
  customer_note: 'Evening pickup',
  delivery_address_snapshot: 'Garden Road',
  order_items: [
    { id: '1', product_name: 'Rice', size: '2 kg', quantity: 2, total_price: '300' },
    { id: '2', quantity: 1, total_price: '20' },
  ],
});

it.each([
  ['PLACED', 'ACCEPTED'],
  ['ACCEPTED', 'PREPARING'],
  ['PREPARING', 'READY'],
  ['READY', 'COMPLETED'],
])('submits the allowed %s → %s order transition', async (status, next) => {
  state.orders = [order(status, 'PAID')];
  render(<StorefrontOrdersPage />);
  expect(screen.getByText(/Rice · 2 kg × 2/)).toBeTruthy();
  expect(screen.getByText(/Garden Road/)).toBeTruthy();
  expect(screen.getByText(/Evening pickup/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'storefrontOrders.actions.' + next }));
  await waitFor(() => expect(state.updateStatus).toHaveBeenCalledWith({ id: '7', status: next }));
});

it('keeps a failed order transition available for retry and respects view-only access', async () => {
  state.orders = [order('PLACED')];
  state.updateStatus.mockReturnValueOnce({
    unwrap: () => Promise.reject({ data: { message: 'Shop must be active' } }),
  });
  const view = render(<StorefrontOrdersPage />);
  const cancel = screen.getByRole('button', { name: 'storefrontOrders.actions.CANCELLED' });
  fireEvent.click(cancel);
  expect((await screen.findByRole('alert')).textContent).toBe('Shop must be active');
  fireEvent.click(cancel);
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  state.deviceWrite = false;
  view.rerender(<StorefrontOrdersPage />);
  fireEvent.click(cancel);
  expect(state.updateStatus).toHaveBeenCalledTimes(2);
});

it('distinguishes a failed query from an empty queue and retries the current tab', async () => {
  state.ordersFailed = true;
  state.offersFailed = true;
  state.offers = [];
  const view = render(<StorefrontOrdersPage />);
  expect(screen.queryByText('storefrontOrders.empty')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
  expect(state.refetchOrders).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'refresh' }));
  await waitFor(() => expect(state.complete).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByRole('button', { name: 'show-offers' }));
  expect(screen.queryByText('storefrontOrders.offerEditor.empty')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
  expect(state.refetchOffers).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'refresh' }));
  await waitFor(() => expect(state.complete).toHaveBeenCalledTimes(2));
  state.offersFailed = false;
  state.offersLoading = true;
  view.rerender(<StorefrontOrdersPage />);
  expect(screen.getByText('loading')).toBeTruthy();
  state.offersLoading = false;
  view.rerender(<StorefrontOrdersPage />);
  expect(screen.getByText('storefrontOrders.offerEditor.empty')).toBeTruthy();
});

it('retains failed offer edits and sends the selected product and publication setting on retry', async () => {
  state.createOffer.mockReturnValueOnce({
    unwrap: () => Promise.reject({ data: { message: 'Try again' } }),
  });
  render(<StorefrontOrdersPage />);
  fireEvent.click(screen.getByRole('button', { name: 'show-offers' }));
  const field = (name: string) => screen.getByLabelText('storefrontOrders.offerEditor.' + name);
  fireEvent.change(field('name'), { target: { value: ' Tea sale ' } });
  fireEvent.change(field('description'), { target: { value: ' Today ' } });
  fireEvent.change(field('badge'), { target: { value: ' SALE ' } });
  fireEvent.click(screen.getByRole('combobox'));
  const option = await screen.findByRole('option', { name: 'Tea' });
  fireEvent.click(within(option).getByRole('button'));
  fireEvent.click(field('publishNow'));
  const save = screen.getByRole('button', { name: 'storefrontOrders.offerEditor.create' });
  fireEvent.click(save);
  await screen.findByText('Try again');
  expect((field('name') as HTMLInputElement).value).toBe(' Tea sale ');
  fireEvent.click(save);
  await waitFor(() => expect((field('name') as HTMLInputElement).value).toBe(''));
  expect(state.createOffer).toHaveBeenLastCalledWith({
    title: 'Tea sale',
    description: 'Today',
    badge_text: 'SALE',
    product_id: 'product-1',
    is_active: false,
  });
});

it('supports native sharing, harmless dismissal and a manual-copy fallback when the clipboard is denied', async () => {
  const share = vi
    .fn()
    .mockRejectedValueOnce(new DOMException('Dismissed', 'AbortError'))
    .mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'share', { configurable: true, value: share });
  render(<StorefrontOrdersPage />);
  const open = screen.getByRole('button', { name: 'storefrontOrders.share.share' });
  fireEvent.click(open);
  await waitFor(() =>
    expect(share).toHaveBeenCalledWith({
      title: 'Kirana Demo Store',
      text: 'storefrontOrders.share.message',
      url: 'https://kirana-customer.pages.dev/shop/shop-2',
    })
  );
  expect(screen.queryByRole('alert')).toBeNull();
  Reflect.deleteProperty(navigator, 'share');
  vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(
    new DOMException('Denied', 'NotAllowedError')
  );
  fireEvent.click(open);
  expect((await screen.findByRole('alert')).textContent).toBe('storefrontOrders.share.failed');
  fireEvent.click(open);
  expect(await screen.findByRole('button', { name: 'storefrontOrders.share.copied' })).toBeTruthy();
});
