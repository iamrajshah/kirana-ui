import React, { type PropsWithChildren } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AddProductBarcodePage } from './AddProductBarcodePage';

const state = vi.hoisted(() => ({
  lookupBarcode: vi.fn(),
  createProduct: vi.fn(),
  goBack: vi.fn(),
  scanner: vi.fn(),
  categories: [] as unknown[],
  mobile: false,
  push: vi.fn(),
}));

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('react-router', () => ({
  useLocation: () => ({ pathname: '/products/barcode/add' }),
  useHistory: () => ({ push: state.push, goBack: state.goBack }),
}));
vi.mock('@core/api/productApi', () => ({
  useLazyLookupBarcodeQuery: () => [state.lookupBarcode, { isLoading: false }],
  useCreateProductFromBarcodeMutation: () => [state.createProduct, { isLoading: false }],
}));
vi.mock('@core/api/categoryApi', () => ({
  useGetCategoriesQuery: () => ({ data: { data: state.categories } }),
}));
vi.mock('../billing/useCounterScanner', () => ({ useCounterScanner: state.scanner }));
vi.mock('@components', () => ({
  Input: ({
    label,
    value,
    onEnter,
    onChange,
  }: {
    label: string;
    value: string;
    onEnter?: () => void;
    onChange: (value: string) => void;
  }) => (
    <input
      aria-label={label}
      value={value}
      onKeyDown={(event) => {
        if (event.key === 'Enter') onEnter?.();
      }}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
  Select: () => <select />,
  Loading: () => null,
  BarcodeScannerComponent: ({
    onScan,
    onError,
  }: {
    onScan: (code: string) => void;
    onError: (reason: string) => void;
  }) => (
    <>
      <button onClick={() => onScan('8901234567890')}>Capture barcode</button>
      <button onClick={() => onError('Camera unavailable')}>Camera error</button>
    </>
  ),
  ProductPreviewCard: ({
    onEditProduct,
    onUpdateInventory,
  }: {
    onEditProduct: () => void;
    onUpdateInventory: () => void;
  }) => (
    <>
      <button onClick={onEditProduct}>Edit matched product</button>
      <button onClick={onUpdateInventory}>Update matched stock</button>
    </>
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
            id: '19',
            name: 'Tea',
            default_hsn_code: '0902',
            default_gst_percent: 5,
          });
          onDidDismiss();
        }}
      >
        Save category
      </button>
    ) : null,
}));
vi.mock('@ionic/react', () => {
  const Container = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    IonContent: Container,
    IonPage: Container,
    IonHeader: Container,
    IonToolbar: Container,
    IonTitle: Container,
    IonButtons: Container,
    IonBackButton: Container,
    IonIcon: Container,
    IonToast: ({ isOpen, message }: { isOpen?: boolean; message?: string }) =>
      isOpen ? <div role="alert">{message}</div> : null,
    IonCard: Container,
    IonCardContent: Container,
    IonCardHeader: Container,
    IonCardTitle: Container,
    IonButton: ({
      children,
      onClick,
      disabled,
    }: PropsWithChildren<{ onClick?: () => void; disabled?: boolean }>) => (
      <button type="button" onClick={onClick} disabled={disabled}>
        {children}
      </button>
    ),
    isPlatform: () => state.mobile,
  };
});

