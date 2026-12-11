import { FieldFeedback } from '@components/FieldFeedback';
import { SelectionControl } from '@components/SelectionControl';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Capacitor } from '@capacitor/core';
import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonItem,
  IonLabel,
  IonModal,
  IonNote,
  IonTitle,
  IonToggle,
  IonToolbar,
} from '@ionic/react';
import { barcodeOutline, close, printOutline } from 'ionicons/icons';
import { useTranslation } from 'react-i18next';
import { useGenerateStoreBarcodeMutation } from '@core/api/productApi';
import type { ProductVariant, StoreBarcodeInfo } from '@core/types';
import { formatCurrency } from '@utils/helpers';
import { apiErrorMessage } from '@core/services/notificationService';
import { Ean13Barcode } from './Ean13Barcode';
import { createLabelQr, type LabelQr } from './barcodeLabelQr';
import { barcodeLabelLayout, paginateBarcodeCopies } from './barcodePrintLayout';
import './product-barcode-label.css';

interface Props {
  isOpen: boolean;
  shopName: string;
  productName: string;
  variant: ProductVariant | null;
  onDismiss: () => void;
  isDemo?: boolean;
}

const MAX_LABEL_COPIES = 1000;
const LARGE_PRINT_JOB_THRESHOLD = 500;
const MAX_LABEL_DATE = '9999-12-31';
const DATE_INPUT_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const parseLabelDate = (value: string) => {
  if (!DATE_INPUT_PATTERN.test(value)) return null;

  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(`${value}T00:00:00`);
  if (
    !Number.isFinite(date.getTime()) ||
    date.getFullYear() !== year ||
    date.getMonth() + 1 !== month ||
    date.getDate() !== day
  ) {
    return null;
  }

  return date;
};

const todayInputValue = () => {
  const now = new Date();
  const localDate = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 10);
};

interface BarcodeLabelOptions {
  showPrice: boolean;
  showShopName: boolean;
  showMrp: boolean;
  showVariant: boolean;
  showSku: boolean;
  showPackedOn: boolean;
  showExpiry: boolean;
  showBarcodeNumber: boolean;
  packedOnDate: string;
  expiryDate: string;
  netWeight: string;
  batchNumber: string;
  qrUrl: string;
}

function chooseLabelFormat(options: BarcodeLabelOptions): keyof typeof barcodeLabelLayout {
  if (options.qrUrl.trim()) return 'qr';
  if (options.netWeight.trim() || options.batchNumber.trim()) return 'extended';
  return 'standard';
}

const LABEL_DEFAULTS_KEY = 'kirana_barcode_label_defaults_v1';
const savedToggleKeys = [
  'showPrice',
  'showShopName',
  'showMrp',
  'showVariant',
  'showSku',
  'showPackedOn',
  'showExpiry',
  'showBarcodeNumber',
] as const;
const createDefaultLabelOptions = (useSaved = true): BarcodeLabelOptions => {
  const defaults: BarcodeLabelOptions = {
    showPrice: true,
    showShopName: true,
    showMrp: true,
    showVariant: true,
    showSku: false,
    showPackedOn: false,
    showExpiry: false,
    showBarcodeNumber: true,
    packedOnDate: todayInputValue(),
    expiryDate: '',
    netWeight: '',
    batchNumber: '',
    qrUrl: '',
  };
  if (!useSaved) return defaults;
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(LABEL_DEFAULTS_KEY) || 'null');
    if (saved && typeof saved === 'object') {
      for (const key of savedToggleKeys) {
        const value = (saved as Record<string, unknown>)[key];
        if (typeof value === 'boolean') defaults[key] = value;
      }
    }
  } catch {
    /* A damaged device preference must not prevent printing. */
  }
  return defaults;
};

