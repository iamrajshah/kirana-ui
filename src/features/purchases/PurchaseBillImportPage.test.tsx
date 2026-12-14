import React, { type PropsWithChildren } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import PurchaseBillImportPage from './PurchaseBillImportPage';

const state = vi.hoisted(() => ({
  activeUser: { id: 'user-1', roles: ['OWNER'], tenant: { id: 'tenant-1' } },
  supplierSearch: vi.fn(),
  supplierRecord: vi.fn(),
  retrySupplier: vi.fn(),
  supplierUnavailable: false,
  extract: vi.fn(),
  ocr: vi.fn(),
  confirm: vi.fn(),
  getDraft: vi.fn(),
  replace: vi.fn(),
  expiryAccess: true,
  recoveryData: null as Record<string, unknown> | null,
  recoveryError: false,
}));

vi.mock('./purchaseBillOcr', () => ({
  attemptPurchaseBillImageOcr: (...args: unknown[]) => state.ocr(...args),
}));
vi.mock('react-router-dom', () => ({
  useHistory: () => ({ replace: state.replace }),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('@components/Navbar', () => ({ Navbar: () => null }));
vi.mock('@core/auth/authSlice', () => ({
  selectCurrentUser: 'current-user-selector',
  selectCommercialAccess: 'commercial-selector',
}));
vi.mock('@core/hooks', () => ({
  useAppSelector: (selector: string) =>
    selector === 'current-user-selector' ? state.activeUser : { status: 'ACTIVE' },
}));
vi.mock('@core/commercial/commercialAccess', () => ({
  canUseCommercialFeature: () => state.expiryAccess,
}));
vi.mock('@core/api/purchaseImportApi', () => ({
  useExtractPurchaseBillMutation: () => [state.extract, { isLoading: false }],
  useConfirmPurchaseImportMutation: () => [state.confirm, { isLoading: false }],
  useGetPurchaseImportDraftQuery: (draftId: string, options: { skip: boolean }) => {
    state.getDraft(draftId, options);
    return {
      currentData: state.recoveryData ? { data: state.recoveryData } : undefined,
      isFetching: false,
      isError: state.recoveryError,
    };
  },
}));
vi.mock('@core/api/supplierApi', () => {
  const first = { id: '7', name: 'Gemini Oils', is_active: true, default_purchase_firm_id: '3' };
  const distant = {
    id: '107',
    name: 'Coastal Foods',
    phone: '5559991111',
    is_active: true,
    default_purchase_firm_id: '8',
  };
  return {
    useGetSuppliersQuery: (args: { search?: string }) => {
      state.supplierSearch(args);
      return {
        currentData: { data: args.search === '9991111' ? [distant] : [first] },
        refetch: state.retrySupplier,
      };
    },
    useGetSupplierByIdQuery: (id: string, { skip }: { skip: boolean }) => {
      state.supplierRecord(id, { skip });
      const visible = !skip && id === distant.id;
      return {
        currentData: visible ? { data: distant } : undefined,
        isError: !skip && id !== distant.id && state.supplierUnavailable,
        refetch: state.retrySupplier,
      };
    },
  };
});
vi.mock('@core/api/firmApi', () => ({
  useGetFirmsQuery: () => ({
    data: {
      data: {
        firms: [
          {
            id: '3',
            display_name: 'Jitendra Trading',
            is_default_sales: true,
            is_active: true,
          },
          { id: '8', display_name: 'Coastal Branch', is_default_sales: false, is_active: true },
        ],
      },
    },
  }),
}));
vi.mock('@core/api/productApi', () => ({
  useSearchVariantsQuery: ({ search }: { search: string }, { skip }: { skip: boolean }) => {
    const result = {
      id: '42',
      product_name: 'Sugar 1 kg',
      sku: 'SUGAR-1KG',
      gst_percent: 5,
      hsn_code: '1701',
    };
    return {
      data: { data: [result] },
      currentData: !skip && /sugar/i.test(search) ? { data: [result] } : undefined,
      isFetching: !skip && search === 'pending',
    };
  },
}));
vi.mock('@ionic/react', () => {
  const Container = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    IonPage: Container,
    IonContent: Container,
    IonBadge: Container,
    IonIcon: Container,
    IonProgressBar: Container,
    IonSpinner: Container,
    IonSelect: ({
      children,
      value,
      onIonChange,
    }: PropsWithChildren<{
      value?: string;
      onIonChange?: (event: { detail: { value: string } }) => void;
    }>) => (
      <select
        value={value}
        onChange={(event) => onIonChange?.({ detail: { value: event.target.value } })}
      >
        {children}
      </select>
    ),
    IonSelectOption: ({ children, value }: PropsWithChildren<{ value?: string }>) => (
      <option value={value}>{children}</option>
    ),
    IonButton: ({
      children,
      onClick,
      disabled,
    }: PropsWithChildren<{ onClick?: () => void; disabled?: boolean }>) => (
      <button onClick={onClick} disabled={disabled}>
        {children}
      </button>
    ),
  };
});

afterEach(() => {
  state.activeUser = { id: 'user-1', roles: ['OWNER'], tenant: { id: 'tenant-1' } };
  cleanup();
  state.supplierUnavailable = false;
  state.retrySupplier.mockClear();
  state.supplierSearch.mockClear();
  state.supplierRecord.mockClear();
  state.ocr.mockReset();
  state.extract.mockReset();
  state.confirm.mockReset();
  state.getDraft.mockReset();
  state.replace.mockReset();
  state.expiryAccess = true;
  state.recoveryData = null;
  state.recoveryError = false;
  sessionStorage.clear();
  window.history.replaceState({}, '', '/purchases/import-bill');
});

it('keeps an extracted bill read-only until the user explicitly confirms the review', async () => {
  state.extract.mockReturnValue({
    unwrap: () =>
      Promise.resolve({
        data: {
          draftId: 'draft-1',
          status: 'READY',
          supplier: { id: '7', name: 'Gemini Oils' },
          invoiceNumber: 'GEM-44',
          invoiceDate: '2026-11-04',
          subtotal: 2666.67,
          taxAmount: 133.33,
          totalAmount: 2800,
          warnings: [],
          items: [
            {
              lineId: 'line-1',
              variantId: '19',
              productName: 'Gemini Oil 1 L',
              sku: 'GEM-OIL-1L',
              quantity: 2,
              unitPrice: 1400,
              gstRate: 5,
              confidence: 0.93,
            },
          ],
        },
      }),
  });
  state.confirm.mockReturnValue({
    unwrap: () =>
      Promise.resolve({
        data: { draftId: 'draft-1', status: 'CONFIRMED', purchase: { id: '88' } },
      }),
  });

  const { container } = render(<PurchaseBillImportPage />);
  const inputs = container.querySelectorAll<HTMLInputElement>('input[type="file"]');
  const invoice = new File(['supplier invoice'], 'invoice.pdf', {
    type: 'application/pdf',
  });
  fireEvent.change(inputs[1], { target: { files: [invoice] } });

  expect(await screen.findByText('Gemini Oil 1 L')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('purchaseImport.purchaseMode'), {
    target: { value: 'PACK' },
  });
  expect(screen.getByText('purchaseImport.stockUnits')).toBeTruthy();
  const confirmButton = screen.getByRole('button', {
    name: 'purchaseImport.confirmPurchase',
  });
  expect(confirmButton.hasAttribute('disabled')).toBe(true);
  expect(state.confirm).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('checkbox'));
  expect(confirmButton.hasAttribute('disabled')).toBe(false);
  fireEvent.click(confirmButton);

  await waitFor(() => expect(state.confirm).toHaveBeenCalledTimes(1));
  expect(state.confirm).toHaveBeenCalledWith(
    expect.objectContaining({
      draftId: 'draft-1',
      supplier_id: 7,
      firm_id: 3,
      invoice_number: 'GEM-44',
      items: [
        expect.objectContaining({
          variant_id: 19,
          quantity: 2,
          unit_price: 1400,
          gst_rate: 5,
          units_per_purchase_unit: 20,
          purchase_unit_label: 'Box',
        }),
      ],
      prices_include_tax: true,
      acknowledge_total_mismatch: false,
    })
  );
  await waitFor(() => expect(state.replace).toHaveBeenCalledWith('/purchases/88'));
});

it('supports the 40% GST rate and only 4, 6 or 8 digit HSN codes during review', async () => {
  state.extract.mockReturnValue({
    unwrap: () =>
      Promise.resolve({
        data: {
          draftId: 'draft-statutory-rate',
          status: 'READY',
          supplier: { id: '7', name: 'Gemini Oils' },
          invoiceNumber: 'GEM-40',
          invoiceDate: '2026-11-04',
          subtotal: 95.24,
          taxAmount: 4.76,
          totalAmount: 100,
          warnings: [],
          items: [
            {
              lineId: 'line-1',
              variantId: '19',
              productName: 'Gemini Oil 1 L',
              sku: 'GEM-OIL-1L',
              quantity: 1,
              unitPrice: 100,
              gstRate: 5,
              hsnCode: '1001',
              confidence: 0.93,
            },
          ],
        },
      }),
  });
  state.confirm.mockReturnValue({
    unwrap: () =>
      Promise.resolve({
        data: {
          draftId: 'draft-statutory-rate',
          status: 'CONFIRMED',
          purchase: { id: '93' },
        },
      }),
  });

  const { container } = render(<PurchaseBillImportPage />);
  const invoice = new File(['supplier invoice'], 'invoice.pdf', { type: 'application/pdf' });
  fireEvent.change(container.querySelectorAll<HTMLInputElement>('input[type="file"]')[1], {
    target: { files: [invoice] },
  });

  expect(await screen.findByText('Gemini Oil 1 L')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('purchaseImport.confirmReview'));

  const hsn = screen.getByLabelText('purchaseImport.hsnCode');
  const confirm = screen.getByRole('button', { name: 'purchaseImport.confirmPurchase' });
  await waitFor(() => expect(confirm.hasAttribute('disabled')).toBe(false));
  for (const invalidHsn of ['10012', '1001234']) {
    fireEvent.change(hsn, { target: { value: invalidHsn } });
    fireEvent.click(screen.getByLabelText('purchaseImport.confirmReview'));
    expect(confirm.hasAttribute('disabled')).toBe(true);
  }
  for (const validHsn of ['1001', '100630', '10063020']) {
    fireEvent.change(hsn, { target: { value: validHsn } });
    fireEvent.click(screen.getByLabelText('purchaseImport.confirmReview'));
    expect(confirm.hasAttribute('disabled')).toBe(false);
  }

  const gstRate = screen.getByRole('spinbutton', {
    name: /Gemini Oil 1 L purchaseImport.taxRate/,
  });
  for (const customRate of ['0.1', '1.5', '2.75', '40']) {
    fireEvent.change(gstRate, { target: { value: customRate } });
    fireEvent.click(screen.getByLabelText('purchaseImport.confirmReview'));
    expect(confirm.hasAttribute('disabled')).toBe(false);
  }
  fireEvent.click(confirm);

  await waitFor(() => expect(state.confirm).toHaveBeenCalledTimes(1));
  expect(state.confirm).toHaveBeenCalledWith(
    expect.objectContaining({
      draftId: 'draft-statutory-rate',
      items: [expect.objectContaining({ gst_rate: 40, hsn_code: '10063020' })],
    })
  );
});

it('rejects documents larger than the server five-megabyte limit before upload', async () => {
  const { container } = render(<PurchaseBillImportPage />);
  const inputs = container.querySelectorAll<HTMLInputElement>('input[type="file"]');
  const oversized = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'large.pdf', {
    type: 'application/pdf',
  });

  fireEvent.change(inputs[1], { target: { files: [oversized] } });

  expect((await screen.findByRole('alert')).textContent).toContain('purchaseImport.fileTooLarge');
  expect(state.extract).not.toHaveBeenCalled();
});

