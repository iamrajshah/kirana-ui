import React, { useEffect, useState } from 'react';
import { IonToast } from '@ionic/react';
import { notificationService, ToastMessage } from '../core/services/notificationService';
import { checkmarkCircle, closeCircle, informationCircle, warning } from 'ionicons/icons';
import './validation.css';
import { useTranslation } from 'react-i18next';

const ToastContainer: React.FC = () => {
  const { t } = useTranslation();
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  useEffect(() => {
    const unsubscribe = notificationService.subscribe((toast) => {
      setToasts((prev) => [
        ...prev.filter((item) => item.duration !== 0 || toast.duration !== 0),
        toast,
      ]);
    });

    return unsubscribe;
  }, []);

  useEffect(() => {
    const issues = new Map<Element, string>();
    const collectInvalid = (event: Event) => {
      const input = event.target;
      if (
        !(
          input instanceof HTMLInputElement ||
          input instanceof HTMLSelectElement ||
          input instanceof HTMLTextAreaElement
        ) ||
        !input.validationMessage
      )
        return;
      const label =
        input.getAttribute('aria-label') || input.labels?.[0]?.textContent?.trim() || input.name;
      if (!issues.size)
        queueMicrotask(() => {
          if (issues.size) notificationService.error([...issues.values()].join('\n'), 0);
          issues.clear();
        });
      issues.set(input, label ? `${label}: ${input.validationMessage}` : input.validationMessage);
    };
    document.addEventListener('invalid', collectInvalid, true);
    return () => {
      issues.clear();
      document.removeEventListener('invalid', collectInvalid, true);
    };
  }, []);

  const handleDismiss = (toastId: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== toastId));
  };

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
      {toasts.map((toast) => (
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
      ))}
    </>
  );
};

export default ToastContainer;
