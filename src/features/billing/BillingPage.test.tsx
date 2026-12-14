import type { Entry, Journal, Snapshot } from '../offline/counterJournal';
import { ChangedReceipt } from '../offline/useOfflineBilling';
const counter = vi.hoisted(() => ({
  vault: { scope: '', ready: true, error: '', retry: vi.fn() },
  journal: undefined as Journal | undefined,
  active: false,
  disconnected: false,
  issue: vi.fn(),
  print: vi.fn(),
  read: vi.fn(),
  begin: vi.fn(),
  end: vi.fn(),
}));
// This page suite starts after the outcome lookup confirms a fresh online bill.
// OnlineBillRecovery.test.tsx covers the HTTP lookup, retry and issued-invoice cases.
vi.mock('./OnlineBillRecovery', () => ({
  OnlineBillRecovery: ({ children }: React.PropsWithChildren) => children,
}));
vi.mock('../offline/CounterReceipt', () => ({
  CounterReceipt: ({ s, e }: { s: Snapshot; e: Entry }) => <p>{s.numbers[e.seq - 1]}</p>,
}));
vi.mock('../offline/printReceipt', () => ({
  printReceipt: (...args: unknown[]) => counter.print(...args),
}));
vi.mock('../offline/counterSync', () => ({
  useBillingVault: () => counter.vault,
  useCounterKey: () => '',
  beginOnlineHandoff: (...args: unknown[]) => counter.begin(...args),
  endOnlineHandoff: (...args: unknown[]) => counter.end(...args),
}));
vi.mock('../offline/counterJournal', async (original) => ({
  ...(await original<typeof import('../offline/counterJournal')>()),
  readJournal: (...args: unknown[]) => counter.read(...args),
}));
vi.mock('../offline/useOfflineBilling', async (original) => ({
  ...(await original<typeof import('../offline/useOfflineBilling')>()),
  useOfflineBilling: () => ({
    owner: counter.journal?.id ?? '',
    active: counter.active,
    disconnected: counter.disconnected,
    j: counter.journal,
  }),
  issueDraft: (...args: unknown[]) => counter.issue(...args),
}));
vi.mock('../offline/counterVault', () => ({ billingStorage: localStorage }));
import React, { type ButtonHTMLAttributes, type PropsWithChildren, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BillingPage } from './BillingPage';

const mocks = vi.hoisted(() => ({
  historyReplace: vi.fn(),
  historyPush: vi.fn(),
  catalog: [] as Array<Record<string, unknown>>,
  createInvoice: vi.fn(),
  quoteInvoice: vi.fn(),
  quoteTrigger: vi.fn(),
  cancelInvoice: vi.fn(),
  updateInvoice: vi.fn(),
  finalizeInvoice: vi.fn(),
  renewHeldBill: vi.fn(),
  createPayment: vi.fn(),
  createSplitPayment: vi.fn(),
  getInvoiceForSplitRecovery: vi.fn(),
  scanBarcode: vi.fn(),
  createProductFromBarcode: vi.fn(),
  notifyError: vi.fn(),
  notifySuccess: vi.fn(),
  user: { id: '7', name: 'Rajesh', roles: ['CASHIER'], tenant: { id: '1' } } as {
    id: string;
    name: string;
    roles: string[];
    tenant: { id: string };
  },
  commercialAccess: {
    planCode: 'PRO',
    state: 'ACTIVE',
    entitlements: ['LIVE_MARGIN_PREVIEW'],
    featureRoles: { LIVE_MARGIN_PREVIEW: ['OWNER'] },
  },
  search: '?edit=edit-1',
  invoice: {} as Record<string, unknown>,
  document: null as Record<string, unknown> | null,
  documentError: false,
  refetchDocument: vi.fn(),
  getCustomerById: vi.fn(),
  refetchCustomer: vi.fn(),
  settingsMode: 'SIMPLE_RECEIPT' as 'SIMPLE_RECEIPT' | 'GST_TAX_INVOICE',
  settingsLoading: false,
  customerDetail: null as Record<string, unknown> | null,
  searchCustomers: vi.fn(),
  customerSearchData: { data: [] as Array<Record<string, unknown>> },
  pathname: '/billing',
  locationState: null as { claimedVersion?: number } | null,
  currentInvoice: undefined as Record<string, unknown> | null | undefined,
  invoiceError: false,
  recoveredCheckout: null as Record<string, unknown> | null,
  recoveryModalOpened: false,
  refetchInvoice: vi.fn(),
}));

const apiTrigger = (operation: (payload: unknown) => unknown) => (payload: unknown) => ({
  unwrap: () => operation(payload),
});

const matchedBarcode = {
  success: true,
  found: true,
  data: {
    product: { id: 'product-2', name: 'Tea', is_active: true },
    variant: {
      id: 'variant-2',
      product_id: 'product-2',
      sku: 'TEA-1',
      selling_price: 75,
      price: 75,
      is_active: true,
    },
    inventory: { variant_id: 'variant-2', quantity: 12, low_stock_threshold: 2 },
  },
};

vi.mock('react-router-dom', () => ({
  useHistory: () => ({ replace: mocks.historyReplace, push: mocks.historyPush }),
  useLocation: () => ({
    pathname: mocks.pathname,
    search: mocks.search,
    state: mocks.locationState,
  }),
}));

vi.mock('react-i18next', async (original) => ({
  ...(await original<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (key: string, options?: { product?: string; amount?: string }) => {
      const value = options?.product ?? options?.amount;
      return value ? `${key} ${value}` : key;
    },
  }),
}));

vi.mock('@components/Navbar', () => ({ Navbar: () => null }));
vi.mock('@core/hooks', () => ({
  useAppSelector: (selector: (state: unknown) => unknown) =>
    selector({
      auth: {
        user: mocks.user,
        sessionContext: { commercialAccess: mocks.commercialAccess },
      },
    }),
}));
vi.mock('@core/auth/authSlice', () => ({
  selectCurrentUser: (state: { auth: { user: unknown } }) => state.auth.user,
  selectCommercialAccess: (state: { auth: { sessionContext?: { commercialAccess?: unknown } } }) =>
    state.auth.sessionContext?.commercialAccess ?? null,
}));
vi.mock('./HeldBillsPanel', () => ({
  HeldBillsPanel: ({
    focusBillId,
    onReleased,
  }: {
    focusBillId?: string | null;
    onReleased: (bill: { id: string }) => void;
  }) => (
    <div>
      held bills panel {focusBillId}
      <button onClick={() => onReleased({ id: 'edit-1' })}>release current mock</button>
    </div>
  ),
}));

