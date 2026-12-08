import React, { useState } from 'react';
import { useAppSelector } from '@hooks/useAppSelector';
import { downloadRecovery } from './recoveryFiles';
import { seal } from './counterVault';
import { changeJournal, type RecoveryFile } from './counterJournal';
import { message, request, useCounterKey, wake } from './counterSync';
import i18n from './counterTranslations';

interface Review {
  id: string;
  digest: string;
  posted: number;
  receipts: Array<{ seq: number; at: number; cash: number; total: number; collection: boolean }>;
}
export function CounterRecovery() {
  const key = useCounterKey();
  const owner = useAppSelector((s) => s.auth.user?.roles?.includes('OWNER'));
  const [file, setFile] = useState<RecoveryFile>(),
    [review, setReview] = useState<Review>(),
    [retired, setRetired] = useState(false);
  const [status, setStatus] = useState(''),
    [busy, setBusy] = useState(false);
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setStatus('');
    try {
      await action();
    } catch (e) {
      setStatus(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <details>
      <summary>{i18n.t('offlineCounter.recovery')}</summary>
      <p>{i18n.t('offlineCounter.withdrawHelp')}</p>
      <button
        disabled={busy}
        onClick={() =>
          run(async () => {
            const held = await changeJournal(key, (j) => {
              if (!j.snapshot || j.closing) throw Error(i18n.t('offlineCounter.noFiles'));
              j.paused = true;
              j.recoveryHold = true;
            });
            const journal = { id: key, snapshot: { id: held.snapshot!.id }, entries: held.entries };
            downloadRecovery({ id: key, sealed: seal(key, 'journal', JSON.stringify(journal)) });
            wake();
          })
        }
      >
        {i18n.t('offlineCounter.withdraw')}
      </button>
      {owner && (
        <fieldset disabled={busy}>
          <legend>{i18n.t('offlineCounter.reviewFile')}</legend>
          <input
            type="file"
            accept=".json"
            aria-label={i18n.t('offlineCounter.reviewFile')}
            onChange={(e) => {
              const selected = e.target.files?.[0];
              setReview(undefined);
              setFile(undefined);
              setRetired(false);
              if (selected)
                void run(async () => {
                  if (selected.size > 9700000) throw Error('Recovery file is too large');
                  const input = JSON.parse(await selected.text()) as RecoveryFile;
                  const result = await request<Review>(key, 'recovery/preview', input);
                  setFile(input);
                  setReview(result);
                });
            }}
          />
          {review && (
            <>
              <p>
                {review.id} · {review.posted} {i18n.t('offlineCounter.confirmed')}
              </p>
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>{i18n.t('offlineCounter.total')}</th>
                    <th>{i18n.t('offlineCounter.cash')}</th>
                  </tr>
                </thead>
                <tbody>
                  {review.receipts.map((r) => (
                    <tr key={r.seq}>
                      <td>
                        {r.seq} ·{' '}
                        {i18n.t(r.collection ? 'offlineCounter.collection' : 'offlineCounter.sale')}
                      </td>
                      <td>₹{(r.total / 100).toFixed(2)}</td>
                      <td>₹{(r.cash / 100).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <label>
                <input
                  type="checkbox"
                  checked={retired}
                  onChange={(e) => setRetired(e.target.checked)}
                />
                {i18n.t('offlineCounter.retired')}
              </label>
              <button
                disabled={!retired}
                onClick={() =>
                  run(async () => {
                    const result = await request<{ confirmed: number }>(key, 'recovery/approve', {
                      file,
                      digest: review.digest,
                      retired: true,
                    });
                    setStatus(result.confirmed + ' ' + i18n.t('offlineCounter.confirmed'));
                    setReview(undefined);
                    setFile(undefined);
                    wake();
                  })
                }
              >
                {i18n.t('offlineCounter.settle')}
              </button>
            </>
          )}
        </fieldset>
      )}
      {status && <p role="status">{status}</p>}
    </details>
  );
}
