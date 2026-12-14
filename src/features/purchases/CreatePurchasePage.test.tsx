import { selectTestChoice } from '@components/selectTestChoice';
import React, { type PropsWithChildren } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CreatePurchasePage from './CreatePurchasePage';

const state = vi.hoisted(() => ({
  createPurchase: vi.fn(() => ({ unwrap: () => Promise.resolve({ data: { id: '1' } }) })),
  loadPurchaseCosts: vi.fn(() => ({
    unwrap: () => Promise.resolve({ data: [{ variant_id: '1', purchase_price: 40 }] }),
  })),
  supplierPage: vi.fn(),
  suppliers: [
    {
      id: '7',
      name: 'Gemini Oils',
      phone: '9876543210',
      email: null,
      address: null,
      gstin: '27ABCDE1234F1Z5',
      state: 'Maharashtra',
      state_code: '27',
      default_purchase_firm_id: '2',
      default_purchase_firm: {
        id: '2',
        code: 'KJS',
        legal_name: 'KJS',
        display_name: 'KJS',
        is_active: true,
        is_default_sales: true,
      },
    },
  ] as Array<Record<string, unknown>>,
}));

afterEach(() => {
  cleanup();
  state.createPurchase.mockClear();
  vi.useRealTimers();
});

vi.mock('react-router', () => ({ useHistory: () => ({ push: vi.fn() }) }));
vi.mock('@core/hooks', () => ({
  useAppSelector: () => ({
    roles: ['OWNER'],
    state: 'ACTIVE',
    entitlements: ['LIVE_MARGIN_PREVIEW', 'INVENTORY', 'PRODUCTS', 'EXPIRY_TRACKING'],
    featureRoles: { LIVE_MARGIN_PREVIEW: ['OWNER'] },
  }),
}));
vi.mock('@core/auth/authSlice', () => ({
  selectCurrentUser: vi.fn(),
  selectCommercialAccess: vi.fn(),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('@components/Navbar', () => ({ Navbar: () => null }));
vi.mock('../../core/api/supplierApi', () => ({
  useGetSuppliersQuery: (params: { search?: string }) => ({
    currentData: { data: state.supplierPage(params) ?? state.suppliers },
  }),
}));
vi.mock('../../core/api/firmApi', () => ({
  useGetFirmsQuery: () => ({
    data: {
      data: {
        firms: [
          {
            id: '2',
            code: 'KJS',
            legal_name: 'KJS',
            display_name: 'KJS',
            is_active: true,
            is_default_sales: true,
          },
        ],
      },
    },
    isLoading: false,
  }),
}));
vi.mock('../../core/api/purchaseApi', () => ({
  useCreatePurchaseMutation: () => [state.createPurchase, { isLoading: false }],
}));
vi.mock('../../core/api/productApi', () => {
  const response = {
    data: [
      {
        id: '1',
        product_id: '3',
        product_name: 'Salt',
        sku: 'SALT-1',
        price: 50,
        gst_percent: 18,
        hsn_code: '2501',
      },
      { id: '2', product_id: '4', product_name: 'Saffron', sku: 'SAF', price: 80 },
    ],
  };
  return {
    useGetBillingCatalogQuery: () => ({ data: response, isFetching: false }),
    useLazyGetProductPurchaseCostsQuery: () => [state.loadPurchaseCosts],
    useLazySearchVariantsQuery: () => [vi.fn(), { currentData: response, isFetching: false }],
  };
});
vi.mock('@core/services/notificationService', () => ({
  default: { warning: vi.fn(), success: vi.fn(), handleApiError: vi.fn() },
}));
vi.mock('@components', () => ({
  SearchBar: ({
    onChange,
    onKeyDown,
    placeholder,
  }: {
    placeholder?: string;
    onChange: (value: string) => void;
    onKeyDown: React.KeyboardEventHandler<HTMLButtonElement>;
  }) =>
    placeholder === 'suppliers.searchSuppliers' ? (
      <input
        aria-label={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown as unknown as React.KeyboardEventHandler<HTMLInputElement>}
      />
    ) : (
      <button onClick={() => onChange('sa')} onKeyDown={onKeyDown}>
        search test product
      </button>
    ),
  Input: ({
    label,
    value,
    onChange,
    type,
  }: {
    label?: string;
    value?: string;
    onChange?: (value: string) => void;
    type?: string;
  }) => (
    <input
      aria-label={label}
      type={type}
      value={value}
      onChange={(event) => onChange?.(event.target.value)}
    />
  ),
  Button: ({
    children,
    onClick,
    disabled,
  }: PropsWithChildren<{
    onClick?: () => void;
    disabled?: boolean;
  }>) => (
    <button onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
  EmptyState: () => null,
}));
vi.mock('@ionic/react', () => {
  const Container = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    IonPage: Container,
    IonHeader: Container,
    IonToolbar: Container,
    IonTitle: Container,
    IonContent: Container,
    IonButtons: Container,
    IonCard: Container,
    IonCardHeader: Container,
    IonCardTitle: Container,
    IonCardContent: Container,
    IonList: Container,
    IonLabel: Container,
    IonText: Container,
    IonSelect: Container,
    IonSelectOption: Container,
    IonModal: ({ children, isOpen }: { children?: React.ReactNode; isOpen?: boolean }) =>
      isOpen ? <div>{children}</div> : null,
    IonBadge: Container,
    IonIcon: () => null,
    IonButton: ({ children, onClick }: PropsWithChildren<{ onClick?: () => void }>) => (
      <button onClick={onClick}>{children}</button>
    ),
    IonItem: ({ children, onClick }: PropsWithChildren<{ onClick?: () => void }>) => (
      <div role="button" tabIndex={0} onClick={onClick}>
        {children}
      </div>
    ),
  };
});
vi.mock('ionicons/icons', () => ({
  add: 'add',
  remove: 'remove',
  trash: 'trash',
  checkmarkCircle: 'checkmarkCircle',
}));

const selectSalt = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'search test product' }));
  fireEvent.click(screen.getByRole('button', { name: 'Salt SALT-1 ₹50' }));
  await screen.findByRole('spinbutton', { name: /Salt purchases.unitPrice/ });
};