vi.mock('@components', () => ({
  Loading: () => null,
  SearchBar: ({
    value,
    onChange,
    placeholder,
    onKeyDown,
  }: {
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
    onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  }) => (
    <input
      aria-label={placeholder}
      onKeyDown={onKeyDown}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
  BarcodeScannerComponent: ({ onScan }: { onScan: (barcode: string) => void }) => (
    <button onClick={() => onScan('8901234567890')}>camera scan</button>
  ),
}));

vi.mock('@components/PaymentModal', () => ({
  PaymentModal: ({
    isOpen,
    onClose,
    onPayment,
    onSplitPayment,
    initialSplitTenders,
    invoiceAmount,
    previousBalance,
  }: {
    isOpen: boolean;
    onClose: () => void | Promise<void>;
    onPayment: (amount: number, mode: 'CASH') => Promise<void>;
    onSplitPayment?: (
      tenders: Array<{
        payment_mode: 'CASH' | 'UPI' | 'CARD' | 'BANK';
        amount: number;
        reference_note?: string;
      }>
    ) => Promise<void>;
    initialSplitTenders?: Array<{
      payment_mode: 'CASH' | 'UPI' | 'CARD' | 'BANK';
      amount: number;
      reference_note?: string;
    }>;
    invoiceAmount: number;
    previousBalance?: number;
  }) => {
    if (isOpen) mocks.recoveryModalOpened = true;
    return isOpen ? (
      <div
        aria-label="payment-recovery"
        data-invoice-amount={invoiceAmount}
        data-previous-balance={previousBalance}
      >
        <button onClick={() => void onPayment(100, 'CASH')}>retry payment</button>
        {onSplitPayment && initialSplitTenders && (
          <button onClick={() => void onSplitPayment(initialSplitTenders)}>
            retry split payment
          </button>
        )}
        <button onClick={() => void onClose()}>cancel checkout</button>
      </div>
    ) : null;
  },
}));

vi.mock('@core/api/invoiceApi', () => ({
  useCreateInvoiceMutation: () => [apiTrigger(mocks.createInvoice), { isLoading: false }],
  useQuoteInvoiceMutation: () => [mocks.quoteTrigger, { isLoading: false }],
  useCancelInvoiceMutation: () => [apiTrigger(mocks.cancelInvoice), { isLoading: false }],
  useUpdateInvoiceMutation: () => [apiTrigger(mocks.updateInvoice), { isLoading: false }],
  useFinalizeInvoiceMutation: () => [apiTrigger(mocks.finalizeInvoice), { isLoading: false }],
  useRenewHeldBillMutation: () => [apiTrigger(mocks.renewHeldBill), { isLoading: false }],
  useGetHeldBillsQuery: () => ({ data: { success: true, data: [] } }),
  useGetInvoiceByIdQuery: (id: string) =>
    id === 'recovered-42'
      ? {
          currentData: mocks.recoveredCheckout ? { data: mocks.recoveredCheckout } : undefined,
          isFetching: false,
        }
      : {
          data: { data: mocks.invoice },
          currentData:
            mocks.currentInvoice === null
              ? undefined
              : { data: mocks.currentInvoice ?? mocks.invoice },
          isLoading: false,
          isError: mocks.invoiceError,
          refetch: mocks.refetchInvoice,
        },
  useLazyGetInvoiceByIdQuery: () => [apiTrigger(mocks.getInvoiceForSplitRecovery), {}],
  useGetFinalizedDocumentQuery: () => ({
    data: mocks.document ? { success: true, data: mocks.document } : undefined,
    isLoading: false,
    isError: mocks.documentError,
    refetch: mocks.refetchDocument,
  }),
}));

vi.mock('@core/api/tenantSettingsApi', () => ({
  useGetTenantSettingsQuery: () => ({
    isLoading: mocks.settingsLoading,
    data: {
      data: {
        document_mode: mocks.settingsMode,
        state_code: '27',
        default_paper_width: 'MM80',
        capabilities: { receipt_documents_enabled: true },
      },
    },
  }),
}));

vi.mock('@core/api/paymentApi', () => ({
  useCreatePaymentMutation: () => [apiTrigger(mocks.createPayment), { isLoading: false }],
  useCreateSplitPaymentMutation: () => [apiTrigger(mocks.createSplitPayment), { isLoading: false }],
}));

vi.mock('@core/api/customerApi', () => ({
  useLazySearchCustomersQuery: () => [
    mocks.searchCustomers,
    { data: mocks.customerSearchData, isLoading: false, isFetching: false },
  ],
  useGetCustomerByIdQuery: (id: string, options: unknown) => {
    mocks.getCustomerById(id, options);
    const invoiceCustomer = mocks.invoice.customer as Record<string, unknown> | null | undefined;
    const detail =
      mocks.customerDetail ??
      (invoiceCustomer
        ? { ...invoiceCustomer, credit_balance: invoiceCustomer.credit_balance ?? 0 }
        : null);
    return {
      currentData: detail ? { data: detail } : undefined,
      isFetching: false,
      isError: false,
      refetch: mocks.refetchCustomer,
    };
  },
}));

vi.mock('@core/api/productApi', () => ({
  useGetBillingCatalogQuery: () => ({
    data: { data: mocks.catalog },
    isLoading: false,
    isFetching: false,
  }),
  useLazyScanBarcodeQuery: () => [apiTrigger(mocks.scanBarcode), { isFetching: false }],
  useCreateProductFromBarcodeMutation: () => [
    apiTrigger(mocks.createProductFromBarcode),
    { isLoading: false },
  ],
}));

vi.mock('@core/services/notificationService', () => ({
  default: { error: mocks.notifyError, success: mocks.notifySuccess },
  apiErrorMessage: (_error: unknown, fallback: string) => fallback,
}));

vi.mock('ionicons/icons', () => ({
  add: 'add',
  bookmark: 'bookmark',
  card: 'card',
  cash: 'cash',
  personAdd: 'personAdd',
  remove: 'remove',
  scan: 'scan',
  trash: 'trash',
  barcodeOutline: 'barcodeOutline',
  close: 'close',
  logoWhatsapp: 'logoWhatsapp',
}));

vi.mock('@ionic/react', () => {
  const Container = ({ children }: PropsWithChildren) => <div>{children}</div>;
  const IonButton = ({ children, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{children}</button>
  );
  const IonItem = ({ children, onClick }: { children: ReactNode; onClick?: () => void }) => (
    <button onClick={onClick}>{children}</button>
  );
  return {
    IonButton,
    IonItem,
    IonIcon: () => null,
    IonPage: Container,
    IonTitle: Container,
    IonHeader: Container,
    IonToolbar: Container,
    IonContent: ({ children, onIonScroll }: PropsWithChildren<{ onIonScroll?: () => void }>) => (
      <div data-testid="billing-scroll" onScroll={onIonScroll}>
        {children}
      </div>
    ),
    IonCard: Container,
    IonCardContent: Container,
    IonLabel: Container,
    IonList: Container,
    IonModal: ({
      children,
      isOpen,
      onDidDismiss,
    }: PropsWithChildren<{ isOpen: boolean; onDidDismiss?: () => void }>) => {
      const wasOpen = React.useRef(isOpen);
      React.useEffect(() => {
        if (wasOpen.current && !isOpen) onDidDismiss?.();
        wasOpen.current = isOpen;
      }, [isOpen, onDidDismiss]);
      return isOpen ? <div>{children}</div> : null;
    },
  };
});

beforeEach(() => {
  counter.vault = { scope: '', ready: true, error: '', retry: vi.fn() };
  counter.journal = undefined;
  counter.active = false;
  counter.disconnected = false;
  vi.clearAllMocks();
  mocks.quoteTrigger.mockImplementation((payload: unknown) => ({
    unwrap: () => mocks.quoteInvoice(payload),
  }));
  localStorage.clear();
  mocks.catalog = [];
  mocks.search = '?edit=edit-1';
  mocks.pathname = '/billing';
  mocks.locationState = null;
  mocks.currentInvoice = undefined;
  mocks.invoiceError = false;
  mocks.document = null;
  mocks.documentError = false;
  mocks.settingsMode = 'SIMPLE_RECEIPT';
  mocks.settingsLoading = false;
  mocks.commercialAccess = {
    planCode: 'PRO',
    state: 'ACTIVE',
    entitlements: ['LIVE_MARGIN_PREVIEW'],
    featureRoles: { LIVE_MARGIN_PREVIEW: ['OWNER'] },
  };
  mocks.customerDetail = null;
  mocks.customerSearchData = { data: [] };
  mocks.invoice = {
    id: 'edit-1',
    customer: null,
    gst_amount: 0,
    discount_amount: 0,
    version: 3,
    held_at: '2026-10-12T10:00:00.000Z',
    held_by: '7',
    items: [
      {
        variant_id: 'variant-1',
        quantity: 1,
        unit_price: 100,
        discount_amount: 0,
        variant: { sku: 'RICE-1', product: { name: 'Rice' } },
      },
    ],
  };
  mocks.updateInvoice.mockResolvedValue({ data: { id: 'edit-1' } });
  mocks.finalizeInvoice.mockResolvedValue({ data: { id: 'edit-1' } });
  mocks.renewHeldBill.mockResolvedValue({ data: { id: 'edit-1', version: 3 } });
  mocks.cancelInvoice.mockResolvedValue({ data: { id: 'edit-1' } });
  mocks.getInvoiceForSplitRecovery.mockResolvedValue({
    data: {
      id: '42',
      status: 'UNPAID',
      total_amount: 100,
      paid_amount: 0,
      balance_amount: 100,
    },
  });
  mocks.scanBarcode.mockResolvedValue(matchedBarcode);
  mocks.user = { id: '7', name: 'Rajesh', roles: ['CASHIER'], tenant: { id: '1' } };
  mocks.createProductFromBarcode.mockResolvedValue({
    data: {
      barcode: { id: 'barcode-9', barcode: '8901234567890', is_active: true },
      product: { id: 'product-9', name: 'Tata Salt 1 kg', is_active: true },
      variant: {
        id: 'variant-9',
        product_id: 'product-9',
        sku: null,
        mrp_price: 28,
        selling_price: 28,
        price: 28,
        is_active: true,
      },
      inventory: { variant_id: 'variant-9', quantity: 10, low_stock_threshold: 5 },
    },
  });
  mocks.quoteInvoice.mockResolvedValue({
    data: {
      fingerprint: 'a'.repeat(64),
      document_mode: 'SIMPLE_RECEIPT',
      settings_version: 1,
      subtotal_amount: '100.00',
      item_discount_amount: '0.00',
      bill_discount_amount: '0.00',
      discount_amount: '0.00',
      taxable_amount: '100.00',
      cgst_amount: '0.00',
      sgst_amount: '0.00',
      igst_amount: '0.00',
      gst_amount: '0.00',
      total_amount: '100.00',
      lines: [],
    },
  });
});

afterEach(cleanup);

it('keeps the touch customer picker open when the bill scrolls', async () => {
  vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }));
  try {
    render(<BillingPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'billing.attachCustomer' }));
    fireEvent.scroll(screen.getByTestId('billing-scroll'));
    expect(screen.getByRole('textbox', { name: 'billing.searchCustomerPlaceholder' })).toBeTruthy();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('waits for two debounced characters before searching customers', async () => {
  render(<BillingPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'billing.attachCustomer' }));
  const searchInput = screen.getByRole('textbox', { name: 'billing.searchCustomerPlaceholder' });

  fireEvent.change(searchInput, { target: { value: 'a' } });
  expect(mocks.searchCustomers).not.toHaveBeenCalled();
  expect(screen.getByText('billing.customerSearchMinimum')).toBeTruthy();

  fireEvent.change(searchInput, { target: { value: 'asha' } });
  await waitFor(() => expect(mocks.searchCustomers).toHaveBeenCalledWith('asha', true));
});

