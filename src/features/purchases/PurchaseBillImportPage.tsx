import { useDisclosureFocus } from '@components/useDisclosureFocus';
import { FieldFeedback } from '@components/FieldFeedback';
import { fieldError } from '@core/services/fieldErrors';
import { SearchableSelect } from '@components/SearchableSelect';
import { useDebouncedValue } from '@hooks/useDebouncedValue';
import { SelectionControl, SelectionOption } from '@components/SelectionControl';
import { FoodLicenceSelector } from '../food-licences/FoodLicenceSelector';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  IonBadge,
  IonButton,
  IonContent,
  IonIcon,
  IonPage,
  IonProgressBar,
  IonSpinner,
} from '@ionic/react';
import {
  addCircleOutline,
  cameraOutline,
  checkmarkCircleOutline,
  cloudUploadOutline,
  trashOutline,
} from 'ionicons/icons';
import { useHistory } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Navbar } from '@components/Navbar';
import { ROUTES } from '@core/constants';
import {
  GST_RATE_QUICK_PICKS,
  optionalGstRateIsValid,
  optionalHsnCodeIsSupported,
} from '@core/constants/gstMasterData';
import {
  type PurchaseImportDraft,
  type ConfirmPurchaseImportInput,
  type PurchaseImportLine,
  useConfirmPurchaseImportMutation,
  useExtractPurchaseBillMutation,
  useGetPurchaseImportDraftQuery,
} from '@core/api/purchaseImportApi';
import { useGetSupplierByIdQuery, useGetSuppliersQuery } from '@core/api/supplierApi';
import { useGetFirmsQuery } from '@core/api/firmApi';
import { useSearchVariantsQuery } from '@core/api/productApi';
import { apiErrorMessage } from '@core/services/notificationService';
import { formatCurrency } from '@utils/helpers';
import { attemptPurchaseBillImageOcr, type PurchaseBillOcrProgress } from './purchaseBillOcr';
import { reconcilePurchaseFirmId } from './purchaseFirmSelection';
import { useAppSelector } from '@core/hooks';
import { selectCommercialAccess, selectCurrentUser } from '@core/auth/authSlice';
import { canUseCommercialFeature } from '@core/commercial/commercialAccess';
import { calculatePurchaseImportTotals } from './purchaseImportCalculation';
import { addCalendarDays, canReceiveExpiryDate, kolkataCalendarDate } from './purchaseExpiryDates';
import './PurchaseBillImportPage.css';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ACCEPTED_FILE_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

function validateImportFile(file: File) {
  if (!ACCEPTED_FILE_TYPES.has(file.type)) return 'purchaseImport.unsupportedFile';
  if (file.size > MAX_FILE_BYTES) return 'purchaseImport.fileTooLarge';
  return undefined;
}

type ImportPaymentMode = NonNullable<ConfirmPurchaseImportInput['payment_mode']>;

type EditableDraft = PurchaseImportDraft & { items: PurchaseImportLine[] };

interface PurchaseImportRecoveryState {
  version: 1;
  draft: EditableDraft;
  selectedSupplierId: string;
  selectedFirmId: string;
  foodLicenceId?: string;
  firmWasOverridden: boolean;
  pricesIncludeTax: boolean;
  paymentAmount: string;
  paymentMode: ImportPaymentMode;
}

const PURCHASE_IMPORT_RECOVERY_PREFIX = 'kirana.purchase-import-draft';

const normalizeDraft = (draft: PurchaseImportDraft): EditableDraft => ({
  ...draft,
  warnings: draft.warnings ?? [],
  items: draft.items.map((item) => ({
    ...item,
    purchaseMode: item.purchaseMode ?? 'UNIT',
    purchaseUnitLabel: item.purchaseUnitLabel ?? 'Box',
    unitsPerPurchaseUnit: item.unitsPerPurchaseUnit ?? 20,
  })),
});

const readRecoveryState = (key: string | null): PurchaseImportRecoveryState | null => {
  if (!key) return null;
  try {
    const stored = sessionStorage.getItem(key);
    if (!stored) return null;
    const parsed = JSON.parse(stored) as PurchaseImportRecoveryState;
    return parsed.version === 1 &&
      typeof parsed.draft?.draftId === 'string' &&
      Array.isArray(parsed.draft.items)
      ? parsed
      : null;
  } catch {
    return null;
  }
};

const writeRecoveryState = (key: string | null, state: PurchaseImportRecoveryState) => {
  if (!key) return;
  try {
    sessionStorage.setItem(key, JSON.stringify(state));
  } catch {
    // URL + server draft recovery remains available when browser storage is unavailable.
  }
};

const removeRecoveryState = (key: string | null) => {
  if (!key) return;
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Browser storage may be unavailable; route recovery is still cleared below.
  }
};

const draftIdFromLocation = () => {
  if (typeof window === 'undefined') return '';
  return new URLSearchParams(window.location.search).get('draftId')?.trim() ?? '';
};