describe('CreatePurchasePage pending amount', () => {
  it.each([' ', 'ArrowDown'])(
    'opens empty product search with %j and closes with Escape',
    (key) => {
      render(<CreatePurchasePage />);
      const search = screen.getByRole('button', { name: 'search test product' });
      fireEvent.keyDown(search, { key });
      expect(screen.getByRole('button', { name: /Salt/ })).toBeTruthy();
      fireEvent.keyDown(search, { key: 'Escape' });
      expect(screen.queryByRole('button', { name: /Salt/ })).toBeNull();
    }
  );

  it('defaults the purchase invoice to the Kolkata calendar date before dawn', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-03T23:59:00.000Z')); // 04 Nov, 05:29 IST

    render(<CreatePurchasePage />);

    expect((screen.getByLabelText('purchases.invoiceDateLabel') as HTMLInputElement).value).toBe(
      '2026-11-04'
    );
  });

  it('uses a readable theme-aware notice instead of danger text on a danger background', async () => {
    render(<CreatePurchasePage />);

    await selectSalt();

    const notice = screen
      .getAllByRole('status')
      .find((element) => element.classList.contains('purchase-pending-notice')) as HTMLElement;
    expect(notice.classList.contains('purchase-pending-notice')).toBe(true);
    expect(notice.textContent).toContain('purchases.pendingAmount');
    expect(notice.querySelector('ion-text[color="danger"]')).toBeNull();
  });

  it('previews a box-to-stock conversion before the purchase is submitted', async () => {
    render(<CreatePurchasePage />);

    await selectSalt();
    selectTestChoice(screen.getByRole('combobox', { name: /Salt purchases.enteredAs/ }), 'PACK');

    expect(
      (screen.getByRole('spinbutton', { name: /Salt purchases.pricePerPack/ }) as HTMLInputElement)
        .value
    ).toBe('800');
    expect(screen.getByText(/purchases.packCostPreview/)).toBeTruthy();

    fireEvent.change(screen.getByRole('spinbutton', { name: /Salt purchases.unitsPerPack/ }), {
      target: { value: '12' },
    });

    expect(screen.getByText(/purchases.stockConversionPreview/)).toBeTruthy();
    expect(
      (screen.getByRole('spinbutton', { name: /Salt purchases.unitsPerPack/ }) as HTMLInputElement)
        .value
    ).toBe('12');
    expect(
      (screen.getByRole('spinbutton', { name: /Salt purchases.pricePerPack/ }) as HTMLInputElement)
        .value
    ).toBe('480');
  });

  it('reviews tax-inclusive and tax-exclusive totals using server paise rounding', async () => {
    render(<CreatePurchasePage />);
    await selectSalt();

    expect(screen.getByText(/purchases.totalAmount/).textContent).toContain('₹40');
    selectTestChoice(screen.getByRole('combobox', { name: 'purchases.taxTreatment' }), 'EXCLUSIVE');
    expect(screen.getByText(/purchases.totalAmount/).textContent).toContain('₹47.2');
  });

  it('submits explicit tax, HSN, supplier jurisdiction and price treatment', async () => {
    render(<CreatePurchasePage />);
    fireEvent.click(screen.getByRole('button', { name: 'purchases.selectSupplierButton' }));
    fireEvent.click(screen.getByRole('button', { name: /Gemini Oils/ }));
    fireEvent.change(screen.getByLabelText('purchases.invoiceNumberLabel'), {
      target: { value: 'GEM-101' },
    });
    await selectSalt();
    fireEvent.change(screen.getByRole('spinbutton', { name: /Salt purchases.gstRate/ }), {
      target: { value: '40' },
    });
    fireEvent.change(screen.getByLabelText(/Salt purchases.hsnCode/), {
      target: { value: '100630' },
    });
    selectTestChoice(screen.getByRole('combobox', { name: 'purchases.taxTreatment' }), 'EXCLUSIVE');
    fireEvent.click(screen.getByRole('button', { name: 'purchases.createPurchaseButton' }));

    await vi.waitFor(() => expect(state.createPurchase).toHaveBeenCalledTimes(1));
    expect(state.createPurchase).toHaveBeenCalledWith(
      expect.objectContaining({
        supplier_id: 7,
        firm_id: 2,
        invoice_number: 'GEM-101',
        prices_include_tax: false,
        place_of_supply_code: '27',
        items: [expect.objectContaining({ variant_id: 1, gst_rate: 40, hsn_code: '100630' })],
      })
    );
  });

  it('accepts 4, 6 and 8 digit HSN codes but blocks 5 and 7 digits', async () => {
    render(<CreatePurchasePage />);
    fireEvent.click(screen.getByRole('button', { name: 'purchases.selectSupplierButton' }));
    fireEvent.click(screen.getByRole('button', { name: /Gemini Oils/ }));
    fireEvent.change(screen.getByLabelText('purchases.invoiceNumberLabel'), {
      target: { value: 'GEM-102' },
    });
    await selectSalt();

    const hsn = screen.getByLabelText(/Salt purchases.hsnCode/);
    const create = screen.getByRole('button', { name: 'purchases.createPurchaseButton' });

    for (const validHsn of ['1001', '100630', '10063020']) {
      fireEvent.change(hsn, { target: { value: validHsn } });
      expect(create.hasAttribute('disabled')).toBe(false);
    }
    for (const invalidHsn of ['10012', '1001234']) {
      fireEvent.change(hsn, { target: { value: invalidHsn } });
      fireEvent.click(create);
      expect(hsn.getAttribute('aria-invalid')).toBe('true');
      expect(document.getElementById(hsn.getAttribute('aria-describedby')!)?.textContent).toBe(
        'taxFields.hsnCodeInvalid'
      );
    }
    fireEvent.change(hsn, { target: { value: '1001' } });
    fireEvent.change(screen.getByRole('spinbutton', { name: /Salt purchases.gstRate/ }), {
      target: { value: '1.5' },
    });
    expect(create.hasAttribute('disabled')).toBe(false);
    expect(hsn.hasAttribute('aria-invalid')).toBe(false);
  });

  it('warns visibly when supplier state is incomplete', () => {
    state.suppliers = [{ ...state.suppliers[0], gstin: null, state: null, state_code: null }];
    render(<CreatePurchasePage />);
    fireEvent.click(screen.getByRole('button', { name: 'purchases.selectSupplierButton' }));
    fireEvent.click(screen.getByRole('button', { name: /Gemini Oils/ }));
    expect(screen.getByText('purchases.incompleteSupplierTaxIdentity')).toBeTruthy();
    state.suppliers = [
      {
        ...state.suppliers[0],
        gstin: '27ABCDE1234F1Z5',
        state: 'Maharashtra',
        state_code: '27',
      },
    ];
  });
});