it('blocks confirmation until a material supplier-total mismatch is acknowledged', async () => {
  state.extract.mockReturnValue({
    unwrap: () =>
      Promise.resolve({
        data: {
          draftId: 'draft-mismatch',
          status: 'NEEDS_REVIEW',
          supplier: { id: '7', name: 'Gemini Oils' },
          invoiceNumber: 'GEM-45',
          invoiceDate: '2026-11-04',
          subtotal: 80,
          taxAmount: 0,
          totalAmount: 80,
          warnings: [],
          items: [
            {
              lineId: 'line-1',
              variantId: '19',
              productName: 'Gemini Oil 1 L',
              quantity: 1,
              unitPrice: 100,
              gstRate: 0,
            },
          ],
        },
      }),
  });
  state.confirm.mockReturnValue({
    unwrap: () =>
      Promise.resolve({
        data: { draftId: 'draft-mismatch', status: 'CONFIRMED', purchase: { id: '90' } },
      }),
  });

  const { container } = render(<PurchaseBillImportPage />);
  const invoice = new File(['supplier invoice'], 'invoice.pdf', { type: 'application/pdf' });
  fireEvent.change(container.querySelectorAll<HTMLInputElement>('input[type="file"]')[1], {
    target: { files: [invoice] },
  });

  expect(await screen.findByText('purchaseImport.materialMismatch')).toBeTruthy();
  const confirmButton = screen.getByRole('button', { name: 'purchaseImport.confirmPurchase' });
  const confirmations = screen.getAllByRole('checkbox');
  fireEvent.click(confirmations[1]);
  expect(confirmButton.hasAttribute('disabled')).toBe(true);
  fireEvent.click(confirmations[0]);
  expect(confirmButton.hasAttribute('disabled')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'purchaseImport.addItem' }));
  expect((confirmations[0] as HTMLInputElement).checked).toBe(false);
  const removeButtons = screen.getAllByRole('button', { name: 'purchaseImport.removeItem' });
  fireEvent.click(removeButtons[removeButtons.length - 1]);
  fireEvent.click(screen.getByLabelText('purchaseImport.confirmMismatch'));
  fireEvent.click(screen.getByLabelText('purchaseImport.confirmReview'));
  fireEvent.click(confirmButton);
  await waitFor(() => expect(state.confirm).toHaveBeenCalledTimes(1));
  expect(state.confirm).toHaveBeenCalledWith(
    expect.objectContaining({ acknowledge_total_mismatch: true })
  );
});

