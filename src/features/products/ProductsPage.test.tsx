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
  categories: [] as unknown[],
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
vi.mock('@core/api/categoryApi', () => ({
  useGetCategoriesQuery: () => ({ data: { data: state.categories } }),
}));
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
  Select: ({
    label,
    value,
    options,
    onChange,
  }: {
    label: string;
    value: string;
    options: { value: string; label: string }[];
    onChange: (v: string) => void;
  }) => (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  ),
  AddCategoryModal: ({
    isOpen,
    onDidDismiss,
    onCategoryCreated,
  }: {
    isOpen: boolean;
    onDidDismiss: () => void;
    onCategoryCreated: (category: unknown) => void;
  }) =>
    isOpen ? (
      <button
        onClick={() => {
          onCategoryCreated({
            id: 9,
            name: 'Rice',
            default_hsn_code: '1006',
            default_gst_percent: 0,
          });
          onDidDismiss();
        }}
      >
        Choose created category
      </button>
    ) : null,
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
it('applies new category tax defaults, preserves corrected variant metadata through save failure, and submits one product', async () => {
  state.createProduct.mockReturnValueOnce({
    unwrap: () => Promise.reject({ data: { message: 'Product submission unavailable' } }),
  });
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    render(<ProductsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'products.addManually' }));
    const change = (name: string, value: string) =>
      fireEvent.change(screen.getByLabelText(name), { target: { value } });
    const save = screen.getByRole('button', { name: 'products.createProductButton' });
    fireEvent.click(screen.getByRole('button', { name: 'products.addNewCategory' }));
    fireEvent.click(screen.getByRole('button', { name: 'Choose created category' }));
    expect((screen.getByLabelText('taxFields.hsnCode') as HTMLInputElement).value).toBe('1006');
    expect((screen.getByLabelText('products.gstLabel') as HTMLInputElement).value).toBe('0');
    change('products.productNameLabel', 'Packed rice');
    change('products.imageUrlLabel', ' https://example.test/rice.png ');
    change('products.sellingPriceLabel', '20');
    change('products.mrpPriceLabel', '19');
    fireEvent.click(save);
    expect(screen.getByText('products.mrpBelowSellingPrice')).toBeTruthy();
    change('products.mrpPriceLabel', '25');
    change('products.brandLabel', 'Daily');
    change('products.sizeLabel', '500g');
    change('foundation.barcode.barcode', ' 89000000123 ');
    change('products.purchaseCostLabel', '10');
    change('products.extraCostLabel', '100000000');
    fireEvent.click(save);
    expect(screen.getByText('products.purchaseCostInvalid')).toBeTruthy();
    change('products.extraCostLabel', '1.20');
    change('products.gstLabel', '101');
    fireEvent.click(save);
    expect(screen.getByText('taxFields.unsupportedGstRate')).toBeTruthy();
    change('products.gstLabel', '5');
    expect(state.createProduct).not.toHaveBeenCalled();
    fireEvent.click(save);
    await screen.findByText('Product submission unavailable');
    fireEvent.click(save);
    await waitFor(() => expect(state.createProduct).toHaveBeenCalledTimes(2));
    expect(state.createProduct).toHaveBeenLastCalledWith(
      expect.objectContaining({
        name: 'Packed rice',
        image_url: 'https://example.test/rice.png',
        category_id: 9,
        hsn_code: '1006',
        initial_variant: expect.objectContaining({
          brand: 'Daily',
          size: '500g',
          barcode: '89000000123',
          purchase_price: 10,
          additional_cost_per_unit: 1.2,
          selling_price: 20,
          mrp_price: 25,
          gst_percent: 5,
        }),
      })
    );
    expect(state.createVariant).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});

it('opens an inactive, uncategorised product from the grouped catalogue', () => {
  state.data = {
    data: [
      { id: 'a', name: 'Archived tea', is_active: false, category: null, variants: [] },
      { id: 'b', name: 'Open tea', is_active: true, category: null, variants: [] },
    ],
    meta: { total: 2 },
  };
  render(<ProductsPage />);
  expect(screen.getByRole('heading', { name: /products.uncategorized/ })).toBeTruthy();
  const archived = screen.getByRole('button', { name: /Archived tea/ });
  expect(archived.textContent).toContain('common.inactive');
  fireEvent.click(archived);
  expect(state.push).toHaveBeenCalledWith('/products/a');
});

it('validates a minimal manual product before submitting just its price and selected packaging', async () => {
  render(<ProductsPage />);
  fireEvent.click(screen.getByRole('button', { name: 'products.addManually' }));
  const change = (name: string, value: string) =>
    fireEvent.change(screen.getByLabelText(name), { target: { value } });
  const save = screen.getByRole('button', { name: 'products.createProductButton' });
  fireEvent.click(save);
  expect(screen.getByText('products.productNameRequired')).toBeTruthy();
  change('products.productNameLabel', 'Loose tea');
  for (const price of ['', '0', '-1']) {
    change('products.sellingPriceLabel', price);
    fireEvent.click(save);
    expect(screen.getByText('products.validPriceRequired')).toBeTruthy();
    expect(state.createProduct).not.toHaveBeenCalled();
  }
  change('products.sellingPriceLabel', '32.50');
  change('products.packagingLabel', 'LOOSE');
  fireEvent.click(save);
  await waitFor(() => expect(state.createProduct).toHaveBeenCalledTimes(1));
  expect(state.createProduct).toHaveBeenCalledWith(
    expect.objectContaining({
      name: 'Loose tea',
      category_id: null,
      hsn_code: null,
      initial_variant: expect.objectContaining({
        selling_price: 32.5,
        packaging: 'LOOSE',
        purchase_price: undefined,
        mrp_price: null,
        additional_cost_per_unit: 0,
      }),
    })
  );
});
