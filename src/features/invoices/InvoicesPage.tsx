import React, { useState, useEffect } from 'react';
import {
  IonContent,
  IonPage,
  IonList,
  IonBadge,
  IonCard,
  IonCardContent,
  IonIcon,
  IonInfiniteScroll,
  IonInfiniteScrollContent,
  IonSegment,
  IonSegmentButton,
  IonLabel,
} from '@ionic/react';
import { useHistory } from 'react-router-dom';
import { Navbar } from '@components/Navbar';
import { SearchBar, Loading, EmptyState, Button } from '@components';
import { useGetInvoicesQuery } from '@core/api/invoiceApi';
import { formatCurrency } from '@utils/helpers';
import { documentText } from 'ionicons/icons';
import { useRequestSettledInfiniteScroll } from '@hooks/useRequestSettledInfiniteScroll';
import type { Invoice, InvoiceStatus } from '@core/types';
import './InvoicesPage.css';
import { useTranslation } from 'react-i18next';
import { invoiceMatchesSearch } from '@utils/formValidation';

export const InvoicesPage: React.FC = () => {
  const [search, setSearch] = useState('');
  const [skip, setSkip] = useState(0);
  const { t, i18n } = useTranslation();

  const [allInvoices, setAllInvoices] = useState<Invoice[]>([]);
  const [statusFilter, setStatusFilter] = useState<InvoiceStatus | 'ALL'>('ALL');
  const take = 50;
  const history = useHistory();

  // Load all invoices without status filter - filter locally instead
  const {
    currentData: data,
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useGetInvoicesQuery({
    skip,
    take,
  });

  // Accumulate invoices as they're fetched
  useEffect(() => {
    if (data?.data) {
      if (skip === 0) {
        setAllInvoices(data.data);
      } else {
        setAllInvoices((prev) => {
          const existingIds = new Set(prev.map((invoice) => invoice.id));
          const newInvoices = data.data.filter((invoice) => !existingIds.has(invoice.id));
          return [...prev, ...newInvoices];
        });
      }
    }
  }, [data, skip]);

  const hasMore =
    data !== undefined && skip + data.data.length < data.pagination.total && data.data.length > 0;
  const canLoadMore = hasMore && !isFetching && !isError;
  const beginLoadMore = useRequestSettledInfiniteScroll({
    currentData: data,
    isError,
    isFetching,
    requestKey: String(skip),
  });
  const advancePage = () => {
    if (canLoadMore) setSkip(skip + data.data.length);
  };
  const loadMore = (event: CustomEvent) => {
    if (beginLoadMore(event, canLoadMore)) advancePage();
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'PAID':
        return 'success';
      case 'UNPAID':
        return 'danger';
      case 'PARTIAL':
        return 'warning';
      case 'DRAFT':
        return 'medium';
      case 'FINALIZED':
        return 'primary';
      case 'CANCELLED':
        return 'dark';
      default:
        return 'medium';
    }
  };

  const statusLabels: Record<string, string> = {
    DRAFT: t('invoices.draft'),
    FINALIZED: t('invoices.finalized'),
    UNPAID: t('invoices.unpaid'),
    PARTIAL: t('invoices.partial'),
    PAID: t('invoices.paid'),
    CANCELLED: t('invoices.cancelled'),
  };

  // Filter invoices based on search and status locally
  const filteredInvoices = allInvoices.filter((invoice) => {
    // Status filter
    if (statusFilter !== 'ALL' && invoice.status !== statusFilter) {
      return false;
    }

    // Search filter
    return invoiceMatchesSearch(invoice, search);
  });

  const renderInvoices = () => {
    if (isLoading && allInvoices.length === 0) {
      return <Loading isOpen={isLoading} />;
    }
    if (isError && allInvoices.length === 0) {
      return (
        <div className="workspace-state">
          <p>{t('invoices.loadError')}</p>
          <Button onClick={() => refetch()} variant="outline">
            {t('common.retry')}
          </Button>
        </div>
      );
    }
    if (filteredInvoices.length === 0) {
      return (
        <>
          <EmptyState
            message={
              search || statusFilter !== 'ALL'
                ? t('invoices.noInvoicesSearch')
                : t('invoices.noInvoicesFound')
            }
          />
          {canLoadMore && <Button onClick={advancePage}>{t('common.next')}</Button>}
        </>
      );
    }
    return (
      <>
        <IonList className="ion-no-padding workspace-grid invoice-grid">
          <>
            {filteredInvoices.reduce((acc: React.ReactNode[], inv, index) => {
              const currentDate = new Date(inv.created_at).toLocaleDateString(
                i18n?.language || 'en-US',
                {
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                }
              );

              const prevInv = index > 0 ? filteredInvoices[index - 1] : null;
              const prevDate = prevInv
                ? new Date(prevInv.created_at).toLocaleDateString(i18n?.language || 'en-US', {
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                  })
                : null;

              if (currentDate !== prevDate) {
                acc.push(
                  <div key={`divider-${currentDate}`} className="invoice-date-divider">
                    {currentDate}
                  </div>
                );
              }

              const invoicePaymentLabel = () => {
                if (
                  inv.status !== 'DRAFT' &&
                  inv.status !== 'CANCELLED' &&
                  ((inv.balance_amount && inv.balance_amount > 0) ||
                    (inv.total_amount || 0) - (inv.paid_amount || 0) > 0)
                ) {
                  return (
                    <span className="invoice-record-due">
                      {t('invoices.due')}:{' '}
                      {formatCurrency((inv.total_amount || 0) - (inv.paid_amount || 0))}
                    </span>
                  );
                }
                if (inv.status === 'PAID') {
                  return <span className="invoice-record-paid">{t('invoices.paidCheck')}</span>;
                }
                return null;
              };
              acc.push(
                <IonCard
                  key={inv.id}
                  className="workspace-record invoice-record"
                  button
                  onClick={() => history.push(`/invoices/${inv.id}`)}
                  aria-label={`${inv.invoice_number}, ${statusLabels[inv.status] || inv.status}`}
                >
                  <IonCardContent>
                    {/* Header: Invoice # and Status */}
                    <div className="invoice-record-header">
                      <div className="invoice-record-identity">
                        <IonIcon icon={documentText} color="primary" />
                        <h3>{inv.invoice_number}</h3>
                        <span className="invoice-record-time">
                          {new Date(inv.created_at).toLocaleTimeString(i18n?.language || 'en-US', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <IonBadge color={getStatusColor(inv.status)} mode="ios">
                        {statusLabels[inv.status] || inv.status}
                      </IonBadge>
                    </div>

                    {/* Customer Info - Single Line */}
                    {inv.customer && (
                      <div className="invoice-record-customer">
                        {inv.customer.name} • {inv.customer.phone}
                      </div>
                    )}

                    {/* Amount Summary - Compact */}
                    <div className="invoice-record-amounts">
                      <span className="invoice-record-total">
                        {formatCurrency(inv.total_amount || 0)}
                      </span>

                      {invoicePaymentLabel()}
                    </div>
                  </IonCardContent>
                </IonCard>
              );

              return acc;
            }, [] as React.ReactNode[])}
          </>
        </IonList>

        <IonInfiniteScroll threshold="50%" onIonInfinite={loadMore} disabled={!canLoadMore}>
          <IonInfiniteScrollContent loadingText={t('invoices.loadingMore')} />
        </IonInfiniteScroll>
      </>
    );
  };
  return (
    <IonPage>
      <Navbar title={t('invoices.title')} />
      <IonContent>
        <div className="workspace-page">
          <div className="workspace-header">
            <div>
              <h1>{t('invoices.title')}</h1>
              <p>{t('invoices.pageHint')}</p>
            </div>
          </div>
          <SearchBar
            value={search}
            onChange={setSearch}
            placeholder={t('invoices.searchPlaceholder')}
          />

          {/* Status Filter */}
          <div className="mt-3 mb-3">
            <IonSegment
              key={statusFilter}
              value={statusFilter}
              onIonChange={(e) =>
                setStatusFilter((e.detail.value as InvoiceStatus | 'ALL') || 'ALL')
              }
              scrollable
            >
              <IonSegmentButton value="ALL">
                <IonLabel>{t('invoices.all')}</IonLabel>
              </IonSegmentButton>
              <IonSegmentButton value="DRAFT">
                <IonLabel>{t('invoices.draft')}</IonLabel>
              </IonSegmentButton>
              <IonSegmentButton value="UNPAID">
                <IonLabel>{t('invoices.unpaid')}</IonLabel>
              </IonSegmentButton>
              <IonSegmentButton value="PARTIAL">
                <IonLabel>{t('invoices.partial')}</IonLabel>
              </IonSegmentButton>
              <IonSegmentButton value="PAID">
                <IonLabel>{t('invoices.paid')}</IonLabel>
              </IonSegmentButton>
              <IonSegmentButton value="CANCELLED">
                <IonLabel>{t('invoices.cancelled')}</IonLabel>
              </IonSegmentButton>
            </IonSegment>
          </div>

          {isError && allInvoices.length > 0 && (
            <div role="status">
              <p>{t('common.loadMoreError')}</p>
              <Button onClick={() => refetch()} variant="outline">
                {t('common.retry')}
              </Button>
            </div>
          )}
          {renderInvoices()}
        </div>
      </IonContent>
    </IonPage>
  );
};
