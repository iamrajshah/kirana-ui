import { savedCounterFiles, type RecoveryFile } from './counterJournal';
import i18n from './counterTranslations';

export function downloadRecovery(file: RecoveryFile) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'kirana-recovery-' + file.id.split('/').slice(0, 2).join('-') + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export async function downloadLockedFiles() {
  const files = await savedCounterFiles();
  if (!files.length) throw Error(i18n.t('offlineCounter.noFiles'));
  for (const file of files) downloadRecovery(file);
}
