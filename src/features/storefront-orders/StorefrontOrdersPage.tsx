import { FieldFeedback } from '@components/FieldFeedback';
import { apiErrorMessage } from '@core/services/notificationService';
import { fieldError } from '@core/services/fieldErrors';
import { SelectionControl } from '@components/SelectionControl';
import { useDeviceWriteAccess } from '@core/commercial/useDeviceWriteAccess';
import React, { useEffect, useState } from 'react';
import { useHistory, useLocation } from 'react-router-dom';
import {
  IonButton,
  IonCard,
  IonCardContent,
  IonChip,
  IonContent,
  IonPage,
  IonRefresher,
  IonRefresherContent,
  IonSegment,
  IonSegmentButton,
  IonLabel,
  IonInput,
  IonTextarea,
  IonToggle,
} from '@ionic/react';
import { Navbar } from '@components/Navbar';
import { EmptyState, Loading } from '@components';
import { useTranslation } from 'react-i18next';
import { formatCurrency } from '@utils/helpers';
import {
  useGetIncomingStorefrontOrdersQuery,
  useUpdateStorefrontOrderStatusMutation,
  type StorefrontOrderStatus,
  useCreateStorefrontOfferMutation,
  useDeleteStorefrontOfferMutation,
  useGetStorefrontOffersQuery,
  useUpdateStorefrontOfferMutation,
} from '@core/api/storefrontOrderApi';
import { useGetProductByIdQuery, useGetProductsQuery } from '@core/api/productApi';
import { useAppSelector } from '@core/hooks';
import { selectCurrentUser } from '@core/auth/authSlice';

const storefrontBaseUrl = (
  import.meta.env.VITE_CUSTOMER_STOREFRONT_URL || 'https://kirana-customer.pages.dev'
).replace(/\/$/, '');

const nextActions: Partial<Record<StorefrontOrderStatus, StorefrontOrderStatus[]>> = {
  PLACED: ['ACCEPTED', 'CANCELLED'],
  ACCEPTED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
};