it('does not expose or submit expiry data without separate expiry entitlement', async () => {
  state.expiryAccess = false;
  state.extract.mockReturnValue({
    unwrap: () =>
      Promise.resolve({
        data: {
          draftId: 'draft-no-expiry',
          status: 'READY',
          supplier: { id: '7', name: 'Gemini Oils' },
          invoiceNumber: 'GEM-46',
          invoiceDate: '2026-11-04',
          subtotal: 100,
          taxAmount: 0,
          totalAmount: 100,
          warnings: [],
          items: [
            {
              lineId: 'line-1',
              variantId: '19',
              productName: 'Gemini Oil 1 L',
              quantity: 1,
              unitPrice: 100,
              batchNumber: 'LOT-1',
              expiryDate: '2027-11-04',
            },
          ],
        },
      }),
  });
  state.confirm.mockReturnValue({
    unwrap: () =>
      Promise.resolve({
        data: { draftId: 'draft-no-expiry', status: 'CONFIRMED', purchase: { id: '89' } },
      }),
  });

  const { container } = render(<PurchaseBillImportPage />);
  const invoice = new File(['supplier invoice'], 'invoice.pdf', { type: 'application/pdf' });
  fireEvent.change(container.querySelectorAll<HTMLInputElement>('input[type="file"]')[1], {
    target: { files: [invoice] },
  });

  expect(await screen.findByText('Gemini Oil 1 L')).toBeTruthy();
  expect(screen.queryByLabelText('expiry.batch')).toBeNull();
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'purchaseImport.confirmPurchase' }));
  await waitFor(() => expect(state.confirm).toHaveBeenCalledTimes(1));
  const payload = state.confirm.mock.calls[0][0];
  expect(payload.items[0]).not.toHaveProperty('batch_number');
  expect(payload.items[0]).not.toHaveProperty('expiry_date');
});