function usePurchaseImportSuppliers(selectedSupplierId: string, enabled: boolean) {
  const [supplierSearch, setSupplierSearch] = useState('');
  const supplierQuery = useDebouncedValue(supplierSearch.trim(), 200);
  const directory = useGetSuppliersQuery(
    {
      limit: 50,
      isActive: true,
      search: supplierQuery || undefined,
    },
    { skip: !enabled }
  );
  const suppliers = directory.currentData?.data ?? [];
  const listedSupplier = suppliers.find((supplier) => supplier.id === selectedSupplierId);
  const supplierRecord = useGetSupplierByIdQuery(selectedSupplierId, {
    skip: !enabled || !selectedSupplierId || Boolean(listedSupplier),
  });
  const selectedSupplier = listedSupplier ?? supplierRecord.currentData?.data;
  const retrySupplier = directory.isError ? directory.refetch : supplierRecord.refetch;
  const supplierFailed = directory.isError || (!listedSupplier && supplierRecord.isError);
  const options = suppliers.map((supplier) => ({
    value: supplier.id,
    label: [supplier.name, supplier.phone].filter(Boolean).join(' · '),
  }));
  if (!listedSupplier && selectedSupplier?.is_active) {
    options.push({ value: selectedSupplier.id, label: selectedSupplier.name });
  }
  return { selectedSupplier, options, setSupplierSearch, retrySupplier, supplierFailed };
}

