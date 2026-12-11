import React, { type PropsWithChildren } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import {
  useOfflineBilling,
  issueDraft,
  counterCatalog,
  ChangedReceipt,
  type CheckoutDraft,
} from './useOfflineBilling';
import CounterPage from './CounterPage';
import { CounterStatus } from './CounterStatus';
import { CounterRecovery } from './CounterRecovery';
import LockedCounterExport from './LockedCounterExport';
import { blank, type Journal, type Snapshot } from './counterJournal';
const state = vi.hoisted(() => ({
  key: 'tenant/staff',
  owner: true,
  ready: true,
  read: vi.fn(),
  change: vi.fn(),
  finish: vi.fn(),
  resume: vi.fn(),
  wake: vi.fn(),
  prefs: vi.fn(),
  files: vi.fn(),
  request: vi.fn(),
  seal: vi.fn(),
  print: vi.fn(),
}));
vi.mock('@ionic/react', () => ({
  IonPage: ({ children }: PropsWithChildren) => <div>{children}</div>,
  IonContent: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock('./counterTranslations', () => ({ default: { t: (key: string) => key } }));
vi.mock('@hooks/useAppSelector', () => ({ useAppSelector: () => state.owner }));
vi.mock('./counterVault', () => ({ vaultReady: () => state.ready, seal: state.seal }));
vi.mock('./counterSync', () => ({
  resumeCounter: state.resume,
  finish: state.finish,
  updateCounterPreferences: state.prefs,
  request: state.request,
  useCounterKey: () => state.key,
  useCounterSync: () => undefined,
  wake: state.wake,
  message: (e: unknown) => (e instanceof Error ? e.message : String(e)),
}));
vi.mock('./counterJournal', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./counterJournal')>()),
  readJournal: state.read,
  changeJournal: state.change,
  savedCounterFiles: state.files,
}));
const fixture = (now = Date.now()): Snapshot => ({
  id: 'grant',
  prepared: now - 3000,
  expires: now + 3600000,
  mode: 'GST_TAX_INVOICE',
  seller: {
    supplier_name: 'Test Market',
    state_code: '27',
    gstin: 'test-gst',
    footer: 'Thank you',
  },
  numbers: ['R-1', 'R-2', 'R-3'],
  products: [
    {
      id: 'tea',
      name: 'Leaf tea',
      sku: 'TEA',
      barcodes: ['10001'],
      price: 10000,
      mrp: 12000,
      gst: 500,
      hsn: '0902',
      unit: 'bag',
      quantity: 2,
    },
  ],
  customers: [{ id: 'c', name: 'Counter customer', balance: 50000, state_code: '27', gstin: null }],
  debts: [{ number: 'OPEN', customerId: 'c', due: 50000 }],
  ledger: [{ customerId: 'c', at: now, amount: 50000, description: 'Opening balance' }],
});
let journal: Journal;
beforeEach(() => {
  vi.clearAllMocks();
  state.key = 'tenant/staff';
  state.owner = true;
  state.ready = true;
  journal = { ...blank(state.key), snapshot: fixture() };
  state.read.mockImplementation(async () => structuredClone(journal));
  state.change.mockImplementation(async (_key: string, mutate: (value: Journal) => void) => {
    mutate(journal);
    window.dispatchEvent(new Event('kirana-counter-change'));
    return structuredClone(journal);
  });
  state.seal.mockReturnValue('sealed-fixture');
  state.files.mockResolvedValue([]);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const route = (component: React.ReactNode, path = '/offline-counter') =>
  render(<MemoryRouter initialEntries={[path]}>{component}</MemoryRouter>);
const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
it('bills a barcode, bounds reserved stock and records cash and credit on one offline receipt', async () => {
  route(<CounterPage />);
  const product = await screen.findByRole('button', { name: /Leaf tea/ });
  const scan = screen.getByLabelText('offlineCounter.search');
  fireEvent.change(scan, { target: { value: '10001' } });
  fireEvent.keyDown(scan, { key: 'Enter' });
  fireEvent.click(product);
  fireEvent.click(product);
  expect(screen.getByRole('alert').textContent).toContain('offlineCounter.stockLimit');
  click('offlineCounter.remove');
  fireEvent.click(product);
  change('offlineCounter.customer', 'c');
  change('offlineCounter.payment', 'mixed');
  change('offlineCounter.cashReceived', 'x');
  click('offlineCounter.issue');
  await screen.findByText('offlineCounter.badCash');
  change('offlineCounter.cashReceived', '50.50');
  click('offlineCounter.issue');
  const receipt = await screen.findByRole('article', { name: 'offlineCounter.issuedReceipt' });
  expect(journal.entries).toHaveLength(1);
  expect(journal.entries[0]).toMatchObject({
    customer: 'c',
    total: 10500,
    cash: 5050,
    lines: [{ id: 'tea', quantity: 1 }],
  });
  expect(receipt.textContent).toContain('₹54.50');
  click('offlineCounter.print');
  const frame = document.querySelector<HTMLIFrameElement>('iframe[data-counter-print]')!;
  const focus = vi.spyOn(frame.contentWindow!, 'focus').mockImplementation(() => undefined);
  const print = vi.spyOn(frame.contentWindow!, 'print').mockImplementation(() => undefined);
  fireEvent.load(frame);
  expect(focus).toHaveBeenCalled();
  expect(print).toHaveBeenCalled();
  expect(frame.srcdoc).toContain('R-1');
  expect(frame.srcdoc).toContain('Test Market');
  frame.remove();
  click('offlineCounter.close');
  expect(screen.queryByRole('article')).toBeNull();
  change('offlineCounter.unpaid', 'OPEN');
  change('offlineCounter.collectAmount', '25');
  click('offlineCounter.record');
  expect(await screen.findByText('offlineCounter.collectionReceipt')).toBeTruthy();
  expect(journal.entries[1]).toMatchObject({
    cash: 2500,
    total: 2500,
    collectInvoice: 'OPEN',
    lines: [],
  });
});
it('only applies changed valid reserve preferences and suspends issuing while reviewing a journal error', async () => {
  route(<CounterPage />);
  await screen.findByRole('button', { name: /Leaf tea/ });
  const save = screen.getByRole('button', { name: 'common.save', hidden: true });
  expect(save.hasAttribute('disabled')).toBe(true);
  change('offlineCounter.reserveUnits', '0');
  expect(save.hasAttribute('disabled')).toBe(true);
  change('offlineCounter.reserveUnits', '12');
  fireEvent.click(screen.getByLabelText('offlineCounter.reserveDebts'));
  fireEvent.click(save);
  await waitFor(() => expect(state.prefs).toHaveBeenCalledWith(state.key, 12, true));
  click('offlineCounter.finish');
  await waitFor(() => expect(state.finish).toHaveBeenCalledWith(state.key, true));
  journal.error = 'Read required';
  act(() => window.dispatchEvent(new Event('kirana-counter-change')));
  expect(await screen.findByText('Read required')).toBeTruthy();
  click('offlineCounter.retry');
  await waitFor(() => expect(journal.error).toBeUndefined());
});
it.each([
  ['', 'offlineCounter.signIn'],
  ['unprepared', 'offlineCounter.preparing'],
  ['paused', 'offlineCounter.paused'],
])('shows the correct route when no grant is available for %s', async (kind, expected) => {
  if (!kind) state.key = '';
  journal = { ...blank(state.key), paused: kind === 'paused' };
  route(<CounterPage />);
  expect(await screen.findByText(expected)).toBeTruthy();
  if (kind === 'paused') {
    click('offlineCounter.resume');
    await waitFor(() => expect(state.resume).toHaveBeenCalledWith(state.key));
  }
});
it('updates the counter status for recovery, missing grants, current outages and pending receipts', async () => {
  route(<CounterStatus />, '/billing');
  expect(await screen.findByText('offlineCounter.ready')).toBeTruthy();
  const check = async (props: Partial<Journal>, label: string) => {
    journal = { ...blank(state.key), snapshot: fixture(), ...props };
    act(() => window.dispatchEvent(new Event('kirana-counter-change')));
    expect(await screen.findByText(label)).toBeTruthy();
  };
  await check({ recoveryHold: true }, 'offlineCounter.paused');
  await check({ snapshot: undefined }, 'offlineCounter.preparing');
  act(() =>
    window.dispatchEvent(
      new CustomEvent('kirana-counter-unavailable', {
        detail: { key: state.key, reason: 'Device paused' },
      })
    )
  );
  expect(await screen.findByText(/Device paused/)).toBeTruthy();
  await check({ error: 'stop' }, 'offlineCounter.reviewReceipts');
  await check({ offlineSince: Date.now() - 60000 }, 'offlineCounter.outageCount');
  await check(
    {
      entries: [
        { seq: 1, at: 1, total: 100, cash: 100, customer: null, lines: [], collectInvoice: null },
      ],
    },
    'offlineCounter.syncReceipts'
  );
  expect(screen.getByRole('link').getAttribute('href')).toBe('/offline-counter');
});
it('seals a withdrawn journal and requires owner review and device retirement before approving a recovery fixture', async () => {
  const { container } = render(<CounterRecovery />);
  const detail = container.querySelector('details')!;
  detail.open = true;
  state.request
    .mockResolvedValueOnce({
      id: 'bundle',
      digest: 'fixture-digest',
      posted: 0,
      receipts: [
        { seq: 1, cash: 500, total: 750, collection: false },
        { seq: 2, cash: 100, total: 100, collection: true },
      ],
    })
    .mockResolvedValueOnce({ confirmed: 2 });
  click('offlineCounter.withdraw');
  await waitFor(() => expect(state.seal).toHaveBeenCalled());
  expect(journal).toMatchObject({ recoveryHold: true, paused: true });
  const payload = { id: state.key, sealed: 'sealed-fixture' };
  const input = screen.getByLabelText('offlineCounter.reviewFile');
  fireEvent.change(input, {
    target: { files: [new File([JSON.stringify(payload)], 'recovery.json')] },
  });
  const table = await screen.findByRole('table');
  expect(within(table).getAllByRole('row')).toHaveLength(3);
  const settle = screen.getByRole('button', { name: 'offlineCounter.settle' });
  expect(settle.hasAttribute('disabled')).toBe(true);
  fireEvent.click(screen.getByLabelText('offlineCounter.retired'));
  fireEvent.click(settle);
  expect(await screen.findByText('2 offlineCounter.confirmed')).toBeTruthy();
  expect(state.request).toHaveBeenLastCalledWith(state.key, 'recovery/approve', {
    file: payload,
    digest: 'fixture-digest',
    retired: true,
  });
});
it('does not offer recovery approval to cashiers, reports oversized files and explains when no sealed backups exist', async () => {
  state.owner = false;
  const page = render(
    <>
      <CounterRecovery />
      <LockedCounterExport onError={state.print} />
    </>
  );
  for (const detail of page.container.querySelectorAll('details')) detail.open = true;
  expect(screen.queryByLabelText('offlineCounter.reviewFile')).toBeNull();
  click('offlineCounter.export');
  await waitFor(() => expect(state.print).toHaveBeenCalledWith('offlineCounter.noFiles'));
  state.files.mockResolvedValueOnce([{ id: state.key, sealed: 'sealed-fixture' }]);
  click('offlineCounter.export');
  await waitFor(() => expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled());
  state.owner = true;
  page.rerender(<CounterRecovery />);
  page.container.querySelector('details')!.open = true;
  const file = new File(['{}'], 'large.json');
  Object.defineProperty(file, 'size', { value: 9800000 });
  fireEvent.change(screen.getByLabelText('offlineCounter.reviewFile'), {
    target: { files: [file] },
  });
  expect(await screen.findByText('Recovery file is too large')).toBeTruthy();
  expect(state.request).not.toHaveBeenCalled();
});

it('keeps checkout disabled for a locked vault and activates only the current counter on a network outage', async () => {
  const view = renderHook(
    ({ onlineOnly }: { onlineOnly: boolean }) => useOfflineBilling(onlineOnly),
    { initialProps: { onlineOnly: false } }
  );
  await waitFor(() => expect(view.result.current.j?.id).toBe(state.key));
  expect(view.result.current.active).toBe(false);
  const browserOnline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  act(() => window.dispatchEvent(new Event('offline')));
  await waitFor(() => expect(view.result.current.active).toBe(true));
  expect(view.result.current.disconnected).toBe(true);
  view.rerender({ onlineOnly: true });
  expect(view.result.current.owner).toBe('');
  expect(view.result.current.j).toBeUndefined();
  browserOnline.mockReturnValue(true);
  state.ready = false;
  state.key = 'another/counter';
  view.rerender({ onlineOnly: false });
  expect(view.result.current.j).toBeUndefined();
  expect(view.result.current.active).toBe(false);
});

it('projects stock and MRP honestly, preserves an immutable offline checkout and refuses to reinterpret an online attempt', async () => {
  const s = journal.snapshot!;
  s.products.push({ ...s.products[0], id: 'other', name: 'Other tea', sku: null, mrp: null });
  expect(counterCatalog(journal)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: 'tea', price: 100, mrp_price: 120, available_quantity: 2 }),
      expect.objectContaining({ id: 'other', sku: '', mrp_price: undefined }),
    ])
  );
  const draft: CheckoutDraft = {
    items: [
      {
        variant_id: 'tea',
        product_name: 'Leaf tea',
        sku: 'TEA',
        quantity: 1,
        unit_price: 100,
        discount_type: 'amount',
        discount_amount: 0,
      },
    ],
    discount: 0,
    customer: 'c',
    place: '27',
    tender: 5050,
  };
  const first = await issueDraft(state.key, s.id, 'fixture-intent', draft);
  expect(first.e).toMatchObject({ total: 10500, cash: 5050, seq: 1 });
  expect((await issueDraft(state.key, s.id, 'fixture-intent', draft)).e.seq).toBe(1);
  await expect(
    issueDraft(state.key, s.id, 'fixture-intent', { ...draft, discount: 5 })
  ).rejects.toBeInstanceOf(ChangedReceipt);
  await expect(issueDraft(state.key, s.id, 'online:fixture-id', draft)).rejects.toThrow(
    'already contacted the server'
  );
  await expect(issueDraft(state.key, 'wrong', 'new-intent', draft)).rejects.toThrow(
    'Check offline billing readiness'
  );
  await expect(
    issueDraft(state.key, s.id, 'different', {
      ...draft,
      items: [{ ...draft.items[0], variant_id: 'missing' }],
    })
  ).rejects.toThrow('unavailable offline');
  expect(journal.entries).toHaveLength(1);
});
