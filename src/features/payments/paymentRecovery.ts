import type { PaymentRecoveryResult, RecoverablePaymentRequest } from '@core/api/paymentApi';
import {
  claimPendingPayment,
  markDraftReady,
  readPendingPayment,
  releasePendingPayment,
  type PendingPayment,
} from './paymentRecoveryStore';

export type RecoveryErrorCode = 'pending' | 'scopeChanged' | 'unavailable' | 'mismatch' | 'draft';
export class PaymentRecoveryError extends Error {
  constructor(readonly code: RecoveryErrorCode) {
    super(code);
  }
}

interface Gateway {
  prepare: (request: RecoverablePaymentRequest) => Promise<string>;
  resolve: (token: string) => Promise<PaymentRecoveryResult>;
  post: (request: RecoverablePaymentRequest) => Promise<unknown>;
  active: () => boolean;
}

const verifyScope = (gateway: Gateway) => {
  if (!gateway.active()) throw new PaymentRecoveryError('scopeChanged');
};

async function durable<T>(operation: Promise<T>) {
  try {
    return await operation;
  } catch {
    throw new PaymentRecoveryError('unavailable');
  }
}

export async function inspectPayment(record: PendingPayment, gateway: Gateway) {
  verifyScope(gateway);
  const current = await durable(readPendingPayment(record.scope));
  if (!current || current.key !== record.key || current.token !== record.token)
    throw new PaymentRecoveryError('pending');
  verifyScope(gateway);
  const result = await gateway.resolve(record.token);
  verifyScope(gateway);
  if (result.state === 'RECORDED' && result.paymentId) {
    await durable(releasePendingPayment(record));
    return result;
  }
  if (result.state !== 'UNCONFIRMED' || result.request?.idempotency_key !== record.key) {
    throw new PaymentRecoveryError('mismatch');
  }
  return { ...result, awaitingDraft: !!current.awaitingDraft };
}

const sameTender = (first: RecoverablePaymentRequest, second: RecoverablePaymentRequest) =>
  first.idempotency_key === second.idempotency_key &&
  first.customer_id === second.customer_id &&
  first.invoice_id === second.invoice_id &&
  first.amount === second.amount &&
  first.payment_mode === second.payment_mode &&
  first.reference_note === second.reference_note &&
  JSON.stringify(
    first.invoice_allocations?.map(({ invoice_id, amount }) => [invoice_id, amount]) ?? []
  ) ===
    JSON.stringify(
      second.invoice_allocations?.map(({ invoice_id, amount }) => [invoice_id, amount]) ?? []
    );

export async function replayPayment(
  record: PendingPayment,
  gateway: Gateway,
  expected?: RecoverablePaymentRequest
) {
  const result = await inspectPayment(record, gateway);
  if (result.state === 'RECORDED') return result.paymentId;
  if (result.awaitingDraft) throw new PaymentRecoveryError('draft');
  if (expected && !sameTender(result.request, expected)) throw new PaymentRecoveryError('mismatch');
  verifyScope(gateway);
  await gateway.post(result.request);
  await durable(releasePendingPayment(record));
  return undefined;
}

export async function reopenUnsubmittedDraft(record: PendingPayment, gateway: Gateway) {
  const result = await inspectPayment(record, gateway);
  if (result.state === 'RECORDED') return result;
  if (
    !result.awaitingDraft ||
    !result.request.invoice_id ||
    !(await durable(releasePendingPayment(record, true)))
  ) {
    throw new PaymentRecoveryError('pending');
  }
  return { state: 'DRAFT' as const, invoiceId: result.request.invoice_id };
}

export async function submitRecoverablePayment(
  scope: string,
  request: RecoverablePaymentRequest,
  gateway: Gateway,
  finalizeDraft?: () => Promise<unknown>
) {
  verifyScope(gateway);
  const current = await durable(readPendingPayment(scope));
  if (current) {
    if (current.key !== request.idempotency_key) throw new PaymentRecoveryError('pending');
    return replayPayment(current, gateway, request);
  }
  verifyScope(gateway);
  const token = await gateway.prepare(request);
  if (!token) throw new PaymentRecoveryError('unavailable');
  verifyScope(gateway);
  const record = { scope, key: request.idempotency_key, token, awaitingDraft: !!finalizeDraft };
  if (!(await durable(claimPendingPayment(record)))) throw new PaymentRecoveryError('pending');
  verifyScope(gateway);
  if (finalizeDraft) {
    try {
      await finalizeDraft();
    } catch (error) {
      // The payment POST is unreachable until the draft step is durably complete.
      await durable(releasePendingPayment(record, true));
      throw error;
    }
    verifyScope(gateway);
    if (!(await durable(markDraftReady(record)))) throw new PaymentRecoveryError('pending');
  }
  verifyScope(gateway);
  try {
    await gateway.post(request);
  } catch (error) {
    // A field validation failure from the first submission has a known outcome.
    // A recovered request stays locked until an acknowledged result.
    if (
      error &&
      typeof error === 'object' &&
      'status' in error &&
      (error.status === 400 || error.status === 422)
    ) {
      await durable(releasePendingPayment(record));
    }
    throw error;
  }
  await durable(releasePendingPayment(record));
  return undefined;
}
