import { FieldFeedback } from '@components/FieldFeedback';
import { fieldError } from '@core/services/fieldErrors';
import { CategoryPicker } from '@components/CategoryPicker';
import type { Category } from '@core/api/categoryApi';
import { advanceOnEnter } from '@components/keyboardNavigation';
import React, { useEffect, useState } from 'react';
import { IonButton, IonCard, IonCardContent, IonIcon } from '@ionic/react';
import { barcodeOutline, close } from 'ionicons/icons';
import { useTranslation } from 'react-i18next';

export type UnknownBarcodeProductInput = {
  name: string;
  sellingPrice: number;
  openingStock: number;
  purchasePrice?: number;
  mrp?: number;
  categoryId?: number;
  hsnCode?: string;
  gstPercent?: number;
};

type UnknownBarcodeResolutionProps = {
  barcode: string;
  canCreate: boolean;
  isCreating: boolean;
  error?: unknown;
  onCreate: (input: UnknownBarcodeProductInput) => Promise<void>;
  onDismiss: () => void;
};

export const UnknownBarcodeResolution: React.FC<UnknownBarcodeResolutionProps> = ({
  barcode,
  canCreate,
  isCreating,
  error,
  onCreate,
  onDismiss,
}) => {
  const { t } = useTranslation();
  const [attempted, setAttempted] = useState(false);
  const [details, setDetails] = useState(false);
  const [category, setCategory] = useState<Category | null>(null);
  const [name, setName] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [mrp, setMrp] = useState('');
  const [openingStock, setOpeningStock] = useState('0');

  useEffect(() => {
    setAttempted(false);
    setName('');
    setCategory(null);
    setDetails(false);
    setPurchasePrice('');
    setMrp('');
    setSellingPrice('');
    setOpeningStock('0');
  }, [barcode]);

  const parsedPrice = Number(sellingPrice);
  const parsedStock = Number(openingStock);
  const hasInvalidPrice = (price: number) =>
    !Number.isFinite(price) || price < 0 || Math.abs(price * 100 - Math.round(price * 100)) > 1e-8;
  const invalidPrice = !sellingPrice.trim() || hasInvalidPrice(parsedPrice);
  const validateMrp = () => {
    if (mrp === '') {
      return undefined;
    }
    if (hasInvalidPrice(Number(mrp))) {
      return t('products.validPriceRequired');
    }
    if (!invalidPrice && Number(mrp) < parsedPrice) {
      return t('products.mrpBelowSellingPrice');
    }
    return undefined;
  };
  const errors = {
    name: !name.trim() ? t('products.productNameRequired') : undefined,
    sellingPrice: invalidPrice ? t('products.validPriceRequired') : undefined,
    openingStock:
      !openingStock.trim() || !Number.isInteger(parsedStock) || parsedStock < 0
        ? t('validation.nonNegativeWholeNumber')
        : undefined,
    purchasePrice:
      purchasePrice !== '' && hasInvalidPrice(Number(purchasePrice))
        ? t('products.validPriceRequired')
        : undefined,
    mrp: validateMrp(),
  };
  const message = (key: keyof typeof errors, ...paths: string[]) =>
    (attempted ? errors[key] : undefined) ?? fieldError(error, ...paths);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setAttempted(true);
    if (Object.values(errors).some(Boolean) || isCreating) return;
    await onCreate({
      name: name.trim(),
      categoryId: category ? Number(category.id) : undefined,
      hsnCode: category?.default_hsn_code ?? undefined,
      gstPercent: category?.default_gst_percent ?? undefined,
      sellingPrice: parsedPrice,
      openingStock: parsedStock,
      purchasePrice: purchasePrice === '' ? undefined : Number(purchasePrice),
      mrp: mrp === '' ? undefined : Number(mrp),
    });
  };

  return (
    <div className="flex min-h-full items-start justify-center bg-slate-950/40 p-3">
      <IonCard className="m-0 w-full max-w-lg rounded-3xl shadow-2xl">
        <IonCardContent className="p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
              <IonIcon icon={barcodeOutline} className="text-2xl" />
            </div>
            <div className="min-w-0 flex-1">
              <h2
                tabIndex={-1}
                id="unknown-barcode-title"
                className="text-xl font-black text-gray-900"
              >
                {t('billing.unknownBarcode.title')}
              </h2>
              <p className="mt-1 text-sm text-gray-600">{t('billing.unknownBarcode.subtitle')}</p>
            </div>
            <button
              type="button"
              aria-label={t('billing.unknownBarcode.close')}
              className="flex min-h-touch min-w-touch items-center justify-center rounded-xl text-gray-600"
              disabled={isCreating}
              onClick={onDismiss}
            >
              <IonIcon icon={close} />
            </button>
          </div>

          <div className="mt-4 rounded-2xl bg-gray-100 px-4 py-3">
            <p className="text-xs font-bold uppercase tracking-wide text-gray-500">
              {t('billing.unknownBarcode.barcode')}
            </p>
            <p className="mt-1 break-all font-mono text-base font-bold text-gray-900">{barcode}</p>
          </div>

          {!canCreate ? (
            <div className="mt-4">
              <p className="rounded-2xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">
                {t('billing.unknownBarcode.managerRequired')}
              </p>
              <IonButton
                expand="block"
                fill="outline"
                className="mt-4 min-h-touch"
                onClick={onDismiss}
              >
                {t('billing.unknownBarcode.backToBill')}
              </IonButton>
            </div>
          ) : (
            <form noValidate className="mt-4 space-y-4" onSubmit={submit}>
              <label
                htmlFor="unknown-barcode-product-name"
                className="block text-sm font-bold text-gray-700"
              >
                {t('billing.unknownBarcode.productName')}
                <FieldFeedback error={message('name', 'product.name', 'productMaster.name')}>
                  <input
                    onKeyDown={advanceOnEnter}
                    id="unknown-barcode-product-name"
                    aria-label={t('billing.unknownBarcode.productName')}
                    required
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder={t('billing.unknownBarcode.productNamePlaceholder')}
                    className="mt-1 min-h-touch w-full rounded-xl border border-gray-300 px-3 text-base outline-none focus:border-sky-500"
                  />
                </FieldFeedback>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label
                  htmlFor="unknown-barcode-selling-price"
                  className="block text-sm font-bold text-gray-700"
                >
                  {t('billing.unknownBarcode.sellingPrice')}
                  <FieldFeedback error={message('sellingPrice', 'variant.sellingPrice')}>
                    <input
                      onKeyDown={advanceOnEnter}
                      id="unknown-barcode-selling-price"
                      aria-label={t('billing.unknownBarcode.sellingPrice')}
                      required
                      type="number"
                      min="0"
                      step="0.01"
                      inputMode="decimal"
                      value={sellingPrice}
                      onChange={(event) => setSellingPrice(event.target.value)}
                      className="mt-1 min-h-touch w-full rounded-xl border border-gray-300 bg-transparent px-3 text-base outline-none focus:border-sky-500"
                    />
                  </FieldFeedback>
                </label>
                <label
                  htmlFor="unknown-barcode-opening-stock"
                  className="block text-sm font-bold text-gray-700"
                >
                  {t('billing.unknownBarcode.openingStock')}
                  <FieldFeedback error={message('openingStock', 'inventory.quantity')}>
                    <input
                      onKeyDown={advanceOnEnter}
                      id="unknown-barcode-opening-stock"
                      aria-label={t('billing.unknownBarcode.openingStock')}
                      required
                      type="number"
                      min="0"
                      step="1"
                      inputMode="numeric"
                      value={openingStock}
                      onChange={(event) => setOpeningStock(event.target.value)}
                      className="mt-1 min-h-touch w-full rounded-xl border border-gray-300 px-3 text-base outline-none focus:border-sky-500"
                    />
                  </FieldFeedback>
                </label>
              </div>

              <label className="block">
                {t('products.purchaseCostLabel')}
                <FieldFeedback error={message('purchasePrice', 'variant.purchasePrice')}>
                  <input
                    className="block w-full rounded-lg border p-3"
                    value={purchasePrice}
                    onChange={(event) => setPurchasePrice(event.target.value)}
                    onKeyDown={advanceOnEnter}
                    type="number"
                    min={0}
                    step="0.01"
                  />
                </FieldFeedback>
              </label>
              <label className="block">
                {t('products.mrpPriceLabel')}
                <FieldFeedback error={message('mrp', 'variant.mrp')}>
                  <input
                    className="block w-full rounded-lg border p-3"
                    value={mrp}
                    onChange={(event) => setMrp(event.target.value)}
                    onKeyDown={advanceOnEnter}
                    type="number"
                    min={parsedPrice}
                    step="0.01"
                  />
                </FieldFeedback>
              </label>
              <button type="button" className="min-h-touch" onClick={() => setDetails(!details)}>
                {t('products.category')}
              </button>
              {details && (
                <CategoryPicker
                  value={category ? String(category.id) : ''}
                  onSelect={setCategory}
                  canCreate={canCreate}
                />
              )}
              <p className="text-xs text-gray-500">
                {t('billing.unknownBarcode.savedForNextTime')}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <IonButton
                  type="button"
                  fill="outline"
                  className="min-h-touch"
                  disabled={isCreating}
                  onClick={onDismiss}
                >
                  {t('billing.unknownBarcode.cancel')}
                </IonButton>
                <IonButton type="submit" className="min-h-touch" disabled={isCreating}>
                  {isCreating
                    ? t('billing.unknownBarcode.creating')
                    : t('billing.unknownBarcode.createAndAdd')}
                </IonButton>
              </div>
            </form>
          )}
        </IonCardContent>
      </IonCard>
    </div>
  );
};