export interface BarcodeLabelProps {
  barcode: string;
  productName: string;
  shopName: string;
  options: Pick<BarcodeLabelOptions, 'showPrice' | 'showShopName' | 'showBarcodeNumber'>;
  sellingPriceLabel: string;
  mrpPriceLabel: string;
  showMrp: boolean;
  variantLabel: string;
  details: string[];
  storePackedItemLabel: string;
  mrpLabel: string;
  barcodeAriaLabel: string;
  demoMarker?: string | null;
  qr?: LabelQr | null;
  format?: keyof typeof barcodeLabelLayout;
  qrLabel?: string;
}

const BarcodeLabel: React.FC<BarcodeLabelProps> = ({
  barcode,
  productName,
  shopName,
  options: { showPrice, showShopName, showBarcodeNumber },
  sellingPriceLabel,
  mrpPriceLabel,
  showMrp,
  variantLabel,
  details,
  storePackedItemLabel,
  mrpLabel,
  barcodeAriaLabel,
  demoMarker,
  qr,
  format = 'standard',
  qrLabel,
}) => {
  return (
    <div
      className={`product-barcode-label product-barcode-label--${format}${details.length ? ' product-barcode-label--with-details' : ''}`}
    >
      {demoMarker && <b className="product-barcode-demo-marker">{demoMarker}</b>}
      <div className="product-barcode-label-header">
        <small className={showShopName ? 'product-barcode-shop-name' : 'product-barcode-kind'}>
          {showShopName ? shopName : storePackedItemLabel}
        </small>
      </div>
      <strong className="product-barcode-name">{productName}</strong>
      {variantLabel && <span className="product-barcode-variant">{variantLabel}</span>}
      {showPrice && (
        <div className="product-barcode-price">
          <b>{sellingPriceLabel}</b>
          {showMrp && (
            <span>
              {mrpLabel} {mrpPriceLabel}
            </span>
          )}
        </div>
      )}
      {details.length > 0 && (
        <div className="product-barcode-details">
          {details.map((detail) => (
            <span key={detail}>{detail}</span>
          ))}
        </div>
      )}
      <Ean13Barcode value={barcode} ariaLabel={barcodeAriaLabel} showText={showBarcodeNumber} />
      {qr && (
        <svg
          className="product-label-qr"
          role="img"
          aria-label={qrLabel}
          viewBox={`0 0 ${qr.size} ${qr.size}`}
          shapeRendering="crispEdges"
        >
          <rect width={qr.size} height={qr.size} fill="white" />
          <path d={qr.path} fill="black" />
        </svg>
      )}
    </div>
  );
};

function storeBarcodeForLabel(variant: ProductVariant | null, generated: StoreBarcodeInfo | null) {
  if (generated && generated.variant_id === variant?.id) return generated.barcode;
  return variant?.barcodes?.find((item) => item.is_active && /^20\d{11}$/.test(item.barcode))?.barcode || '';
}

