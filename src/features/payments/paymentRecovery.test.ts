import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { RecoverablePaymentRequest, PaymentRecoveryResult } from '@core/api/paymentApi';
import {
  submitRecoverablePayment,
  inspectPayment,
  replayPayment,
  reopenUnsubmittedDraft,
} from './paymentRecovery';
import {
  claimPendingPayment,
  readPendingPayment,
  releasePendingPayment,
  type PendingPayment,
} from './paymentRecoveryStore';

const original: RecoverablePaymentRequest = {
  customer_id: '11',
  invoice_id: '14',
  amount: 53.75,
  payment_mode: 'UPI',
  reference_note: 'fixture-only-receipt',
  idempotency_key: 'payment-original',
};
const scope = 'shop-a:staff-1';
const marker: PendingPayment = {
  scope,
  key: original.idempotency_key,
  token: 'server-sealed-token',
};
const unconfirmed: PaymentRecoveryResult = { state: 'UNCONFIRMED', request: original };
const fixture = () => ({
  prepare: vi
    .fn<(request: RecoverablePaymentRequest) => Promise<string>>()
    .mockResolvedValue(marker.token),
  resolve: vi
    .fn<(token: string) => Promise<PaymentRecoveryResult>>()
    .mockResolvedValue(unconfirmed),
  post: vi
    .fn<(request: RecoverablePaymentRequest) => Promise<{ paymentId: string }>>()
    .mockResolvedValue({ paymentId: '12' }),
  active: vi.fn(() => true),
});
beforeEach(() => vi.stubGlobal('indexedDB', new IDBFactory()));
afterEach(() => vi.unstubAllGlobals());

it('commits only the sealed token and opaque key before sending and clears after acknowledgement', async () => {
  const gateway = fixture();
  gateway.post.mockImplementation(async () => {
    const persisted = await readPendingPayment(scope);
    expect(persisted).toEqual({ ...marker, awaitingDraft: false });
    expect(JSON.stringify(persisted)).not.toContain(original.reference_note);
    expect(JSON.stringify(persisted)).not.toContain('53.75');
    return { paymentId: '12' };
  });
  await submitRecoverablePayment(scope, original, gateway);
  expect(gateway.post).toHaveBeenCalledExactlyOnceWith(original);
  expect(await readPendingPayment(scope)).toBeUndefined();
});

it('recovers a successful payment after a lost response without posting a second time', async () => {
  const first = fixture();
  first.post.mockRejectedValueOnce({ status: 'FETCH_ERROR' });
  await expect(submitRecoverablePayment(scope, original, first)).rejects.toEqual({
    status: 'FETCH_ERROR',
  });
  const reopened = fixture();
  reopened.resolve.mockResolvedValue({ state: 'RECORDED', paymentId: '42' });
  const recovered = (await readPendingPayment(scope))!;
  expect(await inspectPayment(recovered, reopened)).toEqual({ state: 'RECORDED', paymentId: '42' });
  expect(reopened.post).not.toHaveBeenCalled();
  expect(await readPendingPayment(scope)).toBeUndefined();
});

it('blocks a changed amount after reopening and rechecks the sealed original before an explicit retry', async () => {
  await claimPendingPayment(marker);
  const reopened = fixture();
  await expect(
    submitRecoverablePayment(
      scope,
      { ...original, amount: 1, idempotency_key: 'different' },
      reopened
    )
  ).rejects.toMatchObject({ code: 'pending' });
  expect((await inspectPayment(marker, reopened)).state).toBe('UNCONFIRMED');
  expect(reopened.post).not.toHaveBeenCalled();
  await replayPayment(marker, reopened);
  expect(reopened.resolve).toHaveBeenCalledTimes(2);
  expect(reopened.post).toHaveBeenCalledExactlyOnceWith(original);
  expect(await readPendingPayment(scope)).toBeUndefined();
});

it('reconciles a receipt that appears between review and confirmation', async () => {
  const gateway = fixture();
  await claimPendingPayment(marker);
  await inspectPayment(marker, gateway);
  gateway.resolve.mockResolvedValue({ state: 'RECORDED', paymentId: '73' });
  expect(await replayPayment(marker, gateway)).toBe('73');
  expect(gateway.post).not.toHaveBeenCalled();
});