it('recovers from zero, spurious and missed OCR lines with explicit add and remove controls', async () => {
  state.extract.mockReturnValue({
    unwrap: () =>
      Promise.resolve({
        data: {
          draftId: 'draft-manual-lines',
          status: 'NEEDS_REVIEW',
          supplier: { id: '7', name: 'Gemini Oils' },
          invoiceNumber: 'GEM-47',
          invoiceDate: '2026-11-04',
          subtotal: 100,
          taxAmount: 0,
          totalAmount: 100,
          warnings: ['One line could not be recognised'],
          items: [
            {
              lineId: 'spurious-line',
              productName: 'OCR noise',
              quantity: 1,
              unitPrice: 100,
            },
          ],
        },
      }),
  });
  state.confirm.mockReturnValue({
    unwrap: () =>
      Promise.resolve({
        data: { draftId: 'draft-manual-lines', status: 'CONFIRMED', purchase: { id: '91' } },
      }),
  });

  const { container } = render(<PurchaseBillImportPage />);
  const invoice = new File(['supplier invoice'], 'invoice.pdf', { type: 'application/pdf' });
  fireEvent.change(container.querySelectorAll<HTMLInputElement>('input[type="file"]')[1], {
    target: { files: [invoice] },
  });

  expect(await screen.findByText('OCR noise')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'purchaseImport.removeItem' }));
  expect(screen.getByText('purchaseImport.noItems')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'purchaseImport.addItem' }));
  const productSearch = screen.getByRole('textbox', { name: 'purchaseImport.searchProduct' });
  expect(screen.queryByRole('button', { name: /Sugar 1 kg/ })).toBeNull();
  fireEvent.change(productSearch, { target: { value: 'Sugar' } });
  fireEvent.click(screen.getByRole('button', { name: /Sugar 1 kg/ }));
  fireEvent.change(screen.getByLabelText('purchases.unitPrice'), { target: { value: '100' } });
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'purchaseImport.confirmPurchase' }));

  await waitFor(() => expect(state.confirm).toHaveBeenCalledTimes(1));
  expect(state.confirm).toHaveBeenCalledWith(
    expect.objectContaining({
      items: [
        expect.objectContaining({
          variant_id: 42,
          quantity: 1,
          unit_price: 100,
          gst_rate: 5,
          hsn_code: '1701',
        }),
      ],
    })
  );
});

it('restores tenant-scoped reviewed edits after refresh and safely retries a lost confirmation', async () => {
  const recoveryKey = 'kirana.purchase-import-draft:tenant-1:user-1';
  const storedDraft = {
    draftId: 'draft-retry',
    status: 'READY',
    supplier: { id: '7', name: 'Gemini Oils' },
    invoiceNumber: 'GEM-48',
    invoiceDate: '2026-11-04',
    subtotal: 125,
    taxAmount: 0,
    totalAmount: 125,
    warnings: [],
    items: [
      {
        lineId: 'line-1',
        variantId: '19',
        productName: 'Gemini Oil 1 L',
        quantity: 1,
        unitPrice: 125,
        gstRate: 0,
        purchaseMode: 'UNIT',
        purchaseUnitLabel: 'Box',
        unitsPerPurchaseUnit: 20,
      },
    ],
  };
  sessionStorage.setItem(
    recoveryKey,
    JSON.stringify({
      version: 1,
      draft: storedDraft,
      selectedSupplierId: '7',
      selectedFirmId: '3',
      foodLicenceId: '11',
      firmWasOverridden: false,
      pricesIncludeTax: true,
      paymentAmount: '0',
      paymentMode: 'CASH',
    })
  );
  window.history.replaceState({}, '', '/purchases/import-bill?draftId=draft-retry');
  state.recoveryData = {
    ...storedDraft,
    status: 'CONFIRMED',
    subtotal: 100,
    totalAmount: 100,
    items: [{ ...storedDraft.items[0], unitPrice: 100 }],
  };
  state.confirm.mockReturnValue({
    unwrap: () =>
      Promise.resolve({
        data: { draftId: 'draft-retry', status: 'CONFIRMED', purchase: { id: '92' } },
      }),
  });

  render(<PurchaseBillImportPage />);

  expect(await screen.findByText('purchaseImport.confirmRetryHeading')).toBeTruthy();
  expect(state.getDraft).toHaveBeenCalledWith('draft-retry', { skip: false });
  expect((screen.getByLabelText('purchases.unitPrice') as HTMLInputElement).value).toBe('125');
  const review = screen.getByLabelText('purchaseImport.confirmReview') as HTMLInputElement;
  expect(review.checked).toBe(false);

  fireEvent.click(review);
  fireEvent.click(screen.getByRole('button', { name: 'purchaseImport.confirmPurchase' }));

  await waitFor(() => expect(state.confirm).toHaveBeenCalledTimes(1));
  expect(state.confirm).toHaveBeenCalledWith(
    expect.objectContaining({
      draftId: 'draft-retry',
      food_licence_id: '11',
      items: [expect.objectContaining({ variant_id: 19, unit_price: 125 })],
    })
  );
  await waitFor(() => expect(state.replace).toHaveBeenCalledWith('/purchases/92'));
  expect(sessionStorage.getItem(recoveryKey)).toBeNull();
});

