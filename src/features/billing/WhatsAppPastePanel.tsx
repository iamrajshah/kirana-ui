import { SelectionControl } from '@components/SelectionControl';
import React, { useId, useMemo, useState } from 'react';
import { IonButton, IonContent, IonHeader, IonTitle, IonToolbar } from '@ionic/react';
import { useTranslation } from 'react-i18next';
import type { BillingSearchVariant } from '@core/api/productApi';
import { compileWhatsAppList, type CompiledWhatsAppLine } from './whatsappListCompiler';

interface Props {
  catalog: BillingSearchVariant[];
  onCancel: () => void;
  onConfirm: (items: Array<{ variant: BillingSearchVariant; quantity: number }>) => void;
}

export const WhatsAppPastePanel: React.FC<Props> = ({ catalog, onCancel, onConfirm }) => {
  const { t } = useTranslation();
  const fieldId = useId();
  const [text, setText] = useState('');
  const [lines, setLines] = useState<CompiledWhatsAppLine[]>([]);
  const catalogById = useMemo(
    () => new Map(catalog.map((variant) => [variant.id, variant])),
    [catalog]
  );
  const resolvedItems = lines.flatMap((line) => {
    const variant = line.selectedVariantId ? catalogById.get(line.selectedVariantId) : undefined;
    return variant ? [{ variant, quantity: line.quantity }] : [];
  });
  const canAdd =
    resolvedItems.length > 0 && resolvedItems.every((item) => Number.isInteger(item.quantity));

  const compile = () => setLines(compileWhatsAppList(text, catalog));
  const updateLine = (id: string, changes: Partial<CompiledWhatsAppLine>) =>
    setLines((current) => current.map((line) => (line.id === id ? { ...line, ...changes } : line)));

  return (
    <>
      <IonHeader>
        <IonToolbar>
          <IonTitle>{t('billing.whatsapp.title')}</IonTitle>
        </IonToolbar>
      </IonHeader>
      <IonContent className="ion-padding">
        <p>{t('billing.whatsapp.description')}</p>
        <textarea
          aria-label={t('billing.whatsapp.listLabel')}
          className="dialog-field min-h-40 w-full rounded-xl border border-gray-300 p-3"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setLines([]);
          }}
          placeholder={t('billing.whatsapp.placeholder')}
          maxLength={5_000}
        />
        <div className="mt-3 flex gap-2">
          <IonButton expand="block" onClick={compile} disabled={!text.trim()}>
            {t('billing.whatsapp.review')}
          </IonButton>
          <IonButton fill="outline" onClick={onCancel}>
            {t('common.cancel')}
          </IonButton>
        </div>

        {lines.length > 0 && (
          <section className="mt-4 grid gap-3" aria-label={t('billing.whatsapp.reviewResults')}>
            {lines.map((line, index) => (
              <article
                key={line.id}
                className="dialog-surface rounded-xl border border-gray-200 p-3"
              >
                <strong>{line.source}</strong>
                <div className="mt-2 grid gap-2 sm:grid-cols-[100px_1fr]">
                  <label>
                    {t('billing.whatsapp.quantity')}
                    <input
                      className="mt-1 min-h-touch w-full rounded-lg border border-gray-300 px-2"
                      type="number"
                      aria-invalid={!Number.isInteger(line.quantity)}
                      aria-describedby={
                        !Number.isInteger(line.quantity)
                          ? `${fieldId}-quantity-${index}`
                          : undefined
                      }
                      step="1"
                      min="1"
                      max="999"
                      value={line.quantity}
                      onChange={(event) =>
                        updateLine(line.id, {
                          quantity: Math.max(1, Math.min(999, Number(event.target.value) || 1)),
                        })
                      }
                    />
                    {!Number.isInteger(line.quantity) && (
                      <span id={`${fieldId}-quantity-${index}`} role="alert">
                        {t('inventory.validQuantity')}
                      </span>
                    )}
                  </label>
                  <label>
                    {t('billing.whatsapp.product')}
                    <SelectionControl
                      className="dialog-field mt-1 min-h-touch w-full rounded-lg border border-gray-300 px-2"
                      value={line.selectedVariantId ?? ''}
                      onChange={(event) =>
                        updateLine(line.id, { selectedVariantId: event.target.value || null })
                      }
                    >
                      <option value="">{t('billing.whatsapp.unresolved')}</option>
                      {line.alternatives
                        .filter((variant) => catalogById.has(variant.id))
                        .map((variant) => (
                          <option value={variant.id} key={variant.id}>
                            {[variant.product_name, variant.brand, variant.size]
                              .filter(Boolean)
                              .join(' · ')}
                          </option>
                        ))}
                    </SelectionControl>
                  </label>
                </div>
              </article>
            ))}
            <p>
              {t('billing.whatsapp.resolvedSummary', {
                resolved: resolvedItems.length,
                total: lines.length,
              })}
            </p>
            <IonButton expand="block" onClick={() => onConfirm(resolvedItems)} disabled={!canAdd}>
              {t('billing.whatsapp.addToBill')}
            </IonButton>
          </section>
        )}
      </IonContent>
    </>
  );
};