describe('BillingPage', () => {
  it('shows bill-level margin only while the current shop policy permits it', async () => {
    mocks.user = { ...mocks.user, roles: ['OWNER'] };
    mocks.settingsMode = 'GST_TAX_INVOICE';
    mocks.commercialAccess.planCode = 'LEGACY_COMPAT';
    mocks.quoteInvoice.mockResolvedValue({
      data: {
        fingerprint: 'a'.repeat(64),
        document_mode: 'SIMPLE_RECEIPT',
        settings_version: 1,
        subtotal_amount: '100.00',
        item_discount_amount: '0.00',
        bill_discount_amount: '0.00',
        discount_amount: '0.00',
        taxable_amount: '100.00',
        cgst_amount: '0.00',
        sgst_amount: '0.00',
        igst_amount: '0.00',
        gst_amount: '0.00',
        total_amount: '100.00',
        lines: [],
        margin_preview: {
          available: true,
          revenue: '100.00',
          estimatedCost: '75.00',
          estimatedProfit: '25.00',
          marginPercent: 25,
          missingCostItems: 0,
          partial: false,
        },
      },
    });
    const { rerender } = render(<BillingPage />);
    expect(await screen.findByText('billing.marginPreview.title')).toBeTruthy();
    expect(screen.getByText('₹25')).toBeTruthy();
    expect(screen.queryByText('₹75.00')).toBeNull();

    const target = screen.getByRole('spinbutton', {
      name: 'billing.marginPreview.targetProfit',
      hidden: true,
    });
    fireEvent.change(target, { target: { value: '10' } });
    expect(screen.getByText('billing.marginPreview.discountRoom ₹15')).toBeTruthy();
    fireEvent.change(target, { target: { value: '35' } });
    expect(screen.getByText('billing.marginPreview.discountRoom ₹0')).toBeTruthy();

    mocks.commercialAccess.entitlements = [];
    rerender(<BillingPage />);

    expect(screen.queryByText('billing.marginPreview.title')).toBeNull();
    expect(screen.queryByText('₹25')).toBeNull();
  });
  it('shows every long-bill row in the compact scrollable table without pagination', async () => {
    mocks.invoice = {
      ...mocks.invoice,
      items: Array.from({ length: 12 }, (_, index) => ({
        variant_id: `variant-${index + 1}`,
        quantity: 1,
        unit_price: 10,
        discount_amount: 0,
        variant: {
          sku: `SKU-${index + 1}`,
          product: { name: `Product ${index + 1}` },
        },
      })),
    };

    render(<BillingPage />);

    expect(await screen.findByText('Product 12')).toBeTruthy();
    expect(screen.getByText('Product 1')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'billing.reviewAllItems' })).toBeNull();
    expect(screen.getByRole('table')).toBeTruthy();
  });

  describe('quote refresh', () => {
    it('keeps simple-receipt quantity edits local until checkout', async () => {
      render(<BillingPage />);
      await screen.findByText('Rice');

      fireEvent.change(screen.getAllByRole('spinbutton')[0], { target: { value: '2' } });
      await new Promise((resolve) => window.setTimeout(resolve, 350));

      expect(mocks.quoteInvoice).not.toHaveBeenCalled();
    });

    it('refreshes the authoritative quote after a GST quantity edit', async () => {
      mocks.settingsMode = 'GST_TAX_INVOICE';
      render(<BillingPage />);
      await screen.findByText('Rice');
      await waitFor(() => expect(mocks.quoteInvoice).toHaveBeenCalled());
      mocks.quoteInvoice.mockClear();

      fireEvent.change(screen.getAllByRole('spinbutton')[0], { target: { value: '2' } });

      await waitFor(() =>
        expect(mocks.quoteInvoice).toHaveBeenCalledWith(
          expect.objectContaining({
            items: [expect.objectContaining({ quantity: 2 })],
          })
        )
      );
    });
  });

  describe('held bill continuity', () => {
    it('shows fresh previous khata separately from the current bill total', async () => {
      mocks.invoice = {
        ...mocks.invoice,
        customer: { id: '12', name: 'Anita', phone: '9999999999' },
      };
      mocks.customerDetail = {
        id: '12',
        name: 'Anita',
        phone: '9999999999',
        credit_balance: 2500,
      };

      render(<BillingPage />);

      expect(await screen.findByText('billing.previousKhata')).toBeTruthy();
      expect(screen.getByText('billing.todaysBill')).toBeTruthy();
      expect(screen.getByText('billing.totalCustomerDue')).toBeTruthy();
      expect(screen.getByText('₹2,500')).toBeTruthy();
      expect(screen.getByText('₹2,600')).toBeTruthy();
      expect(mocks.getCustomerById).toHaveBeenCalledWith('12', {
        skip: false,
        refetchOnMountOrArgChange: true,
      });
    });

    it('skips the customer balance request for a walk-in bill', () => {
      render(<BillingPage />);

      expect(mocks.getCustomerById).toHaveBeenCalledWith('', {
        skip: true,
        refetchOnMountOrArgChange: true,
      });
    });

    it('shows customer advance separately instead of turning it into outstanding khata', async () => {
      mocks.invoice = {
        ...mocks.invoice,
        customer: { id: '12', name: 'Anita', phone: '9999999999' },
      };
      mocks.customerDetail = {
        id: '12',
        name: 'Anita',
        phone: '9999999999',
        credit_balance: -500,
      };

      render(<BillingPage />);

      expect(await screen.findByText('billing.customerAdvance')).toBeTruthy();
      expect(screen.getByText('billing.advanceNotApplied')).toBeTruthy();
      expect(screen.queryByText('billing.totalCustomerDue')).toBeNull();
    });

    it('opens the held-bill panel focused on a dashboard-linked bill', () => {
      mocks.search = '?held=held-9';

      render(<BillingPage />);

      expect(screen.getByText('held bills panel held-9')).toBeTruthy();
    });

    it('clears the editor after releasing the currently open held bill', async () => {
      mocks.search = '?edit=edit-1&held=edit-1';
      render(<BillingPage />);
      await screen.findByText('Rice');

      fireEvent.click(screen.getByRole('button', { name: 'release current mock' }));

      expect(mocks.historyReplace).toHaveBeenCalledWith('/billing');
      expect(screen.queryByText('Rice')).toBeNull();
    });

    it('restores the same held bill after releasing and reclaiming it on the retained page', async () => {
      mocks.search = '?edit=edit-1&held=edit-1';
      const { rerender } = render(<BillingPage />);
      await screen.findByText('Rice');

      fireEvent.click(screen.getByRole('button', { name: 'release current mock' }));
      expect(screen.queryByText('Rice')).toBeNull();
      expect(mocks.historyReplace).toHaveBeenCalledWith('/billing');

      // Ionic keeps this BillingPage mounted while the editor query changes.
      mocks.search = '';
      rerender(<BillingPage />);
      expect(screen.queryByText('Rice')).toBeNull();

      mocks.search = '?edit=edit-1';
      mocks.invoice = { ...mocks.invoice, version: 5 };
      rerender(<BillingPage />);

      expect(await screen.findByText('Rice')).toBeTruthy();
      expect(
        (screen.getByRole('spinbutton', { name: 'billing.quantityFor Rice' }) as HTMLInputElement)
          .value
      ).toBe('1');
      fireEvent.click(screen.getByRole('button', { name: 'billing.update' }));
      await waitFor(() =>
        expect(mocks.updateInvoice).toHaveBeenCalledWith({
          id: 'edit-1',
          data: expect.objectContaining({ expected_version: 5 }),
        })
      );
    });

    it('preserves local quantity edits when an open held bill is refreshed', async () => {
      const { rerender } = render(<BillingPage />);
      await screen.findByText('Rice');
      fireEvent.change(screen.getByRole('spinbutton', { name: 'billing.quantityFor Rice' }), {
        target: { value: '2' },
      });

      mocks.invoice = { ...mocks.invoice };
      rerender(<BillingPage />);

      expect(
        (screen.getByRole('spinbutton', { name: 'billing.quantityFor Rice' }) as HTMLInputElement)
          .value
      ).toBe('2');
    });

    it('preserves unsaved edits when navigating away and back to the same held bill', async () => {
      const { rerender } = render(<BillingPage />);
      await screen.findByText('Rice');
      fireEvent.change(screen.getByRole('spinbutton', { name: 'billing.quantityFor Rice' }), {
        target: { value: '2' },
      });

      mocks.pathname = '/customers';
      mocks.search = '';
      rerender(<BillingPage />);
      mocks.pathname = '/billing';
      mocks.search = '?edit=edit-1';
      rerender(<BillingPage />);

      expect(
        (screen.getByRole('spinbutton', { name: 'billing.quantityFor Rice' }) as HTMLInputElement)
          .value
      ).toBe('2');
    });

    it('waits for the claimed version instead of initializing from an older cached draft', async () => {
      mocks.locationState = { claimedVersion: 5 };
      const { rerender } = render(<BillingPage />);
      expect(screen.queryByText('Rice')).toBeNull();

      mocks.invoice = { ...mocks.invoice, version: 5 };
      rerender(<BillingPage />);

      expect(await screen.findByText('Rice')).toBeTruthy();
    });

    it('blocks editing while a different invoice response is still pending', async () => {
      const { rerender } = render(<BillingPage />);
      await screen.findByText('Rice');
      mocks.search = '?edit=edit-2';
      mocks.currentInvoice = null;
      rerender(<BillingPage />);
      expect(
        (screen.getByRole('button', { name: 'billing.update' }) as HTMLButtonElement).disabled
      ).toBe(true);

      mocks.currentInvoice = {
        ...mocks.invoice,
        id: 'edit-2',
        items: [
          {
            variant_id: 'variant-2',
            quantity: 3,
            unit_price: 50,
            variant: { sku: 'TEA-1', product: { name: 'Tea' } },
          },
        ],
      };
      rerender(<BillingPage />);

      expect(await screen.findByText('Tea')).toBeTruthy();
      expect(screen.queryByText('Rice')).toBeNull();
      expect(
        (screen.getByRole('spinbutton', { name: 'billing.quantityFor Tea' }) as HTMLInputElement)
          .value
      ).toBe('3');
    });

    it('offers retry and blocks checkout if the draft requested for resume cannot be loaded', async () => {
      mocks.currentInvoice = null;
      mocks.invoiceError = true;
      const { rerender } = render(<BillingPage />);

      expect(screen.getByRole('alert').textContent).toContain('invoiceDetail.invoiceNotFound');
      fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
      expect(mocks.refetchInvoice).toHaveBeenCalledOnce();
      expect(
        (screen.getByRole('button', { name: 'billing.payCash' }) as HTMLButtonElement).disabled
      ).toBe(true);
      expect(mocks.updateInvoice).not.toHaveBeenCalled();
      expect(mocks.finalizeInvoice).not.toHaveBeenCalled();

      mocks.invoiceError = false;
      mocks.currentInvoice = undefined;
      rerender(<BillingPage />);
      expect(await screen.findByText('Rice')).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('clears a previous customer when the next opened bill is walk-in', async () => {
      mocks.invoice = {
        ...mocks.invoice,
        customer: { id: '12', name: 'Anita', phone: '9999999999' },
      };
      const { rerender } = render(<BillingPage />);
      expect(await screen.findByText('Anita (9999999999)')).toBeTruthy();

      mocks.search = '?edit=edit-2';
      mocks.invoice = { ...mocks.invoice, id: 'edit-2', customer: null };
      rerender(<BillingPage />);

      expect(await screen.findByText('billing.walkInCustomer')).toBeTruthy();
      expect(screen.queryByText('Anita (9999999999)')).toBeNull();
    });

    it('asks for the counter inside the app before holding a new bill', async () => {
      mocks.search = '';
      let resolveHold!: (value: { data: { id: string; version: number } }) => void;
      mocks.createInvoice.mockReturnValueOnce(
        new Promise((resolve) => {
          resolveHold = resolve;
        })
      );
      render(<BillingPage />);
      fireEvent.click(screen.getByRole('button', { name: 'billing.scanBarcode' }));
      fireEvent.click(screen.getByRole('button', { name: 'camera scan' }));
      await screen.findByText('Tea');

      fireEvent.click(screen.getByRole('button', { name: 'billing.holdBill' }));

      fireEvent.change(screen.getByRole('textbox', { name: 'billing.heldBills.counterPrompt' }), {
        target: { value: ' Counter 4 ' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'common.save' }));

      await waitFor(() =>
        expect(mocks.createInvoice).toHaveBeenCalledWith(
          expect.objectContaining({ status: 'DRAFT', counter_label: 'Counter 4' })
        )
      );
      expect(screen.getByText('Tea')).toBeTruthy();

      resolveHold({ data: { id: 'held-1', version: 0 } });
      await waitFor(() => expect(screen.queryByText('Tea')).toBeNull());
      expect(localStorage.getItem('kirana_counter_label')).toBe('Counter 4');
    });

    it('offers Khata on a walk-in bill and opens customer search without saving the bill', async () => {
      render(<BillingPage />);
      await screen.findByText('Rice');
      const khata = screen.getByRole('button', { name: 'billing.payLater' });
      expect(document.getElementById(khata.getAttribute('aria-describedby')!)?.textContent).toBe(
        'billing.creditRequiresCustomer'
      );
      fireEvent.click(khata);

      expect(
        await screen.findByRole('textbox', { name: 'billing.searchCustomerPlaceholder' })
      ).toBeTruthy();
      expect(mocks.createInvoice).not.toHaveBeenCalled();
      expect(mocks.finalizeInvoice).not.toHaveBeenCalled();
      expect(mocks.createPayment).not.toHaveBeenCalled();
    });

    it('finalizes a named-customer bill as unpaid without recording a payment', async () => {
      mocks.invoice = {
        ...mocks.invoice,
        customer: { id: '12', name: 'Anita', phone: '9999999999' },
      };
      mocks.updateInvoice.mockResolvedValueOnce({ data: { id: 'edit-1', version: 4 } });

      render(<BillingPage />);
      await screen.findByText('Anita (9999999999)');
      fireEvent.click(screen.getByRole('button', { name: 'billing.payLater' }));

      await waitFor(() =>
        expect(mocks.finalizeInvoice).toHaveBeenCalledWith(
          expect.objectContaining({ id: 'edit-1', expected_version: 4 })
        )
      );
      expect(mocks.createPayment).not.toHaveBeenCalled();
      expect(mocks.notifySuccess).toHaveBeenCalledWith('billing.creditBillCreated');
    });

    it('updates and finalizes a claimed bill using consecutive server versions', async () => {
      mocks.updateInvoice.mockResolvedValueOnce({ data: { id: 'edit-1', version: 4 } });
      mocks.createPayment.mockResolvedValueOnce({ data: { id: 'payment-1' } });

      render(<BillingPage />);
      await screen.findByText('Rice');
      fireEvent.click(screen.getByRole('button', { name: 'billing.payCash' }));

      await waitFor(() =>
        expect(mocks.updateInvoice).toHaveBeenCalledWith({
          id: 'edit-1',
          data: expect.objectContaining({ expected_version: 3 }),
        })
      );
      expect(mocks.finalizeInvoice).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'edit-1', expected_version: 4 })
      );
    });

    it('preserves the cart and offers a reload when a held bill update conflicts', async () => {
      mocks.updateInvoice.mockRejectedValueOnce({ status: 409 });

      render(<BillingPage />);
      await screen.findByText('Rice');
      fireEvent.click(screen.getByRole('button', { name: 'billing.update' }));

      expect(await screen.findByRole('alert')).toBeTruthy();
      expect(screen.getByText('Rice')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'billing.heldBills.reload' }));
      await waitFor(() => expect(mocks.refetchInvoice).toHaveBeenCalled());
      expect(mocks.finalizeInvoice).not.toHaveBeenCalled();
      expect(mocks.createPayment).not.toHaveBeenCalled();
    });

    it('keeps an updated held bill open so its active lease is not abandoned', async () => {
      mocks.updateInvoice.mockResolvedValueOnce({ data: { id: 'edit-1', version: 4 } });

      render(<BillingPage />);
      await screen.findByText('Rice');
      fireEvent.click(screen.getByRole('button', { name: 'billing.update' }));

      await waitFor(() =>
        expect(mocks.updateInvoice).toHaveBeenCalledWith({
          id: 'edit-1',
          data: expect.objectContaining({ expected_version: 3 }),
        })
      );
      expect(screen.getByText('Rice')).toBeTruthy();
      expect(mocks.historyReplace).not.toHaveBeenCalled();
      expect(mocks.notifySuccess).toHaveBeenCalledWith('billing.draftSaved');
    });

    it('ignores a stale heartbeat conflict after the local save advances the bill version', async () => {
      let rejectRenewal!: (reason: unknown) => void;
      mocks.renewHeldBill.mockReturnValueOnce(
        new Promise((_resolve, reject) => {
          rejectRenewal = reject;
        })
      );
      mocks.updateInvoice.mockResolvedValueOnce({ data: { id: 'edit-1', version: 4 } });
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });

      render(<BillingPage />);
      await screen.findByText('Rice');
      document.dispatchEvent(new Event('visibilitychange'));
      await waitFor(() => expect(mocks.renewHeldBill).toHaveBeenCalled());

      fireEvent.click(screen.getByRole('button', { name: 'billing.update' }));
      await waitFor(() => expect(mocks.updateInvoice).toHaveBeenCalled());
      rejectRenewal({ status: 409 });

      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    });
  });

  describe('barcode entry', () => {
    it('prevents quantity edits from using expired units in aggregate stock', async () => {
      mocks.scanBarcode.mockResolvedValueOnce({
        ...matchedBarcode,
        data: {
          ...matchedBarcode.data,
          inventory: {
            ...matchedBarcode.data.inventory,
            quantity: 12,
            saleable_quantity: 2,
          },
        },
      });

      render(<BillingPage />);
      await screen.findByText('Rice');

      fireEvent.click(screen.getByRole('button', { name: 'billing.scanBarcode' }));
      fireEvent.click(screen.getByRole('button', { name: 'camera scan' }));

      await screen.findByText('Tea');
      const quantity = screen.getByRole('spinbutton', { name: 'billing.quantityFor Tea' });

      fireEvent.change(quantity, { target: { value: '3' } });

      expect((quantity as HTMLInputElement).value).toBe('2');
      expect(screen.getByText('billing.stockLimit')).toBeTruthy();
      expect(
        (
          screen.getByRole('button', {
            name: 'billing.increaseQuantity Tea',
          }) as HTMLButtonElement
        ).disabled
      ).toBe(true);
    });

    it('adds a locally matched product after a camera barcode scan', async () => {
      render(<BillingPage />);
      await screen.findByText('Rice');

      fireEvent.click(screen.getByRole('button', { name: 'billing.scanBarcode' }));
      fireEvent.click(screen.getByRole('button', { name: 'camera scan' }));

      await waitFor(() => expect(mocks.scanBarcode).toHaveBeenCalledWith('8901234567890'));
      expect(await screen.findByText('Tea')).toBeTruthy();
    });

    it('keeps the cashier bill open and asks for manager help for an unknown barcode', async () => {
      mocks.scanBarcode.mockResolvedValueOnce({ success: true, found: false });

      render(<BillingPage />);
      await screen.findByText('Rice');

      fireEvent.click(screen.getByRole('button', { name: 'billing.scanBarcode' }));
      fireEvent.click(screen.getByRole('button', { name: 'camera scan' }));

      expect(await screen.findByText('billing.unknownBarcode.managerRequired')).toBeTruthy();
      expect(screen.getByText('8901234567890')).toBeTruthy();
      expect(screen.getByText('Rice')).toBeTruthy();
      expect(mocks.createProductFromBarcode).not.toHaveBeenCalled();
    });

    it('marks all invalid quick-create fields without trying to create a product', async () => {
      mocks.user = { id: '7', name: 'Rajesh', roles: ['OWNER'], tenant: { id: '1' } };
      mocks.scanBarcode.mockResolvedValueOnce({ success: true, found: false });
      render(<BillingPage />);
      await screen.findByText('Rice');
      fireEvent.click(screen.getByRole('button', { name: 'billing.scanBarcode' }));
      fireEvent.click(screen.getByRole('button', { name: 'camera scan' }));

      const name = await screen.findByLabelText('billing.unknownBarcode.productName');
      const price = screen.getByLabelText('billing.unknownBarcode.sellingPrice');
      const stock = screen.getByLabelText('billing.unknownBarcode.openingStock');
      fireEvent.change(stock, { target: { value: '-1' } });
      fireEvent.click(screen.getByRole('button', { name: 'billing.unknownBarcode.createAndAdd' }));
      for (const field of [name, price, stock]) {
        expect(field.getAttribute('aria-invalid')).toBe('true');
        expect(
          document.getElementById(field.getAttribute('aria-describedby')!)?.textContent
        ).toBeTruthy();
      }
      expect(mocks.createProductFromBarcode).not.toHaveBeenCalled();
      fireEvent.change(stock, { target: { value: '0' } });
      expect(stock.hasAttribute('aria-invalid')).toBe(false);
      expect(price.getAttribute('aria-invalid')).toBe('true');
    });

    it('keeps an unknown scan editable after a catalogue failure and never sells stock that was not received', async () => {
      mocks.user = { id: '7', name: 'Rajesh', roles: ['OWNER'], tenant: { id: '1' } };
      mocks.scanBarcode.mockResolvedValueOnce({ success: true, found: false });
      mocks.createProductFromBarcode
        .mockResolvedValueOnce({ data: { variant: {}, product: {} } })
        .mockResolvedValueOnce({
          data: {
            product: { name: 'Spice' },
            variant: { id: 'spice' },
            inventory: { quantity: 0 },
          },
        });
      render(<BillingPage />);
      await screen.findByText('Rice');
      fireEvent.click(screen.getByRole('button', { name: 'billing.scanBarcode' }));
      fireEvent.click(screen.getByRole('button', { name: 'camera scan' }));
      const name = await screen.findByLabelText('billing.unknownBarcode.productName');
      fireEvent.change(name, { target: { value: ' Spice ' } });
      fireEvent.change(screen.getByLabelText('billing.unknownBarcode.sellingPrice'), {
        target: { value: '21.25' },
      });
      const cost = screen.getByLabelText('products.purchaseCostLabel');
      const mrp = screen.getByLabelText('products.mrpPriceLabel');
      const save = screen.getByRole('button', { name: 'billing.unknownBarcode.createAndAdd' });
      fireEvent.change(cost, { target: { value: '-1' } });
      fireEvent.change(mrp, { target: { value: '20' } });
      fireEvent.submit(save.closest('form')!);
      expect(cost.getAttribute('aria-invalid')).toBe('true');
      expect(mrp.getAttribute('aria-invalid')).toBe('true');
      expect(mocks.createProductFromBarcode).not.toHaveBeenCalled();
      fireEvent.change(cost, { target: { value: '15.25' } });
      fireEvent.change(mrp, { target: { value: '24' } });
      fireEvent.click(save);
      await waitFor(() => expect(mocks.notifyError).toHaveBeenCalled());
      expect((name as HTMLInputElement).value.trim()).toBe('Spice');
      fireEvent.click(save);
      await waitFor(() =>
        expect(mocks.notifySuccess).toHaveBeenCalledWith('billing.unknownBarcode.createdOutOfStock')
      );
      expect(mocks.createProductFromBarcode).toHaveBeenCalledTimes(2);
      expect(screen.queryByLabelText('billing.unknownBarcode.productName')).toBeNull();
      expect(screen.getByText('Rice')).toBeTruthy();
      expect(screen.queryByText('Spice')).toBeNull();
    });

    it('lets an owner save an unknown product and adds it to the current bill', async () => {
      mocks.user = { id: '7', name: 'Rajesh', roles: ['OWNER'], tenant: { id: '1' } };
      mocks.scanBarcode.mockResolvedValueOnce({ success: true, found: false });

      render(<BillingPage />);
      await screen.findByText('Rice');

      fireEvent.click(screen.getByRole('button', { name: 'billing.scanBarcode' }));
      fireEvent.click(screen.getByRole('button', { name: 'camera scan' }));

      fireEvent.change(await screen.findByLabelText('billing.unknownBarcode.productName'), {
        target: { value: 'Tata Salt 1 kg' },
      });
      fireEvent.change(screen.getByLabelText('billing.unknownBarcode.sellingPrice'), {
        target: { value: '28' },
      });
      fireEvent.change(screen.getByLabelText('billing.unknownBarcode.openingStock'), {
        target: { value: '10' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'billing.unknownBarcode.createAndAdd' }));

      await waitFor(() =>
        expect(mocks.createProductFromBarcode).toHaveBeenCalledWith({
          barcode: '8901234567890',
          productMaster: { name: 'Tata Salt 1 kg' },
          product: { name: 'Tata Salt 1 kg' },
          variant: { mrp: 28, sellingPrice: 28 },
          inventory: { quantity: 10 },
        })
      );
      expect(await screen.findByText('Tata Salt 1 kg')).toBeTruthy();
      expect(mocks.notifySuccess).toHaveBeenCalledWith('billing.unknownBarcode.createdAndAdded');
    });

    it('processes 100 scanner reads into one quantity without losing queued scans', async () => {
      mocks.scanBarcode.mockResolvedValue({
        ...matchedBarcode,
        data: {
          ...matchedBarcode.data,
          inventory: { ...matchedBarcode.data.inventory, quantity: 200 },
        },
      });
      render(<BillingPage />);
      await screen.findByText('Rice');
      // Model timestamps produced by a HID scanner, independent of test-runner load.
      let timestamp = 100;
      await act(async () => {
        for (let scan = 0; scan < 100; scan++) {
          for (const key of [...'8901234567890', 'Enter']) {
            const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
            Object.defineProperty(event, 'timeStamp', { value: timestamp });
            timestamp += 5;
            document.dispatchEvent(event);
          }
        }
      });
      await waitFor(() => expect(mocks.scanBarcode).toHaveBeenCalledTimes(100), { timeout: 5000 });
      await waitFor(() =>
        expect(
          screen
            .getAllByRole('spinbutton', { name: 'billing.quantityFor Tea' })
            .some((input) => (input as HTMLInputElement).value === '100')
        ).toBe(true)
      );
    });

    it('pauses for an unknown code without discarding the remaining queued product', async () => {
      let resolveFirst!: (value: { success: boolean; found: boolean }) => void;
      mocks.scanBarcode.mockReturnValueOnce(
        new Promise((resolve) => {
          resolveFirst = resolve;
        })
      );
      render(<BillingPage />);
      await screen.findByText('Rice');
      for (const code of ['UNKNOWN1', '8901234567890']) {
        for (const key of code) fireEvent.keyDown(document, { key });
        fireEvent.keyDown(document, { key: 'Enter' });
      }
      resolveFirst({ success: true, found: false });
      await screen.findByText('billing.unknownBarcode.managerRequired');
      expect(mocks.scanBarcode).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole('button', { name: 'billing.unknownBarcode.backToBill' }));
      await waitFor(() => expect(mocks.scanBarcode).toHaveBeenCalledTimes(2));
      expect(await screen.findByText('Tea')).toBeTruthy();
    });

    it('receives repeated hardware scans without opening scanner tools', async () => {
      render(<BillingPage />);
      await screen.findByText('Rice');
      for (let i = 0; i < 3; i++) {
        for (const key of '8901234567890') fireEvent.keyDown(document, { key });
        fireEvent.keyDown(document, { key: 'Enter' });
      }
      await waitFor(() => expect(mocks.scanBarcode).toHaveBeenCalledTimes(3));
      await waitFor(() => expect(screen.getByDisplayValue(3)).toBeTruthy());
      expect(screen.getByRole('textbox', { name: 'foundation.barcode.barcode' })).toBeTruthy();
    });

    it.each(['Enter', 'Tab'])(
      'accepts %s from the focused barcode editor without an implicit checkout',
      async (key) => {
        render(<BillingPage />);
        await screen.findByText('Rice');
        const input = screen.getByRole('textbox', { name: 'foundation.barcode.barcode' });
        expect(input.id).toBe('counter-barcode-input');
        fireEvent.change(input, { target: { value: '8901234567890' } });
        fireEvent.keyDown(input, { key });
        await waitFor(() => expect(mocks.scanBarcode).toHaveBeenCalledWith('8901234567890'));
        expect(mocks.createInvoice).not.toHaveBeenCalled();
      }
    );

    it('accepts barcode input from a desktop counter scanner', async () => {
      render(<BillingPage />);
      await screen.findByText('Rice');

      fireEvent.click(screen.getByRole('button', { name: 'billing.scanBarcode' }));
      fireEvent.change(screen.getByRole('textbox', { name: 'foundation.barcode.barcode' }), {
        target: { value: '8901234567890' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'common.add' }));

      await waitFor(() => expect(mocks.scanBarcode).toHaveBeenCalledWith('8901234567890'));
      expect(await screen.findByText('Tea')).toBeTruthy();
    });

    it('queues rapid scans and prevents checkout until all lookups finish', async () => {
      let resolveFirstLookup!: (value: typeof matchedBarcode) => void;
      const firstLookup = new Promise<typeof matchedBarcode>((resolve) => {
        resolveFirstLookup = resolve;
      });
      mocks.scanBarcode.mockReturnValueOnce(firstLookup);

      render(<BillingPage />);
      await screen.findByText('Rice');

      fireEvent.click(screen.getByRole('button', { name: 'billing.scanBarcode' }));
      const cameraScan = screen.getByRole('button', { name: 'camera scan' });
      fireEvent.click(cameraScan);
      fireEvent.click(cameraScan);

      expect(
        (screen.getByRole('button', { name: 'billing.payCash' }) as HTMLButtonElement).disabled
      ).toBe(true);
      expect(mocks.scanBarcode).toHaveBeenCalledTimes(1);

      resolveFirstLookup(matchedBarcode);

      await waitFor(() => expect(mocks.scanBarcode).toHaveBeenCalledTimes(2));
      expect(await screen.findByDisplayValue(2)).toBeTruthy();
      await waitFor(() =>
        expect(
          (screen.getByRole('button', { name: 'billing.payCash' }) as HTMLButtonElement).disabled
        ).toBe(false)
      );
    });

    it('keeps the bill open when barcode lookup fails', async () => {
      mocks.scanBarcode.mockRejectedValueOnce(new Error('network unavailable'));

      render(<BillingPage />);
      await screen.findByText('Rice');

      fireEvent.click(screen.getByRole('button', { name: 'billing.scanBarcode' }));
      fireEvent.click(screen.getByRole('button', { name: 'camera scan' }));

      await waitFor(() =>
        expect(mocks.notifyError).toHaveBeenCalledWith('billing.barcodeLookupFailed')
      );
      expect(screen.getByText('Rice')).toBeTruthy();
    });

    it('continues with the next queued scan when the first lookup fails', async () => {
      let rejectFirstLookup!: (reason?: unknown) => void;
      const firstLookup = new Promise<never>((_resolve, reject) => {
        rejectFirstLookup = reject;
      });
      mocks.scanBarcode.mockReturnValueOnce(firstLookup);

      render(<BillingPage />);
      await screen.findByText('Rice');

      fireEvent.click(screen.getByRole('button', { name: 'billing.scanBarcode' }));
      const cameraScan = screen.getByRole('button', { name: 'camera scan' });
      fireEvent.click(cameraScan);
      fireEvent.click(cameraScan);
      rejectFirstLookup(new Error('network unavailable'));

      await waitFor(() => expect(mocks.scanBarcode).toHaveBeenCalledTimes(2));
      expect(await screen.findByText('Tea')).toBeTruthy();
      expect(mocks.notifyError).toHaveBeenCalledWith('billing.barcodeLookupFailed');
    });

    it('rejects a barcode linked to an inactive product', async () => {
      mocks.scanBarcode.mockResolvedValueOnce({
        ...matchedBarcode,
        data: {
          ...matchedBarcode.data,
          product: { ...matchedBarcode.data.product, is_active: false },
        },
      });

      render(<BillingPage />);
      await screen.findByText('Rice');

      fireEvent.click(screen.getByRole('button', { name: 'billing.scanBarcode' }));
      fireEvent.click(screen.getByRole('button', { name: 'camera scan' }));

      await waitFor(() =>
        expect(mocks.notifyError).toHaveBeenCalledWith('billing.barcodeUnavailable')
      );
      expect(screen.queryByText('Tea')).toBeNull();
    });

    it('closes barcode tools when a completed bill resets', async () => {
      mocks.scanBarcode.mockResolvedValueOnce({ success: true, found: false });
      mocks.createPayment.mockResolvedValueOnce({ data: { id: 'payment-1' } });

      render(<BillingPage />);
      await screen.findByText('Rice');

      fireEvent.click(screen.getByRole('button', { name: 'billing.scanBarcode' }));
      fireEvent.click(screen.getByRole('button', { name: 'camera scan' }));
      await screen.findByText('billing.unknownBarcode.managerRequired');

      fireEvent.click(screen.getByRole('button', { name: 'billing.payCash' }));

      await waitFor(() =>
        expect(
          (screen.getByRole('textbox', { name: 'foundation.barcode.barcode' }) as HTMLInputElement)
            .value
        ).toBe('')
      );
    });
  });

  it('locks checkout while awaiting the quote and admits only one rapid cash intent', async () => {
    const defaultQuote = mocks.quoteInvoice.getMockImplementation() as () => Promise<unknown>;
    let resumeQuote: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      resumeQuote = resolve;
    });
    mocks.quoteInvoice.mockImplementation(async () => {
      await gate;
      return defaultQuote();
    });
    render(<BillingPage />);
    await screen.findByText('Rice');
    const pay = screen.getByRole('button', { name: 'billing.payCash' });
    fireEvent.click(pay);
    fireEvent.click(pay);
    expect((pay as HTMLButtonElement).disabled).toBe(true);
    expect(mocks.quoteInvoice).toHaveBeenCalledTimes(1);
    expect(
      (screen.getByRole('spinbutton', { name: 'billing.quantityFor Rice' }) as HTMLInputElement)
        .disabled
    ).toBe(true);
    resumeQuote();
    await waitFor(() => expect(mocks.createPayment).toHaveBeenCalledTimes(1));
    expect(mocks.finalizeInvoice).toHaveBeenCalledTimes(1);
  });

  describe('checkout recovery', () => {
    it('freezes previous khata before finalization refreshes the customer balance', async () => {
      mocks.invoice = {
        ...mocks.invoice,
        customer: { id: '12', name: 'Anita', phone: '9999999999' },
      };
      mocks.customerDetail = {
        id: '12',
        name: 'Anita',
        phone: '9999999999',
        credit_balance: 2500,
      };
      mocks.finalizeInvoice.mockImplementationOnce(async () => {
        mocks.customerDetail = { ...mocks.customerDetail, credit_balance: 2600 };
        return { data: { id: 'edit-1' } };
      });
      mocks.createPayment.mockRejectedValueOnce(new Error('payment unavailable'));

      render(<BillingPage />);
      await screen.findByText('Anita (9999999999)');
      fireEvent.click(screen.getByRole('button', { name: 'billing.payCash' }));

      const recovery = await screen.findByLabelText('payment-recovery');
      expect(recovery.getAttribute('data-invoice-amount')).toBe('100');
      expect(recovery.getAttribute('data-previous-balance')).toBe('2500');
      expect(
        JSON.parse(localStorage.getItem('kirana_billing_pending_checkout') || '{}')
      ).toMatchObject({ payable: 100, previousBalance: 2500 });
    });

    it('blocks checkout until tenant document settings are known', async () => {
      mocks.settingsLoading = true;
      render(<BillingPage />);
      await screen.findByText('Rice');

      expect(
        (screen.getByRole('button', { name: 'billing.payCash' }) as HTMLButtonElement).disabled
      ).toBe(true);
      expect(mocks.finalizeInvoice).not.toHaveBeenCalled();
    });

    it('returns to a fresh billing workspace immediately after payment', async () => {
      mocks.createPayment.mockResolvedValueOnce({ data: { id: 'payment-1' } });
      mocks.document = {
        kind: 'FINALIZED_DOCUMENT',
        invoice_id: 'edit-1',
        invoice_number: 'KIR-1',
        issued_at: '2026-10-15T10:00:00.000Z',
        document_mode: 'SIMPLE_RECEIPT',
        legacy: false,
        cancellation: { cancelled: false, marker: null },
        supplier: {
          name: 'Rajesh Kirana',
          phone: null,
          address: null,
          state: null,
          state_code: null,
          gstin: null,
        },
        customer: null,
        place_of_supply: null,
        totals: {
          subtotal_amount: '100.00',
          item_discount_amount: '0.00',
          bill_discount_amount: '0.00',
          discount_amount: '0.00',
          gst_amount: '0.00',
          total_amount: '100.00',
        },
        items: [],
        footer: null,
        payment: {
          status: 'PAID',
          paid_amount: '100.00',
          remaining_amount: '0.00',
          modes: ['CASH'],
          last_allocation_at: null,
          as_of: '2026-10-15T10:01:00.000Z',
          allocations: [],
        },
      };

      render(<BillingPage />);
      await screen.findByText('Rice');
      fireEvent.click(screen.getByRole('button', { name: 'billing.payCash' }));

      await waitFor(() =>
        expect(mocks.notifySuccess).toHaveBeenCalledWith('billing.paymentRecordedSuccessfully')
      );
      expect(localStorage.getItem('kirana_billing_completion_invoice')).toBeNull();
      expect(screen.queryByText('billing.completion.title')).toBeNull();
      expect(mocks.historyReplace).toHaveBeenLastCalledWith('/billing');
    });

    it('clears a completed sale after leaving Billing so returning starts a new sale', () => {
      localStorage.setItem(
        'kirana_billing_completion_invoice',
        JSON.stringify({ version: 1, invoiceId: '42', userId: '7', tenantId: '1' })
      );
      mocks.search = '';

      const view = render(<BillingPage />);
      expect(screen.getByText('billing.completion.title')).toBeTruthy();

      mocks.pathname = '/invoices/42';
      view.rerender(<BillingPage />);

      expect(localStorage.getItem('kirana_billing_completion_invoice')).toBeNull();
      expect(screen.queryByText('billing.completion.title')).toBeNull();
    });

    it('restores a saved completion by invoice identity and retries only the document read', () => {
      localStorage.setItem(
        'kirana_billing_completion_invoice',
        JSON.stringify({ version: 1, invoiceId: '42', userId: '7', tenantId: '1' })
      );
      mocks.documentError = true;
      mocks.search = '';

      render(<BillingPage />);

      fireEvent.click(screen.getByRole('button', { name: 'billing.completion.retryBill' }));
      expect(mocks.refetchDocument).toHaveBeenCalledOnce();
      expect(mocks.createInvoice).not.toHaveBeenCalled();
      expect(mocks.createPayment).not.toHaveBeenCalled();
    });

    it('opens the previous bill and starts a clean counter sale without issuing another invoice', async () => {
      localStorage.setItem(
        'kirana_billing_completion_invoice',
        JSON.stringify({
          version: 1,
          invoiceId: '42',
          userId: '7',
          tenantId: '1',
        })
      );
      mocks.search = '';
      render(<BillingPage />);
      fireEvent.click(screen.getByRole('button', { name: 'billing.completion.viewBill' }));
      expect(mocks.historyPush).toHaveBeenCalledWith('/invoices/42');
      fireEvent.click(screen.getByRole('button', { name: 'billing.completion.newSale' }));
      await waitFor(() => expect(screen.queryByText('billing.completion.title')).toBeNull());
      expect(localStorage.getItem('kirana_billing_completion_invoice')).toBeNull();
      expect(mocks.historyReplace).toHaveBeenCalledWith('/billing');
      expect(mocks.createInvoice).not.toHaveBeenCalled();
      expect(mocks.createPayment).not.toHaveBeenCalled();
    });

    it.each(['PAID', 'CANCELLED'])(
      'discards a recovered checkout confirmed %s without another financial write',
      async (status) => {
        mocks.search = '';
        mocks.recoveryModalOpened = false;
        mocks.recoveredCheckout = { id: 'recovered-42', status, balance_amount: 0 };
        localStorage.setItem(
          'kirana_billing_pending_checkout',
          JSON.stringify({
            version: 1,
            invoiceId: 'recovered-42',
            payable: 100,
            customerId: null,
            paymentIdempotencyKey: 'original-key',
            userId: '7',
            tenantId: '1',
          })
        );
        render(<BillingPage />);
        await waitFor(() =>
          expect(localStorage.getItem('kirana_billing_pending_checkout')).toBeNull()
        );
        expect(screen.queryByLabelText('payment-recovery')).toBeNull();
        expect(mocks.createPayment).not.toHaveBeenCalled();
        expect(mocks.cancelInvoice).not.toHaveBeenCalled();
        expect(mocks.createInvoice).not.toHaveBeenCalled();
        expect(mocks.recoveryModalOpened).toBe(false);
        expect(mocks.historyReplace).not.toHaveBeenCalled();
        mocks.recoveredCheckout = null;
      }
    );

    it('clears a recovered checkout and returns to fresh billing after payment', async () => {
      mocks.search = '';
      localStorage.setItem(
        'kirana_billing_pending_checkout',
        JSON.stringify({
          version: 1,
          invoiceId: '42',
          payable: 100,
          customerId: null,
          paymentIdempotencyKey: 'payment-key',
          userId: '7',
          tenantId: '1',
        })
      );
      mocks.createPayment.mockResolvedValueOnce({ data: { id: 'payment-1' } });

      render(<BillingPage />);
      fireEvent.click(screen.getByRole('button', { name: 'retry payment' }));

      await waitFor(() => expect(screen.queryByLabelText('payment-recovery')).toBeNull());
      expect(screen.queryByText('billing.completion.title')).toBeNull();
      expect(mocks.historyReplace).toHaveBeenLastCalledWith('/billing');
      expect(localStorage.getItem('kirana_billing_pending_checkout')).toBeNull();
    });

    it('recovers a saved split checkout through one atomic API request', async () => {
      mocks.search = '';
      const splitTenders = [
        { payment_mode: 'CASH', amount: 75 },
        { payment_mode: 'UPI', amount: 25, reference_note: 'upi-25' },
      ];
      localStorage.setItem(
        'kirana_billing_pending_checkout',
        JSON.stringify({
          version: 1,
          invoiceId: '42',
          payable: 100,
          previousBalance: 0,
          customerId: '12',
          paymentIdempotencyKey: 'split-payment-key',
          splitTenders,
          userId: '7',
          tenantId: '1',
        })
      );
      mocks.createSplitPayment.mockResolvedValueOnce({ data: { invoice_id: '42' } });

      render(<BillingPage />);
      fireEvent.click(screen.getByRole('button', { name: 'retry split payment' }));

      await waitFor(() => expect(mocks.createSplitPayment).toHaveBeenCalledTimes(1));
      expect(mocks.createSplitPayment).toHaveBeenCalledWith({
        customer_id: '12',
        invoice_id: '42',
        tenders: splitTenders,
        idempotency_key: 'split-payment-key',
      });
      expect(mocks.createPayment).not.toHaveBeenCalled();
      await waitFor(() => expect(screen.queryByLabelText('payment-recovery')).toBeNull());
      expect(localStorage.getItem('kirana_billing_pending_checkout')).toBeNull();
    });

    it.each([400, 409])(
      'refreshes the invoice and reopens a definitely rejected split after HTTP %s',
      async (status) => {
        mocks.search = '';
        const splitTenders = [
          { payment_mode: 'CASH', amount: 75 },
          { payment_mode: 'UPI', amount: 25, reference_note: 'upi-25' },
        ];
        localStorage.setItem(
          'kirana_billing_pending_checkout',
          JSON.stringify({
            version: 1,
            invoiceId: '42',
            payable: 100,
            previousBalance: 0,
            customerId: '12',
            paymentIdempotencyKey: 'rejected-split-key',
            splitTenders,
            userId: '7',
            tenantId: '1',
          })
        );
        mocks.createSplitPayment.mockRejectedValueOnce({ status });

        render(<BillingPage />);
        fireEvent.click(screen.getByRole('button', { name: 'retry split payment' }));

        await waitFor(() => expect(mocks.getInvoiceForSplitRecovery).toHaveBeenCalledWith('42'));
        await waitFor(() => {
          const saved = JSON.parse(localStorage.getItem('kirana_billing_pending_checkout') || '{}');
          expect(saved.paymentIdempotencyKey).not.toBe('rejected-split-key');
          expect(saved.splitTenders).toBeUndefined();
          expect(saved.invoiceId).toBe('42');
        });
      }
    );

    it.each([{ status: 500 }, { status: 'FETCH_ERROR' }])(
      'keeps an uncertain split payload and key locked after $status',
      async (error) => {
        mocks.search = '';
        const splitTenders = [
          { payment_mode: 'CASH', amount: 75 },
          { payment_mode: 'CARD', amount: 25, reference_note: 'approval-25' },
        ];
        localStorage.setItem(
          'kirana_billing_pending_checkout',
          JSON.stringify({
            version: 1,
            invoiceId: '42',
            payable: 100,
            previousBalance: 0,
            customerId: null,
            paymentIdempotencyKey: 'uncertain-split-key',
            splitTenders,
            userId: '7',
            tenantId: '1',
          })
        );
        mocks.createSplitPayment.mockRejectedValueOnce(error);

        render(<BillingPage />);
        fireEvent.click(screen.getByRole('button', { name: 'retry split payment' }));

        await waitFor(() => expect(mocks.createSplitPayment).toHaveBeenCalledOnce());
        const saved = JSON.parse(localStorage.getItem('kirana_billing_pending_checkout') || '{}');
        expect(saved.paymentIdempotencyKey).toBe('uncertain-split-key');
        expect(saved.splitTenders).toEqual(splitTenders);
        expect(mocks.getInvoiceForSplitRecovery).not.toHaveBeenCalled();
        expect(screen.getByLabelText('payment-recovery')).toBeTruthy();
      }
    );

    it.each([503, 404])(
      'handles a second HTTP %s while reconciling a declined split',
      async (refreshStatus) => {
        mocks.search = '';
        const splitTenders = [
          { payment_mode: 'CASH', amount: 75 },
          { payment_mode: 'UPI', amount: 25 },
        ];
        const storage = 'kirana_billing_pending_checkout';
        localStorage.setItem(
          storage,
          JSON.stringify({
            version: 1,
            invoiceId: '42',
            payable: 100,
            previousBalance: 0,
            customerId: null,
            paymentIdempotencyKey: 'original-recovery-key',
            splitTenders,
            userId: '7',
            tenantId: '1',
          })
        );
        mocks.createSplitPayment.mockRejectedValueOnce({ status: 409 });
        mocks.getInvoiceForSplitRecovery.mockRejectedValueOnce({ status: refreshStatus });
        render(<BillingPage />);
        fireEvent.click(screen.getByRole('button', { name: 'retry split payment' }));
        await waitFor(() => expect(mocks.notifyError).toHaveBeenCalled());
        const saved = JSON.parse(localStorage.getItem(storage) || '{}');
        if (refreshStatus === 503) {
          expect(saved).toMatchObject({
            paymentIdempotencyKey: 'original-recovery-key',
            splitTenders,
          });
        } else {
          expect(saved.paymentIdempotencyKey).not.toBe('original-recovery-key');
          expect(saved.splitTenders).toBeUndefined();
        }
        expect(mocks.createSplitPayment).toHaveBeenCalledOnce();
        expect(mocks.createPayment).not.toHaveBeenCalled();
        expect(mocks.createInvoice).not.toHaveBeenCalled();
      }
    );

    it('completes recovery when a 409 refresh proves the split already paid the invoice', async () => {
      mocks.search = '';
      const splitTenders = [
        { payment_mode: 'CASH', amount: 75 },
        { payment_mode: 'UPI', amount: 25 },
      ];
      localStorage.setItem(
        'kirana_billing_pending_checkout',
        JSON.stringify({
          version: 1,
          invoiceId: '42',
          payable: 100,
          previousBalance: 0,
          customerId: null,
          paymentIdempotencyKey: 'committed-split-key',
          splitTenders,
          userId: '7',
          tenantId: '1',
        })
      );
      mocks.createSplitPayment.mockRejectedValueOnce({ status: 409 });
      mocks.getInvoiceForSplitRecovery.mockResolvedValueOnce({
        data: {
          id: '42',
          status: 'PAID',
          total_amount: 100,
          paid_amount: 100,
          balance_amount: 0,
        },
      });

      render(<BillingPage />);
      fireEvent.click(screen.getByRole('button', { name: 'retry split payment' }));

      await waitFor(() => expect(screen.queryByLabelText('payment-recovery')).toBeNull());
      expect(localStorage.getItem('kirana_billing_pending_checkout')).toBeNull();
      expect(mocks.notifySuccess).toHaveBeenCalledWith('billing.paymentRecordedSuccessfully');
    });

    it('uses an authoritative quote before finalization and payment', async () => {
      mocks.createPayment.mockResolvedValueOnce({ data: { id: 'payment-1' } });
      render(<BillingPage />);
      await screen.findByText('Rice');

      fireEvent.click(screen.getByRole('button', { name: 'billing.payCash' }));

      await waitFor(() => expect(mocks.finalizeInvoice).toHaveBeenCalled());
      expect(mocks.quoteInvoice).toHaveBeenCalledOnce();
      expect(mocks.finalizeInvoice).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'edit-1',
          quote_fingerprint: 'a'.repeat(64),
          quoted_payable: '100.00',
        })
      );
      expect(mocks.createPayment).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 100, invoice_id: 'edit-1' })
      );
    });

    it('returns a GST bill to review when the authoritative quote changes', async () => {
      mocks.settingsMode = 'GST_TAX_INVOICE';
      const quote = (fingerprint: string, total: string) => ({
        data: {
          fingerprint,
          document_mode: 'GST_TAX_INVOICE',
          settings_version: 1,
          subtotal_amount: '100.00',
          item_discount_amount: '0.00',
          bill_discount_amount: '0.00',
          discount_amount: '0.00',
          taxable_amount: '100.00',
          cgst_amount: '9.00',
          sgst_amount: '9.00',
          igst_amount: '0.00',
          gst_amount: '18.00',
          total_amount: total,
          lines: [],
        },
      });
      mocks.quoteInvoice.mockResolvedValue(quote('a'.repeat(64), '118.00'));

      render(<BillingPage />);
      await screen.findByText('Rice');
      await waitFor(() =>
        expect(
          (screen.getByRole('button', { name: 'billing.payCash' }) as HTMLButtonElement).disabled
        ).toBe(false)
      );

      mocks.quoteInvoice.mockResolvedValue(quote('b'.repeat(64), '119.00'));
      fireEvent.click(screen.getByRole('button', { name: 'billing.payCash' }));

      await waitFor(() => expect(mocks.quoteInvoice).toHaveBeenCalledTimes(2));
      expect(mocks.finalizeInvoice).not.toHaveBeenCalled();
      expect(mocks.createPayment).not.toHaveBeenCalled();
      await waitFor(() =>
        expect(mocks.notifyError).toHaveBeenCalledWith('billing.quoteChangedReview')
      );
    });

    it('opens recovery after quick payment fails and completes the same invoice on retry', async () => {
      mocks.createPayment
        .mockRejectedValueOnce(new Error('payment unavailable'))
        .mockResolvedValueOnce({ data: { id: 'payment-1' } });

      render(<BillingPage />);
      await screen.findByText('Rice');

      fireEvent.click(screen.getByRole('button', { name: 'billing.payCash' }));

      await screen.findByLabelText('payment-recovery');
      expect(mocks.createPayment).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ invoice_id: 'edit-1', amount: 100, payment_mode: 'CASH' })
      );
      expect(
        JSON.parse(localStorage.getItem('kirana_billing_pending_checkout') || '{}')
      ).toMatchObject({ invoiceId: 'edit-1', payable: 100, userId: '7' });

      fireEvent.click(screen.getByRole('button', { name: 'retry payment' }));

      await waitFor(() => expect(mocks.createPayment).toHaveBeenCalledTimes(2));
      expect(mocks.createPayment).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ invoice_id: 'edit-1', amount: 100, payment_mode: 'CASH' })
      );
      expect(mocks.createPayment.mock.calls[1][0].idempotency_key).toBe(
        mocks.createPayment.mock.calls[0][0].idempotency_key
      );
      await waitFor(() => expect(screen.queryByLabelText('payment-recovery')).toBeNull());
      expect(localStorage.getItem('kirana_billing_pending_checkout')).toBeNull();
      expect(mocks.historyReplace).toHaveBeenCalledWith('/billing');
    });

    it('keeps recovery available after cancellation fails and clears the edit route after retry', async () => {
      mocks.createPayment.mockRejectedValueOnce(new Error('payment unavailable'));
      mocks.cancelInvoice
        .mockRejectedValueOnce(new Error('cancel unavailable'))
        .mockResolvedValueOnce({ data: { id: 'edit-1' } });

      render(<BillingPage />);
      await screen.findByText('Rice');
      fireEvent.click(screen.getByRole('button', { name: 'billing.payCash' }));
      await screen.findByLabelText('payment-recovery');

      fireEvent.click(screen.getByRole('button', { name: 'cancel checkout' }));
      await waitFor(() => expect(mocks.cancelInvoice).toHaveBeenCalledTimes(1));
      expect(screen.getByLabelText('payment-recovery')).toBeTruthy();
      expect(mocks.historyReplace).not.toHaveBeenCalled();

      fireEvent.click(screen.getByRole('button', { name: 'cancel checkout' }));

      await waitFor(() => expect(mocks.cancelInvoice).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(screen.queryByLabelText('payment-recovery')).toBeNull());
      expect(mocks.historyReplace).toHaveBeenCalledWith('/billing');
    });
  });
});

