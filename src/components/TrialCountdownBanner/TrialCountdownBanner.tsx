import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useAppSelector } from '@core/hooks';
import { selectCommercialAccess } from '@core/auth/authSlice';
import { ROUTES } from '@core/constants';
import { isIOSStoreBuild } from '@core/constants/storeBuild';
import { MINUTE_MS, trialCountdown } from './trialCountdown';
import './TrialCountdownBanner.css';

export const TrialCountdownBanner: React.FC = () => {
  const { t } = useTranslation();
  const access = useAppSelector(selectCommercialAccess);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (access?.state !== 'TRIALING' || !access.demoExpiresAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), MINUTE_MS);
    return () => window.clearInterval(timer);
  }, [access?.demoExpiresAt, access?.state]);

  const countdown = useMemo(
    () => (access?.demoExpiresAt ? trialCountdown(access.demoExpiresAt, now) : null),
    [access?.demoExpiresAt, now]
  );

  if (access?.state !== 'TRIALING' || !countdown) return null;

  let remaining: string;
  if (countdown.expired) {
    remaining = t('trialBanner.expired');
  } else if (countdown.days > 0) {
    remaining = t('trialBanner.daysHours', { days: countdown.days, hours: countdown.hours });
  } else {
    remaining = t('trialBanner.hoursMinutes', {
      hours: countdown.hours,
      minutes: countdown.minutes,
    });
  }

  return (
    <aside
      className={`trial-countdown ${countdown.critical || countdown.expired ? 'trial-countdown--critical' : ''}`}
      role="status"
      aria-live={countdown.critical ? 'polite' : 'off'}
    >
      <span className="trial-countdown__label">{t('trialBanner.label')}</span>
      <strong>{remaining}</strong>
      <Link to={ROUTES.ACCOUNT}>
        {t(isIOSStoreBuild ? 'account.title' : 'trialBanner.viewPlans')}
      </Link>
    </aside>
  );
};
