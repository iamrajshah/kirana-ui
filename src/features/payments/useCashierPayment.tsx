import React, { useEffect, useRef, useState } from 'react';
import { useHistory } from 'react-router-dom';
import { useStore } from 'react-redux';
import { useTranslation } from 'react-i18next';
import type { RootState } from '@core/store';
import { useAppSelector } from '@hooks/useAppSelector';
import { useDeviceWriteAccess } from '@core/commercial/useDeviceWriteAccess';
import {
  useCreatePaymentMutation,
  usePreparePaymentRecoveryMutation,
  useResolvePaymentRecoveryMutation,
  type RecoverablePaymentRequest,
} from '@core/api/paymentApi';
import {
  PaymentRecoveryError,
  inspectPayment,
  reopenUnsubmittedDraft,
  replayPayment,
  submitRecoverablePayment,
} from './paymentRecovery';
import {
  readPendingPayment,
  subscribeToPendingPayments,
  type PendingPayment,
} from './paymentRecoveryStore';

function staffScope(state: RootState) {
  const user = state.auth.user;
  return state.auth.accessToken && user?.tenant?.id && user.id
    ? JSON.stringify([user.tenant.id, user.id])
    : '';
}

type Review = { scope: string; sessionVersion: number } & (
  | { phase: 'confirmed'; paymentId?: string }
  | {
      phase: 'unconfirmed';
      awaitingDraft: boolean;
      key: string;
      request: RecoverablePaymentRequest;
    }
  | { phase: 'error' }
);

export function useCashierPayment(onRecovered: (key: string) => void) {
  const { t } = useTranslation();
  const store = useStore<RootState>();
  const history = useHistory();
  const scope = useAppSelector(staffScope);
  const sessionVersion = useAppSelector((state) => state.auth.sessionVersion);
  const writable = useDeviceWriteAccess('PAYMENTS');
  const allowed = useRef(writable);
  allowed.current = writable;
  const [prepare, prepareState] = usePreparePaymentRecoveryMutation();
  const [resolve, resolveState] = useResolvePaymentRecoveryMutation();
  const [post, postState] = useCreatePaymentMutation();
  const [saved, setSaved] = useState<{
    scope: string;
    record?: PendingPayment;
    unavailable?: boolean;
  }>();
  const [review, setReview] = useState<Review>();
  const [working, setWorking] = useState(false);
  const submitting = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!scope) return;
    let version = 0;
    const refresh = async () => {
      const request = ++version;
      try {
        const record = await readPendingPayment(scope);
        if (request === version) setSaved({ scope, record });
      } catch {
        if (request === version) setSaved({ scope, unavailable: true });
      }
    };
    void refresh();
    const stop = subscribeToPendingPayments(() => {
      void refresh();
    });
    return () => {
      version++;
      stop();
    };
  }, [scope]);

  const active = () =>
    mounted.current &&
    !!scope &&
    allowed.current &&
    staffScope(store.getState()) === scope &&
    store.getState().auth.sessionVersion === sessionVersion;
  const gateway = {
    active,
    prepare: async (request: RecoverablePaymentRequest) =>
      (await prepare(request).unwrap()).data.token,
    resolve: async (token: string) => (await resolve(token).unwrap()).data,
    post: (request: RecoverablePaymentRequest) => post(request).unwrap(),
  };
  const submit = async (
    request: RecoverablePaymentRequest,
    finalizeDraft?: () => Promise<unknown>
  ) => {
    try {
      await submitRecoverablePayment(scope, request, gateway, finalizeDraft);
      if (!active()) throw new PaymentRecoveryError('scopeChanged');
    } catch (error) {
      if (error instanceof PaymentRecoveryError) {
        throw { data: { message: t('payments.recovery.' + error.code) } };
      }
      throw error;
    }
  };

  const record = saved?.scope === scope ? saved.record : undefined;
  const visible =
    review?.scope === scope && review.sessionVersion === sessionVersion ? review : undefined;
  const original =
    visible?.phase === 'unconfirmed' && visible.key === record?.key ? visible.request : undefined;
  const check = async (pending: PendingPayment) => {
    const result = await inspectPayment(pending, gateway);
    if (!active()) return;
    if (result.state === 'RECORDED') {
      onRecovered(pending.key);
      setReview({ scope, sessionVersion, phase: 'confirmed', paymentId: result.paymentId });
    } else {
      setReview({
        scope,
        sessionVersion,
        phase: 'unconfirmed',
        awaitingDraft: result.awaitingDraft,
        key: pending.key,
        request: result.request,
      });
    }
  };

  const confirm = async (pending: PendingPayment) => {
    if (!original || visible?.phase !== 'unconfirmed') return;
    if (visible.awaitingDraft) {
      const result = await reopenUnsubmittedDraft(pending, gateway);
      if (!active()) return;
      onRecovered(pending.key);
      if (result.state === 'DRAFT')
        history.push('/invoices/' + encodeURIComponent(result.invoiceId));
      else setReview({ scope, sessionVersion, phase: 'confirmed', paymentId: result.paymentId });
      return;
    }
    const paymentId = await replayPayment(pending, gateway, original);
    if (active()) {
      onRecovered(pending.key);
      setReview({ scope, sessionVersion, phase: 'confirmed', paymentId });
    }
  };

  const verify = async (operation: (pending: PendingPayment) => Promise<void>) => {
    if (!record || submitting.current || !active()) return;
    submitting.current = true;
    setWorking(true);
    try {
      await operation(record);
    } catch {
      if (active()) setReview({ scope, sessionVersion, phase: 'error' });
    } finally {
      submitting.current = false;
      if (mounted.current) setWorking(false);
    }
  };

  let notice: React.ReactNode = null;
  if (scope && saved?.scope === scope && saved.unavailable) {
    notice = <p role="alert">{t('payments.recovery.unavailable')}</p>;
  } else if (record) {
    notice = (
      <section aria-label={t('payments.recovery.title')}>
        <h2>{t('payments.recovery.title')}</h2>
        <p>{t('payments.recovery.pending')}</p>
        {visible?.phase === 'error' && <p role="alert">{t('payments.recovery.mismatch')}</p>}
        {original && (
          <p>
            {t('payments.recovery.original', {
              amount: original.amount,
              mode: original.payment_mode,
            })}
          </p>
        )}
        <button type="button" disabled={working || !writable} onClick={() => void verify(check)}>
          {t('payments.recovery.check')}
        </button>
        {original && (
          <button
            type="button"
            disabled={working || !writable}
            onClick={() => void verify(confirm)}
          >
            {t(
              visible?.phase === 'unconfirmed' && visible.awaitingDraft
                ? 'payments.recovery.draft'
                : 'payments.recovery.replay'
            )}
          </button>
        )}
      </section>
    );
  } else if (visible?.phase === 'confirmed') {
    notice = (
      <p role="status">
        {t('payments.recovery.recorded')}
        {visible.paymentId && ' #' + visible.paymentId}
      </p>
    );
  }
  return {
    submit,
    notice,
    isLoading: working || prepareState.isLoading || postState.isLoading || resolveState.isLoading,
    error: postState.error ?? prepareState.error,
    reset: () => {
      postState.reset();
      prepareState.reset();
    },
  };
}