it('keeps three in-app bills independent and restores their items after remount', async () => {
  mocks.search = '';
  const view = render(<BillingPage />);
  fireEvent.click(screen.getByRole('button', { name: 'billing.scanBarcode' }));
  fireEvent.click(screen.getByRole('button', { name: 'camera scan' }));
  await screen.findByText('Tea');
  fireEvent.click(screen.getByRole('button', { name: 'counterWork.newBill' }));
  expect(screen.queryByText('Tea')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'counterWork.newBill' }));
  expect(screen.queryByRole('button', { name: 'counterWork.newBill' })).toBeNull();
  expect(screen.getByText('3/3 counterWork.bills')).toBeTruthy();
  fireEvent.click(screen.getAllByRole('button', { name: 'counterWork.bill' })[0]);
  expect(await screen.findByText('Tea')).toBeTruthy();
  view.unmount();
  render(<BillingPage />);
  expect(await screen.findByText('Tea')).toBeTruthy();
  expect(screen.getAllByRole('button', { name: 'counterWork.bill' })).toHaveLength(3);
  expect(mocks.createInvoice).not.toHaveBeenCalled();
  expect(mocks.createPayment).not.toHaveBeenCalled();
});

it('requires confirmation before discarding a populated bill', async () => {
  mocks.search = '';
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  render(<BillingPage />);
  fireEvent.click(screen.getByRole('button', { name: 'billing.scanBarcode' }));
  fireEvent.click(screen.getByRole('button', { name: 'camera scan' }));
  await screen.findByText('Tea');
  fireEvent.click(screen.getByRole('button', { name: 'counterWork.closeBill' }));
  expect(confirm).toHaveBeenCalled();
  expect(screen.getByText('Tea')).toBeTruthy();
  confirm.mockRestore();
});

