import React, { type PropsWithChildren } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DocumentSettingsCard } from './DocumentSettingsCard';
import { FirmSettingsCard } from './FirmSettingsCard';

const fixture = vi.hoisted(() => ({
  t: (key: string) => key,
  write: true,
  multiple: true,
  documents: vi.fn(),
  firms: vi.fn(),
  saveDoc: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  get: vi.fn(),
  setDefault: vi.fn(),
  pending: false,
  refetch: vi.fn(),
  notify: { warning: vi.fn(), success: vi.fn(), handleApiError: vi.fn() },
  pdf: vi.fn(),
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: fixture.t }) }));
vi.mock('@core/commercial/useDeviceWriteAccess', () => ({
  useDeviceWriteAccess: () => fixture.write,
}));
vi.mock('@core/hooks', () => ({ useAppSelector: () => ({ roles: ['OWNER'] }) }));
vi.mock('@core/commercial/commercialAccess', () => ({
  canUseCommercialFeature: () => fixture.multiple,
}));
vi.mock('@core/api/tenantSettingsApi', () => ({
  useGetTenantSettingsQuery: () => fixture.documents(),
  useUpdateTenantSettingsMutation: () => [fixture.saveDoc, { isLoading: fixture.pending }],
}));
vi.mock('@core/api/firmApi', () => ({
  useGetFirmsQuery: () => fixture.firms(),
  useCreateFirmMutation: () => [fixture.create, {}],
  useUpdateFirmMutation: () => [fixture.update, {}],
  useSetDefaultSalesFirmMutation: () => [fixture.setDefault, {}],
  useLazyGetFirmQuery: () => [fixture.get, {}],
}));
vi.mock('@core/services/notificationService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@core/services/notificationService')>()),
  default: fixture.notify,
}));
vi.mock('../invoices/receipt/pdfRenderer', () => ({ renderReceiptPdf: fixture.pdf }));
vi.mock('../invoices/receipt/ReceiptDocument', () => ({
  ReceiptDocument: ({ receipt }: { receipt: { items: unknown[]; title: string } }) => (
    <span>
      {receipt.title} ({receipt.items.length})
    </span>
  ),
}));
vi.mock('@components', () => {
  type Field = { label: string; value: string; onChange: (v: string) => void; error?: string };
  return {
    Input: ({ label, value, onChange, error }: Field) => (
      <>
        <label>
          {label}
          <input value={value} onChange={(e) => onChange(e.target.value)} />
        </label>
        {error && <span>{error}</span>}
      </>
    ),
    Select: ({
      label,
      value,
      onChange,
      options,
    }: Field & { options: { label: string; value: string }[] }) => (
      <label>
        {label}
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </label>
    ),
  };
});
vi.mock('@ionic/react', () => {
  const Container = ({ children }: PropsWithChildren) => <div>{children}</div>;
  type Button = React.ButtonHTMLAttributes<HTMLButtonElement>;
  return {
    IonCard: Container,
    IonCardHeader: Container,
    IonCardContent: Container,
    IonCardTitle: Container,
    IonBadge: Container,
    IonIcon: () => null,
    IonSpinner: () => <span role="status">loading</span>,
    IonButton: ({ children, type = 'button', onClick, disabled }: Button) => (
      <button type={type} onClick={onClick} disabled={disabled}>
        {children}
      </button>
    ),
    IonToggle: ({
      children,
      checked,
      disabled,
      onIonChange,
    }: PropsWithChildren<{
      checked: boolean;
      disabled?: boolean;
      onIonChange: (e: { detail: { checked: boolean } }) => void;
    }>) => (
      <label>
        {children}
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onIonChange({ detail: { checked: e.target.checked } })}
        />
      </label>
    ),
  };
});
const doc = {
  document_mode: 'SIMPLE_RECEIPT',
  default_paper_width: 'MM80',
  receipt_template: 'CLASSIC',
  capabilities: { supported_paper_widths: ['MM58', 'MM80'], receipt_documents_enabled: true },
};
const firm = {
  id: '1',
  code: 'WEST',
  legal_name: 'West Shop LLP',
  display_name: 'West Shop',
  invoice_prefix: 'WS',
  bank_accounts: [],
  is_active: true,
  is_default_sales: false,
};
const ok = (data: unknown = {}) => ({ unwrap: () => Promise.resolve(data) });
const fail = (error: unknown) => ({ unwrap: () => Promise.reject(error) });
const button = (name: string) => screen.getByRole('button', { name });
const change = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name), { target: { value } });
beforeEach(() => {
  vi.resetAllMocks();
  fixture.write = true;
  fixture.multiple = true;
  fixture.pending = false;
  fixture.documents.mockReturnValue({ data: { data: doc }, refetch: fixture.refetch });
  fixture.firms.mockReturnValue({ data: { data: { firms: [] } }, refetch: fixture.refetch });
  for (const fn of [fixture.saveDoc, fixture.create, fixture.update, fixture.setDefault])
    fn.mockReturnValue(ok());
  fixture.get.mockReturnValue(ok({ data: firm }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it('requires complete seller details and plan access before GST activation, and associates rejected fields on retry', async () => {
  const view = render(<DocumentSettingsCard />);
  change('documentSettings.documentMode', 'GST_TAX_INVOICE');
  const save = button('documentSettings.save');
  expect(save.hasAttribute('disabled')).toBe(true);
  for (const [field, value] of Object.entries({
    supplierName: ' West Shop ',
    addressLine1: ' Station ',
    addressLine2: ' ',
    city: 'Surat',
    state: 'Gujarat',
    stateCode: '27',
    postalCode: '395001',
    gstin: '24aaaaa0000a1z5',
    phone: '123',
    authorizedSignatory: 'Owner',
  }))
    change('documentSettings.' + field, value);
  expect(screen.getByRole('alert').textContent).toContain('gstin_state_mismatch');
  change('documentSettings.stateCode', '24');
  change('documentSettings.brandColor', '#abcdef');
  change('documentSettings.logoUrl', ' https://example.org/logo.png ');
  change('documentSettings.footer', ' Thank you ');
  change('documentSettings.paperWidth', 'MM58');
  fireEvent.click(button('documentSettings.templates.DETAILED'));
  fixture.saveDoc.mockReturnValueOnce(
    fail({
      data: {
        message: 'Review the registration',
        errors: { gstin: ['Registration needs review'], postal_code: ['Postcode needs review'] },
      },
    })
  );
  fireEvent.click(save);
  expect(await screen.findByText('Registration needs review')).toBeTruthy();
  change('documentSettings.gstin', '24bbbbb0000b1z2');
  expect(screen.queryByText('Registration needs review')).toBeNull();
  expect(screen.getByText('Postcode needs review')).toBeTruthy();
  fireEvent.click(save);
  await screen.findByText('documentSettings.saved');
  expect(fixture.saveDoc).toHaveBeenLastCalledWith(
    expect.objectContaining({
      document_mode: 'GST_TAX_INVOICE',
      receipt_template: 'DETAILED',
      brand_color: '#ABCDEF',
      logo_url: 'https://example.org/logo.png',
      footer: 'Thank you',
      default_paper_width: 'MM58',
      supplier_name: 'West Shop',
      address_line1: 'Station',
      address_line2: null,
      gstin: '24BBBBB0000B1Z2',
    })
  );
  fixture.documents.mockReturnValue({
    data: {
      data: {
        ...doc,
        document_mode: 'GST_TAX_INVOICE',
        capabilities: { ...doc.capabilities, receipt_documents_enabled: false },
      },
    },
  });
  view.rerender(<DocumentSettingsCard />);
  expect(await screen.findByText('documentSettings.blockers.capability')).toBeTruthy();
  expect(save.hasAttribute('disabled')).toBe(true);
});
it('loads saved settings after retry and disables saving on a read-only device', () => {
  fixture.documents.mockReturnValue({ isError: true, isLoading: true, refetch: fixture.refetch });
  const view = render(<DocumentSettingsCard />);
  fireEvent.click(button('common.retry'));
  expect(fixture.refetch).toHaveBeenCalledOnce();
  fixture.write = false;
  fixture.documents.mockReturnValue({ data: { data: doc } });
  view.rerender(<DocumentSettingsCard />);
  expect(button('documentSettings.save').hasAttribute('disabled')).toBe(true);
  fixture.write = true;
  fixture.pending = true;
  view.rerender(<DocumentSettingsCard />);
  expect(button('documentSettings.saving').hasAttribute('disabled')).toBe(true);
});
it('renders short and long paper previews, releases closed PDF URLs, and discards out-of-date requests', async () => {
  const objectUrl = vi.fn(() => 'blob:receipt-fixture');
  const revoke = vi.fn();
  class PreviewUrl extends URL {
    static readonly createObjectURL = objectUrl;
    static readonly revokeObjectURL = revoke;
  }
  vi.stubGlobal('URL', PreviewUrl);
  render(<DocumentSettingsCard />);
  expect(screen.getByText('Receipt (2)')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('documentSettings.longSample'));
  expect(screen.getByText('Receipt (30)')).toBeTruthy();
  fixture.pdf.mockResolvedValue(new Blob(['receipt']));
  fireEvent.click(button('documentSettings.previewPdf'));
  expect((await screen.findByTitle('documentSettings.previewPdf')).getAttribute('src')).toContain(
    'blob:receipt-fixture'
  );
  expect(fixture.pdf).toHaveBeenLastCalledWith(
    expect.objectContaining({ items: expect.any(Array) }),
    '80mm'
  );
  fireEvent.click(button('documentSettings.closePreview'));
  expect(revoke).toHaveBeenCalledWith('blob:receipt-fixture');
  change('documentSettings.paperWidth', 'MM58');
  let finishPdf!: (blob: Blob) => void;
  const oldPdf = new Promise<Blob>((resolve) => {
    finishPdf = resolve;
  });
  fixture.pdf.mockReturnValueOnce(oldPdf);
  fireEvent.click(button('documentSettings.previewPdf'));
  await waitFor(() => expect(fixture.pdf).toHaveBeenLastCalledWith(expect.anything(), '58mm'));
  fireEvent.click(screen.getByLabelText('documentSettings.previewA4'));
  await act(async () => finishPdf(new Blob()));
  expect(screen.queryByTitle('documentSettings.previewPdf')).toBeNull();
  expect(objectUrl).toHaveBeenCalledOnce();
  fixture.pdf.mockRejectedValueOnce(new Error('renderer unavailable'));
  fireEvent.click(button('documentSettings.previewPdf'));
  expect(await screen.findByText('documentSettings.previewFailed')).toBeTruthy();
  expect(fixture.pdf).toHaveBeenLastCalledWith(expect.anything(), undefined);
});
it('validates incomplete firms and bank accounts, and stores normalized identifiers and one primary account', async () => {
  render(<FirmSettingsCard />);
  fireEvent.click(button('firms.addFirm'));
  fireEvent.click(button('common.save'));
  expect(fixture.notify.warning).toHaveBeenLastCalledWith('firms.requiredFields');
  for (const [key, value] of Object.entries({
    displayName: ' West Shop ',
    legalName: ' West Shop LLP ',
    code: ' west ',
    invoicePrefix: ' ws ',
    gstin: ' 24aaaaa0000a1z5 ',
    pan: ' aaaaa0000a ',
    addressLine1: ' Market ',
    addressLine2: ' ',
    city: ' Surat ',
    state: ' Gujarat ',
    stateCode: ' 24 ',
    postalCode: ' 395001 ',
    phone: ' 123 ',
  }))
    change('firms.' + key, value);
  fireEvent.click(button('firms.addBankAccount'));
  fireEvent.click(button('common.save'));
  expect(fixture.notify.warning).toHaveBeenLastCalledWith('firms.bankRequiredFields');
  for (const [key, value] of Object.entries({
    accountHolder: ' West LLP ',
    bankName: ' Test Bank ',
    accountNumber: ' 000123 ',
    ifsc: ' abcd0000001 ',
    branch: ' Main ',
    accountType: ' Current ',
  }))
    change('firms.' + key, value);
  fireEvent.click(button('firms.primaryAccount'));
  fireEvent.click(button('firms.addBankAccount'));
  let accounts = screen.getAllByRole('group');
  fireEvent.click(within(accounts[1]).getByRole('button', { name: 'firms.primaryAccount' }));
  fireEvent.click(within(accounts[1]).getByRole('button', { name: 'firms.removeBankAccount' }));
  accounts = screen.getAllByRole('group');
  expect(accounts).toHaveLength(1);
  fireEvent.click(button('firms.primaryAccount'));
  fireEvent.click(screen.getByLabelText('firms.active'));
  fireEvent.click(button('common.save'));
  await waitFor(() => expect(fixture.notify.success).toHaveBeenCalledWith('firms.created'));
  expect(fixture.create).toHaveBeenCalledWith(
    expect.objectContaining({
      code: 'WEST',
      invoice_prefix: 'WS',
      legal_name: 'West Shop LLP',
      pan: 'AAAAA0000A',
      gstin: '24AAAAA0000A1Z5',
      address_line2: null,
      city: 'Surat',
      is_active: false,
      bank_accounts: [
        {
          account_holder_name: 'West LLP',
          bank_name: 'Test Bank',
          account_number: '000123',
          ifsc_code: 'ABCD0000001',
          branch_name: 'Main',
          account_type: 'Current',
          is_primary: true,
          is_active: true,
        },
      ],
    })
  );
});
it('protects the default sales firm and preserves an edit through a failed save', async () => {
  const account = {
    account_holder_name: 'West LLP',
    bank_name: 'Example',
    account_number: '4321',
    ifsc_code: 'ABCD0000002',
    is_primary: true,
    is_active: true,
  };
  const initial = { ...firm, is_default_sales: true, bank_accounts: [account] };
  fixture.firms.mockReturnValue({ data: { data: { firms: [initial] } } });
  fixture.get.mockReturnValue(ok({ data: initial }));
  fixture.update.mockReturnValueOnce(fail(new Error('service unavailable')));
  const view = render(<FirmSettingsCard />);
  fireEvent.click(button('common.edit'));
  await screen.findByText('firms.defaultCannotDeactivate');
  expect(screen.getByLabelText('firms.active').hasAttribute('disabled')).toBe(true);
  expect((screen.getByLabelText('firms.accountNumber') as HTMLInputElement).value).toBe('4321');
  change('firms.displayName', 'East Shop');
  fireEvent.click(button('common.save'));
  await waitFor(() => expect(fixture.notify.handleApiError).toHaveBeenCalledOnce());
  fireEvent.click(button('common.save'));
  await waitFor(() => expect(fixture.notify.success).toHaveBeenCalledWith('firms.updated'));
  expect(fixture.update).toHaveBeenLastCalledWith({
    id: '1',
    changes: expect.objectContaining({
      display_name: 'East Shop',
      bank_accounts: [expect.objectContaining({ account_number: '4321', is_primary: true })],
    }),
  });
  fireEvent.click(button('common.edit'));
  await screen.findByText('firms.defaultCannotDeactivate');
  fixture.firms.mockReturnValue({ data: { data: { firms: [] } } });
  view.rerender(<FirmSettingsCard />);
  expect(screen.queryByLabelText('firms.displayName')).toBeNull();
});
it('recovers failed firm lookup and default changes, and enforces the add-firm plan restriction', async () => {
  fixture.multiple = false;
  fixture.firms.mockReturnValue({
    data: { data: { firms: [firm] } },
    isError: true,
    refetch: fixture.refetch,
  });
  fixture.setDefault.mockReturnValue(fail(new Error('network unavailable')));
  fixture.get.mockReturnValueOnce(fail(new Error('deleted')));
  render(<FirmSettingsCard />);
  fireEvent.click(button('common.retry'));
  expect(fixture.refetch).toHaveBeenCalledOnce();
  expect(button('firms.addFirm').hasAttribute('disabled')).toBe(true);
  expect(screen.getByText('firms.businessPlanRequired')).toBeTruthy();
  fireEvent.click(button('firms.makeSalesDefault'));
  await waitFor(() => expect(fixture.notify.handleApiError).toHaveBeenCalledTimes(1));
  fireEvent.click(button('common.edit'));
  await waitFor(() => expect(fixture.notify.handleApiError).toHaveBeenCalledTimes(2));
  fireEvent.click(button('common.edit'));
  await screen.findByText('firms.bankAccounts');
  fireEvent.click(button('common.cancel'));
  expect(screen.getByText('West Shop')).toBeTruthy();
});