it('keeps the recovery draft after an uncertain confirmation failure', async () => {
  state.extract.mockReturnValue({
    unwrap: () =>
      Promise.resolve({
        data: {
          draftId: 'draft-uncertain',
          status: 'READY',
          supplier: { id: '7', name: 'Gemini Oils' },
          invoiceNumber: 'GEM-49',
          invoiceDate: '2026-11-04',
          subtotal: 100,
          taxAmount: 0,
          totalAmount: 100,
          warnings: [],
          items: [
            {
              lineId: 'line-1',
              variantId: '19',
              productName: 'Gemini Oil 1 L',
              quantity: 1,
              unitPrice: 100,
              gstRate: 0,
            },
          ],
        },
      }),
  });
  state.confirm.mockReturnValue({ unwrap: () => Promise.reject(new Error('connection lost')) });

  const { container } = render(<PurchaseBillImportPage />);
  const invoice = new File(['supplier invoice'], 'invoice.pdf', { type: 'application/pdf' });
  fireEvent.change(container.querySelectorAll<HTMLInputElement>('input[type="file"]')[1], {
    target: { files: [invoice] },
  });
  expect(await screen.findByText('Gemini Oil 1 L')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('purchaseImport.confirmReview'));
  fireEvent.click(screen.getByRole('button', { name: 'purchaseImport.confirmPurchase' }));

  expect(await screen.findByText('purchaseImport.confirmRetryHeading')).toBeTruthy();
  await waitFor(() => {
    const saved = sessionStorage.getItem('kirana.purchase-import-draft:tenant-1:user-1');
    expect(saved).not.toBeNull();
    expect(JSON.parse(saved ?? '{}').draft.draftId).toBe('draft-uncertain');
  });
});