it('opens a bounded product list with Space and selects the highlighted product with arrows and Enter', async () => {
  mocks.search = '';
  mocks.catalog = [
    {
      id: 'sugar',
      product_id: '1',
      product_name: 'Sugar',
      price: 40,
      sku: 'SUG',
      available_quantity: 10,
      low_stock_threshold: 1,
    },
    {
      id: 'milk',
      product_id: '2',
      product_name: 'Milk',
      price: 60,
      sku: 'MILK',
      available_quantity: 5,
      low_stock_threshold: 1,
    },
  ];
  render(<BillingPage />);
  const search = screen.getByLabelText('billing.searchProductPlaceholder');
  fireEvent.change(search, { target: { value: ' ' } });
  expect(screen.getByText('Milk')).toBeTruthy();
  expect(screen.getByText('Sugar')).toBeTruthy();
  fireEvent.keyDown(search, { key: 'ArrowDown' });
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(await screen.findByRole('spinbutton', { name: 'billing.quantityFor Milk' })).toBeTruthy();
  expect(screen.queryByRole('spinbutton', { name: 'billing.quantityFor Sugar' })).toBeNull();
  expect(mocks.createInvoice).not.toHaveBeenCalled();
});

function openPreparedRegister(disconnected = true) {
  mocks.search = '';
  const snapshot: Snapshot = {
    id: 'allowance-1',
    prepared: Date.now(),
    expires: Date.now() + 600000,
    seller: { supplier_name: 'Local store' },
    mode: 'SIMPLE_RECEIPT',
    numbers: ['OFF-101', 'OFF-102'],
    products: [
      {
        id: '101',
        name: 'Offline lentils',
        sku: 'LENTIL-1',
        barcodes: ['8907777777777'],
        price: 2500,
        mrp: 3000,
        gst: 0,
        hsn: null,
        unit: null,
        quantity: 2,
      },
    ],
    customers: [
      {
        id: '9',
        name: 'Fixture customer',
        phone: '9000000000',
        balance: 1000,
        state_code: null,
        gstin: null,
      },
    ],
    debts: [],
  };
  const entry: Entry = {
    seq: 1,
    at: Date.now(),
    intent: 'fixture',
    customer: null,
    lines: [{ id: '101', quantity: 1 }],
    total: 2500,
    cash: 2500,
    collectInvoice: null,
  };
  counter.journal = { id: 'owner/fixture', acknowledged: 0, entries: [], snapshot };
  counter.active = true;
  counter.disconnected = disconnected;
  counter.issue.mockResolvedValue({ s: snapshot, e: entry });
  counter.read.mockResolvedValue(counter.journal);
  render(<BillingPage />);
  return { s: snapshot, e: entry };
}
function scanRegisterCode(value = '8907777777777') {
  const field = screen.getByRole('textbox', { name: 'foundation.barcode.barcode' });
  fireEvent.change(field, { target: { value } });
  fireEvent.keyDown(field, { key: 'Enter' });
}
it('scans against reserved stock, blocks electronic checkout and prints an offline receipt without contacting payments', async () => {
  const receipt = openPreparedRegister();
  scanRegisterCode();
  expect(await screen.findByText('Offline lentils')).toBeTruthy();
  expect(mocks.scanBarcode).not.toHaveBeenCalled();
  fireEvent.click(
    within(screen.getByRole('complementary')).getByRole('button', { name: 'payment.upi' })
  );
  await waitFor(() =>
    expect(mocks.notifyError).toHaveBeenCalledWith('billing.failedToCreateInvoice')
  );
  fireEvent.click(screen.getByRole('button', { name: 'billing.payCash' }));
  expect(await screen.findByText('OFF-101')).toBeTruthy();
  expect(counter.issue).toHaveBeenCalledWith(
    'owner/fixture',
    'allowance-1',
    expect.any(String),
    expect.objectContaining({
      customer: null,
      tender: 'cash',
      items: [expect.objectContaining({ variant_id: '101', quantity: 1 })],
    })
  );
  fireEvent.click(screen.getByText('offlineCounter.print'));
  expect(counter.print).toHaveBeenCalledWith(receipt.s, receipt.e);
  fireEvent.click(screen.getByText('offlineCounter.close'));
  expect(screen.queryByText('OFF-101')).toBeNull();
  expect(mocks.createInvoice).not.toHaveBeenCalled();
  expect(mocks.createPayment).not.toHaveBeenCalled();
});
it('rejects an unknown local barcode and never sells above the device allowance', async () => {
  openPreparedRegister();
  scanRegisterCode('9001234561234');
  await waitFor(() =>
    expect(mocks.notifyError).toHaveBeenCalledWith('billing.barcodeLookupFailed')
  );
  scanRegisterCode();
  scanRegisterCode();
  scanRegisterCode();
  await waitFor(() => expect(mocks.notifyError).toHaveBeenCalledWith('offlineCounter.stockLimit'));
  expect(screen.getByDisplayValue('2')).toBeTruthy();
  expect(mocks.scanBarcode).not.toHaveBeenCalled();
});
it('keeps a changed offline bill and requires an explicit new intent after presenting its earlier receipt', async () => {
  const receipt = openPreparedRegister();
  scanRegisterCode();
  await screen.findByText('Offline lentils');
  counter.issue.mockRejectedValueOnce(new ChangedReceipt(receipt));
  fireEvent.click(screen.getByRole('button', { name: 'billing.payCash' }));
  expect(await screen.findByText('OFF-101')).toBeTruthy();
  const firstKey = counter.issue.mock.calls[0][2];
  fireEvent.click(screen.getByRole('button', { name: 'offlineCounter.newIntent' }));
  expect(screen.queryByText('OFF-101')).toBeNull();
  expect(screen.getByText('Offline lentils')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'billing.payCash' }));
  await screen.findByText('OFF-101');
  expect(counter.issue.mock.calls[1][2]).not.toBe(firstKey);
  expect(mocks.createInvoice).not.toHaveBeenCalled();
});