export const ProductBarcodeLabelModal: React.FC<Props> = ({
  isOpen,
  shopName,
  productName,
  variant,
  onDismiss,
  isDemo = false,
}) => {
  const { t, i18n } = useTranslation();
  const [generated, setGenerated] = useState<StoreBarcodeInfo | null>(null);
  const generationRequest = useRef(0);
  const [copiesInput, setCopiesInput] = useState('1');
  const [labelPreset, setLabelPreset] = useState('CUSTOM');
  const [defaultsSaved, setDefaultsSaved] = useState(false);
  const [labelOptions, setLabelOptions] = useState(createDefaultLabelOptions);
  const [printJob, setPrintJob] = useState<{
    copies: number;
    labelProps: BarcodeLabelProps;
  } | null>(null);
  const [error, setError] = useState('');
  const [generateBarcode, { isLoading }] = useGenerateStoreBarcodeMutation();
  const barcode = storeBarcodeForLabel(variant, generated);
  const {
    showPrice,
    showShopName,
    showMrp,
    showVariant,
    showSku,
    showPackedOn,
    showExpiry,
    showBarcodeNumber,
    packedOnDate,
    expiryDate,
  } = labelOptions;
  const updateLabelOption = <Key extends keyof BarcodeLabelOptions>(
    key: Key,
    value: BarcodeLabelOptions[Key]
  ) => {
    setLabelPreset('CUSTOM');
    setDefaultsSaved(false);
    setLabelOptions((current) => ({ ...current, [key]: value }));
  };
  const labelQr = useMemo(() => createLabelQr(labelOptions.qrUrl), [labelOptions.qrUrl]);
  const qrInvalid = Boolean(labelOptions.qrUrl.trim()) && !labelQr;
  const labelFormat = chooseLabelFormat(labelOptions);
  const layout = barcodeLabelLayout[labelFormat];
  const labelsPerPage = layout.perPage;
  const applyPreset = (preset: string) =>
    setLabelOptions({
      ...createDefaultLabelOptions(false),
      ...(preset === 'LOOSE'
        ? { showVariant: false, showMrp: false, showSku: true, netWeight: variant?.size || '' }
        : {}),
      ...(preset === 'PACKED' ? { showPackedOn: true, showExpiry: true } : {}),
    });
  const sellingPrice = Number(variant?.selling_price ?? variant?.price ?? 0);
  const hasMrp = variant?.mrp_price != null;
  const mrpPrice = Number(variant?.mrp_price ?? 0);
  const variantLabel = [
    variant?.brand,
    variant?.size,
    variant?.packaging === 'LOOSE' ? t('products.packagingLoose') : variant?.packaging,
  ]
    .filter(Boolean)
    .join(' · ');
  const parsedCopies = Number(copiesInput);
  const copiesAreValid =
    /^\d+$/.test(copiesInput) &&
    Number.isInteger(parsedCopies) &&
    parsedCopies >= 1 &&
    parsedCopies <= MAX_LABEL_COPIES;
  const copies = copiesAreValid ? parsedCopies : 0;
  const pageCount = copiesAreValid ? Math.ceil(copies / labelsPerPage) : 0;
  const language = i18n.resolvedLanguage || i18n.language || 'en';
  const locale = language === 'en' ? 'en-IN' : language;
  const dateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }),
    [locale]
  );
  const packedOnDateValue = parseLabelDate(packedOnDate);
  const expiryDateValue = parseLabelDate(expiryDate);
  function validatePrintDates() {
    const packedOnError =
      showPackedOn && !packedOnDateValue ? t('products.packedOnDateRequired') : undefined;
    let expiryError: string | undefined;
    if (showExpiry && !expiryDateValue) {
      expiryError = t('products.expiryDateRequired');
    } else if (
      showPackedOn &&
      showExpiry &&
      packedOnDateValue &&
      expiryDateValue &&
      expiryDate < packedOnDate
    ) {
      expiryError = t('products.expiryBeforePackedOn');
    } else {
      expiryError = undefined;
    }
    const datesAreValid = !packedOnError && !expiryError;
    return { packedOnError, expiryError, datesAreValid };
  }
  const { packedOnError, expiryError, datesAreValid } = validatePrintDates();
  function labelDetails() {
    const details = [
      showSku && variant?.sku ? t('products.barcodeSkuDetail', { value: variant.sku }) : '',
      showPackedOn && packedOnDateValue
        ? t('products.barcodePackedOnDetail', {
            value: dateFormatter.format(packedOnDateValue),
          })
        : '',
      showExpiry && expiryDateValue
        ? t('products.barcodeExpiryDetail', {
            value: dateFormatter.format(expiryDateValue),
          })
        : '',
    ].filter(Boolean);
    if (labelOptions.netWeight.trim())
      details.push(`${t('products.labelNetWeight')}: ${labelOptions.netWeight.trim()}`);
    if (labelOptions.batchNumber.trim())
      details.push(`${t('products.labelBatch')}: ${labelOptions.batchNumber.trim()}`);
    return details;
  }
  const details = labelDetails();
  const labelProps: BarcodeLabelProps = {
    qr: labelQr,
    format: labelFormat,
    qrLabel: t('products.labelQr'),
    barcode,
    productName,
    shopName,
    options: { showPrice, showShopName, showBarcodeNumber },
    sellingPriceLabel: formatCurrency(sellingPrice),
    mrpPriceLabel: formatCurrency(mrpPrice),
    showMrp: showPrice && showMrp && hasMrp && mrpPrice !== sellingPrice,
    variantLabel: showVariant ? variantLabel : '',
    details,
    storePackedItemLabel: t('products.storePackedItem'),
    mrpLabel: t('products.mrpShort'),
    barcodeAriaLabel: t('products.barcodeAriaLabel', { value: barcode }),
    demoMarker: isDemo ? 'DEMO — NOT A VALID BUSINESS DOCUMENT' : null,
  };
  const printPages = printJob
    ? paginateBarcodeCopies(
        printJob.copies,
        barcodeLabelLayout[printJob.labelProps.format ?? 'standard'].perPage
      )
    : [];

  useEffect(() => {
    setGenerated(null);
    setCopiesInput('1');
    setLabelPreset('CUSTOM');
    setDefaultsSaved(false);
    setLabelOptions(createDefaultLabelOptions());
    setPrintJob(null);
    setError('');
    return () => {
      generationRequest.current += 1;
    };
  }, [variant?.id]);

  useEffect(() => {
    if (!printJob) return;

    let disposed = false;
    const clearPrintJob = () => setPrintJob(null);
    const frame = window.requestAnimationFrame(() => {
      if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios') {
        void (async () => {
          try {
            const { renderBarcodeLabelPdf } = await import('./barcodeLabelPdf');
            const blob = await renderBarcodeLabelPdf(printJob.labelProps, printJob.copies);
            if (disposed) return;
            const { printNativePdf } = await import('../invoices/receipt/nativePrintAdapter');
            await printNativePdf(blob, t('products.barcodeLabelTitle'));
          } catch {
            if (!disposed) setError(t('products.barcodePrintFailed'));
          } finally {
            if (!disposed) clearPrintJob();
          }
        })();
      } else window.print();
    });
    window.addEventListener('afterprint', clearPrintJob, { once: true });

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frame);
      window.removeEventListener('afterprint', clearPrintJob);
    };
  }, [printJob, t]);

  const handleGenerate = async () => {
    if (!variant) return;
    const requestId = ++generationRequest.current;
    setError('');
    try {
      const response = await generateBarcode({ variantId: variant.id }).unwrap();
      if (requestId === generationRequest.current) setGenerated(response.data);
    } catch (cause) {
      if (requestId === generationRequest.current) {
        setError(apiErrorMessage(cause, t('products.barcodeGenerateFailed')));
      }
    }
  };

  const cancelPendingWork = () => {
    generationRequest.current += 1;
    setPrintJob(null);
  };

  const handleDismiss = () => {
    cancelPendingWork();
    onDismiss();
  };

  const handlePrint = () => {
    if (!copiesAreValid || !datesAreValid || qrInvalid) return;
    setPrintJob({ copies, labelProps });
  };

  const renderCopyControl = () => (
    <IonItem lines="full">
      <IonLabel position="stacked">{t('products.labelCopies')}</IonLabel>
      <div className="w-full">
        <FieldFeedback
          error={
            !copiesAreValid
              ? t('products.barcodeCopiesRange', { max: MAX_LABEL_COPIES })
              : undefined
          }
        >
          <IonInput
            aria-label={t('products.labelCopies')}
            type="number"
            min="1"
            max={String(MAX_LABEL_COPIES)}
            value={copiesInput}
            onIonInput={(event) => setCopiesInput(event.detail.value ?? '')}
          />
        </FieldFeedback>
      </div>
    </IonItem>
  );

  const renderPackagingFields = () => (
    <div className="barcode-extra-fields">
      <label>
        {t('products.labelPreset')}
        <SelectionControl
          value={labelPreset}
          onChange={(event) => {
            setLabelPreset(event.target.value);
            applyPreset(event.target.value);
          }}
        >
          <option value="CUSTOM" disabled>
            {t('products.presetCustom')}
          </option>
          <option value="STANDARD">{t('products.presetStandard')}</option>
          <option value="LOOSE">{t('products.presetLoose')}</option>
          <option value="PACKED">{t('products.presetPacked')}</option>
        </SelectionControl>
      </label>
      <label>
        {t('products.labelNetWeight')}
        <input
          maxLength={16}
          value={labelOptions.netWeight}
          onChange={(event) => updateLabelOption('netWeight', event.target.value)}
        />
      </label>
      <label>
        {t('products.labelBatch')}
        <input
          maxLength={24}
          value={labelOptions.batchNumber}
          onChange={(event) => updateLabelOption('batchNumber', event.target.value)}
        />
      </label>
      <label>
        {t('products.labelQrLink')}
        <FieldFeedback error={qrInvalid ? t('products.labelQrInvalid') : undefined}>
          <input
            type="url"
            maxLength={180}
            value={labelOptions.qrUrl}
            onChange={(event) => updateLabelOption('qrUrl', event.target.value)}
          />
        </FieldFeedback>
      </label>
      <button
        type="button"
        className="barcode-save-defaults"
        onClick={() => {
          try {
            localStorage.setItem(
              LABEL_DEFAULTS_KEY,
              JSON.stringify(
                Object.fromEntries(savedToggleKeys.map((key) => [key, labelOptions[key]]))
              )
            );
            setDefaultsSaved(true);
          } catch {
            setError(t('products.labelDefaultsFailed'));
          }
        }}
      >
        {t('products.saveLabelDefaults')}
      </button>
      {defaultsSaved && <p role="status">{t('products.labelDefaultsSaved')}</p>}
      <p>
        {t('products.labelSizeInfo', {
          width: 58,
          height: layout.heightMm,
          count: labelsPerPage,
        })}
      </p>
    </div>
  );

  return (
    <IonModal
      isOpen={isOpen}
      onWillDismiss={cancelPendingWork}
      onDidDismiss={handleDismiss}
      className="product-barcode-modal"
    >
      <IonHeader>
        <IonToolbar>
          <IonTitle>{t('products.barcodeLabelTitle')}</IonTitle>
          <IonButtons slot="end">
            <IonButton onClick={handleDismiss} aria-label={t('common.close')}>
              <IonIcon icon={close} />
            </IonButton>
          </IonButtons>
        </IonToolbar>
      </IonHeader>
      <IonContent>
        <div className="barcode-label-workspace">
          <section className="barcode-label-settings">
            <div className="barcode-label-heading">
              <IonIcon icon={barcodeOutline} />
              <div>
                <strong>{productName}</strong>
                <p>{variantLabel || t('products.defaultVariant')}</p>
              </div>
            </div>

            {renderCopyControl()}
            {copiesAreValid && (
              <IonNote>{t('products.barcodePageEstimate', { count: pageCount })}</IonNote>
            )}
            {copies > LARGE_PRINT_JOB_THRESHOLD && (
              <IonNote color="warning">{t('products.barcodeLargePrintWarning')}</IonNote>
            )}

            <strong className="barcode-label-section-title">{t('products.labelContent')}</strong>
            <IonItem lines="full">
              <IonToggle
                checked={showShopName}
                onIonChange={(event) => updateLabelOption('showShopName', event.detail.checked)}
              >
                {t('products.showShopNameOnLabel')}
              </IonToggle>
            </IonItem>
            <IonItem lines="full">
              <IonToggle
                checked={showPrice}
                onIonChange={(event) => updateLabelOption('showPrice', event.detail.checked)}
              >
                {t('products.showPriceOnLabel')}
              </IonToggle>
            </IonItem>
            <IonItem lines="full">
              <IonToggle
                checked={showMrp}
                disabled={!showPrice || !hasMrp}
                onIonChange={(event) => updateLabelOption('showMrp', event.detail.checked)}
              >
                {t('products.showMrpOnLabel')}
              </IonToggle>
            </IonItem>
            <IonItem lines="full">
              <IonToggle
                checked={showVariant}
                onIonChange={(event) => updateLabelOption('showVariant', event.detail.checked)}
              >
                {t('products.showVariantOnLabel')}
              </IonToggle>
            </IonItem>
            <IonItem lines="full">
              <IonToggle
                checked={showSku}
                disabled={!variant?.sku}
                onIonChange={(event) => updateLabelOption('showSku', event.detail.checked)}
              >
                {t('products.showSkuOnLabel')}
              </IonToggle>
            </IonItem>
            <IonItem lines="full">
              <IonToggle
                checked={showBarcodeNumber}
                onIonChange={(event) =>
                  updateLabelOption('showBarcodeNumber', event.detail.checked)
                }
              >
                {t('products.showBarcodeNumberOnLabel')}
              </IonToggle>
            </IonItem>
            <IonItem lines="full">
              <IonToggle
                checked={showPackedOn}
                onIonChange={(event) => updateLabelOption('showPackedOn', event.detail.checked)}
              >
                {t('products.showPackedOnLabel')}
              </IonToggle>
            </IonItem>
            {showPackedOn && (
              <IonItem lines="full">
                <IonLabel position="stacked">{t('products.packedOnDate')}</IonLabel>
                <div className="w-full">
                  <FieldFeedback error={packedOnError}>
                    <IonInput
                      aria-label={t('products.packedOnDate')}
                      type="date"
                      max={MAX_LABEL_DATE}
                      value={packedOnDate}
                      onIonInput={(event) =>
                        updateLabelOption('packedOnDate', event.detail.value ?? '')
                      }
                    />
                  </FieldFeedback>
                </div>
              </IonItem>
            )}
            <IonItem lines="full">
              <IonToggle
                checked={showExpiry}
                onIonChange={(event) => updateLabelOption('showExpiry', event.detail.checked)}
              >
                {t('products.showExpiryOnLabel')}
              </IonToggle>
            </IonItem>
            {showExpiry && (
              <IonItem lines="full">
                <IonLabel position="stacked">{t('products.expiryDate')}</IonLabel>
                <div className="w-full">
                  <FieldFeedback error={expiryError}>
                    <IonInput
                      aria-label={t('products.expiryDate')}
                      type="date"
                      min={showPackedOn ? packedOnDate : undefined}
                      max={MAX_LABEL_DATE}
                      value={expiryDate}
                      onIonInput={(event) =>
                        updateLabelOption('expiryDate', event.detail.value ?? '')
                      }
                    />
                  </FieldFeedback>
                </div>
              </IonItem>
            )}
            {renderPackagingFields()}
            <IonNote>{t('products.barcodePriceNote')}</IonNote>

            {error && (
              <p className="barcode-label-error" role="alert">
                {error}
              </p>
            )}

            {!barcode ? (
              <IonButton expand="block" onClick={handleGenerate} disabled={isLoading}>
                <IonIcon slot="start" icon={barcodeOutline} />
                {isLoading ? t('common.loading') : t('products.generateBarcode')}
              </IonButton>
            ) : (
              <IonButton
                expand="block"
                onClick={handlePrint}
                disabled={!copiesAreValid || !datesAreValid || qrInvalid}
              >
                <IonIcon slot="start" icon={printOutline} />
                {t('products.printBarcodeLabels', { count: copies })}
              </IonButton>
            )}
          </section>

          <section className="barcode-label-preview" aria-label={t('products.labelPreview')}>
            <span>{t('products.labelPreview')}</span>
            {barcode ? (
              <BarcodeLabel {...labelProps} />
            ) : (
              <div className="barcode-label-empty">
                <IonIcon icon={barcodeOutline} />
                <p>{t('products.generateBarcodeHint')}</p>
              </div>
            )}
          </section>
        </div>
      </IonContent>

      {printJob &&
        createPortal(
          <div className="barcode-print-sheet" aria-hidden="true">
            {printPages.map((page, pageIndex) => (
              <section
                className={`barcode-print-page barcode-print-page--${printJob.labelProps.format || 'standard'}`}
                key={pageIndex}
              >
                {page.map((index) => (
                  <BarcodeLabel key={index} {...printJob.labelProps} />
                ))}
              </section>
            ))}
          </div>,
          document.body
        )}
    </IonModal>
  );
};
