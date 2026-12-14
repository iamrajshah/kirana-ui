import i18n from './counterTranslations';
import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import './counter.css';
import { readJournal } from './counterJournal';
import { useCounterKey, useCounterSync } from './counterSync';

export function CounterStatus() {
  useCounterSync();
  const key = useCounterKey();
  const { pathname } = useLocation();
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let live = true;
    let sequence = 0;
    if (!key || pathname === '/offline-counter') {
      setNotice('');
      return;
    }
    const check = async () => {
      const next = ++sequence;
      try {
        const j = await readJournal(key);
        if (!live || sequence !== next) return;
        if (j.recoveryHold) {
          setNotice(i18n.t('offlineCounter.paused'));
          return;
        }
        const offlineStatus = () => {
          if (!j.snapshot) {
            if (j.paused) {
              return i18n.t('offlineCounter.paused');
            }
            return reason || i18n.t('offlineCounter.preparing');
          }
          if (j.error) {
            return i18n.t('offlineCounter.reviewReceipts');
          }
          if (!navigator.onLine || (j.offlineSince && !j.recoveredAt)) {
            return i18n.t('offlineCounter.outageCount', {
              minutes: Math.max(
                0,
                Math.floor((Date.now() - (j.offlineSince ?? Date.now())) / 60000)
              ),
              count: j.entries.length - j.acknowledged,
            });
          }
          if (j.entries.length > j.acknowledged) {
            return i18n.t('offlineCounter.syncReceipts');
          }
          return i18n.t('offlineCounter.ready');
        };
        setNotice(offlineStatus());
      } catch {
        if (live) setNotice('');
      }
    };
    void check();
    const unavailable = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail.key === key)
        setReason(i18n.t('offlineCounter.unavailable') + ' · ' + detail.reason);
    };
    const timer = setInterval(check, 60000);
    window.addEventListener('kirana-counter-unavailable', unavailable);
    window.addEventListener('offline', check);
    window.addEventListener('online', check);
    window.addEventListener('kirana-counter-change', check);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener('kirana-counter-unavailable', unavailable);
      window.removeEventListener('offline', check);
      window.removeEventListener('online', check);
      window.removeEventListener('kirana-counter-change', check);
    };
  }, [key, pathname, reason]);
  return notice ? (
    <aside role="status" className="counter-status-link">
      <Link to={{ pathname: '/offline-counter', state: { fromBilling: pathname === '/billing' } }}>
        {notice}
      </Link>
    </aside>
  ) : null;
}
