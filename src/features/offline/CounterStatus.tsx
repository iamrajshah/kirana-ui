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
        setNotice(
          !j.snapshot
            ? ''
            : j.error
              ? i18n.t('offlineCounter.reviewReceipts')
              : !navigator.onLine || (j.offlineSince && !j.recoveredAt)
                ? i18n.t('offlineCounter.readyHere')
                : j.entries.length > j.acknowledged
                  ? i18n.t('offlineCounter.syncReceipts')
                  : ''
        );
      } catch {
        if (live) setNotice('');
      }
    };
    void check();
    window.addEventListener('offline', check);
    window.addEventListener('online', check);
    window.addEventListener('kirana-counter-change', check);
    return () => {
      live = false;
      window.removeEventListener('offline', check);
      window.removeEventListener('online', check);
      window.removeEventListener('kirana-counter-change', check);
    };
  }, [key, pathname]);
  return notice ? (
    <aside role="status" className="counter-status-link">
      <Link to="/offline-counter">
        {notice} {i18n.t('offlineCounter.open')}
      </Link>
    </aside>
  ) : null;
}
