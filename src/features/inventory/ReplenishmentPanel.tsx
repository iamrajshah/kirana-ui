import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Input, Loading } from '@components';
import { useGetLowStockQuery } from '@core/api/inventoryApi';
import { formatNumber } from '@utils/helpers';

export function ReplenishmentPanel({ onClose }: Readonly<{ onClose: () => void }>) {
  const { t } = useTranslation();
  const { data, isLoading, isError, refetch } = useGetLowStockQuery(undefined, {
    refetchOnMountOrArgChange: true,
  });
  const [search, setSearch] = useState('');
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState(false);
  const rows = useMemo(
    () =>
      [...(data?.data ?? [])].sort(
        (a, b) => b.low_stock_threshold - b.quantity - (a.low_stock_threshold - a.quantity)
      ),
    [data]
  );
  const term = search.trim().toLowerCase();
  const filtered = rows.filter((row) =>
    [row.product_name || row.variant_id, row.sku].some((value) => value?.toLowerCase().includes(term))
  );
  const plan = rows
    .flatMap((row) => {
      const units = Number(quantities[row.variant_id]);
      if (!Number.isSafeInteger(units) || units < 1 || units > 2147483647) return [];
      const name = row.product_name || row.variant_id;
      const product = row.sku ? `${name} (${row.sku})` : name;
      return [t('inventory.replenishment.planLine', { product, quantity: formatNumber(units) })];
    })
    .join('\n');

  const renderReplenishment = () => {
    if (isLoading) {
      return <Loading isOpen />;
    }
    if (isError) {
      return (
        <div role="alert">
          <p>{t('inventory.loadError')}</p>
          <Button onClick={() => void refetch()}>{t('common.retry')}</Button>
        </div>
      );
    }
    return (
      <>
        <Input label={t('common.search')} value={search} onChange={setSearch} />
        {!filtered.length && <p>{t('inventory.replenishment.empty')}</p>}
        {filtered.slice(0, 25).map((row) => {
          const suggested = Math.max(0, row.low_stock_threshold - row.quantity);
          const name = [row.product_name || row.variant_id, row.sku].filter(Boolean).join(' · ');
          return (
            <div className="stock-card-bottom" key={row.variant_id}>
              <div>
                <strong>{name}</strong>
                <p>
                  {t('inventory.replenishment.level', {
                    available: formatNumber(row.quantity),
                    threshold: formatNumber(row.low_stock_threshold),
                    suggested: formatNumber(suggested),
                  })}
                </p>
              </div>
              <Input
                label={t('inventory.replenishment.plannedUnits', { product: name })}
                type="number"
                min={0}
                max={2147483647}
                inputMode="numeric"
                value={quantities[row.variant_id] ?? ''}
                onChange={(value) => {
                  setCopied(false);
                  setQuantities((current) => ({ ...current, [row.variant_id]: value }));
                }}
              />
            </div>
          );
        })}
        {filtered.length > 25 && <p>{t('inventory.replenishment.limit')}</p>}
        {plan && (
          <div className="space-y-2">
            <label className="grid gap-1">
              <span>{t('inventory.replenishment.list')}</span>
              <textarea className="min-h-24 w-full rounded border p-2" readOnly value={plan} />
            </label>
            {navigator.clipboard && (
              <Button
                variant="outline"
                onClick={() => {
                  void navigator.clipboard.writeText(plan).then(
                    () => setCopied(true),
                    () => setCopied(false)
                  );
                }}
              >
                {copied ? t('inventory.replenishment.copied') : t('inventory.replenishment.copy')}
              </Button>
            )}
          </div>
        )}
      </>
    );
  };
  return (
    <section
      className="workspace-record stock-card"
      aria-label={t('inventory.replenishment.title')}
    >
      <div className="stock-card-bottom">
        <h2>{t('inventory.replenishment.title')}</h2>
        <Button variant="outline" onClick={onClose}>
          {t('common.close')}
        </Button>
      </div>
      <p>{t('inventory.replenishment.hint')}</p>
      {renderReplenishment()}
    </section>
  );
}