describe('AddProductBarcodePage GST quantity facts', () => {
  beforeEach(() => {
    state.scanner.mockClear();
    state.categories = [];
    state.mobile = false;
    state.lookupBarcode.mockReset();
    state.createProduct.mockReset();
    state.goBack.mockReset();
    state.push.mockReset();
    state.lookupBarcode.mockReturnValue({
      unwrap: () => Promise.resolve({ data: { found: false, source: 'NONE' } }),
    });
    state.createProduct.mockReturnValue({ unwrap: () => Promise.resolve({ data: {} }) });
  });

  afterEach(cleanup);

  it('opens an existing local match, routes edits correctly and clears it for the next scan', async () => {
    state.lookupBarcode.mockReturnValue({
      unwrap: async () => ({ data: { found: true, source: 'LOCAL', data: { name: 'Tea' } } }),
    });
    render(<AddProductBarcodePage />);
    fireEvent.click(screen.getByRole('button', { name: 'Capture barcode' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Update matched stock' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit matched product' }));
    expect(state.push.mock.calls).toEqual([['/inventory'], ['/products']]);
    fireEvent.click(screen.getByRole('button', { name: 'foundation.barcode.scanAnother' }));
    expect((screen.getByLabelText('foundation.barcode.barcode') as HTMLInputElement).value).toBe(
      ''
    );
    expect(state.createProduct).not.toHaveBeenCalled();
  });

  it.each([
    ['450 g', '450', 'g'],
    ['loose', '', ''],
    [undefined, '', ''],
  ])(
    'prefills only explicit external pack information for %s',
    async (quantity, expectedValue, expectedUnit) => {
      state.lookupBarcode.mockReturnValue({
        unwrap: async () => ({
          data: {
            found: true,
            source: 'EXTERNAL',
            data: {
              name: 'Dry peas',
              brand: 'Shop brand',
              category_hint: 'en:groceries',
              quantity,
            },
          },
        }),
      });
      render(<AddProductBarcodePage />);
      fireEvent.click(screen.getByRole('button', { name: 'Capture barcode' }));
      expect(
        ((await screen.findByLabelText('products.productName *')) as HTMLInputElement).value
      ).toBe('Dry peas');
      expect((screen.getByLabelText('products.brand') as HTMLInputElement).value).toBe(
        'Shop brand'
      );
      expect((screen.getByLabelText('foundation.barcode.unit') as HTMLInputElement).value).toBe(
        expectedUnit
      );
      expect(
        (screen.getByLabelText('foundation.barcode.unitValue') as HTMLInputElement).value
      ).toBe(expectedValue);
      expect(state.createProduct).not.toHaveBeenCalled();
    }
  );

  it('keeps lookup errors recoverable and permits manual entry after a failed camera scan', async () => {
    state.lookupBarcode.mockReturnValue({
      unwrap: async () => {
        throw { data: { message: 'Catalogue offline' } };
      },
    });
    render(<AddProductBarcodePage />);
    fireEvent.click(screen.getByRole('button', { name: 'Camera error' }));
    expect(await screen.findByText('Camera unavailable')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('foundation.barcode.barcode'), {
      target: { value: '1234567' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'foundation.barcode.check' }));
    expect(await screen.findByText('Catalogue offline')).toBeTruthy();
    expect(state.lookupBarcode).toHaveBeenCalledWith('1234567');
    expect(state.createProduct).not.toHaveBeenCalled();
  });

  it('keeps a newly scanned item open while its owner adds a category and uses that category’s tax defaults', async () => {
    state.mobile = true;
    render(<AddProductBarcodePage />);
    expect(screen.getByText('foundation.barcode.manualHint')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Capture barcode' }));
    await screen.findByText('foundation.barcode.createNew');
    fireEvent.click(screen.getByRole('button', { name: 'products.createProductButton' }));
    expect(await screen.findByText('foundation.barcode.fillRequired')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'products.addNewCategory' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save category' }));
    expect(screen.queryByText('Save category')).toBeNull();
    expect((screen.getByLabelText('taxFields.hsnCode') as HTMLInputElement).value).toBe('0902');
    expect((screen.getByLabelText('products.gstLabel') as HTMLInputElement).value).toBe('5');
    expect(state.createProduct).not.toHaveBeenCalled();
  });
  it('includes the reviewed UQC quantity factor in the barcode-create contract', async () => {
    render(<AddProductBarcodePage />);
    fireEvent.change(screen.getByLabelText('foundation.barcode.barcode'), {
      target: { value: '890000000001' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'foundation.barcode.check' }));

    await screen.findByText('foundation.barcode.createNew');
    fireEvent.change(screen.getByLabelText('foundation.barcode.masterName *'), {
      target: { value: 'Atta' },
    });
    fireEvent.change(screen.getByLabelText('products.productName *'), {
      target: { value: 'Atta 5 kg' },
    });
    fireEvent.change(screen.getByLabelText('products.mrpPriceLabel'), {
      target: { value: '300' },
    });
    fireEvent.change(screen.getByLabelText('products.sellingPriceLabel'), {
      target: { value: '280' },
    });
    fireEvent.change(screen.getByLabelText('products.purchaseCostLabel'), {
      target: { value: '240' },
    });
    fireEvent.change(screen.getByLabelText('taxFields.uqcQuantityFactor'), {
      target: { value: '5' },
    });
    fireEvent.change(screen.getByLabelText('products.gstLabel'), {
      target: { value: '1.5' },
    });
    fireEvent.change(screen.getByLabelText('foundation.barcode.initialQuantity *'), {
      target: { value: '2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'products.createProductButton' }));

    await waitFor(() => expect(state.createProduct).toHaveBeenCalledOnce());
    expect(state.createProduct).toHaveBeenCalledWith(
      expect.objectContaining({
        variant: expect.objectContaining({
          gstPercent: 1.5,
          uqcQuantityFactor: 5,
          purchasePrice: 240,
        }),
      })
    );
  });

  it('registers the reviewed barcode after keyboard entry and keeps the cashier’s tax override', async () => {
    state.categories = [
      { id: 3, name: 'Grains', is_active: true, default_hsn_code: '1006', default_gst_percent: 5 },
      { id: 7, name: 'Spices', is_active: true, default_hsn_code: '0904', default_gst_percent: 12 },
    ];
    render(<AddProductBarcodePage />);
    const change = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    const barcode = screen.getByLabelText('foundation.barcode.barcode');
    change('foundation.barcode.barcode', '  ');
    fireEvent.keyDown(barcode, { key: 'Enter' });
    expect(state.lookupBarcode).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'foundation.barcode.check' }));
    expect(await screen.findByText('foundation.barcode.pleaseEnter')).toBeTruthy();
    change('foundation.barcode.barcode', ' 00123456 ');
    fireEvent.keyDown(barcode, { key: 'Enter' });
    await screen.findByText('foundation.barcode.createNew');
    expect(state.lookupBarcode).toHaveBeenCalledWith('00123456');

    const category = screen.getByRole('combobox', { name: 'products.category *' });
    fireEvent.focus(category);
    fireEvent.change(category, { target: { value: 'Grains' } });
    fireEvent.keyDown(category, { key: 'Enter' });
    expect((screen.getByLabelText('taxFields.hsnCode') as HTMLInputElement).value).toBe('1006');
    change('taxFields.hsnCode', '1001');
    fireEvent.focus(category);
    fireEvent.change(category, { target: { value: 'Spices' } });
    fireEvent.keyDown(category, { key: 'Enter' });
    expect((screen.getByLabelText('taxFields.hsnCode') as HTMLInputElement).value).toBe('1001');
    expect((screen.getByLabelText('products.gstLabel') as HTMLInputElement).value).toBe('12');

    change('foundation.barcode.masterName *', 'Cumin');
    change('products.productName *', 'Cumin pouch');
    change('products.brand', 'Merchant');
    change('products.sku', 'C-100');
    change('foundation.barcode.unit', 'g');
    change('foundation.barcode.unitValue', '100');
    change('taxFields.unitLabel', 'pouch');
    change('products.mrpPriceLabel', '12');
    change('products.sellingPriceLabel', '10');
    change('foundation.barcode.initialQuantity *', '0');
    fireEvent.click(screen.getByRole('button', { name: 'products.createProductButton' }));
    await waitFor(() => expect(state.createProduct).toHaveBeenCalledOnce());
    expect(state.createProduct).toHaveBeenCalledWith(
      expect.objectContaining({
        barcode: '00123456',
        productMaster: { name: 'Cumin', brand: 'Merchant', categoryName: 'Spices' },
        product: { name: 'Cumin pouch', categoryId: 7, hsnCode: '1001' },
        variant: expect.objectContaining({
          sku: 'C-100',
          gstPercent: 12,
          unit: 'g',
          unitValue: 100,
          unitLabel: 'pouch',
        }),
        inventory: { quantity: 0 },
      })
    );
  });

  it('blocks an invalid HSN before creating a barcode product', async () => {
    render(<AddProductBarcodePage />);
    fireEvent.change(screen.getByLabelText('foundation.barcode.barcode'), {
      target: { value: '890000000001' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'foundation.barcode.check' }));

    await screen.findByText('foundation.barcode.createNew');
    fireEvent.change(screen.getByLabelText('foundation.barcode.masterName *'), {
      target: { value: 'Atta' },
    });
    fireEvent.change(screen.getByLabelText('products.productName *'), {
      target: { value: 'Atta 5 kg' },
    });
    fireEvent.change(screen.getByLabelText('products.mrpPriceLabel'), {
      target: { value: '300' },
    });
    fireEvent.change(screen.getByLabelText('products.sellingPriceLabel'), {
      target: { value: '280' },
    });
    fireEvent.change(screen.getByLabelText('foundation.barcode.initialQuantity *'), {
      target: { value: '2' },
    });
    fireEvent.change(screen.getByLabelText('taxFields.hsnCode'), {
      target: { value: '1234567' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'products.createProductButton' }));

    expect(state.createProduct).not.toHaveBeenCalled();
    expect(screen.getByText('taxFields.hsnCodeInvalid')).toBeTruthy();
  });

  it('ignores an older lookup after another barcode is scanned and turns off counter capture while reviewing that product', async () => {
    let finishOld!: (value: unknown) => void;
    const old = new Promise((resolve) => {
      finishOld = resolve;
    });
    state.lookupBarcode.mockReturnValueOnce({ unwrap: () => old }).mockReturnValueOnce({
      unwrap: () =>
        Promise.resolve({
          data: { found: true, source: 'EXTERNAL', data: { name: 'Correct carton' } },
        }),
    });
    render(<AddProductBarcodePage />);
    const start = state.scanner.mock.lastCall![1] as (code: string) => void;
    act(() => {
      start('old-barcode');
      start('new-barcode');
    });
    expect(
      ((await screen.findByLabelText('products.productName *')) as HTMLInputElement).value
    ).toBe('Correct carton');
    await act(async () =>
      finishOld({ data: { found: true, source: 'LOCAL', data: { name: 'Stale carton' } } })
    );
    expect(screen.queryByRole('button', { name: 'Edit matched product' })).toBeNull();
    expect(state.scanner.mock.lastCall![0]).toBe(false);
    expect(state.createProduct).not.toHaveBeenCalled();
  });
  it('discards a late failure after manual barcode correction and restores counter capture for a new item', async () => {
    let rejectOld!: (reason: Error) => void;
    const previous = new Promise((_resolve, reject) => {
      rejectOld = reject;
    });
    state.lookupBarcode.mockReturnValueOnce({ unwrap: () => previous }).mockReturnValueOnce({
      unwrap: () =>
        Promise.resolve({ data: { found: true, source: 'LOCAL', data: { name: 'Confirmed' } } }),
    });
    render(<AddProductBarcodePage />);
    const input = screen.getByLabelText('foundation.barcode.barcode');
    const check = screen.getByRole('button', { name: 'foundation.barcode.check' });
    fireEvent.change(input, { target: { value: 'old' } });
    fireEvent.click(check);
    fireEvent.change(input, { target: { value: 'new' } });
    await act(async () => rejectOld(new Error('Outdated failure')));
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(check);
    await screen.findByRole('button', { name: 'Edit matched product' });
    expect(state.scanner.mock.lastCall![0]).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'foundation.barcode.scanAnother' }));
    expect(state.scanner.mock.lastCall![0]).toBe(true);
  });
  it('uses the external category hint and its tax defaults, validates stock and landed costs, then retries registration', async () => {
    state.categories = [
      {
        id: 7,
        name: 'Groceries',
        is_active: true,
        default_hsn_code: '1006',
        default_gst_percent: 5,
      },
    ];
    state.lookupBarcode.mockReturnValue({
      unwrap: () =>
        Promise.resolve({
          data: {
            found: true,
            source: 'EXTERNAL',
            data: {
              name: 'Brown rice',
              brand: 'Fixture',
              category_hint: 'en:groceries',
              quantity: '500 g',
            },
          },
        }),
    });
    state.createProduct.mockReturnValueOnce({
      unwrap: () => Promise.reject({ data: { message: 'Unable to save product' } }),
    });
    render(<AddProductBarcodePage />);
    fireEvent.click(screen.getByRole('button', { name: 'Capture barcode' }));
    const name = await screen.findByLabelText('products.productName *');
    expect((name as HTMLInputElement).value).toBe('Brown rice');
    const field = (key: string) => screen.getByLabelText(key) as HTMLInputElement;
    const change = (key: string, value: string) =>
      fireEvent.change(field(key), { target: { value } });
    expect(field('taxFields.hsnCode').value).toBe('1006');
    expect(field('products.gstLabel').value).toBe('5');
    const save = screen.getByRole('button', { name: 'products.createProductButton' });
    change('products.mrpPriceLabel', '25');
    change('products.sellingPriceLabel', '20');
    change('foundation.barcode.initialQuantity *', '1.5');
    fireEvent.click(save);
    expect(await screen.findByText('foundation.barcode.fillRequired')).toBeTruthy();
    change('foundation.barcode.initialQuantity *', '2');
    change('products.purchaseCostLabel', '-1');
    fireEvent.click(save);
    expect(screen.getByText('products.purchaseCostInvalid')).toBeTruthy();
    change('products.purchaseCostLabel', '10');
    change('products.extraCostLabel', '-1');
    fireEvent.click(save);
    expect(screen.getByText('products.purchaseCostInvalid')).toBeTruthy();
    change('products.extraCostLabel', '2.75');
    change('taxFields.uqcQuantityFactor', '0');
    fireEvent.click(save);
    expect(screen.getAllByText('taxFields.uqcQuantityFactorInvalid').length).toBeGreaterThan(0);
    change('taxFields.uqcQuantityFactor', '0.5');
    change('products.gstLabel', '101');
    fireEvent.click(save);
    expect(screen.getByText('taxFields.unsupportedGstRate')).toBeTruthy();
    expect(state.createProduct).not.toHaveBeenCalled();
    change('products.gstLabel', '5');
    fireEvent.click(save);
    await screen.findByText('Unable to save product');
    fireEvent.click(save);
    await waitFor(() => expect(state.createProduct).toHaveBeenCalledTimes(2));
    expect(state.createProduct).toHaveBeenLastCalledWith(
      expect.objectContaining({
        productMaster: { name: 'Brown rice', brand: 'Fixture', categoryName: 'Groceries' },
        product: { name: 'Brown rice', hsnCode: '1006', categoryId: 7 },
        variant: expect.objectContaining({
          purchasePrice: 10,
          additionalCostPerUnit: 2.75,
          uqcQuantityFactor: 0.5,
          gstPercent: 5,
          unit: 'g',
          unitValue: 500,
        }),
        inventory: { quantity: 2 },
      })
    );
  });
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