vi.mock('@core/api/foodLicenceApi', () => ({
  useGetFoodLicencesQuery: () => ({
    data: {
      data: {
        licences: [
          {
            id: '11',
            firm_id: '3',
            label: 'Food licence',
            licence_number: '11526000000001',
            is_active: true,
            valid_from: '2026-01-01',
            expiry_date: '2026-12-31',
          },
        ],
        max_active: 3,
      },
    },
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useCreateFoodLicenceMutation: () => [vi.fn(), { isLoading: false }],
  useUpdateFoodLicenceMutation: () => [vi.fn(), { isLoading: false }],
}));

vi.mock('@components/SelectionControl', async () => {
  const ionic = await import('@ionic/react');
  return { SelectionControl: ionic.IonSelect, SelectionOption: ionic.IonSelectOption };
});

const fileResult = (name: string) => ({
  data: {
    draftId: name,
    status: 'READY',
    invoiceNumber: name,
    invoiceDate: '2026-12-10',
    supplier: { id: '7', name: 'Supplier' },
    warnings: [],
    items: [
      {
        lineId: 'line',
        productName: name,
        variantId: '12',
        quantity: 1,
        unitPrice: 24,
        gstRate: 0,
      },
    ],
  },
});
function chooseFile(input: Element, file: File) {
  fireEvent.change(input, { target: { files: [file] } });
}
it.each([
  ['TEXT', undefined],
  ['NO_TEXT', 'purchaseImport.ocrNoText'],
  ['UNAVAILABLE', 'purchaseImport.ocrUnavailable'],
] as const)(
  'uses %s image extraction to prepare a review without committing a purchase',
  async (status, warning) => {
    state.ocr.mockResolvedValue({ status, text: 'Invoice content', confidence: 0.93 });
    state.extract.mockReturnValue({ unwrap: async () => fileResult('image-review') });
    const { container } = render(<PurchaseBillImportPage />);
    const file = new File(['photo'], 'bill.png', { type: 'image/png' });
    chooseFile(container.querySelectorAll('input[type=file]')[0], file);
    expect(await screen.findByText('image-review')).toBeTruthy();
    expect(state.extract).toHaveBeenCalledWith(
      status === 'TEXT'
        ? {
            document: file,
            extractionSource: 'CLIENT_EXTRACTED_TEXT',
            extractedText: 'Invoice content',
            ocrConfidence: 0.93,
          }
        : { document: file }
    );
    if (warning) expect(screen.getByText(warning)).toBeTruthy();
    expect(state.confirm).not.toHaveBeenCalled();
  }
);
it('honours cancellation before upload and lets the operator choose a different file', async () => {
  state.ocr.mockImplementation(
    (_file: File, { signal }: { signal: AbortSignal }) =>
      new Promise((resolve) =>
        signal.addEventListener('abort', () => resolve({ status: 'CANCELLED' }), { once: true })
      )
  );
  const { container } = render(<PurchaseBillImportPage />);
  const input = container.querySelectorAll('input[type=file]')[0];
  chooseFile(input, new File(['scan'], 'bill.jpg', { type: 'image/jpeg' }));
  fireEvent.click(await screen.findByRole('button', { name: 'common.cancel' }));
  expect(await screen.findByText('purchaseImport.ocrCancelled')).toBeTruthy();
  expect(state.extract).not.toHaveBeenCalled();
});
it('ignores the old image OCR completion when a PDF has replaced it', async () => {
  let finish!: (result: { status: 'TEXT'; text: string; confidence: number }) => void;
  state.ocr.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  state.extract.mockReturnValue({ unwrap: async () => fileResult('PDF-review') });
  const { container } = render(<PurchaseBillImportPage />);
  const inputs = container.querySelectorAll('input[type=file]');
  chooseFile(inputs[0], new File(['scan'], 'initial.png', { type: 'image/png' }));
  const pdf = new File(['pdf'], 'replacement.pdf', { type: 'application/pdf' });
  chooseFile(inputs[1], pdf);
  expect(await screen.findByText('PDF-review')).toBeTruthy();
  await act(async () => finish({ status: 'TEXT', text: 'old-scan', confidence: 0.8 }));
  expect(state.extract).toHaveBeenCalledTimes(1);
  expect(state.extract).toHaveBeenCalledWith({ document: pdf });
  expect(state.confirm).not.toHaveBeenCalled();
});
it.each([true, false])(
  'keeps the newest bill review when an older upload completes late (success %s)',
  async (success) => {
    const abort = vi.fn();
    let finish!: () => void;
    state.extract
      .mockReturnValueOnce({
        abort,
        unwrap: () =>
          new Promise((resolve, reject) => {
            finish = () =>
              success ? resolve(fileResult('old-review')) : reject(new Error('old-error'));
          }),
      })
      .mockReturnValueOnce({ unwrap: async () => fileResult('new-review') });
    const { container } = render(<PurchaseBillImportPage />);
    const input = container.querySelectorAll('input[type=file]')[1];
    chooseFile(input, new File(['old'], 'old.pdf', { type: 'application/pdf' }));
    chooseFile(input, new File(['new'], 'new.pdf', { type: 'application/pdf' }));
    expect(await screen.findByText('new-review')).toBeTruthy();
    await act(async () => finish());
    expect(abort).toHaveBeenCalledOnce();
    expect(screen.queryByText('old-review')).toBeNull();
    expect(screen.queryByText('old-error')).toBeNull();
    expect(screen.getByText('new-review')).toBeTruthy();
    expect(state.confirm).not.toHaveBeenCalled();
  }
);

it('resolves an extracted supplier beyond the initial directory and applies its own purchase firm', async () => {
  const result = fileResult('coastal-import');
  result.data.supplier = { id: '107', name: 'Coastal Foods' };
  state.extract.mockReturnValue({ unwrap: async () => result });
  state.confirm.mockReturnValue({ unwrap: async () => ({ data: { purchase: { id: '91' } } }) });
  const { container } = render(<PurchaseBillImportPage />);
  chooseFile(
    container.querySelectorAll('input[type=file]')[0],
    new File(['invoice'], 'invoice.pdf', { type: 'application/pdf' })
  );
  expect(await screen.findByDisplayValue('Coastal Foods')).toBeTruthy();
  expect(screen.getByDisplayValue('Coastal Branch')).toBeTruthy();
  expect(state.supplierRecord).toHaveBeenCalledWith('107', { skip: false });
  fireEvent.click(screen.getByLabelText('purchaseImport.confirmReview'));
  fireEvent.click(screen.getByRole('button', { name: 'purchaseImport.confirmPurchase' }));
  await waitFor(() =>
    expect(state.confirm).toHaveBeenCalledWith(
      expect.objectContaining({ supplier_id: 107, firm_id: 8 })
    )
  );
});
it('allows a name or phone directory search to replace an unavailable extracted supplier', async () => {
  const result = fileResult('supplier-correction');
  result.data.supplier = { id: '999', name: 'Former supplier' };
  state.supplierUnavailable = true;
  state.extract.mockReturnValue({ unwrap: async () => result });
  const { container } = render(<PurchaseBillImportPage />);
  chooseFile(
    container.querySelectorAll('input[type=file]')[0],
    new File(['invoice'], 'invoice.pdf', { type: 'application/pdf' })
  );
  fireEvent.click(await screen.findByRole('button', { name: 'common.retry' }));
  expect(state.retrySupplier).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByLabelText('purchaseImport.confirmReview'));
  expect(
    (screen.getByRole('button', { name: 'purchaseImport.confirmPurchase' }) as HTMLButtonElement)
      .disabled
  ).toBe(true);
  const field = screen.getByRole('combobox', { name: 'purchases.selectSupplierTitle' });
  fireEvent.focus(field);
  fireEvent.change(field, { target: { value: '9991111' } });
  fireEvent.click(await screen.findByRole('button', { name: /Coastal Foods/ }));
  expect(state.supplierSearch).toHaveBeenCalledWith(
    expect.objectContaining({ search: '9991111', isActive: true })
  );
  expect(screen.getByDisplayValue('Coastal Branch')).toBeTruthy();
  expect((screen.getByLabelText('purchaseImport.confirmReview') as HTMLInputElement).checked).toBe(
    false
  );
  expect(state.confirm).not.toHaveBeenCalled();
});

it('keeps an extracted invoice and its edited supplier payment in the originating tenant and cashier session', async () => {
  state.extract.mockReturnValue({ unwrap: async () => fileResult('store-one-only') });
  const view = render(<PurchaseBillImportPage />);
  chooseFile(
    view.container.querySelectorAll('input[type=file]')[1],
    new File(['invoice'], 'invoice.pdf', { type: 'application/pdf' })
  );
  await screen.findByText('store-one-only');
  const changeField = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const review = screen.getByLabelText('purchaseImport.confirmReview') as HTMLInputElement;
  fireEvent.click(review);
  changeField('purchases.paymentAmountLabel', '4');
  expect(review.checked).toBe(false);
  fireEvent.click(review);
  changeField('purchases.paymentModeLabel', 'UPI');
  expect(review.checked).toBe(false);
  changeField('purchases.invoiceNumberLabel', 'CORRECTED-1');
  changeField('purchases.invoiceDateLabel', '2026-11-12');
  expect(sessionStorage.getItem('kirana.purchase-import-draft:tenant-1:user-1')).toContain(
    'CORRECTED-1'
  );
  state.activeUser = { id: 'user-2', roles: ['OWNER'], tenant: { id: 'tenant-2' } };
  view.rerender(<PurchaseBillImportPage />);
  expect(screen.queryByText('store-one-only')).toBeNull();
  expect(screen.queryByRole('button', { name: 'purchaseImport.confirmPurchase' })).toBeNull();
  expect(sessionStorage.getItem('kirana.purchase-import-draft:tenant-2:user-2')).toBeNull();
  expect(state.confirm).not.toHaveBeenCalled();
});

it('only offers mappings for the active product search and restores the row action when Escape cancels', async () => {
  state.extract.mockReturnValue({ unwrap: async () => fileResult('mapping-draft') });
  const view = render(<PurchaseBillImportPage />);
  chooseFile(
    view.container.querySelectorAll('input[type=file]')[1],
    new File(['invoice'], 'bill.pdf', { type: 'application/pdf' })
  );
  const open = await screen.findByRole('button', { name: 'purchaseImport.changeMapping' });
  fireEvent.click(open);
  const search = screen.getByRole('textbox', { name: 'purchaseImport.searchProduct' });
  fireEvent.change(search, { target: { value: 'Sugar' } });
  expect(screen.getByRole('button', { name: /Sugar 1 kg/ })).toBeTruthy();
  for (const value of ['pending', 's', '']) {
    fireEvent.change(search, { target: { value } });
    expect(screen.queryByRole('button', { name: /Sugar 1 kg/ })).toBeNull();
  }
  fireEvent.keyDown(search, { key: 'Escape' });
  expect(screen.queryByRole('textbox', { name: 'purchaseImport.searchProduct' })).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(open));
  expect(state.confirm).not.toHaveBeenCalled();
});