async function attachPreparedCustomer() {
  fireEvent.click(screen.getByRole('button', { name: 'billing.attachCustomer' }));
  const search = screen.getByRole('textbox', { name: 'billing.searchCustomerPlaceholder' });
  fireEvent.keyDown(search, { key: 'ArrowDown' });
  await screen.findByText('Fixture customer');
  fireEvent.keyDown(search, { key: 'Enter' });
  await screen.findByRole('heading', { name: /Fixture customer/ });
}
it('records a named offline Khata bill against the prepared customer without a cash allocation', async () => {
  openPreparedRegister();
  scanRegisterCode();
  await screen.findByText('Offline lentils');
  await attachPreparedCustomer();
  fireEvent.click(screen.getByRole('button', { name: 'billing.payLater' }));
  expect(await screen.findByText('OFF-101')).toBeTruthy();
  expect(counter.issue).toHaveBeenCalledWith(
    'owner/fixture',
    'allowance-1',
    expect.any(String),
    expect.objectContaining({ customer: '9', tender: 'credit' })
  );
  expect(mocks.searchCustomers).not.toHaveBeenCalled();
  expect(mocks.createPayment).not.toHaveBeenCalled();
  expect(mocks.createInvoice).not.toHaveBeenCalled();
});
it('keeps an offline split bill open on journal failure and retries the original amount under the same key', async () => {
  openPreparedRegister();
  scanRegisterCode();
  await screen.findByText('Offline lentils');
  await attachPreparedCustomer();
  const trigger = screen.getByRole('button', { name: 'billing.otherPayment' });
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole('button', { name: 'common.cancel' }));
  await waitFor(() => expect(screen.queryByLabelText('offlineCounter.cashReceived')).toBeNull());
  fireEvent.click(trigger);
  const amount = await screen.findByLabelText('offlineCounter.cashReceived');
  const issue = screen.getByRole('button', { name: 'offlineCounter.issue' }) as HTMLButtonElement;
  for (const value of ['', '-1', '25.01', '2.501']) {
    fireEvent.change(amount, { target: { value } });
    expect(issue.disabled).toBe(true);
  }
  fireEvent.change(amount, { target: { value: '12.34' } });
  counter.issue.mockRejectedValueOnce(Error('journal unavailable'));
  fireEvent.click(issue);
  await waitFor(() => expect(mocks.notifyError).toHaveBeenCalled());
  expect((amount as HTMLInputElement).value).toBe('12.34');
  const expected = counter.issue.mock.calls[0];
  expect(expected[3]).toMatchObject({ customer: '9', tender: 1234 });
  fireEvent.click(issue);
  await screen.findByText('OFF-101');
  expect(counter.issue.mock.calls[1]).toEqual(expected);
  expect(mocks.createInvoice).not.toHaveBeenCalled();
  expect(mocks.createPayment).not.toHaveBeenCalled();
});
it('requires a readable journal before an online electronic payment can create an invoice', async () => {
  openPreparedRegister(false);
  scanRegisterCode();
  await screen.findByText('Offline lentils');
  counter.read.mockRejectedValueOnce(Error('journal unavailable'));
  fireEvent.click(
    within(screen.getByRole('complementary')).getByRole('button', { name: 'payment.upi' })
  );
  await waitFor(() => expect(counter.read).toHaveBeenCalledWith('owner/fixture'));
  await waitFor(() => expect(mocks.notifyError).toHaveBeenCalled());
  expect(mocks.createPayment).not.toHaveBeenCalled();
  expect(mocks.createInvoice).not.toHaveBeenCalled();
  expect(screen.getByText('Offline lentils')).toBeTruthy();
});
it('keeps an electronic sale on the counter when its online intent cannot be saved', async () => {
  openPreparedRegister(false);
  scanRegisterCode();
  await screen.findByText('Offline lentils');
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Storage is full', 'QuotaExceededError');
  });
  try {
    fireEvent.click(
      within(screen.getByRole('complementary')).getByRole('button', { name: 'payment.upi' })
    );
    await waitFor(() => expect(mocks.notifyError).toHaveBeenCalled());
    expect(write).toHaveBeenCalled();
    expect(screen.getByText('Offline lentils')).toBeTruthy();
    expect(counter.begin).not.toHaveBeenCalled();
    expect(mocks.createInvoice).not.toHaveBeenCalled();
    expect(mocks.createPayment).not.toHaveBeenCalled();
  } finally {
    write.mockRestore();
  }
});

