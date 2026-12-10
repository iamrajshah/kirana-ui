import React from 'react';
import i18n from './counterTranslations';
import { priceBill, type Snapshot, type Entry } from './counterJournal';
const money = (paise: number) => '₹' + (paise / 100).toFixed(2);
export function CounterReceipt({ s, e }: Readonly<{ s: Snapshot; e: Entry }>) {
  const customer = s.customers.find((c) => c.id === e.customer);
  const priced = priceBill(s, e.lines, e.billDiscount).map((line, i) => ({
    ...line,
    quantity: e.lines[i].quantity,
  }));
  const intra = (e.place ?? customer?.state_code ?? s.seller.state_code) === s.seller.state_code;
  const gst = priced.reduce((sum, line) => sum + line.tax, 0);
  const central = priced.reduce((sum, line) => sum + Math.floor(line.tax / 2), 0);
  const savings = priced.every((line) => line.product.mrp != null)
    ? Math.max(
        0,
        priced.reduce((sum, line) => sum + line.product.mrp! * line.quantity - line.total, 0)
      )
    : 0;
  const receiptTitle = () => {
    if (e.collectInvoice) {
      return i18n.t('offlineCounter.collectionReceipt');
    }
    if (s.mode === 'GST_TAX_INVOICE') {
      return i18n.t('offlineCounter.taxInvoice');
    }
    return i18n.t('offlineCounter.salesReceipt');
  };
  return (
    <article aria-label={i18n.t('offlineCounter.issuedReceipt')}>
      <h2>{s.seller.supplier_name}</h2>
      <p>
        {s.seller.address_line1} {s.seller.phone}
      </p>
      <h3>{receiptTitle()}</h3>
      <p>
        {s.numbers[e.seq - 1]} ·{' '}
        {new Date(e.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
      </p>
      {s.mode === 'GST_TAX_INVOICE' && (
        <p>
          {' '}
          {i18n.t('offlineCounter.gstin')} {s.seller.gstin} {i18n.t('offlineCounter.supply')}{' '}
          {e.place ?? customer?.state_code ?? s.seller.state_code}
        </p>
      )}
      <p>
        {customer?.name ?? i18n.t('offlineCounter.walkInCustomer')} {customer?.gstin}
      </p>
      {e.collectInvoice ? (
        <p>
          {i18n.t('offlineCounter.paymentFor')} {e.collectInvoice}
        </p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>{i18n.t('offlineCounter.item')}</th>
              <th>{i18n.t('offlineCounter.qty')}</th>
              <th>{i18n.t('offlineCounter.rate')}</th>
              <th>{i18n.t('offlineCounter.tax')}</th>
              <th>{i18n.t('offlineCounter.amount')}</th>
            </tr>
          </thead>
          <tbody>
            {e.lines.map((line, index) => {
              const { product, tax, total } = priced[index];
              return (
                <tr key={line.id}>
                  <td>
                    {product.name}
                    {s.mode === 'GST_TAX_INVOICE' && (
                      <small>
                        {' '}
                        {i18n.t('offlineCounter.hsn')} {product.hsn} {i18n.t('offlineCounter.gst')}{' '}
                        {product.gst / 100}%
                      </small>
                    )}
                  </td>
                  <td>{line.quantity}</td>
                  <td>{money(priced[index].rate)}</td>
                  <td>{money(tax)}</td>
                  <td>{money(total)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {gst > 0 && (
        <p>
          {intra ? (
            <>
              {' '}
              {i18n.t('offlineCounter.cgst')} {money(central)} {i18n.t('offlineCounter.sgst')}{' '}
              {money(gst - central)}
            </>
          ) : (
            <>
              {i18n.t('offlineCounter.igst')} {money(gst)}
            </>
          )}
        </p>
      )}
      {savings > 0 && (
        <p>
          {i18n.t('offlineCounter.savings')} {money(savings)}
        </p>
      )}
      <p>
        {' '}
        {i18n.t('offlineCounter.total')} <b>{money(e.total)}</b>
      </p>
      <p>
        {' '}
        {i18n.t('offlineCounter.cashReceived')} <b>{money(e.cash)}</b>
      </p>
      {e.total > e.cash && (
        <p>
          {' '}
          {i18n.t('offlineCounter.addedKhata')} <b>{money(e.total - e.cash)}</b>
        </p>
      )}
      {s.seller.footer && <p>{s.seller.footer}</p>}
    </article>
  );
}