it.each(['acknowledged', 'uncertain'])(
  'keeps a previous cashier’s %s purchase response away from the replacement session',
  async (outcome) => {
    state.extract.mockReturnValue({ unwrap: async () => fileResult('original-cashier') });
    let settle: () => void = () => {
      throw new Error('Expected a pending purchase confirmation');
    };
    state.confirm.mockReturnValue({
      unwrap: () =>
        new Promise((resolve, reject) => {
          settle = () =>
            outcome === 'acknowledged'
              ? resolve({ data: { purchase: { id: 'original-purchase' } } })
              : reject(new Error('Transport failed'));
        }),
    });
    const view = render(<PurchaseBillImportPage />);
    chooseFile(
      view.container.querySelectorAll('input[type=file]')[1],
      new File(['bill'], 'bill.pdf', { type: 'application/pdf' })
    );
    await screen.findByText('original-cashier');
    fireEvent.click(screen.getByLabelText('purchaseImport.confirmReview'));
    fireEvent.click(screen.getByRole('button', { name: 'purchaseImport.confirmPurchase' }));
    expect(state.confirm).toHaveBeenCalledOnce();
    state.activeUser = { id: 'colleague', roles: ['OWNER'], tenant: { id: 'tenant-1' } };
    view.rerender(<PurchaseBillImportPage />);
    await act(async () => {
      settle();
    });
    expect(state.replace).not.toHaveBeenCalledWith('/purchases/original-purchase');
    expect(screen.queryByText('Transport failed')).toBeNull();
    expect(sessionStorage.getItem('kirana.purchase-import-draft:tenant-1:colleague')).toBeNull();
    expect(sessionStorage.getItem('kirana.purchase-import-draft:tenant-1:user-1')).toContain(
      'original-cashier'
    );
  }
);