it('returns a successful stock handoff when invoice creation fails and preserves the bill for retry', async () => {
  mocks.catalog = [
    {
      id: '101',
      product_id: '501',
      product_name: 'Offline lentils',
      sku: 'LENTIL-1',
      price: 25,
      available_quantity: 0,
    },
  ];
  openPreparedRegister(false);
  scanRegisterCode();
  await screen.findByText('Offline lentils');
  counter.begin.mockResolvedValue({ id: 'stock-handoff', grant: 'allowance-1' });
  mocks.createInvoice.mockResolvedValue({ data: {} });
  fireEvent.click(
    within(screen.getByRole('complementary')).getByRole('button', { name: 'payment.upi' })
  );
  await waitFor(() => expect(counter.end).toHaveBeenCalledWith('stock-handoff'));
  expect(mocks.createInvoice).toHaveBeenCalledTimes(1);
  expect(mocks.createPayment).not.toHaveBeenCalled();
  expect(counter.issue).not.toHaveBeenCalled();
  expect(screen.getByText('Offline lentils')).toBeTruthy();
});

it('hands reserved stock back to an online electronic invoice and releases the handoff after posting', async () => {
  mocks.catalog = [
    {
      id: '101',
      product_id: '501',
      product_name: 'Offline lentils',
      sku: 'LENTIL-1',
      price: 25,
      saleable_quantity: 0,
      available_quantity: 0,
    },
  ];
  openPreparedRegister(false);
  scanRegisterCode();
  await screen.findByText('Offline lentils');
  counter.begin.mockResolvedValue({ id: 'handoff-1', grant: 'allowance-1' });
  mocks.createInvoice.mockResolvedValue({ data: { id: 'online-1' } });
  mocks.createPayment.mockResolvedValue({ data: { id: 'p1' } });
  fireEvent.click(
    within(screen.getByRole('complementary')).getByRole('button', { name: 'payment.upi' })
  );
  await waitFor(() =>
    expect(counter.begin).toHaveBeenCalledWith(
      'owner/fixture',
      'allowance-1',
      expect.stringMatching(/^online:/)
    )
  );
  await waitFor(() =>
    expect(mocks.createInvoice).toHaveBeenCalledWith(
      expect.objectContaining({ offline_handoff: expect.objectContaining({ id: 'handoff-1' }) })
    )
  );
  await waitFor(() => expect(counter.end).toHaveBeenCalledWith('handoff-1'));
  expect(counter.issue).not.toHaveBeenCalled();
});