it('keeps unreadable, mismatched and conflicting intents held', async () => {
  await claimPendingPayment(marker);
  const gateway = fixture();
  gateway.resolve.mockRejectedValueOnce({ status: 403 });
  await expect(replayPayment(marker, gateway)).rejects.toEqual({ status: 403 });
  gateway.resolve.mockResolvedValueOnce({
    state: 'UNCONFIRMED',
    request: { ...original, idempotency_key: 'unexpected' },
  });
  await expect(replayPayment(marker, gateway)).rejects.toMatchObject({ code: 'mismatch' });
  await expect(
    replayPayment(marker, gateway, { ...original, reference_note: 'altered' })
  ).rejects.toMatchObject({ code: 'mismatch' });
  gateway.post.mockRejectedValueOnce({ status: 409 });
  await expect(replayPayment(marker, gateway)).rejects.toEqual({ status: 409 });
  expect(await readPendingPayment(scope)).toEqual(marker);
});

it('does not cross shop or staff boundaries after sign-out even if a status response arrives late', async () => {
  await claimPendingPayment(marker);
  expect(await readPendingPayment('shop-a:staff-2')).toBeUndefined();
  expect(await readPendingPayment('shop-b:staff-1')).toBeUndefined();
  const gateway = fixture();
  gateway.resolve.mockImplementationOnce(async () => {
    gateway.active.mockReturnValue(false);
    return { state: 'RECORDED', paymentId: '22' };
  });
  await expect(replayPayment(marker, gateway)).rejects.toMatchObject({ code: 'scopeChanged' });
  expect(gateway.post).not.toHaveBeenCalled();
  expect(await readPendingPayment(scope)).toEqual(marker);
});

it('atomically admits a single intent across concurrent collection screens', async () => {
  const a = fixture(),
    b = fixture();
  let finish!: () => void;
  const barrier = new Promise<void>((resolve) => {
    finish = resolve;
  });
  a.post.mockImplementation(async () => {
    await barrier;
    return { paymentId: '12' };
  });
  b.post.mockImplementation(async () => {
    await barrier;
    return { paymentId: '13' };
  });
  const attempts = Promise.allSettled([
    submitRecoverablePayment(scope, original, a),
    submitRecoverablePayment(scope, { ...original, idempotency_key: 'second' }, b),
  ]);
  await vi.waitFor(() => expect(a.post.mock.calls.length + b.post.mock.calls.length).toBe(1));
  finish();
  const outcomes = await attempts;
  expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
  expect(outcomes.filter((outcome) => outcome.status === 'rejected')).toHaveLength(1);
});

it('refuses to post when recovery cannot be durably stored and preserves later claims', async () => {
  const gateway = fixture();
  vi.stubGlobal('indexedDB', undefined);
  await expect(submitRecoverablePayment(scope, original, gateway)).rejects.toMatchObject({
    code: 'unavailable',
  });
  expect(gateway.prepare).not.toHaveBeenCalled();
  expect(gateway.post).not.toHaveBeenCalled();
  vi.stubGlobal('indexedDB', new IDBFactory());
  await claimPendingPayment(marker);
  expect(await releasePendingPayment({ ...marker, key: 'older' })).toBe(false);
  expect(await readPendingPayment(scope)).toEqual(marker);
});

it('retains unknown first outcomes but releases an explicitly rejected first request', async () => {
  const gateway = fixture();
  gateway.post.mockRejectedValueOnce({ status: 422 });
  await expect(submitRecoverablePayment(scope, original, gateway)).rejects.toEqual({ status: 422 });
  expect(await readPendingPayment(scope)).toBeUndefined();
  gateway.post.mockRejectedValueOnce({ status: 500 });
  await expect(submitRecoverablePayment(scope, original, gateway)).rejects.toEqual({ status: 500 });
  expect(await readPendingPayment(scope)).toMatchObject(marker);
});

