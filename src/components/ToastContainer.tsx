import React, { useCallback, useEffect, useState } from 'react';
import { notificationService, type ToastMessage } from '../core/services/notificationService';
import { isNativeMobile } from '@core/auth/deviceIdentity';
import './validation.css';

const ToastList = React.lazy(() => import('./ToastList'));
const ToastContainer: React.FC = () => {
  const [toasts, setToasts] = useState<(ToastMessage & { billingWeb: boolean })[]>([]);

  useEffect(() => {
    const unsubscribe = notificationService.subscribe((toast) => {
      const billingWeb =
        !isNativeMobile() && ['/billing', '/offline-counter'].includes(window.location.pathname);
      setToasts((prev) => {
        if (
          billingWeb &&
          prev.some(
            (item) =>
              item.type === toast.type &&
              item.message === toast.message &&
              item.duration === toast.duration
          )
        )
          return prev;
        return [
          ...prev.filter((item) => item.duration !== 0 || toast.duration !== 0),
          { ...toast, billingWeb },
        ];
      });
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

  const handleDismiss = useCallback((toastId: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== toastId));
  }, []);

  if (!toasts.length) return null;
  return (
    <React.Suspense fallback={null}>
      <ToastList toasts={toasts} handleDismiss={handleDismiss} />
    </React.Suspense>
  );
};

export default ToastContainer;