it.each(['invalid-json', 'old-version', 'storage-unavailable'])(
  'recovers the server bill and discards it without creating a purchase when local recovery is %s',
  async (condition) => {
    const key = 'kirana.purchase-import-draft:tenant-1:user-1';
    window.history.replaceState({}, '', '/purchases/import-bill?draftId=server-only');
    sessionStorage.setItem(
      key,
      condition === 'invalid-json' ? '{' : JSON.stringify({ version: 0 })
    );
    const storage =
      condition === 'storage-unavailable'
        ? vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('Storage unavailable');
          })
        : undefined;
    try {
      state.recoveryData = { ...fileResult('server-only').data, warnings: undefined };
      const view = render(<PurchaseBillImportPage />);
      expect(await screen.findByText('server-only')).toBeTruthy();
      expect(screen.getByText('purchaseImport.recoveredHeading')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'purchaseImport.discardRecovery' }));
      expect(screen.queryByText('server-only')).toBeNull();
      expect(state.replace).toHaveBeenLastCalledWith('/purchases/import-bill');
      expect(state.confirm).not.toHaveBeenCalled();
      expect(view.container.querySelectorAll('input[type=file]')).toHaveLength(2);
    } finally {
      storage?.mockRestore();
    }
  }
);

it('allows a failed URL draft lookup to be discarded before a replacement bill is selected', async () => {
  window.history.replaceState({}, '', '/purchases/import-bill?draftId=missing');
  state.recoveryError = true;
  state.extract.mockReturnValue({ unwrap: async () => fileResult('replacement') });
  const view = render(<PurchaseBillImportPage />);
  expect((await screen.findByRole('alert')).textContent).toContain('purchaseImport.recoveryFailed');
  fireEvent.click(screen.getByRole('button', { name: 'purchaseImport.discardRecovery' }));
  expect(screen.queryByRole('alert')).toBeNull();
  chooseFile(
    view.container.querySelectorAll('input[type=file]')[1],
    new File(['saved'], 'new.pdf', { type: 'application/pdf' })
  );
  expect(await screen.findByText('replacement')).toBeTruthy();
  expect(state.confirm).not.toHaveBeenCalled();
});

it('requires reviewed pack sizes, valid batch dates and a payment within the imported amount', async () => {
  const result = fileResult('SPICE-22');
  state.extract.mockReturnValue({ unwrap: async () => result });
  state.confirm.mockReturnValue({ unwrap: async () => ({ data: { purchase: { id: '21' } } }) });
  const view = render(<PurchaseBillImportPage />);
  chooseFile(
    view.container.querySelectorAll('input[type=file]')[0],
    new File(['invoice'], 'supplier.pdf', { type: 'application/pdf' })
  );
  await screen.findByText('SPICE-22');
  const set = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const review = screen.getByLabelText('purchaseImport.confirmReview') as HTMLInputElement;
  const confirm = screen.getByRole('button', {
    name: 'purchaseImport.confirmPurchase',
  }) as HTMLButtonElement;
  set('purchaseImport.purchaseMode', 'PACK');
  set('purchaseImport.packLabel', ' ');
  fireEvent.click(review);
  expect(confirm.disabled).toBe(true);
  set('purchaseImport.packLabel', ' Carton ');
  fireEvent.change(screen.getByRole('spinbutton', { name: /purchaseImport.unitsPerPack/ }), {
    target: { value: '8' },
  });
  set('expiry.batch', ' LOT-21 ');
  set('expiry.manufacturingDate', '2099-04-15');
  set('expiry.expiryDate', '2099-04-01');
  fireEvent.click(review);
  expect(confirm.disabled).toBe(true);
  set('expiry.expiryDate', '2099-05-01');
  set('purchases.paymentAmountLabel', '25');
  fireEvent.click(review);
  expect(confirm.disabled).toBe(true);
  expect(state.confirm).not.toHaveBeenCalled();
  set('purchases.paymentAmountLabel', '12');
  set('purchases.paymentModeLabel', 'UPI');
  fireEvent.click(review);
  expect(confirm.disabled).toBe(false);
  fireEvent.click(confirm);
  await waitFor(() =>
    expect(state.confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        payment_amount: 12,
        payment_mode: 'UPI',
        items: [
          expect.objectContaining({
            variant_id: 12,
            quantity: 1,
            unit_price: 24,
            units_per_purchase_unit: 8,
            purchase_unit_label: 'Carton',
            batch_number: 'LOT-21',
            manufacturing_date: '2099-04-15',
            expiry_date: '2099-05-01',
          }),
        ],
      })
    )
  );
});
it('keeps unsupported files out of supplier-bill extraction', async () => {
  const view = render(<PurchaseBillImportPage />);
  chooseFile(
    view.container.querySelectorAll('input[type=file]')[0],
    new File(['spreadsheet'], 'supply.csv', { type: 'text/csv' })
  );
  expect(await screen.findByText('purchaseImport.unsupportedFile')).toBeTruthy();
  expect(state.extract).not.toHaveBeenCalled();
  expect(state.ocr).not.toHaveBeenCalled();
});
