import { FieldFeedback } from '@components/FieldFeedback';
import { fieldError } from '@core/services/fieldErrors';
import { apiErrorMessage } from '@core/services/notificationService';
import React, { useMemo, useState } from 'react';
import { IonContent, IonPage } from '@ionic/react';
import { useTranslation } from 'react-i18next';
import { Button } from '@components';
import { useAppSelector } from '@core/hooks';
import { selectCurrentUser, selectSessionContext } from '@core/auth/authSlice';
import { ROUTES } from '@core/constants';
import { isIOSStoreBuild } from '@core/constants/storeBuild';
import {
  commercialFromSession,
  useCreateSupportRequestMutation,
  useGetAccountSummaryQuery,
  useGetPublicProductQuery,
  useRequestAccountDeletionMutation,
  useSelectAccountMembershipMutation,
} from '@core/api/lifecycleApi';

type BillingPeriod = 'QUARTERLY' | 'HALF_YEARLY' | 'YEARLY';

const planAudience: Record<string, string> = {
  STARTER: 'smallShop',
  PRO: 'busyShop',
  BUSINESS: 'multiFirmShop',
};

const planInquiryEmail = (email: string, planName: string) => {
  const subject = encodeURIComponent(`Kirana ${planName} plan`);
  return `mailto:${email}?subject=${subject}`;
};

const priceFor = (
  item: { quarterlyPricePaise: number; halfYearlyPricePaise: number; yearlyPricePaise: number },
  billing: BillingPeriod
) => {
  if (billing === 'QUARTERLY') {
    return item.quarterlyPricePaise;
  }
  if (billing === 'HALF_YEARLY') {
    return item.halfYearlyPricePaise;
  }
  return item.yearlyPricePaise;
};

