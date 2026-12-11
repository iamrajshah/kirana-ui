import React from 'react';
import { IonContent } from '@ionic/react';
import { Link } from 'react-router-dom';
import { apiSlice } from '@core/api/apiSlice';
import i18n from '../offline/counterTranslations';

const lookup = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    onlineCheckoutOutcome: builder.query<
      { data: string | null },
      { billKey: string; owner: string }
    >({
      query: ({ billKey }) => ({
        url: '/invoices/checkout-outcome/' + encodeURIComponent(billKey),
        cache: 'no-store',
      }),
    }),
  }),
});
export function OnlineBillRecovery({
  billKey,
  owner,
  children,
}: Readonly<{
  billKey: string;
  owner: string;
  children: React.ReactNode;
}>) {
  const result = lookup.useOnlineCheckoutOutcomeQuery(
    { billKey, owner },
    { refetchOnMountOrArgChange: true }
  );
  const issued = result.currentData?.data;
  if (!result.isFetching && !result.isError && issued === null) return <>{children}</>;

  let recovery: React.ReactNode = i18n.t('common.loading');
  if (typeof issued === 'string' && issued) {
    recovery = <Link to={'/invoices/' + issued}>{i18n.t('offlineCounter.openIssued')}</Link>;
  } else if (!result.isFetching && (result.isError || result.isSuccess)) {
    recovery = <button onClick={() => void result.refetch()}>{i18n.t('common.retry')}</button>;
  }
  return (
    <IonContent>
      <section className="offline-counter" role="status">
        {recovery}
      </section>
    </IonContent>
  );
}
