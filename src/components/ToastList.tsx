import React, { useEffect } from 'react';
import { IonIcon, IonToast } from '@ionic/react';
import type { ToastMessage } from '../core/services/notificationService';
import { checkmarkCircle, closeCircle, informationCircle, warning } from 'ionicons/icons';
import { useTranslation } from 'react-i18next';

// Ionic hides its router outlet from screen readers while a toast is presented.
function BillingNotice({
  toast,
  color,
  icon,
  dismiss,
}: Readonly<{
  toast: ToastMessage;
  color: string;
  icon: string;
  dismiss: (id: string) => void;
}>) {
  const { t } = useTranslation();
  useEffect(() => {
    if (toast.duration === 0) return;
    const timer = window.setTimeout(() => dismiss(toast.id), toast.duration ?? 3000);
    return () => clearTimeout(timer);
  }, [toast, dismiss]);
  return (
    <div className="billing-notice" style={{ borderInlineStartColor: `var(--ion-color-${color})` }}>
      <IonIcon icon={icon} aria-hidden="true" />
      <span role={toast.type === 'error' ? 'alert' : 'status'}>{toast.message}</span>
      <button type="button" onClick={() => dismiss(toast.id)}>
        {t('common.dismiss')}
      </button>
    </div>
  );
}

export default function ToastList({
  toasts,
  handleDismiss,
}: Readonly<{
  toasts: (ToastMessage & { billingWeb: boolean })[];
  handleDismiss: (toastId: string) => void;
}>) {
  const { t } = useTranslation();
  const getToastIcon = (type: ToastMessage['type']) => {
    switch (type) {
      case 'success':
        return checkmarkCircle;
      case 'error':
        return closeCircle;
      case 'warning':
        return warning;
      case 'info':
        return informationCircle;
      default:
        return informationCircle;
    }
  };

  const getToastColor = (type: ToastMessage['type']) => {
    switch (type) {
      case 'success':
        return 'success';
      case 'error':
        return 'danger';
      case 'warning':
        return 'warning';
      case 'info':
        return 'primary';
      default:
        return 'medium';
    }
  };

  return (
    <>
      {toasts.map((toast, index) =>
        toast.billingWeb ? (
          index === 0 && (
            <BillingNotice
              key={toast.id}
              toast={toast}
              color={getToastColor(toast.type)}
              icon={getToastIcon(toast.type)}
              dismiss={handleDismiss}
            />
          )
        ) : (
          <IonToast
            key={toast.id}
            isOpen={true}
            message={toast.message}
            duration={toast.duration ?? 3000}
            cssClass={toast.duration === 0 ? 'validation-toast' : undefined}
            position="bottom"
            color={getToastColor(toast.type)}
            icon={getToastIcon(toast.type)}
            onDidDismiss={() => handleDismiss(toast.id)}
            buttons={[
              {
                text: t('common.dismiss'),
                role: 'cancel',
              },
            ]}
          />
        )
      )}
    </>
  );
}
