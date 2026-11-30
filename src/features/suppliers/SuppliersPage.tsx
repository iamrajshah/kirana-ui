import { fieldError } from '@core/services/fieldErrors';
import { focusFirstEditable } from '@components/keyboardNavigation';
import { SelectionControl, SelectionOption } from '@components/SelectionControl';
import { useDeviceWriteAccess } from '@core/commercial/useDeviceWriteAccess';
import React, { useState, useEffect, useRef } from 'react';
import { createIdempotentAttempt } from '@utils/idempotentAttempt';
import type { Supplier, SupplierPaymentMode } from '../../core/api/supplierApi';
import {
  IonPage,
  IonContent,
  IonItem,
  IonLabel,
  IonFab,
  IonFabButton,
  IonIcon,
  IonSpinner,
  IonRefresher,
  IonRefresherContent,
  IonButtons,
  IonButton,
  IonModal,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonItemSliding,
  IonItemOptions,
  IonItemOption,
  RefresherEventDetail,
  IonInfiniteScroll,
  IonInfiniteScrollContent,
} from '@ionic/react';
import { add, close, pencil, cash } from 'ionicons/icons';
import { useTranslation } from 'react-i18next';
import { useHistory } from 'react-router';
import { Navbar } from '@components/Navbar';

import {
  useGetSuppliersQuery,
  useCreateSupplierMutation,
  useUpdateSupplierMutation,
  useMakeSupplierPaymentMutation,
} from '../../core/api/supplierApi';
import { Input, Button, SearchBar } from '../../components';
import { formatCurrency } from '@utils/helpers';
import { useAppSelector } from '../../core/hooks';
import { selectCurrentUser } from '../../core/auth/authSlice';
import { hasPermission } from '../../core/permissions/permissions';
import notificationService from '@core/services/notificationService';
import '../products/stock-workspace.css';
import { validatePartyForm, type PartyFieldError } from '@utils/formValidation';
import { useGetFirmsQuery } from '@core/api/firmApi';
import {
  balanceForFirm,
  buildSupplierPaymentPayload,
  hasPayableFirmBalance,
  payableFirmBalances,
  paymentFitsFirmBalance,
  preferredPayableFirmId,
} from './supplierFirmPayment';