vi.mock('@core/api/foodLicenceApi', () => ({
  useGetFoodLicencesQuery: () => ({
    data: { data: { licences: [], max_active: 3 } },
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useCreateFoodLicenceMutation: () => [vi.fn(), { isLoading: false }],
  useUpdateFoodLicenceMutation: () => [vi.fn(), { isLoading: false }],
}));

it('finds a supplier outside the first page, preserves the selected firm after search and submits its jurisdiction', async () => {
  const outside = {
    ...state.suppliers[0],
    id: '83',
    name: 'Remote supplier',
    phone: '9111111111',
    state: 'Gujarat',
    state_code: '24',
  };
  state.supplierPage.mockImplementation(({ search }: { search?: string }) =>
    search === '9111111111' ? [outside] : state.suppliers
  );
  try {
    render(<CreatePurchasePage />);
    fireEvent.click(screen.getByRole('button', { name: 'purchases.selectSupplierButton' }));
    const search = screen.getByRole('textbox', { name: 'suppliers.searchSuppliers' });
    fireEvent.change(search, { target: { value: '9111111111' } });
    expect(screen.queryByRole('button', { name: /Gemini Oils/ })).toBeNull();
    expect(await screen.findByRole('button', { name: /Remote supplier/ })).toBeTruthy();
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    fireEvent.keyDown(search, { key: 'ArrowUp' });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(
      screen.getByRole('button', { name: /purchases.selectSupplierSelected Remote supplier/ })
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText('purchases.invoiceNumberLabel'), {
      target: { value: 'IN-83' },
    });
    await selectSalt();
    fireEvent.click(screen.getByRole('button', { name: 'purchases.createPurchaseButton' }));
    await screen.findByText('purchases.selectSupplierButton');
    expect(state.createPurchase).toHaveBeenCalledWith(
      expect.objectContaining({ supplier_id: 83, firm_id: 2, place_of_supply_code: '24' })
    );
  } finally {
    state.supplierPage.mockReset();
  }
});

it('keeps pack prices, quantity and tax edits confined to the selected purchase line', async () => {
  render(<CreatePurchasePage />);
  await selectSalt();
  fireEvent.click(screen.getByRole('button', { name: 'search test product' }));
  fireEvent.click(screen.getByRole('button', { name: /Saffron/ }));
  const saffron = await screen.findByLabelText('Saffron purchases.unitPrice');
  const mode = screen.getByRole('combobox', { name: 'Salt purchases.enteredAs' });
  selectTestChoice(mode, 'PACK');
  fireEvent.change(screen.getByLabelText('Salt purchases.unitsPerPack'), { target: { value: '' } });
  expect((screen.getByLabelText('Salt purchases.unitsPerPack') as HTMLInputElement).value).toBe(
    '2'
  );
  fireEvent.change(screen.getByLabelText('Salt purchases.pricePerPack'), {
    target: { value: '95' },
  });
  selectTestChoice(mode, 'UNIT');
  expect((screen.getByLabelText('Salt purchases.unitPrice') as HTMLInputElement).value).toBe(
    '47.5'
  );
  expect((saffron as HTMLInputElement).value).toBe('80');
  await selectSalt();
  expect(screen.getByText(/purchases.totalAmount/).textContent).toContain('₹175');
});

it('rejects invalid batch dates and pack labels together and submits the corrected receipt', async () => {
  render(<CreatePurchasePage />);
  fireEvent.click(screen.getByRole('button', { name: 'purchases.selectSupplierButton' }));
  fireEvent.click(screen.getByRole('button', { name: /Gemini Oils/ }));
  fireEvent.change(screen.getByLabelText('purchases.invoiceNumberLabel'), {
    target: { value: 'PACK-22' },
  });
  await selectSalt();
  selectTestChoice(screen.getByLabelText('Salt purchases.enteredAs'), 'PACK');
  const label = screen.getByLabelText('Salt purchases.packLabel');
  const expiry = screen.getByLabelText('expiry.expiryDate');
  const made = screen.getByLabelText('expiry.manufacturingDate');
  const create = screen.getByRole('button', { name: 'purchases.createPurchaseButton' });
  fireEvent.change(label, { target: { value: ' ' } });
  fireEvent.change(screen.getByLabelText('expiry.batch'), { target: { value: ' B22 ' } });
  fireEvent.change(made, { target: { value: '2025-05-02' } });
  fireEvent.change(expiry, { target: { value: '2025-05-01' } });
  fireEvent.click(create);
  for (const field of [label, made, expiry])
    expect(field.getAttribute('aria-invalid')).toBe('true');
  expect(state.createPurchase).not.toHaveBeenCalled();
  fireEvent.change(label, { target: { value: ' Case ' } });
  fireEvent.change(expiry, { target: { value: '2099-05-01' } });
  fireEvent.click(create);
  await vi.waitFor(() =>
    expect(state.createPurchase).toHaveBeenCalledWith(
      expect.objectContaining({
        items: [
          expect.objectContaining({
            variant_id: 1,
            purchase_unit_label: 'Case',
            units_per_purchase_unit: 20,
            unit_price: 800,
            batch_number: 'B22',
            manufacturing_date: '2025-05-02',
            expiry_date: '2099-05-01',
          }),
        ],
      })
    )
  );
});

it('keeps repeated keyboard selections while cost is loading and prices the received units once', async () => {
  type CostResult = { data: { variant_id: string; purchase_price: number }[] };
  let finishCost!: (result: CostResult) => void;
  const pendingCost = new Promise<CostResult>((resolve) => {
    finishCost = resolve;
  });
  state.loadPurchaseCosts.mockClear();
  state.loadPurchaseCosts.mockReturnValueOnce({ unwrap: () => pendingCost });
  render(<CreatePurchasePage />);
  fireEvent.click(screen.getByRole('button', { name: 'purchases.selectSupplierButton' }));
  fireEvent.click(screen.getByRole('button', { name: /Gemini Oils/ }));
  fireEvent.change(screen.getByLabelText('purchases.invoiceNumberLabel'), {
    target: { value: 'RECEIVED-01' },
  });
  const search = screen.getByRole('button', { name: 'search test product' });
  const key = (value: string) => fireEvent.keyDown(search, { key: value });
  key(' ');
  fireEvent.keyDown(search, { key: 'Enter', isComposing: true });
  expect(state.loadPurchaseCosts).not.toHaveBeenCalled();
  key('ArrowUp');
  key('Enter');
  key(' ');
  key('Enter');
  expect(state.loadPurchaseCosts).toHaveBeenCalledTimes(1);
  await act(async () => finishCost({ data: [{ variant_id: '1', purchase_price: 36.5 }] }));
  const price = await screen.findByRole('spinbutton', { name: /Salt purchases.unitPrice/ });
  expect((price as HTMLInputElement).value).toBe('36.5');
  key(' ');
  key('Enter');
  fireEvent.click(screen.getByRole('button', { name: 'purchases.createPurchaseButton' }));
  await waitFor(() => expect(state.createPurchase).toHaveBeenCalledOnce());
  expect(state.createPurchase).toHaveBeenCalledWith(
    expect.objectContaining({
      items: [expect.objectContaining({ variant_id: 1, quantity: 3, unit_price: 36.5 })],
    })
  );
});
