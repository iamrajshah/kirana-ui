import { fieldError } from '@core/services/fieldErrors';
import { useDeviceWriteAccess } from '@core/commercial/useDeviceWriteAccess';
import React, { useEffect, useMemo, useState } from 'react';
import { apiErrorMessage } from '@core/services/notificationService';
import { Navbar } from '@components/Navbar';
import {
  IonContent,
  IonPage,
  IonBadge,
  IonIcon,
  IonModal,
  IonButtons,
  IonButton,
  IonToast,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonInfiniteScroll,
  IonInfiniteScrollContent,
} from '@ionic/react';
import { create, close, warningOutline } from 'ionicons/icons';
import { useTranslation } from 'react-i18next';
import { useHistory } from 'react-router-dom';
import {
  useGetInventoryQuery,
  useReconcileStockCountMutation,
  useUpdateInventoryMutation,
} from '@core/api/inventoryApi';
import { SearchBar, Loading, EmptyState, Input, Button } from '@components';
import { formatNumber } from '@utils/helpers';
import type { Inventory } from '@core/types';
import { filterInventory } from '@utils/localSearch';
import { useDebouncedValue } from '@hooks/useDebouncedValue';
import { useRequestSettledInfiniteScroll } from '@hooks/useRequestSettledInfiniteScroll';
import { selectCommercialAccess, selectCurrentUser } from '@core/auth/authSlice';
import { useAppSelector } from '@core/hooks';
import { canUseCommercialFeature } from '@core/commercial/commercialAccess';
import { ROUTES } from '@core/constants';
import '../products/stock-workspace.css';
import { ReplenishmentPanel } from './ReplenishmentPanel';

const PAGE_SIZE = 50;
const STOCK_COUNT_LIMIT = 25;
const validCount = (quantity: string) =>
  quantity.trim() !== '' &&
  Number.isInteger(Number(quantity)) &&
  Number(quantity) >= 0 &&
  Number(quantity) <= 2147483647;

const physicalQuantity = (item: Inventory) => item.physical_quantity ?? item.quantity;
const saleableQuantity = (item: Inventory) => item.saleable_quantity ?? item.quantity;

