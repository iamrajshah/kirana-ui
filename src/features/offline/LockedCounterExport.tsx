import React from 'react';
import { downloadLockedFiles } from './recoveryFiles';
import i18n from './counterTranslations';

export default function LockedCounterExport({
  onError,
}: Readonly<{ onError: (reason: string) => void }>) {
  return (
    <details className="ion-padding">
      <summary>{i18n.t('offlineCounter.recovery')}</summary>
      <p>{i18n.t('offlineCounter.withdrawHelp')}</p>
      <button
        onClick={async () => {
          try {
            await downloadLockedFiles();
          } catch (error) {
            onError(error instanceof Error ? error.message : i18n.t('common.error'));
          }
        }}
      >
        {i18n.t('offlineCounter.export')}
      </button>
    </details>
  );
}
