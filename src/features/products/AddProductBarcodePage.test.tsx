import React, { type PropsWithChildren } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AddProductBarcodePage } from './AddProductBarcodePage';

const state = vi.hoisted(() => ({
  lookupBarcode: vi.fn(),
  createProduct: vi.fn(),
  goBack: vi.fn(),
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
vi.mock('@core/api/categoryApi', () => ({ useGetCategoriesQuery: () => ({ data: { data: [] } }) }));
vi.mock('@components', () => ({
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
  AddCategoryModal: () => null,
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
    isPlatform: () => false,
  };
});

describe('AddProductBarcodePage GST quantity facts', () => {
  beforeEach(() => {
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