const pastedCatalog = [
  {
    id: 'rice-1',
    product_id: 'r1',
    product_name: 'Basmati rice',
    sku: 'R-1',
    price: 22,
    available_quantity: 2,
    low_stock_threshold: 0,
  },
  {
    id: 'tea-1',
    product_id: 't1',
    product_name: 'Assam tea',
    sku: 'T-1',
    price: 15,
    available_quantity: 5,
    low_stock_threshold: 0,
  },
  {
    id: 'tea-2',
    product_id: 't2',
    product_name: 'Green tea',
    sku: 'T-2',
    price: 20,
    available_quantity: 5,
    low_stock_threshold: 0,
  },
];
async function reviewCustomerList(text: string) {
  mocks.search = '';
  mocks.catalog = pastedCatalog;
  const view = render(<BillingPage />);
  fireEvent.click(screen.getByRole('button', { name: 'billing.whatsapp.open' }));
  const input = await screen.findByLabelText('billing.whatsapp.listLabel');
  fireEvent.change(input, { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'billing.whatsapp.review' }));
  return { input, view };
}
it('requires fresh review when the pasted order changes or a reviewed product leaves the catalog', async () => {
  const { input, view } = await reviewCustomerList('Basmati rice');
  const add = () =>
    screen.getByRole('button', { name: 'billing.whatsapp.addToBill' }) as HTMLButtonElement;
  expect(add().disabled).toBe(false);
  mocks.catalog = [pastedCatalog[1]];
  view.rerender(<BillingPage />);
  expect(add().disabled).toBe(true);
  fireEvent.change(input, { target: { value: 'Assam tea' } });
  expect(screen.queryByRole('button', { name: 'billing.whatsapp.addToBill' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'billing.whatsapp.review' }));
  fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }));
  expect(screen.queryByRole('spinbutton', { name: /billing.quantityFor/ })).toBeNull();
});
it('requires whole units and a product choice, then stages only the available stock from the pasted order', async () => {
  await reviewCustomerList('3 x Basmati rice\ntea\nunmatched widget');
  const rows = screen.getAllByRole('article');
  const qty = within(rows[0]).getByRole('spinbutton');
  fireEvent.change(qty, { target: { value: '1.5' } });
  expect(qty.getAttribute('aria-invalid')).toBe('true');
  expect(
    (screen.getByRole('button', { name: 'billing.whatsapp.addToBill' }) as HTMLButtonElement)
      .disabled
  ).toBe(true);
  fireEvent.change(qty, { target: { value: '3' } });
  const selector = within(rows[1]).getByRole('combobox');
  fireEvent.focus(selector);
  fireEvent.click(await screen.findByRole('button', { name: 'Green tea' }));
  fireEvent.click(screen.getByRole('button', { name: 'billing.whatsapp.addToBill' }));
  expect(
    (
      (await screen.findByRole('spinbutton', {
        name: 'billing.quantityFor Basmati rice',
      })) as HTMLInputElement
    ).value
  ).toBe('2');
  expect(
    (screen.getByRole('spinbutton', { name: 'billing.quantityFor Green tea' }) as HTMLInputElement)
      .value
  ).toBe('1');
  expect(screen.queryByRole('spinbutton', { name: 'billing.quantityFor Assam tea' })).toBeNull();
  expect(mocks.createInvoice).not.toHaveBeenCalled();
  expect(mocks.createPayment).not.toHaveBeenCalled();
});

it('keeps sales locked while the offline vault opens and offers a separate online checkout only when the browser has connectivity', () => {
  mocks.search = '';
  counter.vault = { scope: 'tenant/cashier', ready: false, error: '', retry: vi.fn() };
  const browserOnline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const view = render(<BillingPage />);
  expect(screen.getByRole('status').textContent).toContain('offlineCounter.unlocking');
  expect(screen.queryByRole('button', { name: 'offlineCounter.onlineOnly' })).toBeNull();
  counter.vault.error = 'Counter journal unavailable';
  view.rerender(<BillingPage />);
  expect(screen.getByRole('status').textContent).toContain('Counter journal unavailable');
  fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
  expect(counter.vault.retry).toHaveBeenCalledOnce();
  expect(screen.queryByRole('button', { name: 'offlineCounter.onlineOnly' })).toBeNull();
  browserOnline.mockReturnValue(true);
  view.rerender(<BillingPage />);
  fireEvent.click(screen.getByRole('button', { name: 'offlineCounter.onlineOnly' }));
  expect(mocks.historyPush).toHaveBeenCalledWith(
    expect.stringMatching(/^\/billing\?onlineBill=[0-9a-f-]{36}$/)
  );
  expect(mocks.createInvoice).not.toHaveBeenCalled();
  browserOnline.mockRestore();
});

it('uses independent invoice and payment keys for an online-only sale and preserves the locked bill', async () => {
  const id = '9fffa509-a508-481a-ae69-baad3da52d60';
  mocks.search = '?onlineBill=' + id;
  counter.vault = { scope: 'tenant/cashier', ready: false, error: 'Locked', retry: vi.fn() };
  const pendingKey = 'kirana_billing_pending_checkout';
  const completionKey = 'kirana_billing_completion_invoice';
  const earlier = JSON.stringify({ invoiceId: 'prior', paymentIdempotencyKey: 'protected' });
  localStorage.setItem(pendingKey, earlier);
  localStorage.setItem(completionKey, 'prior-completion');
  mocks.catalog = [
    {
      id: 'loose-tea',
      product_id: '2',
      product_name: 'Loose tea',
      sku: 'TEA',
      available_quantity: 2,
      price: 100,
    },
  ];
  mocks.createInvoice.mockResolvedValue({ data: { id: 'online-invoice' } });
  mocks.createPayment.mockResolvedValue({ data: { id: 'online-payment' } });
  render(<BillingPage />);
  expect(screen.getByText('offlineCounter.onlineOnlyHelp')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'counterWork.newBill' })).toBeNull();
  const search = screen.getByLabelText('billing.searchProductPlaceholder');
  fireEvent.keyDown(search, { key: 'ArrowDown' });
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(await screen.findByLabelText('billing.quantityFor Loose tea')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'billing.payCash' }));
  await waitFor(() =>
    expect(mocks.createPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        invoice_id: 'online-invoice',
        idempotency_key: 'pay-' + id,
      })
    )
  );
  expect(mocks.createInvoice).toHaveBeenCalledWith(
    expect.objectContaining({ idempotency_key: id })
  );
  await waitFor(() => expect(mocks.historyReplace).toHaveBeenCalledWith('/billing'));
  expect(localStorage.getItem(pendingKey)).toBe(earlier);
  expect(localStorage.getItem(completionKey)).toBe('prior-completion');
  expect(counter.issue).not.toHaveBeenCalled();
});

it('keeps expired stock out of a keyboard bill and ignores Enter while the input method is composing', async () => {
  mocks.search = '';
  mocks.catalog = [
    {
      id: 'oil',
      product_id: '1',
      product_name: 'Oil',
      price: 20,
      sku: 'OIL',
      available_quantity: 5,
      saleable_quantity: 0,
    },
    {
      id: 'rice',
      product_id: '2',
      product_name: 'Rice',
      price: 42,
      sku: 'RICE',
      available_quantity: 2,
    },
  ];
  render(<BillingPage />);
  const search = screen.getByLabelText('billing.searchProductPlaceholder');
  fireEvent.keyDown(search, { key: 'ArrowUp' });
  expect(screen.getByText('billing.expiredStockBlocked')).toBeTruthy();
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(screen.queryByLabelText('billing.quantityFor Oil')).toBeNull();
  fireEvent.keyDown(search, { key: 'ArrowDown' });
  fireEvent.keyDown(search, { key: 'Enter', isComposing: true });
  expect(screen.queryByLabelText('billing.quantityFor Rice')).toBeNull();
  fireEvent.keyDown(search, { key: 'Enter' });
  expect(await screen.findByLabelText('billing.quantityFor Rice')).toBeTruthy();
  fireEvent.keyDown(search, { key: 'ArrowUp' });
  fireEvent.keyDown(search, { key: 'Escape' });
  expect((search as HTMLInputElement).value).toBe('');
  expect(mocks.createInvoice).not.toHaveBeenCalled();
});

it('lets a cashier cancel customer selection and attach a highlighted customer using only keys', async () => {
  mocks.search = '';
  mocks.customerSearchData = {
    data: [
      { id: '51', name: 'Asha', phone: '9000000051', credit_balance: 0 },
      { id: '52', name: 'Bina', phone: '9000000052', credit_balance: 0 },
    ],
  };
  render(<BillingPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'billing.attachCustomer' }));
  let field = screen.getByLabelText('billing.searchCustomerPlaceholder');
  fireEvent.keyDown(field, { key: 'Escape' });
  expect(screen.queryByLabelText('billing.searchCustomerPlaceholder')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'billing.attachCustomer' }));
  field = screen.getByLabelText('billing.searchCustomerPlaceholder');
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(screen.getByLabelText('billing.searchCustomerPlaceholder')).toBeTruthy();
  fireEvent.keyDown(field, { key: 'ArrowDown' });
  fireEvent.keyDown(field, { key: 'ArrowUp' });
  fireEvent.keyDown(field, { key: 'ArrowDown' });
  fireEvent.keyDown(field, { key: 'Enter', isComposing: true });
  expect(screen.getByLabelText('billing.searchCustomerPlaceholder')).toBeTruthy();
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(screen.queryByLabelText('billing.searchCustomerPlaceholder')).toBeNull();
  expect(screen.getByRole('heading', { name: 'Bina (9000000052)' })).toBeTruthy();
  expect(mocks.createInvoice).not.toHaveBeenCalled();
});
