import React, { type PropsWithChildren } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProductDetailPage } from './ProductDetailPage';

const state = vi.hoisted(() => ({
  updateProduct: vi.fn(),
  updateVariant: vi.fn(),
  costUpdate: vi.fn(),
  costQuery: vi.fn(),
  expiry: vi.fn(),
  productOverride: vi.fn(),
  extended: false,
  gstPercent: null as number | null,
}));

vi.mock('@core/commercial/useDeviceWriteAccess', () => ({ useDeviceWriteAccess: () => true }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-router', () => ({ useParams: () => ({ id: 'product-1' }) }));
vi.mock('@core/auth/authSlice', () => ({
  selectCurrentUser: 'current-user',
  selectCommercialAccess: 'commercial-access',
}));
vi.mock('@core/hooks', () => ({
  useAppSelector: (selector: string) =>
    selector === 'current-user'
      ? { roles: ['OWNER'], tenant: { name: 'Test Shop' } }
      : { planCode: 'BUSINESS' },
}));
vi.mock('@core/commercial/commercialAccess', () => ({
  canUseCommercialFeature: () => state.extended,
}));
vi.mock('@core/permissions/permissions', () => ({ hasPermission: () => state.extended }));
vi.mock('@core/api/categoryApi', () => ({ useGetCategoriesQuery: () => ({ data: { data: [] } }) }));
vi.mock('@core/api/expiryApi', () => ({ useGetExpiryAlertsQuery: state.expiry }));
vi.mock('@core/api/productApi', () => ({
  useGetProductByIdQuery: () =>
    state.productOverride() ?? {
      data: {
        data: {
          id: 'product-1',
          name: 'Atta',
          hsn_code: '1001',
          category_id: '1',
          is_active: true,
          variants: [
            {
              id: 'variant-1',
              product_id: 'product-1',
              sku: 'ATTA-5KG',
              inventory: { quantity: 3, low_stock_threshold: 0 },
              price: 280,
              selling_price: 280,
              mrp_price: 300,
              gst_percent: state.gstPercent,
              uqc_code: 'KGS',
              uqc_quantity_factor: 5,
              is_active: true,
            },
          ],
        },
      },
      isLoading: false,
      error: null,
    },
  useGetProductPurchaseCostsQuery: state.costQuery,
  useUpdateProductMutation: () => [state.updateProduct, { isLoading: false }],
  useUpdateVariantMutation: () => [state.updateVariant, { isLoading: false }],
  useUpdateVariantPurchaseCostMutation: () => [state.costUpdate, { isLoading: false }],
}));
vi.mock('./ProductBarcodeLabelModal', () => ({ ProductBarcodeLabelModal: () => null }));
vi.mock('@components', () => ({
  Loading: () => null,
  EmptyState: ({ message }: { message: string }) => <div>{message}</div>,
  Input: ({
    label,
    value,
    onChange,
  }: {
    label: string;
    value: string;
    onChange: (value: string) => void;
  }) => (
    <input aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} />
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
  Button: ({ children, onClick, disabled }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
}));
vi.mock('@ionic/react', () => {
  const Container = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    IonPage: Container,
    IonContent: Container,
    IonCard: Container,
    IonCardHeader: Container,
    IonCardTitle: Container,
    IonCardContent: Container,
    IonBackButton: Container,
    IonHeader: Container,
    IonToolbar: Container,
    IonTitle: Container,
    IonButtons: Container,
    IonList: Container,
    IonItem: Container,
    IonLabel: Container,
    IonBadge: ({ children, color }: PropsWithChildren<{ color?: string }>) => (
      <span data-color={color}>{children}</span>
    ),
    IonIcon: Container,
    IonToast: ({ isOpen, message }: { isOpen?: boolean; message?: string }) =>
      isOpen ? <div role="alert">{message}</div> : null,
    IonModal: ({ children, isOpen }: PropsWithChildren<{ isOpen?: boolean }>) =>
      isOpen ? <div>{children}</div> : null,
    IonButton: ({
      children,
      onClick,
      ...props
    }: PropsWithChildren<{
      onClick?: (event: React.MouseEvent) => void;
      'aria-label'?: string;
    }>) => (
      <button type="button" onClick={onClick} aria-label={props['aria-label']}>
        {children}
      </button>
    ),
  };
});

describe('ProductDetailPage UQC quantity factor', () => {
  beforeEach(() => {
    state.extended = false;
    state.costQuery.mockReset().mockReturnValue({ data: { data: [] } });
    state.expiry.mockReset().mockReturnValue({});
    state.costUpdate.mockReset().mockReturnValue({ unwrap: () => Promise.resolve({}) });
    state.productOverride.mockReset();
    state.gstPercent = null;
    state.updateProduct.mockReset();
    state.updateProduct.mockReturnValue({ unwrap: () => Promise.resolve({ data: {} }) });
    state.updateVariant.mockReset();
    state.updateVariant.mockReturnValue({ unwrap: () => Promise.resolve({ data: {} }) });
  });

  afterEach(cleanup);

  it('shows the GST label for explicit zero and shows unknown separately', () => {
    state.gstPercent = 0;
    const view = render(<ProductDetailPage />);
    expect(screen.getByText('products.gstLabel')).toBeTruthy();
    expect(screen.getByText('0%')).toBeTruthy();
    state.gstPercent = null;
    view.rerender(<ProductDetailPage />);
    expect(screen.getByText('taxWorkspace.notSet')).toBeTruthy();
  });

  it('prefills and updates the explicit factor instead of deriving it from size', async () => {
    render(<ProductDetailPage />);
    expect(screen.getByText('5')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'products.editVariant' }));
    const factor = screen.getByLabelText('taxFields.uqcQuantityFactor');
    expect((factor as HTMLInputElement).value).toBe('5');
    fireEvent.change(factor, { target: { value: '0.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'products.updatePrice' }));

    await waitFor(() => expect(state.updateVariant).toHaveBeenCalledOnce());
    expect(state.updateVariant).toHaveBeenCalledWith({
      id: 'variant-1',
      data: expect.objectContaining({ uqc_quantity_factor: 0.5 }),
    });
  });

  it('blocks an invalid HSN before calling the product API', () => {
    render(<ProductDetailPage />);
    fireEvent.click(screen.getByRole('button', { name: 'products.editProduct' }));
    fireEvent.change(screen.getByLabelText('taxFields.hsnCode'), {
      target: { value: '1234567' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'products.updateProduct' }));

    expect(state.updateProduct).not.toHaveBeenCalled();
    expect(screen.getByText('taxFields.hsnCodeInvalid')).toBeTruthy();
  });

  const button = (name: string) => screen.getByRole('button', { name });
  const change = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  it('respects a zero reorder threshold and shows only expiry alerts for the selected product', () => {
    state.extended = true;
    state.expiry.mockReturnValue({
      data: {
        data: {
          batches: [
            {
              id: '1',
              productId: 'product-1',
              batchNumber: 'LOT-1',
              state: 'EXPIRED',
              daysToExpiry: 0,
              expiryDate: '2026-12-01',
              quantity: 2,
            },
            {
              id: '2',
              productId: 'different-product',
              batchNumber: 'Unrelated',
              state: 'NEAR_EXPIRY',
              expiryDate: '2026-12-10',
              quantity: 3,
            },
          ],
        },
      },
    });
    render(<ProductDetailPage />);
    expect(screen.getByText('LOT-1')).toBeTruthy();
    expect(screen.queryByText('Unrelated')).toBeNull();
    expect(screen.getByText('3 foundation.product.units').getAttribute('data-color')).toBe(
      'success'
    );
  });
  it('gates purchase costs, validates the landed-cost components, and retries a corrected cost with its audit reason', async () => {
    const view = render(<ProductDetailPage />);
    expect(state.costQuery).toHaveBeenCalledWith('product-1', { skip: true });
    expect(screen.queryByRole('button', { name: 'products.setOpeningCost' })).toBeNull();
    state.extended = true;
    view.rerender(<ProductDetailPage />);
    fireEvent.click(button('products.setOpeningCost'));
    const save = button('products.savePurchaseCost');
    expect(save.hasAttribute('disabled')).toBe(true);
    change('products.purchaseCostLabel', '40.05');
    change('products.extraCostLabel', '-1');
    change('products.purchaseCostReason', ' First stock ');
    fireEvent.click(save);
    expect(await screen.findByText('products.purchaseCostInvalid')).toBeTruthy();
    expect(state.costUpdate).not.toHaveBeenCalled();
    change('products.extraCostLabel', '1.10');
    expect((screen.getByLabelText('products.totalCostLabel') as HTMLInputElement).value).toBe(
      '41.15'
    );
    state.costUpdate.mockReturnValueOnce({
      unwrap: () => Promise.reject({ data: { message: 'Cost update unavailable' } }),
    });
    fireEvent.click(save);
    await screen.findByText('Cost update unavailable');
    fireEvent.click(save);
    await screen.findByText('products.purchaseCostUpdated');
    expect(state.costUpdate).toHaveBeenLastCalledWith({
      id: 'variant-1',
      purchase_price: 40.05,
      additional_cost_per_unit: 1.1,
      source: 'OPENING_STOCK',
      reason: 'First stock',
    });
    state.costQuery.mockReturnValue({
      data: {
        data: [
          {
            variant_id: 'variant-1',
            purchase_price: 40.05,
            additional_cost_per_unit: 1.1,
            source: 'PURCHASE',
          },
        ],
      },
    });
    view.rerender(<ProductDetailPage />);
    fireEvent.click(button('products.correctPurchaseCost'));
    expect((screen.getByLabelText('products.purchaseCostSource') as HTMLSelectElement).value).toBe(
      'MANUAL_CORRECTION'
    );
    change('products.purchaseCostSource', 'OPENING_STOCK');
    expect((screen.getByLabelText('products.purchaseCostLabel') as HTMLInputElement).value).toBe(
      '40.05'
    );
  });
  it('keeps product and variant edits across rejected saves and distinguishes missing tax facts from explicit zero', async () => {
    render(<ProductDetailPage />);
    fireEvent.click(button('products.editProduct'));
    change('products.productNameLabel', 'Fine flour');
    change('products.imageUrlLabel', ' https://example.test/item.png ');
    change('taxFields.hsnCode', '');
    state.updateProduct.mockReturnValueOnce({
      unwrap: () => Promise.reject({ data: { message: 'Product temporarily locked' } }),
    });
    fireEvent.click(button('products.updateProduct'));
    await screen.findByText('Product temporarily locked');
    fireEvent.click(button('products.updateProduct'));
    await screen.findByText('products.productUpdated');
    expect(state.updateProduct).toHaveBeenLastCalledWith({
      id: 'product-1',
      data: {
        name: 'Fine flour',
        image_url: 'https://example.test/item.png',
        category_id: 1,
        hsn_code: null,
      },
    });
    fireEvent.click(button('products.editVariant'));
    const save = button('products.updatePrice');
    change('products.mrpPriceLabel', '200');
    fireEvent.click(save);
    expect(screen.getByText('products.mrpBelowSellingPrice')).toBeTruthy();
    change('products.mrpPriceLabel', '');
    change('taxFields.uqcQuantityFactor', '0');
    fireEvent.click(save);
    expect(screen.getAllByText('taxFields.uqcQuantityFactorInvalid').length).toBeGreaterThan(0);
    change('taxFields.uqcQuantityFactor', '');
    change('products.gstLabel', '110');
    fireEvent.click(save);
    expect(screen.getByText('taxFields.unsupportedGstRate')).toBeTruthy();
    change('products.gstLabel', '0');
    change('taxFields.unitLabel', ' bag ');
    change('taxFields.uqcCode', '');
    state.updateVariant.mockReturnValueOnce({
      unwrap: () => Promise.reject({ data: { message: 'Variant temporarily locked' } }),
    });
    fireEvent.click(save);
    await screen.findByText('Variant temporarily locked');
    fireEvent.click(save);
    await waitFor(() => expect(state.updateVariant).toHaveBeenCalledTimes(2));
    expect(state.updateVariant).toHaveBeenLastCalledWith({
      id: 'variant-1',
      data: {
        selling_price: 280,
        mrp_price: null,
        gst_percent: 0,
        uqc_code: null,
        unit_label: 'bag',
        uqc_quantity_factor: null,
      },
    });
  });
  it.each([
    ['PURCHASE', 'products.purchaseCostSourcePurchase', 5, 30],
    ['OPENING_STOCK', 'products.purchaseCostSourceOpening', null, 25],
    ['MANUAL_CORRECTION', 'products.purchaseCostSourceCorrection', 0, 25],
  ] as const)(
    'displays the recorded source and computes landed cost for legacy %s records',
    (source, label, extra, total) => {
      state.extended = true;
      state.costQuery.mockReturnValue({
        data: {
          data: [
            {
              variant_id: 'variant-1',
              purchase_price: 25,
              source,
              additional_cost_per_unit: extra,
            },
          ],
        },
      });
      render(<ProductDetailPage />);
      expect(screen.getByText(label)).toBeTruthy();
      expect(screen.getByText('products.totalCostLabel').nextElementSibling?.textContent).toMatch(
        new RegExp('₹\\s*' + String(total) + '(?:\\.00)?$')
      );
    }
  );
  it('shows older stock and pack metadata when the reorder threshold and batch number are absent', () => {
    state.extended = true;
    state.productOverride.mockReturnValue({
      data: {
        data: {
          id: 'product-1',
          name: 'Rice',
          is_active: true,
          category_id: null,
          variants: [
            {
              id: 'variant-1',
              sku: 'RICE',
              price: 15,
              packaging: 'PACKET',
              inventory: { quantity: 0, low_stock_threshold: null },
            },
          ],
        },
      },
    });
    state.expiry.mockReturnValue({
      data: {
        data: {
          batches: [
            {
              id: 'b1',
              productId: 'product-1',
              batchNumber: null,
              state: 'NEAR_EXPIRY',
              expiryDate: '2026-12-28',
              daysToExpiry: 14,
              quantity: 5,
            },
          ],
        },
      },
    });
    const view = render(<ProductDetailPage />);
    expect(screen.getByText('0 foundation.product.units').getAttribute('data-color')).toBe(
      'danger'
    );
    expect(screen.getByText('expiry.notRecorded')).toBeTruthy();
    state.productOverride.mockReturnValue({
      data: { data: { id: 'product-1', name: 'Rice', is_active: true } },
    });
    view.rerender(<ProductDetailPage />);
    expect(screen.getByText('products.noVariants')).toBeTruthy();
  });
  it('keeps invalid selling prices local and falls back to a readable error for a failed update', async () => {
    render(<ProductDetailPage />);
    fireEvent.click(button('products.editVariant'));
    change('products.sellingPriceLabel', '0');
    fireEvent.click(button('products.updatePrice'));
    expect(button('products.updatePrice').hasAttribute('disabled')).toBe(true);
    expect(state.updateVariant).not.toHaveBeenCalled();
    change('products.sellingPriceLabel', '200');
    state.updateVariant.mockReturnValueOnce({ unwrap: () => Promise.reject(Error('offline')) });
    fireEvent.click(button('products.updatePrice'));
    expect(await screen.findByText('products.updateFailed')).toBeTruthy();
    expect((screen.getByLabelText('products.sellingPriceLabel') as HTMLInputElement).value).toBe(
      '200'
    );
  });
  it('handles an unavailable product and older product payloads that use product_variants', () => {
    state.productOverride.mockReturnValue({ isLoading: true });
    const view = render(<ProductDetailPage />);
    expect(screen.queryByText('products.productInfo')).toBeNull();
    state.productOverride.mockReturnValue({ error: { status: 404 } });
    view.rerender(<ProductDetailPage />);
    expect(screen.getAllByText('products.productNotFound').length).toBeGreaterThan(0);
    state.productOverride.mockReturnValue({
      data: {
        data: {
          id: 'product-1',
          name: 'Legacy jar',
          category_id: 2,
          is_active: false,
          product_variants: [{ id: 'old', sku: 'JAR-OLD', price: 15, is_active: false }],
        },
      },
    });
    view.rerender(<ProductDetailPage />);
    expect(screen.getByText('JAR-OLD')).toBeTruthy();
    fireEvent.click(button('products.editVariant'));
    expect((screen.getByLabelText('products.sellingPriceLabel') as HTMLInputElement).value).toBe(
      '15'
    );
  });
});
