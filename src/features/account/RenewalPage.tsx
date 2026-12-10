import { FieldFeedback } from '@components/FieldFeedback';
import { fieldError } from '@core/services/fieldErrors';
import { SelectionControl } from '@components/SelectionControl';
import React, { useMemo, useState, type FormEvent } from 'react';
import { IonContent, IonPage } from '@ionic/react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ROUTES } from '@core/constants';
import { useGetPublicProductQuery } from '@core/api/lifecycleApi';
import {
  useListRenewalsQuery,
  useSubmitRenewalMutation,
  useUploadRenewalProofMutation,
} from '@core/api/subscriptionApi';

const allowedProofTypes = new Set(['image/jpeg', 'image/png', 'application/pdf']);
const maxProofBytes = 5 * 1024 * 1024;

function validProof(proof: File) {
  return allowedProofTypes.has(proof.type) && proof.size <= maxProofBytes;
}

function RenewalProofPicker({ onChoose }: Readonly<{ onChoose: (file: File | null) => void }>) {
  const { t } = useTranslation();
  return (
    <label className="block">
      {t('renewal.proof')}
      <input
        className="mt-1 block w-full rounded border p-3"
        type="file"
        accept="image/jpeg,image/png,application/pdf"
        onChange={(event) => onChoose(event.target.files?.[0] ?? null)}
      />
      <small>{t('renewal.proofHelp')}</small>
    </label>
  );
}

function PendingProof({
  requestId,
  status,
  busy,
  previousUploadFailed,
  upload,
}: Readonly<{
  requestId: string;
  status?: string;
  busy: boolean;
  previousUploadFailed: boolean;
  upload: (requestId: string, file: File) => Promise<unknown>;
}>) {
  const { t } = useTranslation();
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [received, setReceived] = useState(false);
  if (received || status === 'FINALIZED') return <p role="status">{t('renewal.proofReceived')}</p>;
  if (status === 'PENDING_UPLOAD') return <p role="status">{t('renewal.proofProcessing')}</p>;
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!file || !validProof(file)) {
      setError(t('renewal.proofInvalid'));
      return;
    }
    setError('');
    try {
      await upload(requestId, file);
      setReceived(true);
    } catch {
      setError(t('renewal.proofUploadFailed'));
    }
  };
  return (
    <form onSubmit={(event) => void send(event)}>
      <RenewalProofPicker onChoose={setFile} />
      {(error || previousUploadFailed) && (
        <p role="alert">{error || t('renewal.proofUploadFailed')}</p>
      )}
      <button type="submit" disabled={busy || !file}>
        {t('renewal.sendProof')}
      </button>
    </form>
  );
}

