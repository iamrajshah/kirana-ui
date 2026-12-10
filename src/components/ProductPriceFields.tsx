import React from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from './Input';
export function ProductPriceFields({
  mrp,
  selling,
  purchase,
  extra,
  onMrp,
  onSelling,
  onPurchase,
  onExtra,
  errors,
}: Readonly<{
  errors?: Partial<Record<'mrp' | 'selling' | 'purchase' | 'extra', string>>;
  mrp: string;
  selling: string;
  purchase: string;
  extra: string;
  onMrp: (v: string) => void;
  onSelling: (v: string) => void;
  onPurchase: (v: string) => void;
  onExtra: (v: string) => void;
}>) {
  const { t } = useTranslation();
  const cost =
    purchase.trim() && Number.isFinite(Number(purchase)) && Number.isFinite(Number(extra || 0))
      ? ((Math.round(Number(purchase) * 100) + Math.round(Number(extra || 0) * 100)) / 100).toFixed(
          2
        )
      : '';
  return (
    <div className="product-price-fields">
      <Input
        label={t('products.mrpPriceLabel')}
        help={t('products.priceHelp.mrp')}
        type="number"
        min={0}
        step="0.01"
        value={mrp}
        error={errors?.mrp}
        onChange={onMrp}
      />
      <Input
        label={t('products.sellingPriceLabel')}
        help={t('products.priceHelp.selling')}
        type="number"
        min={0}
        step="0.01"
        value={selling}
        error={errors?.selling}
        onChange={onSelling}
      />
      <Input
        label={t('products.purchaseCostLabel')}
        help={t('products.priceHelp.purchase')}
        type="number"
        min={0}
        step="0.01"
        value={purchase}
        error={errors?.purchase}
        onChange={onPurchase}
      />
      <Input
        label={t('products.totalCostLabel')}
        help={t('products.priceHelp.total')}
        value={cost}
        onChange={() => undefined}
        disabled
      />
      <Input
        label={t('products.extraCostLabel')}
        help={t('products.priceHelp.extra')}
        type="number"
        min={0}
        step="0.01"
        value={extra}
        error={errors?.extra}
        onChange={onExtra}
      />
    </div>
  );
}