const money = (paise: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(paise / 100);

const humanizeFeature = (code: string) =>
  code
    .toLowerCase()
    .split('_')
    .map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`)
    .join(' ');

const daysRemaining = (value: string | null | undefined) => {
  if (!value) return null;
  return Math.max(0, Math.ceil((new Date(value).getTime() - Date.now()) / 86_400_000));
};

export const SubscriptionAccountPage: React.FC = () => {
  const { t } = useTranslation();
  const session = useAppSelector(selectSessionContext);
  const currentUser = useAppSelector(selectCurrentUser);
  const access = commercialFromSession(session);
  const { data: product } = useGetPublicProductQuery(undefined, {
    refetchOnMountOrArgChange: true,
    refetchOnFocus: true,
    refetchOnReconnect: true,
  });
  const { data: account } = useGetAccountSummaryQuery();
  const [supportAttempted, setSupportAttempted] = useState(false);
  const [deletionAttempted, setDeletionAttempted] = useState(false);
  const [billing, setBilling] = useState<BillingPeriod>('YEARLY');
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [support, setSupport] = useState({ subject: '', message: '' });
  const [requestDeletion, deletionState] = useRequestAccountDeletionMutation();
  const [createSupport, supportState] = useCreateSupportRequestMutation();
  const [selectMembership, membershipState] = useSelectAccountMembershipMutation();

  const activeMemberships = useMemo(
    () => session?.memberships.filter((membership) => membership.active) ?? [],
    [session]
  );
  const inactiveMemberships = useMemo(
    () => session?.memberships.filter((membership) => !membership.active) ?? [],
    [session]
  );
  const lifecycleText = access
    ? t(`account.lifecycle.${access.state}`, {
        days: daysRemaining(access.demoExpiresAt ?? access.graceExpiresAt ?? access.endsAt),
      })
    : t('account.lifecycle.UNKNOWN');

  const lengthError = (value: string, min: number, max: number) =>
    value.trim().length < min || value.trim().length > max
      ? t('validation.textLength', { min, max })
      : undefined;
  const subjectError = lengthError(support.subject, 3, 150);
  const messageError = lengthError(support.message, 10, 4000);
  const reasonError = lengthError(reason, 4, 1000);

  const deletionConfirmationError = () => {
    if (deletionAttempted) {
      if (!confirmed) {
        return t('validation.confirmRequired');
      }
      return undefined;
    }
    return undefined;
  };
  return (
    <IonPage>
      <IonContent className="ion-padding">
        <main className="mx-auto max-w-5xl space-y-5 text-[var(--ion-text-color)]">
          <header className="rounded-2xl bg-[var(--ion-card-background)] p-5 shadow-sm">
            <p className="text-sm font-medium text-[var(--ion-color-primary)]">
              {t('account.eyebrow')}
            </p>
            <h1 className="text-3xl font-bold">{t('account.title')}</h1>
            <p className="mt-2" role="status">
              {lifecycleText}
            </p>
            {access && (
              <p className="mt-1 text-sm">{t('account.currentPlan', { plan: access.planCode })}</p>
            )}
            {!isIOSStoreBuild && currentUser?.roles?.includes('OWNER') && (
              <a
                className="mt-4 inline-block rounded-lg bg-[var(--ion-color-primary)] px-4 py-2 font-semibold text-white"
                href={ROUTES.ACCOUNT_RENEWAL}
              >
                {t('renewal.open')}
              </a>
            )}
          </header>

          <section
            className="rounded-2xl bg-[var(--ion-card-background)] p-5 shadow-sm"
            aria-labelledby="plans-heading"
            hidden={isIOSStoreBuild}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="plans-heading" className="text-2xl font-semibold">
                {t('account.plans')}
              </h2>
              <div
                className="flex rounded-lg border p-1"
                role="group"
                aria-label={t('account.billingPeriod')}
              >
                {(['QUARTERLY', 'HALF_YEARLY', 'YEARLY'] as const).map((period) => (
                  <button
                    key={period}
                    type="button"
                    aria-pressed={billing === period}
                    onClick={() => setBilling(period)}
                    className={`rounded px-3 py-2 ${billing === period ? 'bg-[var(--ion-color-primary)] text-white' : ''}`}
                  >
                    {t(`account.${period.toLowerCase()}`)}
                  </button>
                ))}
              </div>
            </div>
            {product?.plans.some((plan) => plan.code === 'DEMO') && (
              <div className="mt-5 flex flex-col gap-3 rounded-2xl border border-[var(--ion-color-primary)] bg-[color-mix(in_srgb,var(--ion-color-primary)_10%,transparent)] p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-bold uppercase tracking-wide text-[var(--ion-color-primary)]">
                    {t('account.demoTitle')}
                  </p>
                  <p className="mt-1">{t('account.demoDescription')}</p>
                </div>
                <a
                  className="font-semibold text-[var(--ion-color-primary)]"
                  href={`mailto:${product?.support.email}?subject=${encodeURIComponent('Start Kirana 7-day demo')}`}
                >
                  {t('account.startDemo')} →
                </a>
              </div>
            )}
            <div className="mt-5 grid gap-5 lg:grid-cols-3">
              {product?.plans
                .filter((plan) => plan.code !== 'DEMO')
                .map((plan) => (
                  <article
                    key={plan.code}
                    className={`relative flex flex-col rounded-2xl border p-5 shadow-sm ${plan.code === 'PRO' ? 'border-2 border-[var(--ion-color-primary)] bg-[color-mix(in_srgb,var(--ion-color-primary)_5%,var(--ion-card-background))]' : 'border-[var(--ion-color-light-shade)] bg-[var(--ion-card-background)]'}`}
                  >
                    {plan.code === 'PRO' && (
                      <span className="absolute -top-3 right-4 rounded-full bg-[var(--ion-color-primary)] px-3 py-1 text-xs font-bold text-white">
                        {t('account.mostPopular')}
                      </span>
                    )}
                    <h3 className="text-xl font-semibold">{plan.name}</h3>
                    <p className="mt-1 text-sm">{plan.description}</p>
                    <p className="mt-3 text-sm font-semibold text-[var(--ion-color-primary)]">
                      {t('account.bestFor')}: {t(`account.planAudience.${planAudience[plan.code]}`)}
                    </p>
                    <p className="mt-4 text-2xl font-bold">
                      {money(priceFor(plan, billing))}
                      <span className="text-sm font-normal">
                        /{t(`account.term.${billing.toLowerCase()}`)}
                      </span>
                    </p>
                    <p className="text-xs font-semibold uppercase tracking-wide text-[var(--ion-color-medium)]">
                      {t('account.gstExclusive')}
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2 text-sm font-semibold">
                      <span className="rounded-full bg-[var(--ion-color-light)] px-3 py-1 text-[var(--ion-color-dark)]">
                        {t('account.allDevices')}
                      </span>
                      <span className="rounded-full bg-[var(--ion-color-light)] px-3 py-1 text-[var(--ion-color-dark)]">
                        {t('account.staffCount', { count: plan.staffLimit })}
                      </span>
                      <span className="rounded-full bg-[var(--ion-color-light)] px-3 py-1 text-[var(--ion-color-dark)]">
                        {t('account.firmCount', { count: plan.firmLimit })}
                      </span>
                    </div>
                    <ul className="mt-5 flex-1 space-y-2 text-sm">
                      {plan.entitlements.map((feature) => (
                        <li key={feature} className="flex gap-2">
                          <span className="font-bold text-[var(--ion-color-success)]">✓</span>
                          <span>
                            {t(`account.entitlements.${feature}`, {
                              defaultValue: humanizeFeature(feature),
                            })}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-3 text-xs text-[var(--ion-color-medium)]">
                      {t('account.catalogueVersion', { version: plan.version })}
                    </p>
                    <p className="mt-2 text-sm">
                      {t('account.planLimits', {
                        staff: plan.staffLimit ?? '∞',
                        firms: plan.firmLimit ?? '∞',
                      })}
                    </p>
                    <a
                      className="mt-5 inline-flex justify-center rounded-lg bg-[var(--ion-color-primary)] px-4 py-3 font-semibold text-white"
                      href={planInquiryEmail(product.support.email, plan.name)}
                    >
                      {t('account.contactToBuy')}
                    </a>
                  </article>
                ))}
            </div>
            {product?.addOns?.length ? (
              <div className="mt-8 border-t border-[var(--ion-color-light-shade)] pt-6">
                <h3 className="text-xl font-semibold">{t('account.addOnsTitle')}</h3>
                <p className="mt-1 text-sm">{t('account.addOnsDescription')}</p>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {product.addOns.map((addOn) => (
                    <article
                      key={addOn.code}
                      className="rounded-xl border border-[var(--ion-color-light-shade)] p-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h4 className="font-semibold">{addOn.name}</h4>
                          <p className="mt-1 text-sm">{addOn.description}</p>
                        </div>
                        <p className="whitespace-nowrap font-bold">
                          {money(priceFor(addOn, billing))}
                          <span className="text-xs font-normal">
                            /{t(`account.term.${billing.toLowerCase()}`)}
                          </span>
                        </p>
                      </div>
                      <p className="mt-3 text-xs font-semibold text-[var(--ion-color-primary)]">
                        {t('account.availableOn', { plans: addOn.availableOn.join(', ') })} ·{' '}
                        {t('account.gstExclusive')}
                      </p>
                    </article>
                  ))}
                </div>
              </div>
            ) : null}
          </section>

          <section className="rounded-2xl bg-[var(--ion-card-background)] p-5 shadow-sm">
            <h2 className="text-2xl font-semibold">{t('account.shops')}</h2>
            {activeMemberships.length > 1 && (
              <div className="mt-3 space-y-2">
                {activeMemberships.map((membership) => (
                  <button
                    key={membership.userId}
                    type="button"
                    disabled={
                      membershipState.isLoading || session?.selected?.userId === membership.userId
                    }
                    onClick={() => void selectMembership({ userId: membership.userId })}
                    className="w-full rounded-lg border p-3 text-left disabled:opacity-60"
                  >
                    {membership.tenantName}{' '}
                    {session?.selected?.userId === membership.userId
                      ? `· ${t('account.current')}`
                      : ''}
                  </button>
                ))}
              </div>
            )}
            {activeMemberships.length <= 1 && <p className="mt-2">{t('account.oneShop')}</p>}
            {inactiveMemberships.length > 0 && (
              <div className="mt-4 border-t pt-4">
                <h3 className="font-semibold">{t('account.inactiveHistory')}</h3>
                {inactiveMemberships.map((membership) => (
                  <p key={membership.userId}>
                    {membership.tenantName} · {t('account.inactive')}
                  </p>
                ))}
              </div>
            )}
          </section>

          <section className="grid gap-5 md:grid-cols-2">
            <form
              noValidate
              className="rounded-2xl bg-[var(--ion-card-background)] p-5 shadow-sm"
              onSubmit={(event) => {
                event.preventDefault();
                setSupportAttempted(true);
                if (subjectError || messageError || supportState.isLoading) return;
                void createSupport({
                  subject: support.subject.trim(),
                  message: support.message.trim(),
                });
              }}
            >
              <h2 className="text-xl font-semibold">{t('account.support')}</h2>
              <label className="mt-3 block">
                {t('account.subject')}
                <FieldFeedback
                  error={
                    (supportAttempted ? subjectError : undefined) ??
                    fieldError(supportState.error, 'subject')
                  }
                >
                  <input
                    className="mt-1 w-full rounded border bg-transparent p-3"
                    value={support.subject}
                    onChange={(event) => {
                      setSupport({ ...support, subject: event.target.value });
                      if (supportState.isError) supportState.reset();
                    }}
                    required
                    minLength={3}
                  />
                </FieldFeedback>
              </label>
              <label className="mt-3 block">
                {t('account.message')}
                <FieldFeedback
                  error={
                    (supportAttempted ? messageError : undefined) ??
                    fieldError(supportState.error, 'message')
                  }
                >
                  <textarea
                    className="mt-1 w-full rounded border bg-transparent p-3"
                    value={support.message}
                    onChange={(event) => {
                      setSupport({ ...support, message: event.target.value });
                      if (supportState.isError) supportState.reset();
                    }}
                    required
                    minLength={10}
                  />
                </FieldFeedback>
              </label>
              <Button type="submit" loading={supportState.isLoading}>
                {t('account.send')}
              </Button>
              {supportState.isError && (
                <p role="alert">{apiErrorMessage(supportState.error, t('auth.serverError'))}</p>
              )}
              {supportState.isSuccess && (
                <p role="status" className="mt-2">
                  {t('account.supportSent')}
                </p>
              )}
            </form>

            <form
              noValidate
              className="rounded-2xl bg-[var(--ion-card-background)] p-5 shadow-sm"
              onSubmit={(event) => {
                event.preventDefault();
                setDeletionAttempted(true);
                if (confirmed && !reasonError && !deletionState.isLoading) {
                  void requestDeletion({ reason: reason.trim() });
                }
              }}
            >
              <h2 className="text-xl font-semibold">{t('account.deletion')}</h2>
              <p className="mt-2 text-sm">{t('account.deletionHelp')}</p>
              {account?.deletionRequest ? (
                <p className="mt-3" role="status">
                  {t('account.deletionStatus', { status: account.deletionRequest.status })}
                </p>
              ) : (
                <>
                  <label className="mt-3 block">
                    {t('account.reason')}
                    <FieldFeedback
                      error={
                        (deletionAttempted ? reasonError : undefined) ??
                        fieldError(deletionState.error, 'reason')
                      }
                    >
                      <textarea
                        className="mt-1 w-full rounded border bg-transparent p-3"
                        value={reason}
                        onChange={(event) => {
                          setReason(event.target.value);
                          if (deletionState.isError) deletionState.reset();
                        }}
                        required
                        minLength={4}
                      />
                    </FieldFeedback>
                  </label>
                  <label className="my-3 block">
                    <FieldFeedback
                      error={
                        deletionConfirmationError() ?? fieldError(deletionState.error, 'confirmed')
                      }
                    >
                      <input
                        type="checkbox"
                        checked={confirmed}
                        onChange={(event) => {
                          setConfirmed(event.target.checked);
                          if (deletionState.isError) deletionState.reset();
                        }}
                      />
                    </FieldFeedback>
                    {t('account.confirmDeletion')}
                  </label>
                  <Button type="submit" loading={deletionState.isLoading}>
                    {t('account.requestDeletion')}
                  </Button>
                </>
              )}
              {deletionState.isError && (
                <p role="alert">{apiErrorMessage(deletionState.error, t('auth.serverError'))}</p>
              )}
              {deletionState.data?.mode === 'ASSISTED_PAID_OWNER' && (
                <p role="status" className="mt-2">
                  {t('account.assistedDeletion')}
                </p>
              )}
            </form>
          </section>

          <nav className="flex flex-wrap gap-4 pb-8" aria-label={t('account.legal')}>
            <a href={ROUTES.PRIVACY}>{t('auth.privacy')}</a>
            <a href={ROUTES.TERMS}>{t('auth.terms')}</a>
            <a href={ROUTES.ACCOUNT_DELETION}>{t('auth.accountDeletion')}</a>
          </nav>
        </main>
      </IonContent>
    </IonPage>
  );
};