const StorefrontOrdersPage: React.FC = () => {
  const { t } = useTranslation();
  const deviceWrite = useDeviceWriteAccess('ONLINE_ORDERS');
  const history = useHistory();
  const { search } = useLocation();
  const carriedProduct = new URLSearchParams(search).get('offerProduct') ?? '';
  const requestedProductId = /^[1-9]\d{0,18}$/.test(carriedProduct) ? carriedProduct : '';
  const currentUser = useAppSelector(selectCurrentUser);
  const [section, setSection] = useState<'orders' | 'offers'>('orders');
  const [linkCopied, setLinkCopied] = useState(false);
  const [actionError, setActionError] = useState('');
  const {
    data,
    isLoading,
    isError: ordersFailed,
    refetch,
  } = useGetIncomingStorefrontOrdersQuery(undefined, {
    pollingInterval: 10_000,
    refetchOnFocus: true,
    refetchOnReconnect: true,
  });
  const {
    data: offerData,
    isLoading: offersLoading,
    isError: offersFailed,
    refetch: refetchOffers,
  } = useGetStorefrontOffersQuery();
  const { data: productData } = useGetProductsQuery({ take: 100 });
  const [updateStatus, { isLoading: updating }] = useUpdateStorefrontOrderStatusMutation();
  const [createOffer, { isLoading: creatingOffer, error: createOfferError }] =
    useCreateStorefrontOfferMutation();
  const [updateOffer] = useUpdateStorefrontOfferMutation();
  const [deleteOffer] = useDeleteStorefrontOfferMutation();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [badgeText, setBadgeText] = useState('TODAY’S OFFER');
  const [productId, setProductId] = useState('');
  const [publishNow, setPublishNow] = useState(true);
  const carried = useGetProductByIdQuery(requestedProductId, { skip: !requestedProductId });
  useEffect(() => {
    if (!requestedProductId) return;
    setSection('offers');
    setTitle('');
    setDescription('');
    setProductId(requestedProductId);
    setPublishNow(false);
  }, [requestedProductId]);
  const loadedCarriedProduct = carried.currentData?.data;
  const orders = data?.data ?? [];
  const offers = offerData?.data ?? [];
  const catalogue = productData?.data ?? [];
  const products =
    loadedCarriedProduct && !catalogue.some((product) => product.id === loadedCarriedProduct.id)
      ? [loadedCarriedProduct, ...catalogue]
      : catalogue;
  const tenantId = currentUser?.tenant?.id;
  const storefrontUrl = tenantId ? `${storefrontBaseUrl}/shop/shop-${tenantId}` : '';

  const runAction = async (action: () => Promise<unknown>, fallback: string) => {
    setActionError('');
    try {
      await action();
      return true;
    } catch (error: unknown) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setActionError(apiErrorMessage(error, fallback));
      }
      return false;
    }
  };

  const changeOfferVisibility = (id: string, active: boolean) =>
    runAction(
      () => updateOffer({ id, data: { is_active: active } }).unwrap(),
      t('errors.failedToUpdate')
    );
  const removeOffer = (id: string) =>
    runAction(() => deleteOffer(id).unwrap(), t('errors.failedToUpdate'));
  const changeStatus = (id: string, status: StorefrontOrderStatus) =>
    runAction(() => updateStatus({ id, status }).unwrap(), t('errors.failedToUpdate'));

  const copyStorefrontLink = async () => {
    if (!storefrontUrl) return;
    await navigator.clipboard.writeText(storefrontUrl);
    setLinkCopied(true);
    window.setTimeout(() => setLinkCopied(false), 2000);
  };

  const shareStorefrontLink = async () => {
    if (!storefrontUrl) return;
    if (navigator.share) {
      await navigator.share({
        title: currentUser?.tenant?.name || t('storefrontOrders.share.title'),
        text: t('storefrontOrders.share.message'),
        url: storefrontUrl,
      });
      return;
    }
    await copyStorefrontLink();
  };

  const submitOffer = async (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!deviceWrite || (productId && !products.some((product) => product.id === productId)))
      return;
    const saved = await runAction(
      () =>
        createOffer({
          title: title.trim(),
          description: description.trim() || null,
          badge_text: badgeText.trim() || null,
          product_id: productId || null,
          is_active: publishNow,
        }).unwrap(),
      t('errors.failedToCreate')
    );
    if (!saved) return;
    setTitle('');
    setDescription('');
    setProductId('');
  };

  const renderOrderSection = () => {
    if (section === 'offers') {
      const renderOffers = () => {
        if (offersLoading) {
          return <Loading isOpen />;
        }
        if (offers.length === 0) {
          return offersFailed ? (
            <></>
          ) : (
            <EmptyState message={t('storefrontOrders.offerEditor.empty')} />
          );
        }
        return (
          <>
            {offers.map((offer) => (
              <IonCard key={offer.id}>
                <IonCardContent>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
                    <div>
                      <IonChip color={offer.is_active ? 'success' : 'medium'}>
                        {offer.is_active
                          ? t('storefrontOrders.offerEditor.published')
                          : t('storefrontOrders.offerEditor.draft')}
                      </IonChip>
                      <h2>{offer.title}</h2>
                      {offer.description && <p>{offer.description}</p>}
                      {offer.product?.name && (
                        <p>
                          <strong>{t('storefrontOrders.offerEditor.product')}:</strong>{' '}
                          {offer.product.name}
                        </p>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'start' }}>
                      <IonButton
                        fill="outline"
                        onClick={() =>
                          deviceWrite && void changeOfferVisibility(offer.id, !offer.is_active)
                        }
                      >
                        {offer.is_active
                          ? t('storefrontOrders.offerEditor.unpublish')
                          : t('storefrontOrders.offerEditor.publish')}
                      </IonButton>
                      <IonButton
                        fill="clear"
                        color="danger"
                        disabled={!deviceWrite}
                        onClick={() => void removeOffer(offer.id)}
                      >
                        {t('common.delete')}
                      </IonButton>
                    </div>
                  </div>
                </IonCardContent>
              </IonCard>
            ))}
          </>
        );
      };
      return (
        <>
          <IonCard>
            <IonCardContent>
              <form onSubmit={(event) => void submitOffer(event)} className="space-y-4">
                <div>
                  <h2>{t('storefrontOrders.offerEditor.title')}</h2>
                  <p>{t('storefrontOrders.offerEditor.help')}</p>
                </div>
                <FieldFeedback error={fieldError(createOfferError, 'title')}>
                  <IonInput
                    label={t('storefrontOrders.offerEditor.name')}
                    labelPlacement="stacked"
                    fill="outline"
                    value={title}
                    maxlength={120}
                    required
                    onIonInput={(event) => setTitle(String(event.detail.value ?? ''))}
                  />
                </FieldFeedback>
                <FieldFeedback error={fieldError(createOfferError, 'description')}>
                  <IonTextarea
                    label={t('storefrontOrders.offerEditor.description')}
                    labelPlacement="stacked"
                    fill="outline"
                    value={description}
                    maxlength={300}
                    onIonInput={(event) => setDescription(String(event.detail.value ?? ''))}
                  />
                </FieldFeedback>
                <FieldFeedback error={fieldError(createOfferError, 'badgeText', 'badge_text')}>
                  <IonInput
                    label={t('storefrontOrders.offerEditor.badge')}
                    labelPlacement="stacked"
                    fill="outline"
                    value={badgeText}
                    maxlength={40}
                    onIonInput={(event) => setBadgeText(String(event.detail.value ?? ''))}
                  />
                </FieldFeedback>
                <label style={{ display: 'grid', gap: 6 }}>
                  <strong>{t('storefrontOrders.offerEditor.product')}</strong>
                  <SelectionControl
                    error={fieldError(createOfferError, 'productId', 'product_id')}
                    value={productId}
                    onChange={(event) => setProductId(event.target.value)}
                    style={{ minHeight: 48, padding: '0 12px', borderRadius: 10 }}
                  >
                    <option value="">{t('storefrontOrders.offerEditor.noProduct')}</option>
                    {products.map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.name}
                      </option>
                    ))}
                  </SelectionControl>
                </label>
                <IonToggle
                  checked={publishNow}
                  onIonChange={(event) => setPublishNow(event.detail.checked)}
                >
                  {t('storefrontOrders.offerEditor.publishNow')}
                </IonToggle>
                <IonButton
                  type="submit"
                  disabled={
                    !deviceWrite ||
                    creatingOffer ||
                    title.trim().length < 3 ||
                    Boolean(productId && !products.some((product) => product.id === productId))
                  }
                >
                  {t('storefrontOrders.offerEditor.create')}
                </IonButton>
              </form>
            </IonCardContent>
          </IonCard>
          {renderOffers()}
        </>
      );
    }
    if (isLoading) {
      return <Loading isOpen />;
    }
    if (orders.length === 0) {
      return ordersFailed ? <></> : <EmptyState message={t('storefrontOrders.empty')} />;
    }
    return (
      <>
        {orders.map((order) => (
          <IonCard key={order.id}>
            <IonCardContent>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <div>
                  <strong>
                    #{order.id} · {order.contact_name || t('storefrontOrders.customer')}
                  </strong>
                  <p>
                    {order.contact_phone} ·{' '}
                    {t(`storefrontOrders.fulfillment.${order.fulfillment_type}`)}
                  </p>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <IonChip>{t(`storefrontOrders.status.${order.status}`)}</IonChip>
                  <h2>{formatCurrency(Number(order.total_amount))}</h2>
                </div>
              </div>
              {order.delivery_address_snapshot && (
                <p>
                  <strong>{t('storefrontOrders.address')}:</strong>{' '}
                  {order.delivery_address_snapshot}
                </p>
              )}
              {order.customer_note && (
                <p>
                  <strong>{t('storefrontOrders.note')}:</strong> {order.customer_note}
                </p>
              )}
              <div style={{ margin: '12px 0', display: 'grid', gap: 6 }}>
                {order.order_items.map((item) => (
                  <div
                    key={item.id}
                    style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}
                  >
                    <span>
                      {item.product_name || t('storefrontOrders.item')}
                      {item.size ? ` · ${item.size}` : ''}
                      {` × ${item.quantity}`}
                    </span>
                    <strong>{formatCurrency(Number(item.total_price))}</strong>
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {(nextActions[order.status] ?? []).map((status) => (
                  <IonButton
                    key={status}
                    disabled={!deviceWrite || updating}
                    color={status === 'CANCELLED' ? 'danger' : 'primary'}
                    fill={status === 'CANCELLED' ? 'outline' : 'solid'}
                    onClick={() => void changeStatus(order.id, status)}
                  >
                    {t(`storefrontOrders.actions.${status}`)}
                  </IonButton>
                ))}
                {order.status === 'READY' && order.invoice_status !== 'PAID' && (
                  <IonButton
                    disabled={!order.invoice_id}
                    onClick={() => {
                      if (!order.invoice_id) return;
                      history.push(
                        `/invoices/${encodeURIComponent(order.invoice_id)}?returnTo=${encodeURIComponent('/storefront-orders')}&orderId=${encodeURIComponent(order.id)}`
                      );
                    }}
                  >
                    {t('storefrontOrders.actions.COLLECT_PAYMENT')}
                  </IonButton>
                )}
                {order.status === 'READY' && order.invoice_status === 'PAID' && (
                  <IonButton
                    disabled={!deviceWrite || updating}
                    onClick={() => void changeStatus(order.id, 'COMPLETED')}
                  >
                    {t('storefrontOrders.actions.COMPLETED')}
                  </IonButton>
                )}
              </div>
            </IonCardContent>
          </IonCard>
        ))}
      </>
    );
  };
  return (
    <IonPage>
      <Navbar title={t('storefrontOrders.title')} />
      <IonContent>
        <IonRefresher
          slot="fixed"
          onIonRefresh={async (event) => {
            if (section === 'offers') await refetchOffers();
            else await refetch();
            event.detail.complete();
          }}
        >
          <IonRefresherContent />
        </IonRefresher>
        <div className="workspace-page">
          <div className="workspace-header">
            <div>
              <h1>{t('storefrontOrders.title')}</h1>
              <p>{t('storefrontOrders.subtitle')}</p>
            </div>
          </div>
          {storefrontUrl && (
            <IonCard>
              <IonCardContent>
                <div style={{ display: 'grid', gap: 10 }}>
                  <div>
                    <h2>{t('storefrontOrders.share.title')}</h2>
                    <p>{t('storefrontOrders.share.help')}</p>
                  </div>
                  <a href={storefrontUrl} target="_blank" rel="noreferrer">
                    {storefrontUrl}
                  </a>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <IonButton
                      fill="outline"
                      onClick={() =>
                        void runAction(copyStorefrontLink, t('storefrontOrders.share.failed'))
                      }
                    >
                      {linkCopied
                        ? t('storefrontOrders.share.copied')
                        : t('storefrontOrders.share.copy')}
                    </IonButton>
                    <IonButton
                      onClick={() =>
                        void runAction(shareStorefrontLink, t('storefrontOrders.share.failed'))
                      }
                    >
                      {t('storefrontOrders.share.share')}
                    </IonButton>
                  </div>
                </div>
              </IonCardContent>
            </IonCard>
          )}
          <IonSegment
            value={section}
            onIonChange={(event) => setSection(event.detail.value as 'orders' | 'offers')}
            style={{ marginBottom: 18 }}
          >
            <IonSegmentButton value="orders">
              <IonLabel>{t('storefrontOrders.ordersTab')}</IonLabel>
            </IonSegmentButton>
            <IonSegmentButton value="offers">
              <IonLabel>{t('storefrontOrders.offersTab')}</IonLabel>
            </IonSegmentButton>
          </IonSegment>
          {actionError && <p role="alert">{actionError}</p>}
          {(section === 'offers' ? offersFailed : ordersFailed) && (
            <div role="alert">
              <p>{t('storefrontOrders.loadError')}</p>
              <IonButton onClick={() => (section === 'offers' ? refetchOffers() : refetch())}>
                {t('common.retry')}
              </IonButton>
            </div>
          )}
          {renderOrderSection()}
        </div>
      </IonContent>
    </IonPage>
  );
};

export default StorefrontOrdersPage;