it('reopens an interrupted draft with no payment POST and prevents the old tab from sending when it resumes', async () => {
  const originalTab = fixture(),
    restored = fixture();
  let finish!: () => void;
  const gate = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const finalize = vi.fn(() => gate);
  const pending = submitRecoverablePayment(scope, original, originalTab, finalize);
  await vi.waitFor(() => expect(finalize).toHaveBeenCalledOnce());
  const saved = (await readPendingPayment(scope))!;
  expect(saved.awaitingDraft).toBe(true);
  await expect(replayPayment(saved, restored)).rejects.toMatchObject({ code: 'draft' });
  expect(await reopenUnsubmittedDraft(saved, restored)).toEqual({
    state: 'DRAFT',
    invoiceId: '14',
  });
  finish();
  await expect(pending).rejects.toMatchObject({ code: 'pending' });
  expect(originalTab.post).not.toHaveBeenCalled();
  expect(restored.post).not.toHaveBeenCalled();
});

it('persists the transition from draft preparation before payment and holds a lost payment receipt', async () => {
  const gateway = fixture();
  const finalize = vi.fn(async () => {
    expect((await readPendingPayment(scope))?.awaitingDraft).toBe(true);
  });
  gateway.post.mockImplementation(async () => {
    expect((await readPendingPayment(scope))?.awaitingDraft).toBe(false);
    throw { status: 'TIMEOUT_ERROR' };
  });
  await expect(submitRecoverablePayment(scope, original, gateway, finalize)).rejects.toEqual({
    status: 'TIMEOUT_ERROR',
  });
  const saved = (await readPendingPayment(scope))!;
  await expect(reopenUnsubmittedDraft(saved, gateway)).rejects.toMatchObject({ code: 'pending' });
  expect((await readPendingPayment(scope))?.key).toBe(original.idempotency_key);
});

it('never sends payment if draft finalization fails or the operator signs out while the token is prepared', async () => {
  const gateway = fixture();
  const conflict = { status: 409 };
  await expect(
    submitRecoverablePayment(scope, original, gateway, async () => {
      throw conflict;
    })
  ).rejects.toEqual(conflict);
  expect(await readPendingPayment(scope)).toBeUndefined();
  gateway.prepare.mockImplementationOnce(async () => {
    gateway.active.mockReturnValue(false);
    return marker.token;
  });
  await expect(submitRecoverablePayment(scope, original, gateway)).rejects.toMatchObject({
    code: 'scopeChanged',
  });
  expect(gateway.post).not.toHaveBeenCalled();
});

it('recognizes a stale review after another tab has already released its record', async () => {
  const gw = fixture();
  await expect(inspectPayment(marker, gw)).rejects.toMatchObject({ code: 'pending' });
  expect(gw.resolve).not.toHaveBeenCalled();
  gw.prepare.mockResolvedValueOnce('');
  await expect(submitRecoverablePayment(scope, original, gw)).rejects.toMatchObject({
    code: 'unavailable',
  });
  expect(gw.post).not.toHaveBeenCalled();
});

it('reuses the mounted form key after an acknowledgement is lost even without BroadcastChannel support', async () => {
  vi.stubGlobal('BroadcastChannel', undefined);
  const gateway = fixture();
  await claimPendingPayment(marker);
  await submitRecoverablePayment(scope, original, gateway);
  expect(gateway.prepare).not.toHaveBeenCalled();
  expect(gateway.post).toHaveBeenCalledExactlyOnceWith(original);
});

it('shows a confirmed receipt if a different tab already posted during draft-review handoff', async () => {
  await claimPendingPayment({ ...marker, awaitingDraft: true });
  const gateway = fixture();
  gateway.resolve.mockResolvedValue({ state: 'RECORDED', paymentId: '90' });
  expect(await reopenUnsubmittedDraft(marker, gateway)).toEqual({
    state: 'RECORDED',
    paymentId: '90',
  });
  expect(gateway.post).not.toHaveBeenCalled();
});

it('keeps a committed marker when cross-tab notification is unavailable', async () => {
  const close = vi.fn();
  vi.stubGlobal(
    'BroadcastChannel',
    class {
      close = close;
      postMessage() {
        throw new Error('Channel unavailable');
      }
    }
  );
  const record = { scope: 'shop-staff', key: 'immutable-key', token: 'sealed' };
  expect(await claimPendingPayment(record)).toBe(true);
  expect(await readPendingPayment(record.scope)).toEqual(record);
  expect(close).toHaveBeenCalledOnce();
});
