import React, { useState } from 'react';
import {
  IonButton,
  IonCheckbox,
  IonCard,
  IonCardContent,
  IonContent,
  IonHeader,
  IonPage,
  IonTitle,
  IonToolbar,
} from '@ionic/react';
import { useTranslation } from 'react-i18next';
import { useHistory } from 'react-router-dom';
import { useAppSelector } from '@core/hooks';
import { selectCommercialAccess, selectCurrentUser } from '@core/auth/authSlice';
import { getNavigationItems } from '@core/navigation/navigation';
import { ROUTES } from '@core/constants';
import './GettingStartedPage.css';

export const GettingStartedPage: React.FC = () => {
  const user = useAppSelector(selectCurrentUser);
  const access = useAppSelector(selectCommercialAccess);
  const allowed = new Set(getNavigationItems(user?.roles ?? [], access).map(({ href }) => href));
  const storageKey = `kirana-onboarding:${user?.tenant?.id ?? 'local'}:${user?.id ?? 'anonymous'}`;
  return <OnboardingChecklist key={storageKey} allowed={allowed} storageKey={storageKey} />;
};

function OnboardingChecklist({
  allowed,
  storageKey,
}: Readonly<{
  allowed: ReadonlySet<string>;
  storageKey: string;
}>) {
  const { t } = useTranslation();
  const history = useHistory();
  const [completed, setCompleted] = useState<string[]>(() => {
    try {
      const value: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
      return Array.isArray(value)
        ? value.filter((entry): entry is string => typeof entry === 'string')
        : [];
    } catch {
      return [];
    }
  });
  const steps = [
    { key: 'profile', route: ROUTES.SETTINGS },
    { key: 'products', route: ROUTES.PRODUCTS },
    { key: 'staff', route: ROUTES.USERS },
    { key: 'shift', route: ROUTES.SHIFTS },
    { key: 'sale', route: ROUTES.BILLING },
    { key: 'payment', route: ROUTES.PAYMENTS },
    { key: 'order', route: ROUTES.STOREFRONT_ORDERS },
  ].filter(({ route }) => allowed.has(route));
  const progress = steps.filter(({ key }) => completed.includes(key)).length;

  function setStep(key: string, checked: boolean) {
    const next = checked
      ? [...new Set([...completed, key])]
      : completed.filter((value) => value !== key);
    setCompleted(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* Optional device preference. */
    }
  }
  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonTitle>{t('onboarding.title')}</IonTitle>
        </IonToolbar>
      </IonHeader>
      <IonContent>
        <main className="getting-started">
          <header>
            <p>{t('onboarding.eyebrow')}</p>
            <h1>{t('onboarding.heading')}</h1>
            <span>{t('onboarding.description')}</span>
          </header>
          {!!steps.length && (
            <p role="status">{t('onboarding.progress', { done: progress, total: steps.length })}</p>
          )}
          <section className="getting-started__steps">
            {steps.map((step, index) => (
              <IonCard key={step.key}>
                <IonCardContent>
                  <b>{index + 1}</b>
                  <div>
                    <h2>{t(`onboarding.steps.${step.key}.title`)}</h2>
                    <p>{t(`onboarding.steps.${step.key}.description`)}</p>
                  </div>
                  <div className="onboarding-step-actions">
                    <IonButton fill="outline" onClick={() => history.push(step.route)}>
                      {t('onboarding.open')}
                    </IonButton>
                    <IonCheckbox
                      checked={completed.includes(step.key)}
                      onIonChange={(event) => setStep(step.key, event.detail.checked)}
                    >
                      {t('onboarding.markDone')}
                    </IonCheckbox>
                  </div>
                </IonCardContent>
              </IonCard>
            ))}
          </section>
          <aside className="getting-started__help">
            <div>
              <h2>{t('onboarding.helpTitle')}</h2>
              <p>{t('onboarding.helpDescription')}</p>
            </div>
            <IonButton onClick={() => history.push(ROUTES.ACCOUNT)}>
              {t('onboarding.contactSupport')}
            </IonButton>
          </aside>
        </main>
      </IonContent>
    </IonPage>
  );
}

export default GettingStartedPage;