export const RenewalPage: React.FC = () => {
  const { t } = useTranslation();
  const { data: product } = useGetPublicProductQuery();
  const renewals = useListRenewalsQuery(undefined, {
    pollingInterval: 30_000,
    skipPollingIfUnfocused: true,
  });
  const [submitRenewal, submitState] = useSubmitRenewalMutation();
  const [uploadProof, uploadState] = useUploadRenewalProofMutation();
  const [planCode, setPlanCode] = useState<'STARTER' | 'PRO' | 'BUSINESS'>('PRO');
  const [billingCycle, setBillingCycle] = useState<'QUARTERLY' | 'HALF_YEARLY' | 'YEARLY'>(
    'YEARLY'
  );
  const [provider, setProvider] = useState('BANK_TRANSFER');
  const [reference, setReference] = useState('');
  const [amount, setAmount] = useState('');
  const [proof, setProof] = useState<File | null>(null);
  const [validationError, setValidationError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const pending = useMemo(
    () => renewals.data?.find((renewal) => renewal.status === 'PENDING') ?? null,
    [renewals.data]
  );
  const busy = submitState.isLoading || uploadState.isLoading;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setValidationError('');
    const rupees = Number(amount);
    if (!Number.isFinite(rupees) || rupees <= 0) {
      setValidationError(t('renewal.amountInvalid'));
      return;
    }
    if (proof && !validProof(proof)) {
      setValidationError(t('renewal.proofInvalid'));
      return;
    }
    try {
      const created = await submitRenewal({
        planCode,
        billingCycle,
        provider,
        transactionReference: reference,
        amountPaise: Math.round(rupees * 100),
      }).unwrap();
      if (proof && !created.proof)
        await uploadProof({ requestId: created.id, file: proof }).unwrap();
      setSubmitted(true);
      setReference('');
      setAmount('');
      setProof(null);
    } catch {
      return;
    }
  };

  const renderRenewals = () => {
    if (renewals.isLoading) {
      return (
        <p className="mt-3" role="status">
          {t('common.loading')}
        </p>
      );
    }
    if (renewals.isError) {
      return (
        <p className="mt-3" role="alert">
          {t('renewal.loadFailed')}
        </p>
      );
    }
    if (!renewals.data?.length) {
      return <p className="mt-3">{t('renewal.empty')}</p>;
    }
    return (
      <div className="mt-3 space-y-3">
        {renewals.data.map((renewal) => (
          <article key={renewal.id} className="rounded-xl border p-4">
            <div className="flex flex-wrap justify-between gap-2">
              <strong>
                {renewal.plan.name} · {renewal.billingCycle}
              </strong>
              <span>{t(`renewal.status.${renewal.status}`)}</span>
            </div>
            <p className="mt-1 text-sm">
              {renewal.provider} · {renewal.transactionReference}
            </p>
            {renewal.decisionReason ? (
              <p className="mt-2 text-sm">
                {t('renewal.reason', { reason: renewal.decisionReason })}
              </p>
            ) : null}
          </article>
        ))}
      </div>
    );
  };
  return (
    <IonPage>
      <IonContent className="ion-padding">
        <main className="mx-auto max-w-4xl space-y-5 text-[var(--ion-text-color)]">
          <header className="rounded-2xl bg-[var(--ion-card-background)] p-5 shadow-sm">
            <p className="text-sm font-medium text-[var(--ion-color-primary)]">
              {t('renewal.eyebrow')}
            </p>
            <h1 className="text-3xl font-bold">{t('renewal.title')}</h1>
            <p className="mt-2">{t('renewal.description')}</p>
          </header>
          {pending ? (
            <section className="rounded-2xl border border-amber-400 bg-[var(--ion-card-background)] p-5 shadow-sm">
              <h2 className="text-xl font-semibold">{t('renewal.pendingTitle')}</h2>
              <p className="mt-2">
                {t('renewal.pendingDescription', { reference: pending.transactionReference })}
              </p>
              <PendingProof
                key={pending.id}
                requestId={pending.id}
                status={pending.proof?.status}
                busy={busy}
                previousUploadFailed={
                  uploadState.isError && uploadState.originalArgs?.requestId === pending.id
                }
                upload={(requestId, file) => uploadProof({ requestId, file }).unwrap()}
              />
            </section>
          ) : (
            <form
              className="space-y-4 rounded-2xl bg-[var(--ion-card-background)] p-5 shadow-sm"
              onSubmit={(event) => void submit(event)}
            >
              <h2 className="text-xl font-semibold">{t('renewal.submitTitle')}</h2>
              <div className="grid gap-4 md:grid-cols-2">
                <label>
                  {t('renewal.plan')}
                  <SelectionControl
                    error={fieldError(submitState.error, 'planCode', 'plan_code')}
                    className="mt-1 w-full rounded border bg-transparent p-3"
                    value={planCode}
                    onChange={(event) => setPlanCode(event.target.value as typeof planCode)}
                  >
                    {product?.plans
                      .filter((plan) => ['STARTER', 'PRO', 'BUSINESS'].includes(plan.code))
                      .map((plan) => (
                        <option key={plan.code} value={plan.code}>
                          {plan.name}
                        </option>
                      ))}
                  </SelectionControl>
                </label>
                <label>
                  {t('renewal.billingCycle')}
                  <SelectionControl
                    error={fieldError(submitState.error, 'billingCycle', 'billing_cycle')}
                    className="mt-1 w-full rounded border bg-transparent p-3"
                    value={billingCycle}
                    onChange={(event) => setBillingCycle(event.target.value as typeof billingCycle)}
                  >
                    <option value="YEARLY">{t('account.yearly')}</option>
                    <option value="HALF_YEARLY">{t('account.half_yearly')}</option>
                    <option value="QUARTERLY">{t('account.quarterly')}</option>
                  </SelectionControl>
                </label>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <label>
                  {t('renewal.provider')}
                  <FieldFeedback
                    error={fieldError(submitState.error, 'provider', 'payment.provider')}
                  >
                    <input
                      className="mt-1 w-full rounded border bg-transparent p-3"
                      value={provider}
                      onChange={(event) => setProvider(event.target.value)}
                      required
                      minLength={2}
                    />
                  </FieldFeedback>
                </label>
                <label>
                  {t('renewal.reference')}
                  <FieldFeedback
                    error={fieldError(
                      submitState.error,
                      'transactionReference',
                      'transaction_reference',
                      'payment.transactionReference'
                    )}
                  >
                    <input
                      className="mt-1 w-full rounded border bg-transparent p-3"
                      value={reference}
                      onChange={(event) => setReference(event.target.value)}
                      required
                      minLength={4}
                    />
                  </FieldFeedback>
                </label>
              </div>
              <label className="block">
                {t('renewal.amount')}
                <FieldFeedback
                  error={fieldError(
                    submitState.error,
                    'amountPaise',
                    'amount_paise',
                    'payment.amountPaise'
                  )}
                >
                  <input
                    className="mt-1 w-full rounded border bg-transparent p-3"
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                    inputMode="decimal"
                    placeholder="0.00"
                    required
                  />
                </FieldFeedback>
              </label>
              <RenewalProofPicker onChoose={setProof} />
              {validationError ? (
                <p role="alert" className="rounded bg-red-50 p-3 text-red-800">
                  {validationError}
                </p>
              ) : null}
              {submitState.isError || uploadState.isError ? (
                <p role="alert" className="rounded bg-red-50 p-3 text-red-800">
                  {t('renewal.submitFailed')}
                </p>
              ) : null}
              {submitted ? (
                <p role="status" className="rounded bg-green-50 p-3 text-green-800">
                  {t('renewal.submitted')}
                </p>
              ) : null}
              <button
                type="submit"
                className="rounded-lg bg-[var(--ion-color-primary)] px-5 py-3 font-semibold text-white disabled:opacity-60"
                disabled={busy}
              >
                {busy ? t('renewal.submitting') : t('renewal.submit')}
              </button>
            </form>
          )}
          <section className="rounded-2xl bg-[var(--ion-card-background)] p-5 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-xl font-semibold">{t('renewal.history')}</h2>
              <button
                type="button"
                className="text-[var(--ion-color-primary)]"
                onClick={() => renewals.refetch()}
              >
                {t('common.refresh')}
              </button>
            </div>
            {renderRenewals()}
          </section>
          <Link className="inline-block text-[var(--ion-color-primary)]" to={ROUTES.ACCOUNT}>
            {t('renewal.back')}
          </Link>
        </main>
      </IonContent>
    </IonPage>
  );
};