const SuppliersPage: React.FC = () => {
  const { t } = useTranslation();
  const deviceWrite = useDeviceWriteAccess('SUPPLIERS');
  const history = useHistory();
  const user = useAppSelector(selectCurrentUser);
  const userRoles = user?.roles || [];
  const hasCreatePermission = deviceWrite && hasPermission(userRoles, 'SUPPLIER_CREATE');
  const hasUpdatePermission = deviceWrite && hasPermission(userRoles, 'SUPPLIER_UPDATE');

  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [allSuppliers, setAllSuppliers] = useState<Supplier[]>([]);
  const limit = 50;
  const [showModal, setShowModal] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentSupplier, setPaymentSupplier] = useState<Supplier | null>(null);

  // Form state
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [gstin, setGstin] = useState('');
  const [stateName, setStateName] = useState('');
  const [stateCode, setStateCode] = useState('');
  const [taxIdentityError, setTaxIdentityError] = useState('');
  const [defaultFirmId, setDefaultFirmId] = useState('');
  const [formErrors, setFormErrors] = useState<Partial<Record<PartyFieldError, string>>>({});

  // Payment form state
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState<SupplierPaymentMode>('CASH');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [paymentFirmId, setPaymentFirmId] = useState('');

  const { data, isLoading, isFetching, isError, refetch } = useGetSuppliersQuery({ page, limit });
  const [createSupplier, { isLoading: creating, error: createSupplierError }] =
    useCreateSupplierMutation();
  const [updateSupplier, { isLoading: updating, error: updateSupplierError }] =
    useUpdateSupplierMutation();
  const [makePayment, { isLoading: processingPayment, error: makePaymentError }] =
    useMakeSupplierPaymentMutation();
  const paymentAttempt = useRef(createIdempotentAttempt());
  const { data: firmsData } = useGetFirmsQuery({ active: true });
  const firms = firmsData?.data.firms || [];

  // Accumulate suppliers as they're fetched
  useEffect(() => {
    if (data?.data) {
      if (page === 1) {
        setAllSuppliers(data.data);
      } else {
        setAllSuppliers((prev) => {
          const existingIds = new Set(prev.map((s) => s.id));
          const newSuppliers = data.data.filter((s) => !existingIds.has(s.id));
          return [...prev, ...newSuppliers];
        });
      }
    }
  }, [data, page]);

  const total = data?.meta?.total || 0;
  const currentBatchSize = data?.data?.length || 0;
  const hasMore = allSuppliers.length < total && currentBatchSize === limit;

  const loadMore = async (e: CustomEvent) => {
    if (hasMore && !isFetching) {
      setPage((prev) => prev + 1);
    }
    setTimeout(() => {
      (e.target as HTMLIonInfiniteScrollElement).complete();
    }, 100);
  };

  const handleRefresh = async (event: CustomEvent<RefresherEventDetail>) => {
    setPage(1);
    setAllSuppliers([]);
    await refetch();
    event.detail.complete();
  };

  const handleCreateSupplier = async () => {
    const errors = validatePartyForm({ name, phone, email });
    if (Object.keys(errors).length > 0) {
      setFormErrors({
        name: errors.name ? t('validation.validName') : undefined,
        phone: errors.phone ? t('validation.validPhone') : undefined,
        email: errors.email ? t('validation.validEmail') : undefined,
      });
      return;
    }
    setFormErrors({});
    const normalizedGstin = gstin.trim().toUpperCase();
    const normalizedStateCode = stateCode.trim();
    if (
      normalizedGstin &&
      !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(normalizedGstin)
    ) {
      setTaxIdentityError(t('suppliers.invalidGstin'));
      return;
    }
    if (normalizedStateCode && !/^(0[1-9]|[12][0-9]|3[0-8])$/.test(normalizedStateCode)) {
      setTaxIdentityError(t('suppliers.invalidStateCode'));
      return;
    }
    if (normalizedGstin && !normalizedStateCode) {
      setTaxIdentityError(t('suppliers.stateCodeRequiredForGstin'));
      return;
    }
    if (normalizedGstin && normalizedGstin.slice(0, 2) !== normalizedStateCode) {
      setTaxIdentityError(t('suppliers.gstinStateMismatch'));
      return;
    }
    setTaxIdentityError('');

    const taxIdentity = {
      gstin: normalizedGstin || null,
      state: stateName.trim() || null,
      state_code: normalizedStateCode || null,
    };

    try {
      if (editingSupplier) {
        await updateSupplier({
          id: editingSupplier.id,
          name: name.trim(),
          phone: phone.trim(),
          email: email.trim() || undefined,
          address: address.trim() || undefined,
          ...taxIdentity,
          default_purchase_firm_id: defaultFirmId ? parseInt(defaultFirmId) : null,
        }).unwrap();
        notificationService.success(t('suppliers.supplierUpdated'));
      } else {
        await createSupplier({
          name: name.trim(),
          phone: phone.trim(),
          email: email.trim() || undefined,
          address: address.trim() || undefined,
          ...taxIdentity,
          default_purchase_firm_id: defaultFirmId ? parseInt(defaultFirmId) : null,
        }).unwrap();
        notificationService.success(t('suppliers.supplierCreated'));
      }

      resetForm();
      setShowModal(false);
      refetch();
    } catch (error) {
      notificationService.handleApiError(error);
    }
  };

  const handleEditSupplier = (supplier: Supplier) => {
    setEditingSupplier(supplier);
    setName(supplier.name);
    setPhone(supplier.phone || '');
    setEmail(supplier.email || '');
    setAddress(supplier.address || '');
    setGstin(supplier.gstin || '');
    setStateName(supplier.state || '');
    setStateCode(supplier.state_code || '');
    setTaxIdentityError('');
    setDefaultFirmId(supplier.default_purchase_firm_id || '');
    setShowModal(true);
  };

  const resetForm = () => {
    setEditingSupplier(null);
    setName('');
    setPhone('');
    setEmail('');
    setAddress('');
    setGstin('');
    setStateName('');
    setStateCode('');
    setTaxIdentityError('');
    setDefaultFirmId('');
    setFormErrors({});
  };

  const resetPaymentForm = () => {
    setPaymentAmount('');
    setPaymentMode('CASH');
    setPaymentNotes('');
    setPaymentSupplier(null);
    setPaymentFirmId('');
  };

  const handleMakePayment = (supplier: Supplier) => {
    resetPaymentForm();
    setPaymentSupplier(supplier);
    setPaymentFirmId(preferredPayableFirmId(supplier));
    setShowPaymentModal(true);
  };

  const handleSubmitPayment = async () => {
    if (!paymentAmount || parseFloat(paymentAmount) <= 0) {
      notificationService.warning(t('suppliers.enterValidAmount'));
      return;
    }
    if (!paymentFirmId) {
      notificationService.warning(t('suppliers.selectPaymentFirm'));
      return;
    }
    if (
      !paymentFitsFirmBalance(
        paymentSupplier.balances_by_firm,
        paymentFirmId,
        parseFloat(paymentAmount)
      )
    ) {
      notificationService.warning(t('suppliers.paymentExceedsFirmBalance'));
      return;
    }

    const payload = paymentAttempt.current.begin(
      buildSupplierPaymentPayload(
        paymentSupplier.id,
        paymentFirmId,
        parseFloat(paymentAmount),
        paymentMode,
        paymentNotes
      )
    );
    if (!payload) return;
    let succeeded = false;
    try {
      await makePayment(payload).unwrap();
      succeeded = true;

      notificationService.success(t('suppliers.paymentRecordedSuccess'));
      setShowPaymentModal(false);
      refetch();
    } catch (error) {
      notificationService.handleApiError(error);
    } finally {
      paymentAttempt.current.finish(succeeded);
    }
  };

  const filteredSuppliers = allSuppliers.filter(
    (supplier) =>
      supplier.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      supplier.phone?.includes(searchTerm)
  );
  const selectedPaymentFirmBalance = balanceForFirm(
    paymentSupplier?.balances_by_firm,
    paymentFirmId
  );

  return (
    <IonPage>
      <Navbar title={t('suppliers.title')} />
      <IonContent>
        <IonRefresher slot="fixed" onIonRefresh={handleRefresh}>
          <IonRefresherContent />
        </IonRefresher>
        <div className="workspace-page stock-page">
          <div className="workspace-header">
            <h1>{t('suppliers.title')}</h1>
            {hasCreatePermission && (
              <div className="workspace-actions stock-primary-actions">
                <IonButton
                  onClick={() => {
                    resetForm();
                    setShowModal(true);
                  }}
                >
                  <IonIcon slot="start" icon={add} />
                  {t('suppliers.addSupplier')}
                </IonButton>
              </div>
            )}
          </div>
          <div className="stock-toolbar">
            <SearchBar
              value={searchTerm}
              onChange={setSearchTerm}
              placeholder={t('suppliers.searchSuppliers')}
            />
          </div>

          {isLoading && allSuppliers.length === 0 ? (
            <div className="workspace-state">
              <IonSpinner />
            </div>
          ) : isError && allSuppliers.length === 0 ? (
            <div className="workspace-state" role="alert">
              <p>{t('suppliers.loadError')}</p>
              <Button onClick={() => refetch()}>{t('common.retry')}</Button>
            </div>
          ) : filteredSuppliers.length === 0 ? (
            <div className="workspace-state">
              <p>{searchTerm ? t('suppliers.noSuppliersFound') : t('suppliers.noSuppliers')}</p>
            </div>
          ) : (
            <>
              <div className="stock-card-grid">
                {filteredSuppliers.map((supplier) => (
                  <article key={supplier.id} className="workspace-record stock-card">
                    <IonItemSliding>
                      <IonItem
                        button
                        onClick={() => history.push(`/suppliers/${supplier.id}/ledger`)}
                      >
                        <IonLabel>
                          <h2>{supplier.name}</h2>
                          <p>{supplier.phone}</p>
                          {supplier.email && <p>{supplier.email}</p>}
                          {supplier.gstin && (
                            <p>
                              {t('suppliers.gstin')}: {supplier.gstin}
                            </p>
                          )}
                          {(supplier.state || supplier.state_code) && (
                            <p>
                              {t('suppliers.supplierState')}:{' '}
                              {supplier.state || t('common.notAvailable')}
                              {supplier.state_code ? ` (${supplier.state_code})` : ''}
                            </p>
                          )}
                          {supplier.default_purchase_firm && (
                            <p>
                              {t('suppliers.defaultPurchaseFirm')}:{' '}
                              {supplier.default_purchase_firm.display_name}
                            </p>
                          )}
                          {supplier.balance !== 0 && (
                            <p className={supplier.balance > 0 ? 'stock-warning' : undefined}>
                              {supplier.balance > 0
                                ? `${t('suppliers.amountOwed')}: ${formatCurrency(supplier.balance)}`
                                : `${t('suppliers.advance')}: ${formatCurrency(Math.abs(supplier.balance))}`}
                            </p>
                          )}
                          {(supplier.balances_by_firm || []).map((item) => (
                            <p key={item.firm_id}>
                              {item.firm.display_name}
                              {!item.firm.is_active ? ` (${t('firms.inactive')})` : ''}:{' '}
                              {item.balance > 0
                                ? `${t('suppliers.amountOwed')} ${formatCurrency(item.balance)}`
                                : `${t('suppliers.advance')} ${formatCurrency(Math.abs(item.balance))}`}
                            </p>
                          ))}
                        </IonLabel>
                      </IonItem>
                      {hasUpdatePermission && (
                        <IonItemOptions side="end">
                          {deviceWrite && hasPayableFirmBalance(supplier.balances_by_firm) && (
                            <IonItemOption
                              color="success"
                              onClick={() => handleMakePayment(supplier)}
                              aria-label={t('suppliers.makePayment')}
                            >
                              <IonIcon slot="icon-only" icon={cash} />
                            </IonItemOption>
                          )}
                          <IonItemOption
                            color="primary"
                            onClick={() => handleEditSupplier(supplier)}
                            aria-label={t('common.edit')}
                          >
                            <IonIcon slot="icon-only" icon={pencil} />
                          </IonItemOption>
                        </IonItemOptions>
                      )}
                    </IonItemSliding>
                    <div className="stock-card-bottom stock-supplier-actions">
                      <IonButton
                        fill="clear"
                        onClick={() => history.push(`/suppliers/${supplier.id}/ledger`)}
                      >
                        {t('suppliers.viewLedger')}
                      </IonButton>
                      {hasUpdatePermission && (
                        <div className="workspace-actions">
                          {deviceWrite && hasPayableFirmBalance(supplier.balances_by_firm) && (
                            <IonButton fill="outline" onClick={() => handleMakePayment(supplier)}>
                              {t('suppliers.makePayment')}
                            </IonButton>
                          )}
                          <IonButton fill="outline" onClick={() => handleEditSupplier(supplier)}>
                            {t('common.edit')}
                          </IonButton>
                        </div>
                      )}
                    </div>
                  </article>
                ))}
              </div>

              <IonInfiniteScroll threshold="50%" onIonInfinite={loadMore} disabled={!hasMore}>
                <IonInfiniteScrollContent loadingText={t('suppliers.loadingMore')} />
              </IonInfiniteScroll>
            </>
          )}
        </div>

        {/* Add Supplier FAB */}
        {hasCreatePermission && (
          <IonFab vertical="bottom" horizontal="end" slot="fixed" className="stock-fab">
            <IonFabButton
              aria-label={t('suppliers.addSupplier')}
              onClick={() => {
                resetForm();
                setShowModal(true);
              }}
            >
              <IonIcon icon={add} />
            </IonFabButton>
          </IonFab>
        )}

        {/* Add/Edit Supplier Modal */}
        <IonModal
          onDidPresent={(event) => focusFirstEditable(event.target as HTMLElement)}
          isOpen={showModal}
          onDidDismiss={() => {
            setShowModal(false);
            resetForm();
          }}
        >
          <IonHeader>
            <IonToolbar>
              <IonTitle>
                {editingSupplier ? t('suppliers.editSupplier') : t('suppliers.addSupplier')}
              </IonTitle>
              <IonButtons slot="end">
                <IonButton
                  onClick={() => {
                    setShowModal(false);
                    resetForm();
                  }}
                >
                  <IonIcon icon={close} />
                </IonButton>
              </IonButtons>
            </IonToolbar>
          </IonHeader>
          <IonContent className="ion-padding">
            <Input
              label={t('suppliers.supplierName')}
              value={name}
              onChange={setName}
              error={
                [
                  formErrors.name,
                  fieldError(createSupplierError, 'name') ??
                    fieldError(updateSupplierError, 'name'),
                ]
                  .filter(Boolean)
                  .join('\n') || undefined
              }
              maxLength={150}
              required
            />
            <Input
              label={t('suppliers.supplierPhone')}
              value={phone}
              onChange={setPhone}
              type="tel"
              error={
                [
                  formErrors.phone,
                  fieldError(createSupplierError, 'phone') ??
                    fieldError(updateSupplierError, 'phone'),
                ]
                  .filter(Boolean)
                  .join('\n') || undefined
              }
              maxLength={10}
              inputMode="numeric"
              required
            />
            <Input
              label={t('suppliers.supplierEmail')}
              value={email}
              onChange={setEmail}
              type="email"
              error={
                [
                  formErrors.email,
                  fieldError(createSupplierError, 'email') ??
                    fieldError(updateSupplierError, 'email'),
                ]
                  .filter(Boolean)
                  .join('\n') || undefined
              }
              maxLength={254}
            />
            <Input
              error={
                fieldError(createSupplierError, 'address') ??
                fieldError(updateSupplierError, 'address')
              }
              label={t('suppliers.supplierAddress')}
              value={address}
              onChange={setAddress}
              maxLength={500}
            />
            <Input
              error={
                fieldError(createSupplierError, 'gstin') ?? fieldError(updateSupplierError, 'gstin')
              }
              label={t('suppliers.gstin')}
              value={gstin}
              onChange={(value) => {
                const normalized = value.toUpperCase();
                setGstin(normalized);
                if (!stateCode && /^\d{2}/.test(normalized)) setStateCode(normalized.slice(0, 2));
                setTaxIdentityError('');
              }}
              maxLength={15}
              placeholder={t('suppliers.gstinPlaceholder')}
            />
            <Input
              error={
                fieldError(createSupplierError, 'state') ?? fieldError(updateSupplierError, 'state')
              }
              label={t('suppliers.supplierState')}
              value={stateName}
              onChange={setStateName}
              maxLength={100}
              placeholder={t('suppliers.statePlaceholder')}
            />
            <Input
              error={
                fieldError(createSupplierError, 'state_code') ??
                fieldError(updateSupplierError, 'state_code')
              }
              label={t('suppliers.stateCode')}
              value={stateCode}
              onChange={(value) => {
                setStateCode(value.replace(/\D/g, '').slice(0, 2));
                setTaxIdentityError('');
              }}
              maxLength={2}
              inputMode="numeric"
              placeholder={t('suppliers.stateCodePlaceholder')}
            />
            {taxIdentityError && (
              <p className="stock-warning" role="alert">
                {taxIdentityError}
              </p>
            )}
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: 500 }}>
                {t('suppliers.defaultPurchaseFirm')}
              </label>
              <SelectionControl
                error={fieldError(createSupplierError, 'default_purchase_firm_id')}
                aria-label={t('suppliers.defaultPurchaseFirm')}
                value={defaultFirmId}
                placeholder={t('suppliers.noDefaultFirm')}
                onIonChange={(event) => setDefaultFirmId(event.detail.value)}
                interface="popover"
              >
                <SelectionOption value="">{t('suppliers.noDefaultFirm')}</SelectionOption>
                {firms.map((firm) => (
                  <SelectionOption key={firm.id} value={firm.id}>
                    {firm.display_name}
                  </SelectionOption>
                ))}
              </SelectionControl>
            </div>
            <Button
              onClick={handleCreateSupplier}
              loading={creating || updating}
              fullWidth
              size="large"
            >
              {t('common.save')}
            </Button>
          </IonContent>
        </IonModal>

        {/* Payment Modal */}
        {paymentSupplier && (
          <IonModal
            onDidPresent={(event) => focusFirstEditable(event.target as HTMLElement)}
            isOpen={showPaymentModal}
            onDidDismiss={() => {
              setShowPaymentModal(false);
              resetPaymentForm();
            }}
          >
            <IonHeader>
              <IonToolbar>
                <IonTitle>{t('suppliers.makePayment')}</IonTitle>
                <IonButtons slot="end">
                  <IonButton
                    onClick={() => {
                      setShowPaymentModal(false);
                    }}
                  >
                    <IonIcon icon={close} />
                  </IonButton>
                </IonButtons>
              </IonToolbar>
            </IonHeader>
            <IonContent className="ion-padding">
              <div
                style={{
                  marginBottom: '16px',
                  padding: '12px',
                  backgroundColor: 'var(--ion-color-light)',
                  borderRadius: '8px',
                }}
              >
                <h2 style={{ margin: '0 0 4px', fontSize: '18px' }}>{paymentSupplier.name}</h2>
                <p style={{ margin: '0', fontSize: '14px', color: 'var(--ion-color-medium)' }}>
                  {paymentSupplier.phone}
                </p>
                <p
                  style={{
                    margin: '8px 0 0',
                    fontSize: '16px',
                    fontWeight: 'bold',
                    color: 'var(--ion-color-danger)',
                  }}
                >
                  <span>{t('suppliers.outstandingBalance')}</span>:{' '}
                  {formatCurrency(selectedPaymentFirmBalance)}
                </p>
              </div>

              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', marginBottom: '8px', fontWeight: 500 }}>
                  {t('suppliers.paymentFirm')}
                </label>
                <SelectionControl
                  error={fieldError(makePaymentError, 'firm_id')}
                  aria-label={t('suppliers.paymentFirm')}
                  value={paymentFirmId}
                  placeholder={t('suppliers.selectPaymentFirm')}
                  onIonChange={(event) => {
                    setPaymentFirmId(event.detail.value);
                    setPaymentAmount('');
                  }}
                  interface="popover"
                >
                  {payableFirmBalances(paymentSupplier.balances_by_firm).map((item) => (
                    <SelectionOption key={item.firm_id} value={item.firm_id}>
                      {item.firm.display_name} · {formatCurrency(item.balance)}
                    </SelectionOption>
                  ))}
                </SelectionControl>
              </div>

              <div
                style={{
                  display: 'flex',
                  gap: '8px',
                  alignItems: 'flex-end',
                  marginBottom: '16px',
                }}
              >
                <div style={{ flex: 1 }}>
                  <Input
                    error={fieldError(makePaymentError, 'amount')}
                    label={t('suppliers.amountLabel')}
                    value={paymentAmount}
                    onChange={setPaymentAmount}
                    type="number"
                    placeholder="0.00"
                    required
                  />
                </div>
                {paymentFirmId && selectedPaymentFirmBalance > 0 && (
                  <IonButton
                    onClick={() => setPaymentAmount(selectedPaymentFirmBalance.toString())}
                    style={{ marginBottom: '0' }}
                  >
                    {t('suppliers.ledger.payFull')}
                  </IonButton>
                )}
              </div>

              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', marginBottom: '8px', fontWeight: '500' }}>
                  {t('common.labels.paymentMode')}
                </label>
                <SelectionControl
                  error={fieldError(makePaymentError, 'payment_mode')}
                  value={paymentMode}
                  onIonChange={(e) => setPaymentMode(e.detail.value as SupplierPaymentMode)}
                  interface="popover"
                  style={{
                    border: '1px solid var(--ion-color-medium)',
                    borderRadius: '8px',
                    padding: '8px',
                  }}
                >
                  <SelectionOption value="CASH">{t('common.paymentModes.cash')}</SelectionOption>
                  <SelectionOption value="UPI">{t('common.paymentModes.upi')}</SelectionOption>
                  <SelectionOption value="CARD">{t('common.paymentModes.card')}</SelectionOption>
                  <SelectionOption value="BANK">
                    {t('common.paymentModes.bankTransfer')}
                  </SelectionOption>
                </SelectionControl>
              </div>

              <Input
                error={fieldError(makePaymentError, 'notes')}
                label={t('suppliers.notesOptional')}
                value={paymentNotes}
                onChange={setPaymentNotes}
                placeholder={t('suppliers.addPaymentNotes')}
              />

              <Button
                onClick={handleSubmitPayment}
                loading={processingPayment}
                disabled={!paymentFirmId || !paymentAmount || parseFloat(paymentAmount) <= 0}
                fullWidth
                size="large"
              >
                {t('suppliers.ledger.recordPayment')}
              </Button>
            </IonContent>
          </IonModal>
        )}
      </IonContent>
    </IonPage>
  );
};

export default SuppliersPage;
