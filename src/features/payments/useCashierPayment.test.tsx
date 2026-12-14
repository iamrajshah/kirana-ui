import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useCashierPayment } from './useCashierPayment';
import { claimPendingPayment, readPendingPayment } from './paymentRecoveryStore';

const app = vi.hoisted(() => ({
  auth: { sessionVersion: 1, user: { id: '21', tenant: { id: '7' } }, accessToken: 'session' },
  writable: true,
  resolve: vi.fn(),
  prepare: vi.fn(),
  post: vi.fn(),
  push: vi.fn(),
  confirmed: vi.fn(),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: { amount: number; mode: string }) =>
      values ? [key, values.amount, values.mode].join(' ') : key,
  }),
}));
vi.mock('react-redux', () => ({ useStore: () => ({ getState: () => ({ auth: app.auth }) }) }));
vi.mock('@hooks/useAppSelector', () => ({
  useAppSelector: (selector: (value: unknown) => unknown) => selector({ auth: app.auth }),
}));
vi.mock('react-router-dom', () => ({ useHistory: () => ({ push: app.push }) }));
vi.mock('@core/commercial/useDeviceWriteAccess', () => ({
  useDeviceWriteAccess: () => app.writable,
}));
vi.mock('@core/api/paymentApi', () => ({
  usePreparePaymentRecoveryMutation: () => [
    (request: unknown) => ({ unwrap: () => app.prepare(request) }),
    { reset: vi.fn() },
  ],
  useResolvePaymentRecoveryMutation: () => [
    (token: string) => ({ unwrap: () => app.resolve(token) }),
    {},
  ],
  useCreatePaymentMutation: () => [
    (request: unknown) => ({ unwrap: () => app.post(request) }),
    { reset: vi.fn() },
  ],
}));
const request = {
  idempotency_key: 'original',
  amount: 15,
  payment_mode: 'CASH' as const,
  customer_id: '2',
  invoice_id: '44',
};
const record = { scope: JSON.stringify(['7', '21']), key: 'original', token: 'opaque' };
function Form() {
  const { notice, submit } = useCashierPayment(app.confirmed);
  const [error, setError] = React.useState('');
  return (
    <>
      <button
        onClick={() =>
          void submit(request).catch((cause) => setError(cause.data?.message ?? 'unknown'))
        }
      >
        Record
      </button>
      {notice}
      <output>{error}</output>
    </>
  );
}
beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  app.writable = true;
  app.auth = { sessionVersion: 1, user: { id: '21', tenant: { id: '7' } }, accessToken: 'session' };
  app.prepare.mockReset().mockResolvedValue({ data: { token: 'opaque' } });
  app.resolve.mockReset().mockResolvedValue({ data: { state: 'UNCONFIRMED', request } });
  app.post.mockReset().mockResolvedValue({ data: { id: '88' } });
  app.push.mockReset();
  app.confirmed.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const check = () => click('payments.recovery.check');

it('shows a pending collection after remount, checks it without money movement, then replays only after confirmation', async () => {
  app.post.mockRejectedValueOnce({ status: 'FETCH_ERROR' });
  const first = render(<Form />);
  click('Record');
  await screen.findByText('unknown');
  first.unmount();
  render(<Form />);
  await screen.findByRole('button', { name: 'payments.recovery.check' });
  expect(app.resolve).not.toHaveBeenCalled();
  check();
  await screen.findByText('payments.recovery.original 15 CASH');
  expect(app.post).toHaveBeenCalledTimes(1);
  click('payments.recovery.replay');
  await screen.findByText('payments.recovery.recorded');
  expect(app.post.mock.calls).toEqual([[request], [request]]);
  expect(app.confirmed).toHaveBeenCalledExactlyOnceWith('original');
});

