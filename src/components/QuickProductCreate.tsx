import { FieldFeedback } from '@components/FieldFeedback';
import { fieldError } from '@core/services/fieldErrors';
import { ProductPriceFields } from './ProductPriceFields';
import { useProductBarcodeCapture } from '../features/products/useProductBarcodeCapture';
import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCreateProductMutation, type BillingSearchVariant } from '@core/api/productApi';
import type { Category } from '@core/api/categoryApi';
import { CategoryPicker } from './CategoryPicker';
import { advanceOnEnter } from './keyboardNavigation';
import { apiErrorMessage } from '@core/services/notificationService';

export function QuickProductCreate({
  initialName,
  focusName,
  onCreated,
  onClose,
}: Readonly<{
  initialName: string;
  focusName?: (node: HTMLInputElement | null) => void;
  onCreated: (variant: BillingSearchVariant) => void;
  onClose: () => void;
}>) {
  const { t } = useTranslation();
  const [name, setName] = useState(initialName.trim());
  const [price, setPrice] = useState('');
  const [mrp, setMrp] = useState('');
  const [extra, setExtra] = useState('0');
  const [barcode, setBarcode] = useState('');
  const captureRoot = useRef<HTMLFormElement>(null);
  useProductBarcodeCapture(true, setBarcode, captureRoot);
  const [cost, setCost] = useState('');
  const [stock, setStock] = useState('0');
  const [category, setCategory] = useState<Category | null>(null);
  const [error, setError] = useState('');
  const [create, { isLoading, error: createError }] = useCreateProductMutation();
  const [attempted, setAttempted] = useState(false);
  const validMoney = (value: string) =>
    Number.isFinite(Number(value)) &&
    Number(value) >= 0 &&
    Math.abs(Number(value) * 100 - Math.round(Number(value) * 100)) < 1e-8;
  const sellingValid = Boolean(price.trim()) && validMoney(price) && Number(price) > 0;
  const validateMrp = () => {
    if (!validMoney(mrp)) {
      return t('products.validPriceRequired');
    }
    if (mrp !== '' && sellingValid && Number(mrp) < Number(price)) {
      return t('products.mrpBelowSellingPrice');
    }
    return undefined;
  };
  const errors = {
    name: !name.trim() ? t('products.productNameRequired') : undefined,
    selling: !sellingValid ? t('products.validPriceRequired') : undefined,
    mrp: validateMrp(),
    purchase: !validMoney(cost) ? t('products.validPriceRequired') : undefined,
    extra: !validMoney(extra) ? t('products.validPriceRequired') : undefined,
    stock:
      !stock.trim() || !Number.isInteger(Number(stock)) || Number(stock) < 0
        ? t('validation.nonNegativeWholeNumber')
        : undefined,
  };
  const message = (key: keyof typeof errors, ...paths: string[]) =>
    (attempted ? errors[key] : undefined) ?? fieldError(createError, ...paths);
  return (
    <form
      noValidate
      ref={captureRoot}
      className="mt-3 space-y-3 rounded-lg border p-3"
      onSubmit={async (event) => {
        event.preventDefault();
        setAttempted(true);
        if (Object.values(errors).some(Boolean) || isLoading) return;
        try {
          const result = await create({
            name: name.trim(),
            category_id: category ? Number(category.id) : null,
            hsn_code: category?.default_hsn_code ?? null,
            initial_variant: {
              barcode: barcode.trim() || undefined,
              mrp_price: mrp === '' ? null : Number(mrp),
              additional_cost_per_unit: Number(extra || 0),
              price: Number(price),
              selling_price: Number(price),
              purchase_price: cost === '' ? undefined : Number(cost),
              opening_quantity: Number(stock),
              gst_percent: category?.default_gst_percent ?? null,
            },
          }).unwrap();
          const variant = result.data.variants?.[0];
          if (variant)
            onCreated({
              id: String(variant.id),
              product_id: String(result.data.id),
              product_name: result.data.name,
              price: Number(price),
              sku: variant.sku ?? '',
              available_quantity: Number(stock),
              low_stock_threshold: 0,
            });
          onClose();
        } catch (cause) {
          setError(apiErrorMessage(cause, t('products.failedToCreateProduct')));
        }
      }}
    >
      <label className="block">
        {t('products.productNameLabel')}
        <FieldFeedback error={message('name', 'name')}>
          <input
            ref={focusName}
            className="block w-full border rounded p-3"
            required
            maxLength={150}
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={advanceOnEnter}
          />
        </FieldFeedback>
      </label>
      <CategoryPicker
        value={category ? String(category.id) : ''}
        onSelect={setCategory}
        canCreate
      />
      <ProductPriceFields
        errors={{
          mrp: message('mrp', 'initial_variant.mrp_price'),
          selling: message('selling', 'initial_variant.selling_price', 'initial_variant.price'),
          purchase: message('purchase', 'initial_variant.purchase_price'),
          extra: message('extra', 'initial_variant.additional_cost_per_unit'),
        }}
        mrp={mrp}
        selling={price}
        purchase={cost}
        extra={extra}
        onMrp={setMrp}
        onSelling={setPrice}
        onPurchase={setCost}
        onExtra={setExtra}
      />
      <label className="block">
        {t('foundation.barcode.barcode')}
        <FieldFeedback error={fieldError(createError, 'initial_variant.barcode')}>
          <input
            className="block w-full border rounded p-3"
            value={barcode}
            maxLength={50}
            onChange={(event) => setBarcode(event.target.value)}
            onKeyDown={advanceOnEnter}
          />
        </FieldFeedback>
      </label>
      <label className="block">
        {t('billing.unknownBarcode.openingStock')}
        <FieldFeedback error={message('stock', 'initial_variant.opening_quantity')}>
          <input
            className="block w-full border rounded p-3"
            type="number"
            min={0}
            step="1"
            value={stock}
            onChange={(event) => setStock(event.target.value)}
            onKeyDown={advanceOnEnter}
          />
        </FieldFeedback>
      </label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={isLoading} className="min-h-touch border rounded px-4">
        {t('common.save')}
      </button>
      <button type="button" disabled={isLoading} className="min-h-touch px-4" onClick={onClose}>
        {t('common.cancel')}
      </button>
    </form>
  );
}
