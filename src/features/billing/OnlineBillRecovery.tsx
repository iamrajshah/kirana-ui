import React from 'react';
import { IonContent } from '@ionic/react';
import { Link } from 'react-router-dom';
import { apiSlice } from '@core/api/apiSlice';
import i18n from '../offline/counterTranslations';

const lookup = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    onlineCheckoutOutcome: builder.query<{ data: string | null }, string>({
      query: (key) => ({
        url: '/invoices/checkout-outcome/' + encodeURIComponent(key),
        cache: 'no-store',
      }),
    }),
  }),
});
export function OnlineBillRecovery({
  billKey,
  children,
}: Readonly<{
  billKey: string;
  children: React.ReactNode;
}>) {
  const result = lookup.useOnlineCheckoutOutcomeQuery(billKey, { refetchOnMountOrArgChange: true });
  if (result.isFetching || result.isError || result.currentData?.data)
    return (
      <IonContent>
        <section className="offline-counter" role="status">
          {result.currentData?.data ? (
            <Link to={'/invoices/' + result.currentData.data}>
              {i18n.t('offlineCounter.openIssued')}
            </Link>
          ) : result.isError ? (
            <button onClick={() => result.refetch()}>{i18n.t('common.retry')}</button>
          ) : (
            i18n.t('common.loading')
          )}
        </section>
      </IonContent>
    );
  return <>{children}</>;
}