export const InventoryPage: React.FC = () => {
  const { t } = useTranslation();
  const deviceWrite = useDeviceWriteAccess('INVENTORY');
  const history = useHistory();
  const user = useAppSelector(selectCurrentUser);
  const commercialAccess = useAppSelector(selectCommercialAccess);
  const canTrackExpiry = canUseCommercialFeature(
    user?.roles ?? [],
    commercialAccess,
    'EXPIRY_TRACKING'
  );
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search.trim(), 300);
  const [querySearch, setQuerySearch] = useState('');
  const [skip, setSkip] = useState(0);
  const [allInventory, setAllInventory] = useState<Inventory[]>([]);
  const [totalInventory, setTotalInventory] = useState(0);
  const {
    currentData: pageData,
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useGetInventoryQuery({
    skip,
    take: PAGE_SIZE,
    ...(querySearch ? { search: querySearch } : {}),
  });
  const [updateInventory, { isLoading: updating, error: updateInventoryError }] =
    useUpdateInventoryMutation();
  const beginLoadMore = useRequestSettledInfiniteScroll({
    currentData: pageData,
    isError,
    isFetching,
    requestKey: `${querySearch}:${skip}`,
  });

  useEffect(() => {
    if (debouncedSearch === querySearch) return;
    setSkip(0);
    setAllInventory([]);
    setTotalInventory(0);
    setQuerySearch(debouncedSearch);
  }, [debouncedSearch, querySearch]);

  useEffect(() => {
    if (!pageData?.data) return;
    setTotalInventory(pageData.meta.total);
    if (skip === 0) {
      setAllInventory(pageData.data);
      return;
    }

    setAllInventory((current) => {
      const existingVariantIds = new Set(current.map((item) => item.variant_id));
      return [
        ...current,
        ...pageData.data.filter((item) => !existingVariantIds.has(item.variant_id)),
      ];
    });
  }, [pageData, skip]);

  const [counting, setCounting] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [stockCount, setStockCount] = useState<Array<{ item: Inventory; quantity: string }>>([]);
  const [stockCountReason, setStockCountReason] = useState('');
  const [reconcile, { isLoading: reconciling, error: reconcileError, reset: resetReconcileError }] =
    useReconcileStockCountMutation();
  const canCount =
    deviceWrite && (user?.roles ?? []).some((role) => role === 'OWNER' || role === 'MANAGER');
  const [showModal, setShowModal] = useState(false);
  const [selectedItem, setSelectedItem] = useState<Inventory | null>(null);
  const [countReason, setCountReason] = useState('');
  const [quantity, setQuantity] = useState('');
  const [lowStockThreshold, setLowStockThreshold] = useState('');
  const [showSuccess, setShowSuccess] = useState(false);
  const [showError, setShowError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const visibleInventory = useMemo(
    () => filterInventory(allInventory, search),
    [allInventory, search]
  );
  const hasMore = allInventory.length < totalInventory;

  const loadMore = (event: CustomEvent) => {
    if (!beginLoadMore(event, hasMore && !isFetching)) return;
    setSkip((current) => current + PAGE_SIZE);
  };

  // Group inventory by category
  const groupedInventory = useMemo(() => {
    const groups: Record<string, Inventory[]> = {};

    visibleInventory.forEach((item) => {
      const categoryName = item.variant?.product?.category?.name || t('products.uncategorized');
      if (!groups[categoryName]) {
        groups[categoryName] = [];
      }
      groups[categoryName].push(item);
    });

    return groups;
  }, [visibleInventory, t]);

  const categoryNames = useMemo(() => {
    return Object.keys(groupedInventory).sort((a, b) => a.localeCompare(b));
  }, [groupedInventory]);

  const handleEditClick = (item: Inventory) => {
    setSelectedItem(item);
    setCountReason('');
    setQuantity(physicalQuantity(item).toString());
    setLowStockThreshold(item.low_stock_threshold.toString());
    setShowModal(true);
  };

  const handleUpdateInventory = async () => {
    try {
      if (!selectedItem) return;

      if (!quantity.trim() || !Number.isSafeInteger(Number(quantity)) || Number(quantity) < 0) {
        setErrorMessage(t('inventory.validQuantityRequired'));
        setShowError(true);
        return;
      }

      if (
        lowStockThreshold &&
        (!Number.isSafeInteger(Number(lowStockThreshold)) || Number(lowStockThreshold) < 0)
      ) {
        setErrorMessage(t('inventory.validThresholdRequired'));
        setShowError(true);
        return;
      }

      const needsCount = selectedItem.version !== undefined;
      if (needsCount && countReason.trim().length < 4) return;
      await updateInventory({
        variant_id: selectedItem.variant_id,
        quantity: Number(quantity),
        ...(needsCount
          ? { expected_version: selectedItem.version, count_reason: countReason.trim() }
          : {}),
        low_stock_threshold: lowStockThreshold ? Number.parseInt(lowStockThreshold) : undefined,
      }).unwrap();

      // Quantity is part of the server sort order. Restart from page zero so an
      // edited row cannot leave the accumulated offset window out of order.
      setAllInventory([]);
      setTotalInventory(0);
      setSkip(0);

      setShowSuccess(true);
      setShowModal(false);
    } catch (error: unknown) {
      console.error('❌ Error updating inventory:', error);
      const conflict =
        typeof error === 'object' && error !== null && 'status' in error && error.status === 409;
      if (conflict) {
        setShowModal(false);
        if (skip === 0) void refetch();
        else setSkip(0);
      }
      setErrorMessage(
        conflict
          ? t('inventory.countConflict')
          : apiErrorMessage(error, t('inventory.failedToUpdate'))
      );
      setShowError(true);
    }
  };

  const clearStockCount = () => {
    resetReconcileError?.();
    setCounting(false);
    setStockCount([]);
    setStockCountReason('');
  };

  const submitStockCount = async () => {
    if (
      !canCount ||
      reconciling ||
      !stockCount.length ||
      stockCountReason.trim().length < 4 ||
      stockCount.some(({ quantity }) => !validCount(quantity))
    )
      return;
    try {
      await reconcile({
        reason: stockCountReason.trim(),
        lines: stockCount.map(({ item, quantity }) => ({
          variant_id: item.variant_id,
          quantity: Number(quantity),
          expected_version: item.version!,
        })),
      }).unwrap();
      clearStockCount();
      setShowSuccess(true);
      if (skip === 0) void refetch();
      else setSkip(0);
    } catch (error: unknown) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'status' in error &&
        error.status === 409
      ) {
        // Preserve entered quantities for reference. Remove and re-add stale rows to recount.
        if (skip === 0) void refetch();
        else setSkip(0);
        setErrorMessage(t('inventory.stocktakeConflict'));
      } else {
        setErrorMessage(apiErrorMessage(error, t('inventory.failedToUpdate')));
      }
      setShowError(true);
    }
  };

  return (
    <IonPage>
      <Navbar title={t('inventory.title')} />
      <IonContent>
        <div className="workspace-page stock-page">
          <div className="workspace-header">
            <h1>{t('inventory.title')}</h1>
            {user?.roles.includes('OWNER') && !counting && !planning && (
              <Button variant="outline" onClick={() => setPlanning(true)}>
                {t('inventory.replenishment.title')}
              </Button>
            )}
            {canCount && !counting && !planning && (
              <Button variant="outline" onClick={() => setCounting(true)}>
                {t('inventory.stocktake')}
              </Button>
            )}
            {canTrackExpiry && (
              <div className="workspace-actions">
                <IonButton fill="outline" onClick={() => history.push(ROUTES.EXPIRY_ALERTS)}>
                  <IonIcon slot="start" icon={warningOutline} />
                  {t('expiry.title')}
                </IonButton>
              </div>
            )}
          </div>
          <div className="stock-toolbar">
            <SearchBar
              value={search}
              onChange={setSearch}
              placeholder={t('common.search')}
              debounce={0}
            />
          </div>

          {planning && user?.roles.includes('OWNER') && (
            <ReplenishmentPanel onClose={() => setPlanning(false)} />
          )}
          {counting && canCount && (
            <section className="workspace-record stock-card" aria-label={t('inventory.stocktake')}>
              <h2>{t('inventory.stocktake')}</h2>
              <p>{t('inventory.stocktakeHint', { limit: STOCK_COUNT_LIMIT })}</p>
              {stockCount.map(({ item, quantity }, index) => {
                const name = item.variant?.product?.name || item.variant_id;
                return (
                  <div className="stock-card-bottom" key={item.variant_id}>
                    <div>
                      <Input
                        error={fieldError(reconcileError, `lines.${index}.quantity`)}
                        label={`${name} · ${item.variant?.sku || item.variant_id}`}
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={2147483647}
                        value={quantity}
                        onChange={(value) =>
                          setStockCount((rows) =>
                            rows.map((row) =>
                              row.item.variant_id === item.variant_id
                                ? { ...row, quantity: value }
                                : row
                            )
                          )
                        }
                        disabled={reconciling}
                      />
                    </div>
                    <Button
                      variant="outline"
                      disabled={reconciling}
                      onClick={() => {
                        resetReconcileError?.();
                        setStockCount((rows) =>
                          rows.filter((row) => row.item.variant_id !== item.variant_id)
                        );
                      }}
                    >
                      {t('inventory.removeFromStocktake')}
                    </Button>
                  </div>
                );
              })}
              <Input
                error={fieldError(reconcileError, 'reason')}
                label={t('inventory.countReason')}
                value={stockCountReason}
                onChange={setStockCountReason}
                maxLength={255}
                disabled={reconciling}
              />
              <div className="workspace-actions">
                <Button variant="outline" disabled={reconciling} onClick={clearStockCount}>
                  {t('common.cancel')}
                </Button>
                <Button
                  disabled={
                    reconciling ||
                    stockCount.length === 0 ||
                    stockCountReason.trim().length < 4 ||
                    stockCount.some(({ quantity }) => !validCount(quantity))
                  }
                  loading={reconciling}
                  onClick={submitStockCount}
                >
                  {t('inventory.confirmStocktake')}
                </Button>
              </div>
            </section>
          )}

          {(isLoading || isFetching) && allInventory.length === 0 ? (
            <Loading isOpen={true} />
          ) : isError && allInventory.length === 0 ? (
            <div className="workspace-state" role="alert">
              <p>{t('inventory.loadError')}</p>
              <Button onClick={() => refetch()}>{t('common.retry')}</Button>
            </div>
          ) : visibleInventory.length === 0 ? (
            <EmptyState message={t('inventory.noInventoryItems')} />
          ) : (
            <>
              <div>
                {categoryNames.map((categoryName) => (
                  <section key={categoryName} className="stock-category">
                    <h2 className="stock-category-heading">
                      {categoryName}
                      <IonBadge color="primary">{groupedInventory[categoryName].length}</IonBadge>
                    </h2>
                    <div className="stock-card-grid">
                      {groupedInventory[categoryName].map((item) => (
                        <article key={item.variant_id} className="workspace-record stock-card">
                          <div className="stock-card-top">
                            <div>
                              <h2>{item.variant?.product?.name}</h2>
                              <p>
                                {t('products.sku')}: {item.variant?.sku}
                              </p>
                            </div>
                            <div className="stock-card-quantities">
                              <div>
                                <p>{t('inventory.physicalOnHand')}</p>
                                <IonBadge
                                  color={item.is_low_stock ? 'danger' : 'success'}
                                  className="text-lg"
                                >
                                  {formatNumber(physicalQuantity(item))}
                                </IonBadge>
                              </div>
                              {saleableQuantity(item) !== physicalQuantity(item) && (
                                <div>
                                  <p>{t('inventory.saleableStock')}</p>
                                  <IonBadge color="warning" className="text-lg">
                                    {formatNumber(saleableQuantity(item))}
                                  </IonBadge>
                                </div>
                              )}
                            </div>
                          </div>
                          <div className="stock-card-bottom">
                            <div>
                              <p>
                                {t('inventory.lowStockThreshold')}: {item.low_stock_threshold}
                              </p>
                              {item.is_low_stock && (
                                <p className="stock-warning">{t('inventory.lowStockWarning')}</p>
                              )}
                            </div>
                            {counting && canCount ? (
                              <IonButton
                                fill="outline"
                                disabled={
                                  item.version === undefined ||
                                  reconciling ||
                                  stockCount.length >= STOCK_COUNT_LIMIT ||
                                  stockCount.some((row) => row.item.variant_id === item.variant_id)
                                }
                                onClick={() =>
                                  setStockCount((rows) => [...rows, { item, quantity: '' }])
                                }
                              >
                                {t('inventory.addToStocktake')}
                              </IonButton>
                            ) : (
                              <IonButton
                                disabled={!deviceWrite}
                                onClick={() => handleEditClick(item)}
                                fill="outline"
                                aria-label={t('common.edit')}
                              >
                                <IonIcon slot="start" icon={create} />
                                {t('common.edit')}
                              </IonButton>
                            )}
                          </div>
                        </article>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
              {isError && allInventory.length > 0 && (
                <div className="workspace-state" role="alert">
                  <p>{t('common.loadMoreError')}</p>
                  <Button onClick={() => refetch()} variant="outline">
                    {t('common.retry')}
                  </Button>
                </div>
              )}
              <IonInfiniteScroll
                threshold="50%"
                onIonInfinite={loadMore}
                disabled={!hasMore || isError}
              >
                <IonInfiniteScrollContent loadingText={t('inventory.loadingMore')} />
              </IonInfiniteScroll>
            </>
          )}
        </div>

        {selectedItem && (
          <IonModal
            isOpen={showModal}
            onDidDismiss={() => {
              setShowModal(false);
              setSelectedItem(null);
            }}
          >
            <div className="ion-page">
              <IonHeader>
                <IonToolbar>
                  <IonTitle>{t('inventory.updateInventoryTitle')}</IonTitle>
                  <IonButtons slot="end">
                    <IonButton onClick={() => setShowModal(false)}>
                      <IonIcon icon={close} />
                    </IonButton>
                  </IonButtons>
                </IonToolbar>
              </IonHeader>
              <IonContent className="ion-padding">
                <div className="space-y-4">
                  <div>
                    <h2 className="font-semibold text-lg">{selectedItem.variant?.product?.name}</h2>
                    <p className="text-gray-600">
                      {t('products.sku')}: {selectedItem.variant?.sku}
                    </p>
                  </div>

                  <Input
                    error={fieldError(updateInventoryError, 'quantity')}
                    label={t('inventory.physicalQuantityRequired')}
                    type="number"
                    value={quantity}
                    onChange={setQuantity}
                    min={0}
                    inputMode="decimal"
                    placeholder={t('inventory.enterQuantityPlaceholder')}
                  />

                  {saleableQuantity(selectedItem) !== physicalQuantity(selectedItem) && (
                    <p className="text-sm text-gray-600">
                      {t('inventory.saleableAfterExpiry', {
                        count: saleableQuantity(selectedItem),
                      })}
                    </p>
                  )}

                  <Input
                    error={fieldError(updateInventoryError, 'low_stock_threshold')}
                    label={t('inventory.lowStockThresholdLabel')}
                    type="number"
                    value={lowStockThreshold}
                    onChange={setLowStockThreshold}
                    min={0}
                    inputMode="numeric"
                    placeholder={t('inventory.enterLowStockPlaceholder')}
                  />

                  {selectedItem.version !== undefined && (
                    <Input
                      error={fieldError(updateInventoryError, 'count_reason')}
                      label={t('inventory.countReason')}
                      value={countReason}
                      onChange={setCountReason}
                      maxLength={255}
                      required
                    />
                  )}
                  <div className="mt-6">
                    <Button
                      onClick={handleUpdateInventory}
                      disabled={
                        updating ||
                        !quantity ||
                        (selectedItem.version !== undefined && countReason.trim().length < 4)
                      }
                      loading={updating}
                    >
                      {t('inventory.updateInventoryButton')}
                    </Button>
                  </div>
                </div>
              </IonContent>
            </div>
          </IonModal>
        )}

        <IonToast
          isOpen={showSuccess}
          message={t('inventory.inventoryUpdatedSuccess')}
          duration={2000}
          color="success"
          onDidDismiss={() => setShowSuccess(false)}
        />

        <IonToast
          isOpen={showError}
          message={errorMessage}
          duration={3000}
          color="danger"
          onDidDismiss={() => setShowError(false)}
        />
      </IonContent>
    </IonPage>
  );
};
