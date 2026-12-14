import React, { type PropsWithChildren } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ImportExportPage } from './ImportExportPage';
import { BackupRestorePanel } from './BackupRestorePanel';
const api = vi.hoisted(() => ({
  upload: vi.fn(),
  commit: vi.fn(),
  export: vi.fn(),
  template: vi.fn(),
  reviewCsv: vi.fn(),
  backup: vi.fn(),
  preview: vi.fn(),
  restore: vi.fn(),
  refresh: vi.fn(),
  reset: vi.fn(),
  role: 'OWNER',
  entitled: true,
  rows: [] as unknown[],
  review: null as unknown,
  listError: false,
  previewError: false,
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@core/services/notificationService', () => ({
  apiErrorMessage: (_error: unknown, label: string) => label,
}));
vi.mock('@core/hooks', () => ({
  useAppSelector: (select: (state: unknown) => unknown) => select({}),
}));
vi.mock('@core/auth/authSlice', () => ({
  selectCurrentUser: () => ({ roles: [api.role], tenant: { name: 'Demo Market' } }),
  selectCommercialAccess: () => ({}),
}));
vi.mock('@core/commercial/commercialAccess', () => ({
  canUseCommercialFeature: () => api.entitled,
}));
vi.mock('@components/Navbar', () => ({ Navbar: () => null }));
vi.mock('@components/SearchableSelect', () => ({
  SearchableSelect: ({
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
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}));
vi.mock('@core/api/importExportApi', () => ({
  useUploadImportFileMutation: () => [api.upload, {}],
  useCommitImportJobMutation: () => [api.commit, {}],
  useDownloadImportTemplateMutation: () => [api.template, {}],
  useDownloadImportReviewMutation: () => [api.reviewCsv, {}],
  useExportDataMutation: () => [api.export, {}],
  useGetImportJobsQuery: () => ({
    data: { data: api.rows },
    isError: api.listError,
    refetch: api.refresh,
  }),
  useGetImportJobQuery: (id: string) => ({
    currentData: id && api.review ? { data: api.review } : undefined,
    isError: api.previewError,
    refetch: api.refresh,
  }),
}));
vi.mock('@core/api/tenantBackupApi', () => ({
  useDownloadTenantBackupMutation: () => [api.backup, {}],
  usePreviewTenantBackupMutation: () => [api.preview, {}],
  useRestoreTenantBackupMutation: () => [api.restore, { reset: api.reset }],
}));
vi.mock('@ionic/react', async () => {
  const React = await import('react');
  type Change = { detail: { value: string } };
  const segment = React.createContext<(e: Change) => void>(() => undefined);
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  const Control = ({
    children,
    disabled,
    onClick,
  }: PropsWithChildren<{ disabled?: boolean; onClick?: () => void }>) => (
    <button disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
  return {
    IonPage: Box,
    IonContent: Box,
    IonCard: ({ children }: PropsWithChildren) => <article>{children}</article>,
    IonCardHeader: Box,
    IonCardContent: Box,
    IonCardTitle: Box,
    IonItem: Box,
    IonList: Box,
    IonBadge: Box,
    IonNote: Box,
    IonLabel: Box,
    IonIcon: () => null,
    IonSpinner: () => <span role="progressbar" />,
    IonButton: Control,
    IonSegment: ({
      children,
      onIonChange,
    }: PropsWithChildren<{ onIonChange: (e: Change) => void }>) => (
      <segment.Provider value={onIonChange}>{children}</segment.Provider>
    ),
    IonSegmentButton: ({
      value,
      disabled,
      children,
    }: PropsWithChildren<{ value: string; disabled?: boolean }>) => {
      const change = React.useContext(segment);
      return (
        <button disabled={disabled} onClick={() => change({ detail: { value } })}>
          {children}
        </button>
      );
    },
    IonInput: ({
      value,
      label,
      onIonInput,
    }: {
      value: string;
      label: string;
      onIonInput: (e: Change) => void;
    }) => (
      <input
        aria-label={label}
        value={value}
        onChange={(e) => onIonInput({ detail: { value: e.target.value } })}
      />
    ),
    IonCheckbox: ({
      checked,
      children,
      onIonChange,
      disabled,
    }: PropsWithChildren<{
      checked: boolean;
      disabled?: boolean;
      onIonChange: (e: { detail: { checked: boolean } }) => void;
    }>) => (
      <label>
        <input
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onIonChange({ detail: { checked: e.target.checked } })}
        />
        {children}
      </label>
    ),
    IonToast: ({
      isOpen,
      message,
      onDidDismiss,
    }: {
      isOpen: boolean;
      message: string;
      onDidDismiss: () => void;
    }) =>
      isOpen ? (
        <div role="status">
          {message}
          <button onClick={onDidDismiss}>Dismiss {message}</button>
        </div>
      ) : null,
  };
});
const result = (data: unknown) => ({ unwrap: () => Promise.resolve(data) });
const rejection = () => ({ unwrap: () => Promise.reject(new Error('fixture request failed')) });
const choose = (input: Element, file?: File) =>
  fireEvent.change(input, { target: { files: file ? [file] : [] } });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const example = (name = 'opening.json') => new File(['{}'], name);
const counts = { valid: 1, invalid: 1, total: 2, pending: 0, imported: 0 };
const review = {
  id: 'job1',
  type: 'PRODUCT',
  status: 'COMPLETED',
  file_name: 'supplier.csv',
  row_counts: counts,
  rows: [
    {
      row_no: 1,
      status: 'VALID',
      data: {
        name: 'Rice bag',
        is_active: true,
        sku: 'RICE',
        _import: { format: 'KIRANA', warnings: ['Check unit'] },
      },
    },
    {
      row_no: 2,
      status: 'INVALID',
      error_message: 'Missing value',
      data: { product_name: 'Other', is_active: false },
    },
  ],
};
const backupPreview = {
  tenantName: 'Demo Market',
  createdAt: '2026-11-01',
  totalRecords: 8,
  counts: { products: 4, invoices: 4 },
};
beforeEach(() => {
  vi.clearAllMocks();
  api.role = 'OWNER';
  api.entitled = true;
  api.rows = [];
  api.review = null;
  api.listError = false;
  api.previewError = false;
  for (const fn of [api.backup, api.template, api.reviewCsv, api.export])
    fn.mockReturnValue(result('blob:local-test'));
  api.preview.mockReturnValue(result({ data: backupPreview }));
  api.restore.mockReturnValue(result({ data: { totalRecords: 8 } }));
  api.upload.mockReturnValue(result({ data: { id: 'job1' } }));
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('checks backup format and size, confirms the shop and records the simulated restore only after acknowledgement', async () => {
  const { container } = render(<BackupRestorePanel shopName="Demo Market" />);
  click('importExport.downloadBackup');
  expect(await screen.findByText('importExport.backupDownloaded')).toBeTruthy();
  click('Dismiss importExport.backupDownloaded');
  const input = container.querySelector('input[type=file]')!;
  choose(input, example('bad.csv'));
  expect(screen.getByText('importExport.backupJsonOnly')).toBeTruthy();
  const oversized = example();
  Object.defineProperty(oversized, 'size', { value: 26 * 1024 * 1024 });
  choose(input, oversized);
  expect(screen.getByText('importExport.backupTooLarge')).toBeTruthy();
  expect(api.preview).not.toHaveBeenCalled();
  const file = example();
  choose(input, file);
  expect(await screen.findByText('importExport.verifiedBackup')).toBeTruthy();
  click('importExport.replaceAndRestore');
  expect(api.restore).not.toHaveBeenCalled();
  expect(screen.getByText('validation.confirmRequired')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('importExport.confirmShopName'), {
    target: { value: 'Demo Market ' },
  });
  fireEvent.click(screen.getByRole('checkbox'));
  api.restore.mockReturnValueOnce(rejection());
  click('importExport.replaceAndRestore');
  expect(await screen.findByText('importExport.restoreFailed')).toBeTruthy();
  click('importExport.replaceAndRestore');
  expect(await screen.findByText('importExport.restoreCompleted')).toBeTruthy();
  expect(api.restore).toHaveBeenCalledWith({ file, confirmation: 'Demo Market' });
  expect(screen.queryByText('importExport.verifiedBackup')).toBeNull();
});

it('discards a stale preview when file selection changes and recovers from a rejected file', async () => {
  const rejectOld = vi.fn<(reason: Error) => void>();
  api.preview
    .mockReturnValueOnce({
      unwrap: () =>
        new Promise((_resolve, reject) => {
          rejectOld.mockImplementation(reject);
        }),
    })
    .mockReturnValueOnce(rejection());
  const { container } = render(<BackupRestorePanel shopName="Demo Market" />);
  const input = container.querySelector('input[type=file]')!;
  choose(input, example('old.json'));
  choose(input, example('new.json'));
  expect(await screen.findByText('importExport.previewFailed')).toBeTruthy();
  choose(input, example('current.json'));
  expect(await screen.findByText('importExport.verifiedBackup')).toBeTruthy();
  rejectOld(new Error('old'));
  await waitFor(() => expect(screen.queryByText('importExport.previewFailed')).toBeNull());
  choose(input);
  expect(screen.queryByText('importExport.verifiedBackup')).toBeNull();
  api.backup.mockReturnValueOnce(rejection());
  click('importExport.downloadBackup');
  expect(await screen.findByText('importExport.backupFailed')).toBeTruthy();
});

it('downloads each entitled data export and hides backup for a non-owner', async () => {
  api.role = 'CASHIER';
  render(<ImportExportPage />);
  expect(screen.queryByRole('button', { name: 'importExport.backup' })).toBeNull();
  click('importExport.export');
  for (const label of ['importExport.csv', 'importExport.excel'])
    for (const button of screen.getAllByRole('button', { name: label })) fireEvent.click(button);
  await waitFor(() => expect(api.export).toHaveBeenCalledTimes(12));
  expect(new Set(api.export.mock.calls.map(([v]) => v.type))).toEqual(
    new Set(['customers', 'products', 'inventory', 'categories', 'invoices', 'ledger'])
  );
  expect(new Set(api.export.mock.calls.map(([v]) => v.format))).toEqual(new Set(['CSV', 'EXCEL']));
  expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(12);
});
it('locks advanced import, export and restore controls for an owner with no corresponding entitlement', () => {
  api.entitled = false;
  render(<ImportExportPage />);
  expect(
    screen.getByRole('button', { name: 'importExport.inventoryExport' }).hasAttribute('disabled')
  ).toBe(true);
  click('importExport.export');
  expect(
    screen
      .getAllByRole('button', { name: 'importExport.excel' })
      .every((b) => b.hasAttribute('disabled'))
  ).toBe(true);
  click('importExport.backup');
  expect(screen.getByText('commercial.upgrade')).toBeTruthy();
  expect(
    screen.getByRole('button', { name: 'importExport.downloadBackup' }).hasAttribute('disabled')
  ).toBe(true);
});
it('uploads a reviewed product file, shows invalid rows first, and submits valid rows in bounded batches', async () => {
  api.review = review;
  const { container } = render(<ImportExportPage />);
  click('importExport.productsExport');
  click('importExport.kiranaCsvSample');
  click('importExport.kiranaExcelSample');
  expect(api.template).toHaveBeenCalledWith({
    type: 'PRODUCT',
    profile: 'KIRANA',
    format: 'EXCEL',
  });
  const input = container.querySelector('input[type=file]')!;
  choose(input, example('unsupported.exe'));
  expect(await screen.findByText('importExport.unsupportedFile')).toBeTruthy();
  const csv = example('supplier.csv');
  choose(input, csv);
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'EXCLUSIVE' } });
  click('importExport.uploadFile');
  expect(await screen.findByText('Rice bag')).toBeTruthy();
  expect(api.upload).toHaveBeenCalledWith({
    file: csv,
    type: 'PRODUCT',
    sellingPriceBasis: 'EXCLUSIVE',
    autoCreateCategories: true,
  });
  const table = within(screen.getByRole('table'));
  expect(table.getAllByRole('row')[1].textContent).toContain('INVALID');
  expect(table.getAllByRole('row')[2].textContent).toContain('Check unit');
  click('importExport.downloadReview');
  expect(api.reviewCsv).toHaveBeenCalledWith('job1');
  expect(screen.getByRole('button', { name: 'importExport.commit' }).hasAttribute('disabled')).toBe(
    true
  );
  fireEvent.click(screen.getByLabelText('importExport.reviewAccept'));
  api.commit
    .mockReturnValueOnce(result({ data: { imported: 1, failed: 0, remaining: 1 } }))
    .mockReturnValueOnce(result({ data: { imported: 0, failed: 1, remaining: 0 } }));
  click('importExport.commit');
  expect(await screen.findByText('importExport.partialFailure')).toBeTruthy();
  expect(api.commit).toHaveBeenCalledTimes(2);
});

it('shows failed and pending jobs without enabling an unreviewed commit', () => {
  api.rows = ['PENDING', 'PROCESSING', 'FAILED', 'COMPLETED'].map((status, i) => ({
    ...review,
    id: String(i),
    type: 'CUSTOMER',
    status,
    file_name: '',
    file_url: 'uploads/' + status + '.csv',
  }));
  api.previewError = true;
  render(<ImportExportPage />);
  expect(screen.getByText('PROCESSING.csv')).toBeTruthy();
  fireEvent.click(screen.getAllByRole('button', { name: 'importExport.review' })[0]);
  expect(screen.getByText('importExport.reviewFailed')).toBeTruthy();
  expect(api.commit).not.toHaveBeenCalled();
});