it('displays a recovered receipt ID without reposting and hides its previous shop when signed out', async () => {
  await claimPendingPayment(record);
  app.resolve.mockResolvedValueOnce({ data: { state: 'RECORDED', paymentId: '88' } });
  const view = render(<Form />);
  await screen.findByRole('button', { name: 'payments.recovery.check' });
  check();
  await screen.findByText('payments.recovery.recorded #88');
  expect(app.post).not.toHaveBeenCalled();
  app.auth = { ...app.auth, accessToken: '' };
  view.rerender(<Form />);
  expect(screen.queryByText(/#88/)).toBeNull();
});

it('keeps conflicting records visible for reconciliation and does not enable writes on a read-only device', async () => {
  await claimPendingPayment(record);
  app.resolve.mockRejectedValueOnce({ status: 409 });
  const view = render(<Form />);
  await screen.findByRole('button', { name: 'payments.recovery.check' });
  check();
  await screen.findByRole('alert');
  expect(await readPendingPayment(record.scope)).toEqual(record);
  app.writable = false;
  view.rerender(<Form />);
  expect(
    (screen.getByRole('button', { name: 'payments.recovery.check' }) as HTMLButtonElement).disabled
  ).toBe(true);
  click('Record');
  await screen.findByText('payments.recovery.scopeChanged');
  expect(app.post).not.toHaveBeenCalled();
});

it('keeps the sealed payment with its original staff and shop when the identity changes', async () => {
  await claimPendingPayment(record);
  const view = render(<Form />);
  await screen.findByRole('button', { name: 'payments.recovery.check' });
  app.auth = { sessionVersion: 1, user: { id: '22', tenant: { id: '7' } }, accessToken: 'other' };
  view.rerender(<Form />);
  expect(screen.queryByRole('button', { name: 'payments.recovery.check' })).toBeNull();
  app.auth = {
    sessionVersion: 1,
    user: { id: '21', tenant: { id: '8' } },
    accessToken: 'other-shop',
  };
  view.rerender(<Form />);
  expect(screen.queryByRole('button', { name: 'payments.recovery.check' })).toBeNull();
  expect(app.resolve).not.toHaveBeenCalled();
  expect(await readPendingPayment(record.scope)).toEqual(record);
});

it('reopens an interrupted draft at its original invoice without posting any payment', async () => {
  await claimPendingPayment({ ...record, awaitingDraft: true });
  render(<Form />);
  await screen.findByRole('button', { name: 'payments.recovery.check' });
  check();
  await screen.findByRole('button', { name: 'payments.recovery.draft' });
  click('payments.recovery.draft');
  await waitFor(() => expect(app.push).toHaveBeenCalledWith('/invoices/44'));
  expect(app.post).not.toHaveBeenCalled();
});

it('shows a storage failure and blocks creation before calling the API', async () => {
  vi.stubGlobal('indexedDB', undefined);
  render(<Form />);
  await screen.findByRole('alert');
  click('Record');
  await waitFor(() =>
    expect(screen.getByRole('status').textContent).toContain('payments.recovery.unavailable')
  );
  expect(app.prepare).not.toHaveBeenCalled();
  expect(app.post).not.toHaveBeenCalled();
});

it('keeps the original marker when a read completes after the same cashier signs in again', async () => {
  await claimPendingPayment(record);
  let finishLookup!: (result: unknown) => void;
  app.resolve.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishLookup = resolve;
      })
  );
  const view = render(<Form />);
  await screen.findByRole('button', { name: 'payments.recovery.check' });
  check();
  await waitFor(() => expect(app.resolve).toHaveBeenCalledTimes(1));
  app.auth = { ...app.auth, sessionVersion: 3, accessToken: 'new-session' };
  view.rerender(<Form />);
  finishLookup({ data: { state: 'RECORDED', paymentId: '88' } });
  await waitFor(() =>
    expect(
      (screen.getByRole('button', { name: 'payments.recovery.check' }) as HTMLButtonElement)
        .disabled
    ).toBe(false)
  );
  expect(app.confirmed).not.toHaveBeenCalled();
  expect(screen.queryByText(/#88/)).toBeNull();
  expect(await readPendingPayment(record.scope)).toEqual(record);
  check();
  await screen.findByText('payments.recovery.original 15 CASH');
  app.auth = { ...app.auth, sessionVersion: 5, accessToken: 'another-session' };
  view.rerender(<Form />);
  expect(screen.queryByText('payments.recovery.original 15 CASH')).toBeNull();
  expect(screen.queryByRole('button', { name: 'payments.recovery.replay' })).toBeNull();
  expect(app.post).not.toHaveBeenCalled();
});
