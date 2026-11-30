import React, { type PropsWithChildren } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ProductsPage } from './ProductsPage';

const state = vi.hoisted(() => ({
  data: {
    data: [
      {
        id: 'product-1',
        name: 'Rice',
        category: { name: 'Staples' },
        is_active: true,
        variants: [{ id: 'variant-1', sku: 'RICE-1', price: 50 }],
      },
    ],
    meta: { total: 1 },
  } as unknown,
  isError: false,
  failAtSkip: null as number | null,
  pendingAtSkip: null as number | null,
  refetch: vi.fn(),
  infiniteComplete: vi.fn(),
  push: vi.fn(),
  query: vi.fn(),
  createProduct: vi.fn(),
  createVariant: vi.fn(),
}));

vi.mock('@core/commercial/useDeviceWriteAccess', () => ({ useDeviceWriteAccess: () => true }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-router', () => ({ useHistory: () => ({ push: state.push }) }));
vi.mock('@components/Navbar', () => ({ Navbar: () => null }));
vi.mock('@core/api/productApi', () => ({
  useGetProductsQuery: (args: unknown) => {
    state.query(args);
    const skip = (args as { skip: number }).skip;
    const failed = state.isError || state.failAtSkip === skip;
    const pending = state.pendingAtSkip === skip;
    return {
      ...state,
      currentData: failed || pending ? undefined : state.data,
      isError: failed,
      isLoading: false,
      isFetching: pending,
    };
  },
  useCreateProductMutation: () => [state.createProduct, { isLoading: false }],
  useCreateVariantMutation: () => [state.createVariant, { isLoading: false }],
}));
vi.mock('@core/api/categoryApi', () => ({ useGetCategoriesQuery: () => ({ data: { data: [] } }) }));
vi.mock('@components', () => ({
  SearchBar: ({ onChange }: { onChange: (value: string) => void }) => (
    <input aria-label="search" onChange={(event) => onChange(event.target.value)} />
  ),
  Loading: () => <div>loading</div>,
  EmptyState: ({ message }: { message: string }) => <div>{message}</div>,
  Input: ({
    label,
    value,
    onChange,
  }: {
    label: string;
    value?: string;
    onChange?: (value: string) => void;
  }) => (
    <input
      aria-label={label}
      value={value || ''}
      onChange={(event) => onChange?.(event.target.value)}
    />
  ),
  Select: () => <select />,
  AddCategoryModal: () => null,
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
    IonBadge: Container,
    IonIcon: Container,
    IonFab: Container,
    IonFabButton: Container,
    IonModal: ({ children, isOpen }: PropsWithChildren<{ isOpen?: boolean }>) =>
      isOpen ? <div>{children}</div> : null,
    IonButtons: Container,
    IonToast: ({ isOpen, message }: { isOpen?: boolean; message?: string }) =>
      isOpen ? <div role="alert">{message}</div> : null,
    IonHeader: Container,
    IonToolbar: Container,
    IonTitle: Container,
    IonInfiniteScroll: ({
      children,
      onIonInfinite,
      disabled,
    }: PropsWithChildren<{ onIonInfinite?: (event: CustomEvent) => void; disabled?: boolean }>) => (
      <button
        aria-label="load-more"
        disabled={disabled}
        onClick={() =>
          onIonInfinite?.({
            target: { complete: state.infiniteComplete },
          } as unknown as CustomEvent)
        }
      >
        {children}
      </button>
    ),
    IonInfiniteScrollContent: Container,
    IonListHeader: Container,
    IonButton: ({
      children,
      onClick,
      ...props
    }: PropsWithChildren<{ onClick?: () => void; 'aria-label'?: string }>) => (
      <button aria-label={props['aria-label']} onClick={onClick}>
        {children}
      </button>
    ),
    useIonActionSheet: () => [vi.fn()],
  };
});

beforeEach(() => {
  state.data = {
    data: [
      {
        id: 'product-1',
        name: 'Rice',
        category: { name: 'Staples' },
        is_active: true,
        variants: [{ id: 'variant-1', sku: 'RICE-1', price: 50 }],
      },
    ],
    meta: { total: 1 },
  };
  state.isError = false;
  state.failAtSkip = null;
  state.pendingAtSkip = null;
  state.infiniteComplete.mockReset();
  state.infiniteComplete.mockResolvedValue(undefined);
  state.refetch.mockClear();
  state.push.mockClear();
  state.query.mockClear();
  state.createProduct.mockReset();
  state.createVariant.mockReset();
  state.createProduct.mockReturnValue({
    unwrap: () => Promise.resolve({ data: { id: 'product-2' } }),
  });
  state.createVariant.mockReturnValue({
    unwrap: () => Promise.resolve({ data: { id: 'variant-2' } }),
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('shows product actions and filters the fetched index without another search request', () => {
  render(<ProductsPage />);
  fireEvent.click(screen.getByRole('button', { name: 'products.scanBarcode' }));
  expect(state.push).toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'products.addManually' }));
  expect(screen.getByText('products.createProductTitle')).toBeTruthy();
  fireEvent.change(screen.getByRole('textbox', { name: 'search' }), { target: { value: 'rice' } });
  expect(screen.getByText('Rice')).toBeTruthy();
  expect(state.query.mock.calls.every(([args]) => !('search' in (args as object)))).toBe(true);
  expect(state.query).toHaveBeenLastCalledWith({ skip: 0, take: 50 });
});

it('debounces remote search while preserving the immediate local result', () => {
  vi.useFakeTimers();
  render(<ProductsPage />);

  fireEvent.change(screen.getByRole('textbox', { name: 'search' }), { target: { value: 'rice' } });
  expect(screen.getByText('Rice')).toBeTruthy();
  expect(state.query).toHaveBeenLastCalledWith({ skip: 0, take: 50 });

  act(() => vi.advanceTimersByTime(300));
  expect(state.query).toHaveBeenLastCalledWith({ skip: 0, take: 50, search: 'rice' });
});

it('loads products in 50-row pages', async () => {
  state.data = {
    data: [
      {
        id: 'product-1',
        name: 'Rice',
        category: { name: 'Staples' },
        is_active: true,
        variants: [],
      },
    ],
    meta: { total: 100 },
  };
  render(<ProductsPage />);

  fireEvent.click(screen.getByRole('button', { name: 'load-more' }));
  await waitFor(() => expect(state.query).toHaveBeenLastCalledWith({ skip: 50, take: 50 }));
});

it('keeps the Ionic indicator active until the page request settles', async () => {
  state.data = {
    data: [
      {
        id: 'product-1',
        name: 'Rice',
        category: { name: 'Staples' },
        is_active: true,
        variants: [],
      },
    ],
    meta: { total: 100 },
  };
  state.pendingAtSkip = 50;
  const { rerender } = render(<ProductsPage />);

  fireEvent.click(screen.getByRole('button', { name: 'load-more' }));
  await waitFor(() => expect(state.query).toHaveBeenLastCalledWith({ skip: 50, take: 50 }));
  expect(state.infiniteComplete).not.toHaveBeenCalled();

  state.pendingAtSkip = null;
  rerender(<ProductsPage />);
  await waitFor(() => expect(state.infiniteComplete).toHaveBeenCalledOnce());
});

it('keeps loaded products visible and offers retry when a later page fails', async () => {
  state.data = {
    data: [
      {
        id: 'product-1',
        name: 'Rice',
        category: { name: 'Staples' },
        is_active: true,
        variants: [],
      },
    ],
    meta: { total: 100 },
  };
  state.failAtSkip = 50;
  render(<ProductsPage />);

  fireEvent.click(screen.getByRole('button', { name: 'load-more' }));
  expect(await screen.findByText('common.loadMoreError')).toBeTruthy();
  expect(screen.getByText('Rice')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
  expect(state.refetch).toHaveBeenCalledTimes(1);
});

it('offers retry rather than an empty catalog on request failure', () => {
  state.data = undefined;
  state.isError = true;
  render(<ProductsPage />);
  expect(screen.getByText('products.loadError')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
  expect(state.refetch).toHaveBeenCalledTimes(1);
});

it('saves selling price and MRP when creating a product variant', async () => {
  render(<ProductsPage />);
  fireEvent.click(screen.getByRole('button', { name: 'products.addManually' }));
  fireEvent.change(screen.getByLabelText('products.purchaseCostLabel'), {
    target: { value: '30' },
  });
  fireEvent.change(screen.getByLabelText('products.productNameLabel'), {
    target: { value: 'Tata Salt' },
  });
  fireEvent.change(screen.getByLabelText('products.sellingPriceLabel'), {
    target: { value: '40' },
  });
  fireEvent.change(screen.getByLabelText('products.mrpPriceLabel'), { target: { value: '50' } });
  fireEvent.change(screen.getByLabelText('taxFields.uqcQuantityFactor'), {
    target: { value: '1' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'products.createProductButton' }));

  await waitFor(() => expect(state.createProduct).toHaveBeenCalledOnce());
  expect(state.createProduct).toHaveBeenCalledWith(
    expect.objectContaining({
      initial_variant: expect.objectContaining({
        purchase_price: 30,
        price: 40,
        selling_price: 40,
        mrp_price: 50,
        uqc_quantity_factor: 1,
      }),
    })
  );
});

it('blocks product creation when the optional UQC quantity factor is not positive', () => {
  render(<ProductsPage />);
  fireEvent.click(screen.getByRole('button', { name: 'products.addManually' }));
  fireEvent.change(screen.getByLabelText('products.productNameLabel'), {
    target: { value: 'Tata Salt' },
  });
  fireEvent.change(screen.getByLabelText('products.sellingPriceLabel'), {
    target: { value: '40' },
  });
  fireEvent.change(screen.getByLabelText('taxFields.uqcQuantityFactor'), {
    target: { value: '0' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'products.createProductButton' }));

  expect(state.createProduct).not.toHaveBeenCalled();
  expect(state.createVariant).not.toHaveBeenCalled();
});

it('blocks product creation locally when the HSN length is invalid', () => {
  render(<ProductsPage />);
  fireEvent.click(screen.getByRole('button', { name: 'products.addManually' }));
  fireEvent.change(screen.getByLabelText('products.productNameLabel'), {
    target: { value: 'Tata Salt' },
  });
  fireEvent.change(screen.getByLabelText('products.sellingPriceLabel'), {
    target: { value: '40' },
  });
  fireEvent.change(screen.getByLabelText('taxFields.hsnCode'), {
    target: { value: '12345' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'products.createProductButton' }));

  expect(state.createProduct).not.toHaveBeenCalled();
  expect(state.createVariant).not.toHaveBeenCalled();
  expect(screen.getByText('taxFields.hsnCodeInvalid')).toBeTruthy();
});

it('starts a clean product draft after cancelling the previous create dialog', () => {
  render(<ProductsPage />);
  fireEvent.click(screen.getByText('products.addManually'));
  fireEvent.change(screen.getByLabelText('products.productNameLabel'), {
    target: { value: 'Cancelled name' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'common.close' }));
  fireEvent.click(screen.getByText('products.addManually'));
  expect((screen.getByLabelText('products.productNameLabel') as HTMLInputElement).value).toBe('');
});

vi.mock('@components/Input', () => ({
  Input: ({
    label,
    value,
    onChange,
    disabled,
  }: {
    label: string;
    value: string;
    onChange: (v: string) => void;
    disabled?: boolean;
  }) => (
    <label>
      {label}
      <input value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
    </label>
  ),
}));