function PurchaseImportWorkspace({
  currentUser,
  recoveryStorageKey,
}: Readonly<{
  currentUser: ReturnType<typeof selectCurrentUser>;
  recoveryStorageKey: string | null;
}>) {
  const { t } = useTranslation();
  const history = useHistory();
  const commercialAccess = useAppSelector(selectCommercialAccess);
  const initialRecovery = useMemo(
    () => readRecoveryState(recoveryStorageKey),
    [recoveryStorageKey]
  );
  const initialRecoveryDraftId = draftIdFromLocation() || initialRecovery?.draft.draftId || '';
  const canTrackExpiry = canUseCommercialFeature(
    currentUser?.roles ?? [],
    commercialAccess,
    'EXPIRY_TRACKING'
  );
  const cameraInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const ocrController = useRef<AbortController | null>(null);
  const manualLineSequence = useRef(0);
  const [extractBill, { isLoading: isExtracting }] = useExtractPurchaseBillMutation();
  const uploadGeneration = useRef(0);
  const activeUpload = useRef<ReturnType<typeof extractBill> | null>(null);
  function cancelPreviousUpload() {
    uploadGeneration.current++;
    ocrController.current?.abort();
    ocrController.current = null;
    activeUpload.current?.abort?.();
    activeUpload.current = null;
  }
  useEffect(() => cancelPreviousUpload, [recoveryStorageKey]);
  const [confirmImport, { isLoading: isConfirming, error: confirmImportError }] =
    useConfirmPurchaseImportMutation();
  const [recoveryDraftId, setRecoveryDraftId] = useState(initialRecoveryDraftId);
  const [shouldHydrateRecovery, setShouldHydrateRecovery] = useState(
    Boolean(initialRecoveryDraftId)
  );
  const {
    currentData: recoveryResponse,
    isFetching: isRecovering,
    isError: recoveryFailed,
  } = useGetPurchaseImportDraftQuery(recoveryDraftId, {
    skip: !shouldHydrateRecovery || !recoveryDraftId,
  });
  const { data: firmsResponse } = useGetFirmsQuery({ active: true });
  const firms = useMemo(() => firmsResponse?.data.firms ?? [], [firmsResponse?.data.firms]);
  const [draft, setDraft] = useState<EditableDraft | null>(null);
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const { selectedSupplier, options, setSupplierSearch, retrySupplier, supplierFailed } =
    usePurchaseImportSuppliers(selectedSupplierId, Boolean(draft));
  const [selectedFirmId, setSelectedFirmId] = useState('');
  const [foodLicenceId, setFoodLicenceId] = useState('');
  const recoveredLicenceFirm = useRef<string | null>(null);
  useEffect(() => {
    if (recoveredLicenceFirm.current === selectedFirmId) {
      recoveredLicenceFirm.current = null;
      return;
    }
    setFoodLicenceId('');
  }, [selectedFirmId]);
  const [firmWasOverridden, setFirmWasOverridden] = useState(false);
  const [pricesIncludeTax, setPricesIncludeTax] = useState(true);
  const [confirmedMismatch, setConfirmedMismatch] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState('0');
  const [paymentMode, setPaymentMode] = useState<ImportPaymentMode>('CASH');
  const mappingFocus = useDisclosureFocus();
  const [mappingLineId, setMappingLineId] = useState<string | null>(null);
  const [mappingSearch, setMappingSearch] = useState('');
  const search = mappingSearch.trim();
  const { currentData: variantResults, isFetching: isSearching } = useSearchVariantsQuery(
    { search },
    { skip: !mappingLineId || search.length < 2 }
  );
  const [error, setError] = useState('');
  const [confirmedReview, setConfirmedReview] = useState(false);
  const [ocrProgress, setOcrProgress] = useState<PurchaseBillOcrProgress | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState<'RECOVERED' | 'CONFIRMED' | null>(null);

  const calculated = useMemo(() => {
    return calculatePurchaseImportTotals(draft?.items ?? [], pricesIncludeTax);
  }, [draft?.items, pricesIncludeTax]);
  const amount = calculated.total;
  const extractedTotal = draft?.totalAmount;
  const materialMismatch =
    typeof extractedTotal === 'number' &&
    Math.abs(extractedTotal - calculated.total) > Math.max(1, extractedTotal * 0.01);

  useEffect(() => {
    if (
      !selectedSupplier?.is_active ||
      firms.length === 0 ||
      (draft?.status === 'CONFIRMED' && selectedFirmId)
    )
      return;
    setSelectedFirmId((currentFirmId) =>
      reconcilePurchaseFirmId(selectedSupplier, firms, currentFirmId, firmWasOverridden)
    );
  }, [firmWasOverridden, firms, selectedSupplier, draft?.status, selectedFirmId]);

  useEffect(() => {
    if (!shouldHydrateRecovery || !recoveryResponse?.data) return;
    const serverDraft = recoveryResponse.data;
    const saved = initialRecovery?.draft.draftId === serverDraft.draftId ? initialRecovery : null;
    const recoveredDraft = normalizeDraft(saved?.draft ?? serverDraft);
    setDraft({
      ...recoveredDraft,
      status: serverDraft.status,
      warnings: Array.from(
        new Set([...(serverDraft.warnings ?? []), ...(recoveredDraft.warnings ?? [])])
      ),
    });
    setSelectedSupplierId(saved?.selectedSupplierId || recoveredDraft.supplier?.id || '');
    recoveredLicenceFirm.current = saved?.selectedFirmId ?? null;
    setSelectedFirmId(saved?.selectedFirmId ?? '');
    setFoodLicenceId(saved?.foodLicenceId ?? '');
    setFirmWasOverridden(saved?.firmWasOverridden ?? false);
    setPricesIncludeTax(saved?.pricesIncludeTax ?? true);
    setPaymentAmount(saved?.paymentAmount ?? '0');
    setPaymentMode(saved?.paymentMode ?? 'CASH');
    setConfirmedReview(false);
    setConfirmedMismatch(false);
    setError('');
    setRecoveryNotice(serverDraft.status === 'CONFIRMED' ? 'CONFIRMED' : 'RECOVERED');
    setShouldHydrateRecovery(false);
  }, [initialRecovery, recoveryResponse?.data, shouldHydrateRecovery]);

  useEffect(() => {
    if (!shouldHydrateRecovery || !recoveryFailed) return;
    setError(t('purchaseImport.recoveryFailed'));
    setShouldHydrateRecovery(false);
  }, [recoveryFailed, shouldHydrateRecovery, t]);

  useEffect(() => {
    if (!draft || !recoveryStorageKey) return;
    const recoveryState: PurchaseImportRecoveryState = {
      version: 1,
      draft,
      selectedSupplierId,
      selectedFirmId,
      foodLicenceId,
      firmWasOverridden,
      pricesIncludeTax,
      paymentAmount,
      paymentMode,
    };
    writeRecoveryState(recoveryStorageKey, recoveryState);
  }, [
    draft,
    firmWasOverridden,
    paymentAmount,
    paymentMode,
    pricesIncludeTax,
    recoveryStorageKey,
    selectedFirmId,
    foodLicenceId,
    selectedSupplierId,
  ]);

  useEffect(() => {
    if (!draft?.draftId) return;
    const search = new URLSearchParams(window.location.search);
    if (search.get('draftId') === draft.draftId) return;
    search.set('draftId', draft.draftId);
    history.replace(`${ROUTES.PURCHASE_IMPORT}?${search.toString()}`);
  }, [draft?.draftId, history]);

  const clearRecovery = () => {
    cancelPreviousUpload();
    removeRecoveryState(recoveryStorageKey);
    setDraft(null);
    setFoodLicenceId('');
    setRecoveryDraftId('');
    setShouldHydrateRecovery(false);
    setRecoveryNotice(null);
    setError('');
    setConfirmedReview(false);
    setConfirmedMismatch(false);
    history.replace(ROUTES.PURCHASE_IMPORT);
  };

  const updateDraft = (patch: Partial<EditableDraft>) => {
    setDraft((current) => (current ? { ...current, ...patch } : current));
    setConfirmedReview(false);
    setConfirmedMismatch(false);
  };

  const updateLine = (lineId: string, patch: Partial<PurchaseImportLine>) => {
    setDraft((current) =>
      current
        ? {
            ...current,
            items: current.items.map((item) =>
              item.lineId === lineId ? { ...item, ...patch } : item
            ),
          }
        : current
    );
    setConfirmedReview(false);
    setConfirmedMismatch(false);
  };

  const addLine = (event: React.MouseEvent<HTMLIonButtonElement>) => {
    mappingFocus.remember(event.currentTarget);
    const lineId = `manual-${Date.now()}-${manualLineSequence.current++}`;
    setDraft((current) =>
      current
        ? {
            ...current,
            items: [
              ...current.items,
              {
                lineId,
                productName: '',
                quantity: 1,
                unitPrice: 0,
                purchaseMode: 'UNIT',
                purchaseUnitLabel: 'Box',
                unitsPerPurchaseUnit: 20,
              },
            ],
          }
        : current
    );
    setMappingLineId(lineId);
    setMappingSearch('');
    setConfirmedReview(false);
    setConfirmedMismatch(false);
  };

  const removeLine = (lineId: string) => {
    setDraft((current) =>
      current
        ? { ...current, items: current.items.filter((item) => item.lineId !== lineId) }
        : current
    );
    if (mappingLineId === lineId) {
      setMappingLineId(null);
      setMappingSearch('');
    }
    setConfirmedReview(false);
    setConfirmedMismatch(false);
  };

  async function readImage(
    file: File,
    isCurrent: () => boolean
  ): Promise<
    | {
        extractedText?: string;
        ocrConfidence?: number;
        localWarning?: string;
      }
    | undefined
  > {
    const controller = new AbortController();
    ocrController.current = controller;
    setOcrProgress({ status: 'loading', progress: 0 });
    try {
      const result = await attemptPurchaseBillImageOcr(file, {
        signal: controller.signal,
        onProgress: (progress) => {
          if (isCurrent()) setOcrProgress(progress);
        },
      });
      if (!isCurrent()) return;
      if (result.status === 'CANCELLED') {
        setError(t('purchaseImport.ocrCancelled'));
        return;
      }
      if (result.status === 'TEXT')
        return { extractedText: result.text, ocrConfidence: result.confidence };
      return {
        localWarning: t(
          result.status === 'NO_TEXT' ? 'purchaseImport.ocrNoText' : 'purchaseImport.ocrUnavailable'
        ),
      };
    } finally {
      if (isCurrent()) {
        ocrController.current = null;
        setOcrProgress(null);
      }
    }
  }

  const selectFile = async (file?: File) => {
    if (!file) return;
    cancelPreviousUpload();
    const generation = uploadGeneration.current;
    const isCurrent = () => generation === uploadGeneration.current;
    setOcrProgress(null);
    setError('');
    const invalidFile = validateImportFile(file);
    if (invalidFile) {
      setError(t(invalidFile));
      return;
    }

    try {
      const ocr = file.type.startsWith('image/') ? await readImage(file, isCurrent) : {};
      if (!ocr || !isCurrent()) return;
      const { extractedText, ocrConfidence, localWarning } = ocr;
      const upload = extractBill({
        document: file,
        ...(extractedText
          ? {
              extractedText,
              extractionSource: 'CLIENT_EXTRACTED_TEXT' as const,
              ocrConfidence,
            }
          : {}),
      });
      activeUpload.current = upload;
      const response = await upload.unwrap();
      if (!isCurrent()) return;
      activeUpload.current = null;
      const extracted = response.data;
      const editableDraft = normalizeDraft({
        ...extracted,
        warnings: localWarning ? [localWarning, ...extracted.warnings] : extracted.warnings,
      });
      setDraft(editableDraft);
      setFoodLicenceId('');
      setRecoveryDraftId(extracted.draftId);
      setShouldHydrateRecovery(false);
      setRecoveryNotice(null);
      setSelectedSupplierId(extracted.supplier?.id ?? '');
      setSelectedFirmId('');
      setSupplierSearch('');
      setFirmWasOverridden(false);
      setPricesIncludeTax(true);
      setConfirmedMismatch(false);
      setPaymentAmount('0');
      setConfirmedReview(false);
    } catch (cause) {
      if (isCurrent()) {
        activeUpload.current = null;
        setError(apiErrorMessage(cause, t('purchaseImport.extractFailed'), true));
      }
    }
  };

  const beginMapping = (line: PurchaseImportLine, trigger: HTMLElement) => {
    mappingFocus.remember(trigger);
    const query = line.productName || line.rawText || '';
    setMappingLineId(line.lineId);
    setMappingSearch(query);
  };

  const validItems =
    draft?.items.length &&
    draft.items.every(
      (item) =>
        Number(item.variantId) > 0 &&
        Number.isInteger(item.quantity) &&
        item.quantity > 0 &&
        Number.isFinite(item.unitPrice) &&
        item.unitPrice > 0 &&
        optionalGstRateIsValid(item.gstRate) &&
        optionalHsnCodeIsSupported(item.hsnCode) &&
        (item.purchaseMode !== 'PACK' ||
          (Boolean(item.purchaseUnitLabel?.trim()) &&
            Number.isInteger(item.unitsPerPurchaseUnit) &&
            Number(item.unitsPerPurchaseUnit) >= 2)) &&
        (!canTrackExpiry ||
          ((!item.manufacturingDate ||
            !item.expiryDate ||
            item.manufacturingDate <= item.expiryDate) &&
            canReceiveExpiryDate(item.expiryDate ?? '')))
    );
  const canConfirm = Boolean(
    draft &&
    validItems &&
    (selectedSupplier?.is_active || (draft.status === 'CONFIRMED' && selectedSupplierId)) &&
    selectedFirmId &&
    draft.invoiceNumber?.trim() &&
    draft.invoiceDate &&
    confirmedReview &&
    (!materialMismatch || confirmedMismatch) &&
    Number(paymentAmount || 0) >= 0 &&
    Number(paymentAmount || 0) <= calculated.total &&
    !isConfirming
  );

  const confirm = async () => {
    if (!draft || !canConfirm) return;
    const submittedGeneration = uploadGeneration.current;
    setError('');
    try {
      const response = await confirmImport({
        draftId: draft.draftId,
        supplier_id: Number(selectedSupplierId),
        firm_id: Number(selectedFirmId),
        food_licence_id: foodLicenceId || undefined,
        invoice_number: draft.invoiceNumber?.trim() ?? '',
        invoice_date: draft.invoiceDate ?? '',
        items: draft.items.map((item) => ({
          variant_id: Number(item.variantId),
          quantity: Number(item.quantity),
          unit_price: Number(item.unitPrice),
          ...(typeof item.gstRate === 'number' ? { gst_rate: item.gstRate } : {}),
          ...(item.hsnCode?.trim() ? { hsn_code: item.hsnCode.trim() } : {}),
          ...(item.purchaseMode === 'PACK'
            ? {
                units_per_purchase_unit: Number(item.unitsPerPurchaseUnit),
                purchase_unit_label: item.purchaseUnitLabel?.trim() ?? '',
              }
            : {}),
          ...(canTrackExpiry && item.batchNumber?.trim()
            ? { batch_number: item.batchNumber.trim() }
            : {}),
          ...(canTrackExpiry && item.manufacturingDate
            ? { manufacturing_date: item.manufacturingDate }
            : {}),
          ...(canTrackExpiry && item.expiryDate ? { expiry_date: item.expiryDate } : {}),
        })),
        payment_amount: Math.max(0, Number(paymentAmount) || 0),
        payment_mode: paymentMode,
        prices_include_tax: pricesIncludeTax,
        acknowledge_total_mismatch: confirmedMismatch,
      }).unwrap();
      if (submittedGeneration !== uploadGeneration.current) return;
      removeRecoveryState(recoveryStorageKey);
      history.replace(`/purchases/${response.data.purchase.id}`);
    } catch (cause) {
      if (submittedGeneration !== uploadGeneration.current) return;
      setRecoveryNotice('CONFIRMED');
      setError(apiErrorMessage(cause, t('purchaseImport.confirmFailed'), true));
    }
  };

  return (
    <IonPage>
      <Navbar title={t('purchaseImport.title')} backHref={ROUTES.PURCHASES} />
      <IonContent>
        <main className="workspace-page purchase-import-page">
          <header className="workspace-header">
            <div>
              <h1>{t('purchaseImport.title')}</h1>
              <p>{t('purchaseImport.subtitle')}</p>
            </div>
          </header>

          {!draft && !isRecovering && (
            <section className="workspace-record purchase-import-upload">
              <IonIcon icon={cloudUploadOutline} />
              <h2>{t('purchaseImport.uploadHeading')}</h2>
              <p>{t('purchaseImport.uploadHint')}</p>
              <div className="purchase-import-upload__actions">
                <IonButton onClick={() => cameraInput.current?.click()}>
                  <IonIcon slot="start" icon={cameraOutline} />
                  {t('purchaseImport.takePhoto')}
                </IonButton>
                <IonButton fill="outline" onClick={() => fileInput.current?.click()}>
                  <IonIcon slot="start" icon={cloudUploadOutline} />
                  {t('purchaseImport.chooseFile')}
                </IonButton>
              </div>
              <input
                ref={cameraInput}
                hidden
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(event) => void selectFile(event.target.files?.[0])}
              />
              <input
                ref={fileInput}
                hidden
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                onChange={(event) => void selectFile(event.target.files?.[0])}
              />
              {(isExtracting || ocrProgress) && (
                <div className="purchase-import-progress" role="status">
                  <IonProgressBar
                    type={ocrProgress ? 'determinate' : 'indeterminate'}
                    value={ocrProgress?.progress}
                  />
                  <p>
                    {ocrProgress
                      ? t('purchaseImport.ocrProgress', {
                          count: Math.round(ocrProgress.progress * 100),
                        })
                      : t('purchaseImport.extracting')}
                  </p>
                  {ocrProgress && (
                    <IonButton
                      size="small"
                      fill="clear"
                      color="danger"
                      onClick={() => ocrController.current?.abort()}
                    >
                      {t('common.cancel')}
                    </IonButton>
                  )}
                </div>
              )}
            </section>
          )}

          {isRecovering && (
            <section className="workspace-record purchase-import-progress" role="status">
              <IonSpinner />
              <p>{t('purchaseImport.recovering')}</p>
            </section>
          )}

          {error && (
            <div className="workspace-state purchase-import-error" role="alert">
              <span>{error}</span>
              {!draft && recoveryDraftId && (
                <IonButton size="small" fill="outline" onClick={clearRecovery}>
                  {t('purchaseImport.discardRecovery')}
                </IonButton>
              )}
            </div>
          )}

          {draft && (
            <>
              {recoveryNotice && (
                <section className="purchase-import-warnings" role="status">
                  <strong>
                    {t(
                      recoveryNotice === 'CONFIRMED'
                        ? 'purchaseImport.confirmRetryHeading'
                        : 'purchaseImport.recoveredHeading'
                    )}
                  </strong>
                  <p>
                    {t(
                      recoveryNotice === 'CONFIRMED'
                        ? 'purchaseImport.confirmRetryHint'
                        : 'purchaseImport.recoveredReview'
                    )}
                  </p>
                  <IonButton size="small" fill="outline" onClick={clearRecovery}>
                    {t('purchaseImport.discardRecovery')}
                  </IonButton>
                </section>
              )}
              <section className="workspace-record purchase-import-review-heading">
                <div>
                  <h2>{t('purchaseImport.reviewHeading')}</h2>
                  <p>{t('purchaseImport.reviewHint')}</p>
                </div>
                <IonBadge color={draft.status === 'READY' ? 'success' : 'warning'}>
                  {t(`purchaseImport.status.${draft.status}`)}
                </IonBadge>
              </section>

              {draft.warnings.length > 0 && (
                <section className="purchase-import-warnings" role="status">
                  <strong>{t('purchaseImport.checkWarnings')}</strong>
                  <ul>
                    {draft.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </section>
              )}

              <section className="workspace-record purchase-import-metadata">
                <div>
                  <SearchableSelect
                    label={t('purchases.selectSupplierTitle')}
                    error={fieldError(confirmImportError, 'supplier_id')}
                    value={selectedSupplierId}
                    placeholder={t('suppliers.searchSuppliers')}
                    options={options}
                    onSearch={setSupplierSearch}
                    onChange={(supplierId) => {
                      setSelectedSupplierId(supplierId);
                      setFirmWasOverridden(false);
                      setConfirmedReview(false);
                      setConfirmedMismatch(false);
                    }}
                  />
                  {supplierFailed && (
                    <p role="alert">
                      {t('suppliers.loadError')}{' '}
                      <button type="button" onClick={() => void retrySupplier()}>
                        {t('common.retry')}
                      </button>
                    </p>
                  )}
                </div>
                <label>
                  <span>{t('purchases.purchaseFirm')}</span>
                  <SelectionControl
                    error={fieldError(confirmImportError, 'firm_id')}
                    value={selectedFirmId}
                    interface="popover"
                    onIonChange={(event) => {
                      setSelectedFirmId(event.detail.value);
                      setFirmWasOverridden(true);
                      setConfirmedReview(false);
                      setConfirmedMismatch(false);
                    }}
                  >
                    {firms.map((firm) => (
                      <SelectionOption key={firm.id} value={firm.id}>
                        {firm.display_name}
                      </SelectionOption>
                    ))}
                  </SelectionControl>
                </label>
                <label>
                  <span>{t('purchases.invoiceNumberLabel')}</span>
                  <FieldFeedback error={fieldError(confirmImportError, 'invoice_number')}>
                    <input
                      value={draft.invoiceNumber ?? ''}
                      onChange={(event) => updateDraft({ invoiceNumber: event.target.value })}
                    />
                  </FieldFeedback>
                </label>
                <label>
                  <span>{t('purchases.invoiceDateLabel')}</span>
                  <FieldFeedback error={fieldError(confirmImportError, 'invoice_date')}>
                    <input
                      type="date"
                      value={draft.invoiceDate ?? ''}
                      onChange={(event) => updateDraft({ invoiceDate: event.target.value })}
                    />
                  </FieldFeedback>
                </label>
                <label>
                  <span>{t('purchaseImport.taxTreatment')}</span>
                  <SelectionControl
                    error={fieldError(confirmImportError, 'prices_include_tax')}
                    value={pricesIncludeTax ? 'INCLUSIVE' : 'EXCLUSIVE'}
                    interface="popover"
                    onIonChange={(event) => {
                      setPricesIncludeTax(event.detail.value === 'INCLUSIVE');
                      setConfirmedReview(false);
                      setConfirmedMismatch(false);
                    }}
                  >
                    <SelectionOption value="INCLUSIVE">
                      {t('purchaseImport.taxInclusive')}
                    </SelectionOption>
                    <SelectionOption value="EXCLUSIVE">
                      {t('purchaseImport.taxExclusive')}
                    </SelectionOption>
                  </SelectionControl>
                </label>
              </section>

              <FoodLicenceSelector
                error={fieldError(confirmImportError, 'food_licence_id')}
                firmId={selectedFirmId}
                invoiceDate={draft.invoiceDate ?? ''}
                value={foodLicenceId}
                onChange={setFoodLicenceId}
              />
              <section className="purchase-import-lines">
                <div className="purchase-import-lines__toolbar">
                  <div>
                    <h2>{t('purchaseImport.itemsHeading')}</h2>
                    <p>{t('purchaseImport.itemsHint')}</p>
                  </div>
                  <IonButton fill="outline" onClick={addLine}>
                    <IonIcon slot="start" icon={addCircleOutline} />
                    {t('purchaseImport.addItem')}
                  </IonButton>
                </div>
                {draft.items.length === 0 && (
                  <div className="workspace-state purchase-import-lines__empty" role="status">
                    {t('purchaseImport.noItems')}
                  </div>
                )}
                {draft.items.map((item, index) => (
                  <article key={item.lineId} className="workspace-record purchase-import-line">
                    <div className="purchase-import-line__heading">
                      <div>
                        <span>{t('purchaseImport.line', { count: index + 1 })}</span>
                        <h3>
                          {item.productName || item.rawText || t('purchaseImport.unknownItem')}
                        </h3>
                      </div>
                      <div className="purchase-import-line__actions">
                        {typeof item.confidence === 'number' && (
                          <IonBadge color={item.confidence >= 0.8 ? 'success' : 'warning'}>
                            {t('purchaseImport.confidence', {
                              count: Math.round(item.confidence * 100),
                            })}
                          </IonBadge>
                        )}
                        <IonButton
                          color="danger"
                          fill="clear"
                          size="small"
                          onClick={() => removeLine(item.lineId)}
                        >
                          <IonIcon slot="start" icon={trashOutline} />
                          {t('purchaseImport.removeItem')}
                        </IonButton>
                      </div>
                    </div>

                    <div className="purchase-import-line__mapping">
                      <div>
                        <span>{t('purchaseImport.mappedProduct')}</span>
                        <strong>
                          {item.variantId
                            ? `${item.productName} · ${item.sku ?? ''}`
                            : t('purchaseImport.notMapped')}
                        </strong>
                      </div>
                      <IonButton
                        fill="outline"
                        size="small"
                        aria-expanded={mappingLineId === item.lineId}
                        onClick={(event) => beginMapping(item, event.currentTarget)}
                      >
                        {item.variantId
                          ? t('purchaseImport.changeMapping')
                          : t('purchaseImport.mapProduct')}
                      </IonButton>
                    </div>

                    {mappingLineId === item.lineId && (
                      <div data-disclosure-content className="purchase-import-search">
                        <input
                          ref={mappingFocus.enter}
                          aria-label={t('purchaseImport.searchProduct')}
                          onKeyDown={(event) => {
                            if (event.key === 'Escape') {
                              event.preventDefault();
                              setMappingLineId(null);
                              mappingFocus.restore();
                            }
                          }}
                          value={mappingSearch}
                          placeholder={t('purchaseImport.searchProduct')}
                          onChange={(event) => setMappingSearch(event.target.value)}
                        />
                        {isSearching ? (
                          <IonSpinner />
                        ) : (
                          <div className="purchase-import-search__results">
                            {(variantResults?.data ?? []).map((variant) => (
                              <button
                                key={variant.id}
                                type="button"
                                onClick={() => {
                                  updateLine(item.lineId, {
                                    variantId: variant.id,
                                    productName: variant.product_name ?? item.productName,
                                    sku: variant.sku,
                                    gstRate: variant.gst_percent ?? undefined,
                                    hsnCode: variant.hsn_code ?? undefined,
                                  });
                                  setMappingLineId(null);
                                  mappingFocus.restore();
                                }}
                              >
                                <strong>{variant.product_name}</strong>
                                <span>{variant.sku}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="purchase-import-line__fields">
                      <label>
                        <span>{t('expiry.quantity')}</span>
                        <FieldFeedback
                          error={fieldError(confirmImportError, `items.${index}.quantity`)}
                        >
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={item.quantity}
                            onChange={(event) =>
                              updateLine(item.lineId, { quantity: Number(event.target.value) })
                            }
                          />
                        </FieldFeedback>
                      </label>
                      <label>
                        <span>{t('purchaseImport.purchaseMode')}</span>
                        <SelectionControl
                          value={item.purchaseMode ?? 'UNIT'}
                          interface="popover"
                          onIonChange={(event) =>
                            updateLine(item.lineId, {
                              purchaseMode: event.detail.value as 'UNIT' | 'PACK',
                            })
                          }
                        >
                          <SelectionOption value="UNIT">
                            {t('purchaseImport.purchaseUnit')}
                          </SelectionOption>
                          <SelectionOption value="PACK">
                            {t('purchaseImport.purchasePack')}
                          </SelectionOption>
                        </SelectionControl>
                      </label>
                      {item.purchaseMode === 'PACK' && (
                        <>
                          <label>
                            <span>{t('purchaseImport.packLabel')}</span>
                            <FieldFeedback
                              error={fieldError(
                                confirmImportError,
                                `items.${index}.purchase_unit_label`
                              )}
                            >
                              <input
                                value={item.purchaseUnitLabel ?? ''}
                                maxLength={30}
                                onChange={(event) =>
                                  updateLine(item.lineId, {
                                    purchaseUnitLabel: event.target.value,
                                  })
                                }
                              />
                            </FieldFeedback>
                          </label>
                          <label>
                            <span>{t('purchaseImport.unitsPerPack')}</span>
                            <FieldFeedback
                              error={fieldError(
                                confirmImportError,
                                `items.${index}.units_per_purchase_unit`
                              )}
                            >
                              <input
                                type="number"
                                min="2"
                                step="1"
                                value={item.unitsPerPurchaseUnit ?? 20}
                                onChange={(event) =>
                                  updateLine(item.lineId, {
                                    unitsPerPurchaseUnit: Number(event.target.value),
                                  })
                                }
                              />
                            </FieldFeedback>
                            <small>
                              {t('purchaseImport.stockUnits', {
                                count:
                                  Number(item.quantity) * Number(item.unitsPerPurchaseUnit ?? 0),
                              })}
                            </small>
                          </label>
                        </>
                      )}
                      <label>
                        <span>{t('purchases.unitPrice')}</span>
                        <FieldFeedback
                          error={fieldError(confirmImportError, `items.${index}.unit_price`)}
                        >
                          <input
                            type="number"
                            min="0.01"
                            step="0.01"
                            value={item.unitPrice}
                            onChange={(event) =>
                              updateLine(item.lineId, { unitPrice: Number(event.target.value) })
                            }
                          />
                        </FieldFeedback>
                      </label>
                      <label>
                        <span>{t('purchaseImport.taxRate')}</span>
                        <FieldFeedback
                          error={fieldError(confirmImportError, `items.${index}.gst_rate`)}
                        >
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="0.01"
                            list={`gst-rate-options-import-${index}`}
                            aria-label={`${item.productName} ${t('purchaseImport.taxRate')}`}
                            value={item.gstRate ?? ''}
                            onChange={(event) =>
                              updateLine(item.lineId, {
                                gstRate: event.target.value ? Number(event.target.value) : null,
                              })
                            }
                          />
                        </FieldFeedback>
                        <datalist id={`gst-rate-options-import-${index}`}>
                          {GST_RATE_QUICK_PICKS.map((rate) => (
                            <option key={rate} value={rate} />
                          ))}
                        </datalist>
                      </label>
                      <label>
                        <span>{t('purchaseImport.hsnCode')}</span>
                        <FieldFeedback
                          error={fieldError(confirmImportError, `items.${index}.hsn_code`)}
                        >
                          <input
                            value={item.hsnCode ?? ''}
                            onChange={(event) =>
                              updateLine(item.lineId, { hsnCode: event.target.value })
                            }
                          />
                        </FieldFeedback>
                      </label>
                      {canTrackExpiry && (
                        <>
                          <label>
                            <span>{t('expiry.batch')}</span>
                            <FieldFeedback
                              error={fieldError(confirmImportError, `items.${index}.batch_number`)}
                            >
                              <input
                                value={item.batchNumber ?? ''}
                                onChange={(event) =>
                                  updateLine(item.lineId, { batchNumber: event.target.value })
                                }
                              />
                            </FieldFeedback>
                          </label>
                          <label>
                            <span>{t('expiry.manufacturingDate')}</span>
                            <FieldFeedback
                              error={fieldError(
                                confirmImportError,
                                `items.${index}.manufacturing_date`
                              )}
                            >
                              <input
                                type="date"
                                value={item.manufacturingDate ?? ''}
                                max={item.expiryDate ?? undefined}
                                onChange={(event) =>
                                  updateLine(item.lineId, {
                                    manufacturingDate: event.target.value || null,
                                  })
                                }
                              />
                            </FieldFeedback>
                          </label>
                          <label>
                            <span>{t('expiry.expiryDate')}</span>
                            <FieldFeedback
                              error={fieldError(confirmImportError, `items.${index}.expiry_date`)}
                            >
                              <input
                                type="date"
                                value={item.expiryDate ?? ''}
                                min={
                                  item.manufacturingDate &&
                                  item.manufacturingDate > addCalendarDays(kolkataCalendarDate(), 1)
                                    ? item.manufacturingDate
                                    : addCalendarDays(kolkataCalendarDate(), 1)
                                }
                                onChange={(event) =>
                                  updateLine(item.lineId, {
                                    expiryDate: event.target.value || null,
                                  })
                                }
                              />
                            </FieldFeedback>
                          </label>
                        </>
                      )}
                    </div>
                    <strong className="purchase-import-line__total">
                      {formatCurrency(item.quantity * item.unitPrice)}
                    </strong>
                  </article>
                ))}
              </section>

              <section className="workspace-record purchase-import-confirm">
                <div className="purchase-import-reconciliation">
                  <div className="purchase-import-reconciliation__heading">
                    <strong>{t('purchaseImport.amountReview')}</strong>
                    <span>{t('purchaseImport.amountReviewHint')}</span>
                  </div>
                  <div className="purchase-import-reconciliation__labels" aria-hidden="true">
                    <span />
                    <strong>{t('purchaseImport.supplierBill')}</strong>
                    <strong>{t('purchaseImport.calculated')}</strong>
                  </div>
                  {(
                    [
                      ['purchases.subtotal', draft.subtotal, calculated.subtotal],
                      ['purchaseImport.taxAmount', draft.taxAmount, calculated.tax],
                      ['purchases.totalAmount', draft.totalAmount, calculated.total],
                    ] as const
                  ).map(([label, extracted, reviewed]) => (
                    <div className="purchase-import-reconciliation__row" key={label}>
                      <span>{t(label)}</span>
                      <span>
                        {typeof extracted === 'number'
                          ? formatCurrency(extracted)
                          : t('purchaseImport.notDetected')}
                      </span>
                      <strong>{formatCurrency(reviewed)}</strong>
                    </div>
                  ))}
                </div>
                {materialMismatch && (
                  <div className="purchase-import-mismatch" role="alert">
                    <strong>{t('purchaseImport.materialMismatch')}</strong>
                    <p>
                      {t('purchaseImport.materialMismatchHint', {
                        bill: formatCurrency(extractedTotal ?? 0),
                        calculated: formatCurrency(calculated.total),
                      })}
                    </p>
                    <label>
                      <FieldFeedback
                        error={fieldError(confirmImportError, 'acknowledge_total_mismatch')}
                      >
                        <input
                          type="checkbox"
                          checked={confirmedMismatch}
                          onChange={(event) => setConfirmedMismatch(event.target.checked)}
                        />
                      </FieldFeedback>
                      <span>{t('purchaseImport.confirmMismatch')}</span>
                    </label>
                  </div>
                )}
                <div className="purchase-import-payment">
                  <label>
                    <span>{t('purchases.paymentAmountLabel')}</span>
                    <FieldFeedback error={fieldError(confirmImportError, 'payment_amount')}>
                      <input
                        type="number"
                        min="0"
                        max={amount}
                        step="0.01"
                        value={paymentAmount}
                        onChange={(event) => {
                          setPaymentAmount(event.target.value);
                          setConfirmedReview(false);
                        }}
                      />
                    </FieldFeedback>
                  </label>
                  <label>
                    <span>{t('purchases.paymentModeLabel')}</span>
                    <SelectionControl
                      error={fieldError(confirmImportError, 'payment_mode')}
                      value={paymentMode}
                      interface="popover"
                      onIonChange={(event) => {
                        setPaymentMode(event.detail.value as ImportPaymentMode);
                        setConfirmedReview(false);
                      }}
                    >
                      {(['CASH', 'UPI', 'CARD', 'BANK'] as const).map((mode) => (
                        <SelectionOption key={mode} value={mode}>
                          {t(`purchaseImport.paymentMode.${mode}`)}
                        </SelectionOption>
                      ))}
                    </SelectionControl>
                  </label>
                </div>
                <label className="purchase-import-review-check">
                  <input
                    type="checkbox"
                    checked={confirmedReview}
                    onChange={(event) => setConfirmedReview(event.target.checked)}
                  />
                  <span>{t('purchaseImport.confirmReview')}</span>
                </label>
                {!validItems && (
                  <p className="purchase-import-validation" role="alert">
                    {t('purchaseImport.mappingRequired')}
                  </p>
                )}
                {Number(paymentAmount || 0) > calculated.total && (
                  <p className="purchase-import-validation" role="alert">
                    {t('purchaseImport.paymentExceedsTotal')}
                  </p>
                )}
                <IonButton expand="block" disabled={!canConfirm} onClick={() => void confirm()}>
                  <IonIcon slot="start" icon={checkmarkCircleOutline} />
                  {isConfirming
                    ? t('purchaseImport.confirming')
                    : t('purchaseImport.confirmPurchase')}
                </IonButton>
                <p className="purchase-import-mutation-note">
                  {t('purchaseImport.noMutationBeforeConfirm')}
                </p>
              </section>
            </>
          )}
        </main>
      </IonContent>
    </IonPage>
  );
}

export default function PurchaseBillImportPage() {
  const user = useAppSelector(selectCurrentUser);
  const owner =
    user?.id && user.tenant?.id
      ? `${PURCHASE_IMPORT_RECOVERY_PREFIX}:${user.tenant.id}:${user.id}`
      : null;
  return <PurchaseImportWorkspace key={owner} currentUser={user} recoveryStorageKey={owner} />;
}
