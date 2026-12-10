import { FieldFeedback } from '@components/FieldFeedback';
import { SelectionControl } from '@components/SelectionControl';
import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  platformApi,
  type DowngradePreview,
  type PlatformPlan,
  type PlatformTenantDetails,
} from '@core/api/platformApi';

interface Props {
  tenant: PlatformTenantDetails;
  plans: PlatformPlan[];
  onChanged: () => Promise<void> | void;
}

const paidPlanCodes = new Set(['STARTER', 'PRO', 'BUSINESS']);

interface PlanPreview {
  planCode: string;
  result: DowngradePreview;
}

export const PlatformCommercialPanel: React.FC<Props> = ({ tenant, plans, onChanged }) => {
  const { t } = useTranslation();
  const paidPlans = plans.filter((plan) => paidPlanCodes.has(plan.code));
  const currentPlanCode = tenant.commercial?.plan.code ?? '';
  const [planCode, setPlanCode] = useState(
    paidPlanCodes.has(currentPlanCode) ? currentPlanCode : ''
  );
  const currentBillingCycle = tenant.commercial?.billingCycle;
  const [billingCycle, setBillingCycle] = useState<'QUARTERLY' | 'HALF_YEARLY' | 'YEARLY'>(
    currentBillingCycle === 'QUARTERLY' || currentBillingCycle === 'HALF_YEARLY'
      ? currentBillingCycle
      : 'YEARLY'
  );
  const [preview, setPreview] = useState<PlanPreview | null>(null);
  const previewRequestId = useRef(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [lifecycle, setLifecycle] = useState('ACTIVE');
  const [graceExpiresAt, setGraceExpiresAt] = useState('');
  const [lifecycleAttempted, setLifecycleAttempted] = useState(false);
  const [reason, setReason] = useState('');
  const [password, setPassword] = useState('');

  const previewPlan = async () => {
    if (!planCode) return;
    const requestId = ++previewRequestId.current;
    const requestedPlanCode = planCode;
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const result = await platformApi.previewSubscriptionChange(tenant.id, requestedPlanCode);
      if (previewRequestId.current === requestId) {
        setPreview({ planCode: requestedPlanCode, result });
      }
    } catch (requestError) {
      if (previewRequestId.current === requestId) {
        setError(
          requestError instanceof Error
            ? requestError.message
            : t('platform.commercial.actionFailed')
        );
      }
    } finally {
      if (previewRequestId.current === requestId) setBusy(false);
    }
  };

  const applyPlan = async () => {
    if (!preview?.result.canActivate || preview.planCode !== planCode) return;
    setBusy(true);
    setError('');
    try {
      await platformApi.changeSubscription(tenant.id, planCode, billingCycle);
      setSuccess(t('platform.commercial.planUpdated'));
      setPreview(null);
      await onChanged();
    } catch (requestError) {
      setError(
        requestError instanceof Error ? requestError.message : t('platform.commercial.actionFailed')
      );
    } finally {
      setBusy(false);
    }
  };

  const graceExpiry = lifecycle === 'GRACE' ? new Date(graceExpiresAt) : null;
  const invalidGraceDate =
    graceExpiry !== null &&
    (!Number.isFinite(graceExpiry.getTime()) || graceExpiry.getTime() <= Date.now());
  const reasonTooShort = reason.trim().length < 4 || reason.trim().length > 255;

  const applyLifecycle = async () => {
    setLifecycleAttempted(true);
    if (busy || !password || reasonTooShort || invalidGraceDate) return;
    setBusy(true);
    setError('');
    try {
      await platformApi.reauthenticate(password);
      if (graceExpiry) {
        await platformApi.transitionSubscription(
          tenant.id,
          lifecycle,
          reason.trim(),
          graceExpiry.toISOString()
        );
      } else {
        await platformApi.transitionSubscription(tenant.id, lifecycle, reason.trim());
      }
      setLifecycleAttempted(false);
      setPassword('');
      setReason('');
      setGraceExpiresAt('');
      setSuccess(t('platform.commercial.lifecycleUpdated'));
      await onChanged();
    } catch (requestError) {
      setError(
        requestError instanceof Error ? requestError.message : t('platform.commercial.actionFailed')
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="platform-commercial-panel" aria-labelledby="commercial-heading">
      <div className="platform-detail-heading">
        <div>
          <p className="platform-eyebrow">{t('platform.commercial.eyebrow')}</p>
          <h2 id="commercial-heading">{t('platform.commercial.title')}</h2>
        </div>
        <span className="platform-commercial-state">
          {tenant.commercial?.state || t('common.notAvailable')}
        </span>
      </div>
      {tenant.commercial && (
        <dl className="platform-detail-grid">
          <div>
            <dt>{t('platform.commercial.plan')}</dt>
            <dd>
              {tenant.commercial.plan.name}{' '}
              {t('platform.commercial.version', { version: tenant.commercial.plan.version })}
            </dd>
          </div>
          <div>
            <dt>{t('platform.commercial.billingCycle')}</dt>
            <dd>{tenant.commercial.billingCycle || t('common.notAvailable')}</dd>
          </div>
          <div>
            <dt>{t('platform.commercial.staffUsage')}</dt>
            <dd>
              {tenant.commercial.usage.staff} / {tenant.commercial.limits.staff ?? '∞'}
            </dd>
          </div>
          <div>
            <dt>{t('platform.commercial.firmUsage')}</dt>
            <dd>
              {tenant.commercial.usage.firms} / {tenant.commercial.limits.firms ?? '∞'}
            </dd>
          </div>
          <div>
            <dt>{t('platform.commercial.renewsOn')}</dt>
            <dd>
              {tenant.commercial.endsAt
                ? new Date(tenant.commercial.endsAt).toLocaleDateString()
                : t('common.notAvailable')}
            </dd>
          </div>
          <div>
            <dt>{t('platform.commercial.graceUntil')}</dt>
            <dd>
              {tenant.commercial.graceExpiresAt
                ? new Date(tenant.commercial.graceExpiresAt).toLocaleDateString()
                : t('common.notAvailable')}
            </dd>
          </div>
        </dl>
      )}

      <div className="platform-commercial-form">
        <label>
          {t('platform.commercial.targetPlan')}
          <SelectionControl
            value={planCode}
            onChange={(event) => {
              previewRequestId.current += 1;
              setBusy(false);
              setPlanCode(event.target.value);
              setPreview(null);
            }}
          >
            <option value="">{t('platform.commercial.selectPaidPlan')}</option>
            {paidPlans.map((plan) => (
              <option key={plan.code} value={plan.code}>
                {plan.name} {t('platform.commercial.version', { version: plan.version })}
              </option>
            ))}
          </SelectionControl>
        </label>
        <label>
          {t('platform.commercial.billingCycle')}
          <SelectionControl
            value={billingCycle}
            onChange={(event) => setBillingCycle(event.target.value as typeof billingCycle)}
          >
            <option value="YEARLY">{t('platform.commercial.yearly')}</option>
            <option value="HALF_YEARLY">{t('account.half_yearly')}</option>
            <option value="QUARTERLY">{t('account.quarterly')}</option>
          </SelectionControl>
        </label>
        <button type="button" onClick={() => void previewPlan()} disabled={busy || !planCode}>
          {t('platform.commercial.previewChange')}
        </button>
      </div>
      {preview && (
        <div
          className={
            preview.result.canActivate
              ? 'platform-commercial-preview ready'
              : 'platform-commercial-preview blocked'
          }
          role="status"
        >
          <strong>
            {preview.result.canActivate
              ? t('platform.commercial.ready')
              : t('platform.commercial.blocked')}
          </strong>
          {preview.result.conflicts.map((conflict, index) => {
            const conflictDescription = () => {
              if (conflict.current !== undefined) {
                return `: ${conflict.current} / ${conflict.limit}`;
              }
              if (conflict.feature) {
                return `: ${conflict.feature}`;
              }
              return '';
            };
            return (
              <p key={`${conflict.type}-${index}`}>
                {conflict.type}
                {conflictDescription()}
              </p>
            );
          })}
          {preview.result.canActivate && preview.planCode === planCode && (
            <button type="button" onClick={() => void applyPlan()} disabled={busy}>
              {t('platform.commercial.applyChange')}
            </button>
          )}
        </div>
      )}

      <details className="platform-sensitive-action">
        <summary>{t('platform.commercial.lifecycleOverride')}</summary>
        <p>{t('platform.commercial.reauthNotice')}</p>
        <label>
          {t('platform.commercial.state')}
          <SelectionControl
            value={lifecycle}
            onChange={(event) => setLifecycle(event.target.value)}
          >
            <option value="ACTIVE">{t('platform.commercial.stateActive')}</option>
            <option value="GRACE">{t('platform.commercial.stateGrace')}</option>
            <option value="READ_ONLY">{t('platform.commercial.stateReadOnly')}</option>
            <option value="SUSPENDED">{t('platform.commercial.stateSuspended')}</option>
            <option value="CANCELLED">{t('platform.commercial.stateCancelled')}</option>
          </SelectionControl>
        </label>
        {lifecycle === 'GRACE' && (
          <label>
            {t('platform.commercial.graceUntil')}
            <FieldFeedback
              error={
                lifecycleAttempted && invalidGraceDate
                  ? t('platform.commercial.graceExpiryRequired')
                  : undefined
              }
            >
              <input
                type="datetime-local"
                value={graceExpiresAt}
                onChange={(event) => setGraceExpiresAt(event.target.value)}
              />
            </FieldFeedback>
          </label>
        )}
        <label>
          {t('platform.commercial.reason')}
          <FieldFeedback
            error={
              lifecycleAttempted && reasonTooShort
                ? t('validation.textLength', { min: 4, max: 255 })
                : undefined
            }
          >
            <input value={reason} onChange={(event) => setReason(event.target.value)} />
          </FieldFeedback>
        </label>
        <label>
          {t('platform.commercial.adminPassword')}
          <FieldFeedback
            error={lifecycleAttempted && !password ? t('validation.passwordRequired') : undefined}
          >
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </FieldFeedback>
        </label>
        <button type="button" onClick={() => void applyLifecycle()} disabled={busy}>
          {t('platform.commercial.confirmLifecycle')}
        </button>
      </details>

      {error && (
        <p role="alert" className="platform-message error">
          {error}
        </p>
      )}
      {success && (
        <p role="status" className="platform-message success">
          {success}
        </p>
      )}
      {!!tenant.commercial?.history.length && (
        <div className="platform-history">
          <h3>{t('platform.commercial.subscriptionHistory')}</h3>
          {tenant.commercial.history.map((item) => (
            <article key={item.id}>
              <strong>
                {item.from || '—'} → {item.to}
              </strong>
              <span>{item.reason || t('common.notAvailable')}</span>
              <time>{new Date(item.occurredAt).toLocaleString()}</time>
            </article>
          ))}
        </div>
      )}
      {!!tenant.auditHistory.length && (
        <div className="platform-history">
          <h3>{t('platform.commercial.auditHistory')}</h3>
          {tenant.auditHistory.map((item) => (
            <article key={item.id}>
              <strong>{item.action}</strong>
              <time>{new Date(item.occurredAt).toLocaleString()}</time>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};
