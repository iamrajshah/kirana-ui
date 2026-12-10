import { fieldError } from '@core/services/fieldErrors';
import { SelectionControl, SelectionOption } from '@components/SelectionControl';
import React, { useEffect, useRef, useState } from 'react';
import { createIdempotentAttempt } from '@utils/idempotentAttempt';
import type {
  SupplierFirmBalance,
  SupplierLedgerEntry,
  SupplierPaymentMode,
} from '../../core/api/supplierApi';
import {
  IonPage,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonContent,
  IonButtons,
  IonBackButton,
  IonCard,
  IonCardHeader,
  IonCardTitle,
  IonCardContent,
  IonList,
  IonItem,
  IonLabel,
  IonSpinner,
  IonRefresher,
  IonRefresherContent,
  IonBadge,
  IonFab,
  IonFabButton,
  IonIcon,
  IonModal,
  IonButton,
  RefresherEventDetail,
  IonGrid,
  IonRow,
  IonCol,
  IonAlert,
} from '@ionic/react';
import { cash, close } from 'ionicons/icons';
import { useTranslation } from 'react-i18next';
import { useParams, useHistory } from 'react-router';

import {
  useGetSupplierByIdQuery,
  useGetSupplierLedgerQuery,
  useMakeSupplierPaymentMutation,
  useGetBankAccountsQuery,
  useCreateBankAccountMutation,
  useUpdateBankAccountMutation,
  useDeleteBankAccountMutation,
  useSetPrimaryBankAccountMutation,
  BankAccount,
} from '../../core/api/supplierApi';
import { Input, Button, EmptyState } from '../../components';
import { formatCurrency, formatDateTime } from '@utils/helpers';
import { useAppSelector } from '../../core/hooks';
import { selectCurrentUser } from '../../core/auth/authSlice';
import { hasPermission } from '../../core/permissions/permissions';
import notificationService from '@core/services/notificationService';
import { PrimaryBankAccountCard, BankAccountModal, BankAccountFormModal } from './components';
import type { BankAccountFormData } from './components';
import './SupplierLedgerPage.css';
import { useGetFirmsQuery } from '@core/api/firmApi';

const EMPTY_FIRM_BALANCES: SupplierFirmBalance[] = [];
import {
  balanceForFirm,
  buildSupplierPaymentPayload,
  hasPayableFirmBalance,
  payableFirmBalances,
  paymentFitsFirmBalance,
  preferredPayableFirmId,
} from './supplierFirmPayment';

const SupplierLedgerPage: React.FC = () => {
  const { t } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const history = useHistory();
  const user = useAppSelector(selectCurrentUser);
  const userRoles = user?.roles || [];
  const hasUpdatePermission = hasPermission(userRoles, 'SUPPLIER_UPDATE');
  const hasManagePermission = hasPermission(userRoles, 'SUPPLIER_MANAGE');

  const [showPaymentModal, setShowPaymentModal] = useState(false);

  // Bank account modals
  const [showBankAccountsModal, setShowBankAccountsModal] = useState(false);
  const [showBankAccountFormModal, setShowBankAccountFormModal] = useState(false);
  const [editingBankAccount, setEditingBankAccount] = useState<BankAccount | null>(null);
  const [deletingBankAccount, setDeletingBankAccount] = useState<BankAccount | null>(null);

  // Payment form state
  const [amount, setAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState<SupplierPaymentMode>('CASH');
  const [notes, setNotes] = useState('');
  const [firmFilterId, setFirmFilterId] = useState('');
  const [paymentFirmId, setPaymentFirmId] = useState('');

  const { data: supplierData, isLoading: loadingSupplier } = useGetSupplierByIdQuery(id!);
  const {
    data: ledgerData,
    isLoading: loadingLedger,
    refetch,
  } = useGetSupplierLedgerQuery({
    id: id!,
    page: 1,
    limit: 50,
    firm_id: firmFilterId || undefined,
  });
  const { data: firmsData } = useGetFirmsQuery();
  const { data: bankAccountsData } = useGetBankAccountsQuery(id!);
  const [makePayment, { isLoading: processingPayment, error: makePaymentError }] =
    useMakeSupplierPaymentMutation();
  const paymentAttempt = useRef(createIdempotentAttempt());
  const [createBankAccount, { isLoading: creatingBankAccount, error: createBankError }] =
    useCreateBankAccountMutation();
  const [updateBankAccount, { isLoading: updatingBankAccount, error: updateBankError }] =
    useUpdateBankAccountMutation();
  const [deleteBankAccount] = useDeleteBankAccountMutation();
  const [setPrimaryBankAccount] = useSetPrimaryBankAccountMutation();

  const supplier = supplierData?.data;
  const entries = ledgerData?.data?.entries || [];
  const balance = ledgerData?.data?.summary.balance || 0;
  const bankAccounts = bankAccountsData?.data || [];
  const primaryBankAccount = bankAccounts.find((acc) => acc.is_primary) || null;
  const firms = firmsData?.data.firms || [];
  const firmBalances = supplier?.balances_by_firm || EMPTY_FIRM_BALANCES;
  const selectedFirmBalance = balanceForFirm(firmBalances, paymentFirmId);

  useEffect(() => {
    if (!paymentFirmId && supplier) {
      setPaymentFirmId(preferredPayableFirmId(supplier));
    }
  }, [firmBalances, paymentFirmId, supplier]);

  const handleRefresh = async (event: CustomEvent<RefresherEventDetail>) => {
    await refetch();
    event.detail.complete();
  };
  const handlePurchaseClick = (entry: SupplierLedgerEntry) => {
    if (entry.ref_type === 'PURCHASE' && entry.ref_id) {
      history.push(`/purchases/${entry.ref_id}`);
    }
  };

  // Bank account handlers
  const handleAddBankAccount = () => {
    setEditingBankAccount(null);
    setShowBankAccountsModal(false);
    setShowBankAccountFormModal(true);
  };

  const handleEditBankAccount = (account: BankAccount) => {
    setEditingBankAccount(account);
    setShowBankAccountsModal(false);
    setShowBankAccountFormModal(true);
  };

  const handleDeleteBankAccount = (account: BankAccount) => {
    setDeletingBankAccount(account);
  };

  const confirmDeleteBankAccount = async () => {
    if (!deletingBankAccount) return;

    try {
      await deleteBankAccount({
        supplierId: id!,
        bankAccountId: deletingBankAccount.id,
      }).unwrap();
      notificationService.success(t('suppliers.bankAccountDeactivated'));
      setDeletingBankAccount(null);
    } catch (error) {
      notificationService.handleApiError(error);
    }
  };

  const handleSetPrimary = async (account: BankAccount) => {
    try {
      await setPrimaryBankAccount({
        supplierId: id!,
        bankAccountId: account.id,
      }).unwrap();
      notificationService.success(t('suppliers.primaryAccountUpdated'));
    } catch (error) {
      notificationService.handleApiError(error);
    }
  };

  const handleBankAccountFormSubmit = async (formData: BankAccountFormData) => {
    try {
      if (editingBankAccount) {
        await updateBankAccount({
          supplierId: id!,
          bankAccountId: editingBankAccount.id,
          ...formData,
        }).unwrap();
        notificationService.success(t('suppliers.bankAccountUpdated'));
      } else {
        await createBankAccount({
          supplierId: id!,
          ...formData,
        }).unwrap();
        notificationService.success(t('suppliers.bankAccountAdded'));
      }
      setShowBankAccountFormModal(false);
      setEditingBankAccount(null);
      setShowBankAccountsModal(true);
    } catch (error) {
      notificationService.handleApiError(error);
    }
  };

  const handleMakePayment = async () => {
    if (!amount || Number.parseFloat(amount) <= 0) {
      notificationService.warning(t('suppliers.enterValidAmount'));
      return;
    }
    if (!paymentFirmId) {
      notificationService.warning(t('suppliers.selectPaymentFirm'));
      return;
    }
    if (!paymentFitsFirmBalance(firmBalances, paymentFirmId, Number.parseFloat(amount))) {
      notificationService.warning(t('suppliers.paymentExceedsFirmBalance'));
      return;
    }

    const payload = paymentAttempt.current.begin(
      buildSupplierPaymentPayload(id!, paymentFirmId, Number.parseFloat(amount), paymentMode, notes)
    );
    if (!payload) return;
    let succeeded = false;
    try {
      await makePayment(payload).unwrap();
      succeeded = true;

      // Reset form
      setAmount('');
      setPaymentMode('CASH');
      setNotes('');
      setShowPaymentModal(false);
      notificationService.success(t('suppliers.paymentRecordedSuccess'));
      refetch();
    } catch (error) {
      notificationService.handleApiError(error);
    } finally {
      paymentAttempt.current.finish(succeeded);
    }
  };

  if (loadingSupplier || loadingLedger) {
    return (
      <IonPage>
        <IonHeader>
          <IonToolbar>
            <IonButtons slot="start">
              <IonBackButton defaultHref="/suppliers" />
            </IonButtons>
            <IonTitle>{t('suppliers.ledger.title')}</IonTitle>
          </IonToolbar>
        </IonHeader>
        <IonContent>
          <div className="ion-text-center ion-padding">
            <IonSpinner />
          </div>
        </IonContent>
      </IonPage>
    );
  }

  if (!supplier) {
    return (
      <IonPage>
        <IonHeader>
          <IonToolbar>
            <IonButtons slot="start">
              <IonBackButton defaultHref="/suppliers" />
            </IonButtons>
            <IonTitle>{t('suppliers.ledger.title')}</IonTitle>
          </IonToolbar>
        </IonHeader>
        <IonContent>
          <EmptyState message={t('suppliers.ledger.supplierNotFound')} />
        </IonContent>
      </IonPage>
    );
  }

  // Separate credit and debit entries
  // For suppliers: credit = money we owe them (purchases), debit = payments we make
  const creditEntries = entries.filter((entry) => entry.credit > 0);
  const debitEntries = entries.filter((entry) => entry.debit > 0);

  const getEntryTypeColor = (type: string) => {
    switch (type) {
      case 'OPENING':
        return 'medium';
      case 'PURCHASE':
        return 'danger';
      case 'PAYMENT':
        return 'success';
      default:
        return 'medium';
    }
  };

  const getEntryTypeLabel = (type: string) => {
    switch (type) {
      case 'OPENING':
        return 'Opening Balance';
      case 'PURCHASE':
        return 'Purchase';
      case 'PAYMENT':
        return 'Payment';
      default:
        return type;
    }
  };

  const balanceTone = () => {
    if (balance > 0) {
      return ` ${t('suppliers.ledger.payable')}`;
    }
    if (balance < 0) {
      return ` ${t('suppliers.ledger.advance')}`;
    }
    return '';
  };
  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonButtons slot="start">
            <IonBackButton defaultHref="/suppliers" />
          </IonButtons>
          <IonTitle>{t('suppliers.ledger.title')}</IonTitle>
        </IonToolbar>
      </IonHeader>
      <IonContent className="detail-workspace">
        <IonRefresher slot="fixed" onIonRefresh={handleRefresh}>
          <IonRefresherContent />
        </IonRefresher>

        {/* Supplier Info Card */}
        <IonCard>
          <IonCardHeader>
            <IonCardTitle>{supplier.name}</IonCardTitle>
          </IonCardHeader>
          <IonCardContent>
            <div style={{ marginBottom: '12px' }}>
              <strong>{t('suppliers.ledger.phone')}</strong> {supplier.phone}
            </div>
            {supplier.email && (
              <div style={{ marginBottom: '12px' }}>
                <strong>{t('suppliers.ledger.email')}</strong> {supplier.email}
              </div>
            )}
            {supplier.address && (
              <div style={{ marginBottom: '12px' }}>
                <strong>{t('suppliers.ledger.address')}</strong> {supplier.address}
              </div>
            )}

            {/* Balance Summary */}
            <div className="ledger-summary">
              <IonGrid>
                <IonRow>
                  <IonCol size="12">
                    <div className="summary-item">
                      <div className="summary-label">{t('suppliers.ledger.currentBalance')}</div>
                      <div className={`summary-value balance ${balance > 0 ? 'credit' : 'debit'}`}>
                        {formatCurrency(Math.abs(balance))}
                        {balanceTone()}
                      </div>
                    </div>
                  </IonCol>
                </IonRow>
              </IonGrid>
              {(firmBalances || []).map((item) => {
                const ledgerBalanceTone = () => {
                  if (item.balance > 0) {
                    return ` ${t('suppliers.ledger.payable')}`;
                  }
                  if (item.balance < 0) {
                    return ` ${t('suppliers.ledger.advance')}`;
                  }
                  return '';
                };
                return (
                  <div key={item.firm_id} className="summary-item" style={{ marginTop: '8px' }}>
                    <div className="summary-label">
                      {item.firm.display_name}
                      {!item.firm.is_active ? ` (${t('firms.inactive')})` : ''}
                    </div>
                    <div className={`summary-value ${item.balance > 0 ? 'credit' : 'debit'}`}>
                      {formatCurrency(Math.abs(item.balance))}
                      {ledgerBalanceTone()}
                    </div>
                  </div>
                );
              })}
            </div>
            <div style={{ marginTop: '16px' }}>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: 500 }}>
                {t('suppliers.ledger.filterByFirm')}
              </label>
              <SelectionControl
                aria-label={t('suppliers.ledger.filterByFirm')}
                value={firmFilterId}
                onIonChange={(event) => setFirmFilterId(event.detail.value)}
                interface="popover"
              >
                <SelectionOption value="">{t('suppliers.ledger.allFirms')}</SelectionOption>
                {firms.map((firm) => (
                  <SelectionOption key={firm.id} value={firm.id}>
                    {firm.display_name}
                    {!firm.is_active ? ` (${t('firms.inactive')})` : ''}
                  </SelectionOption>
                ))}
              </SelectionControl>
            </div>
          </IonCardContent>
        </IonCard>

        {/* Primary Bank Account Card */}
        <PrimaryBankAccountCard
          bankAccount={primaryBankAccount}
          onManageClick={() => {
            setShowBankAccountsModal(true);
          }}
          onAddClick={handleAddBankAccount}
          hasPermission={hasManagePermission}
        />

        {entries.length === 0 ? (
          <EmptyState message={t('suppliers.ledger.noTransactions')} />
        ) : (
          <IonGrid>
            <IonRow>
              {/* Credit Column (Purchases - Money We Owe) */}
              <IonCol size="12" sizeMd="6">
                <IonCard className="ledger-card credit-card">
                  <IonCardHeader>
                    <IonCardTitle>
                      {t('suppliers.ledger.creditPurchases')}
                      <IonBadge color="danger" style={{ marginLeft: '8px' }}>
                        {creditEntries.length}
                      </IonBadge>
                    </IonCardTitle>
                  </IonCardHeader>
                  <IonCardContent>
                    {creditEntries.length === 0 ? (
                      <EmptyState message={t('suppliers.ledger.noPurchaseEntries')} />
                    ) : (
                      <IonList>
                        {creditEntries.map((entry) => (
                          <IonItem
                            key={entry.id}
                            className="ledger-item"
                            button={entry.ref_type === 'PURCHASE' && !!entry.ref_id}
                            onClick={() => handlePurchaseClick(entry)}
                          >
                            <IonLabel>
                              <div className="entry-header">
                                <IonBadge color={getEntryTypeColor(entry.ref_type)} mode="ios">
                                  {getEntryTypeLabel(entry.ref_type)}
                                </IonBadge>
                                <span className="entry-date">
                                  {formatDateTime(entry.created_at)}
                                </span>
                              </div>
                              {entry.ref_id && (
                                <p
                                  className="entry-reference"
                                  style={{ color: 'var(--ion-color-primary)', fontWeight: '500' }}
                                >
                                  {entry.ref_type === 'PURCHASE'
                                    ? t('suppliers.ledger.purchaseReference')
                                    : t('suppliers.ledger.reference')}
                                  {entry.ref_id}
                                </p>
                              )}
                              {entry.firm && (
                                <p>
                                  {t('suppliers.ledger.firm')}: {entry.firm.display_name}
                                </p>
                              )}
                            </IonLabel>
                            <div slot="end" className="entry-amount credit-amount">
                              {formatCurrency(entry.credit)}
                            </div>
                          </IonItem>
                        ))}
                      </IonList>
                    )}
                  </IonCardContent>
                </IonCard>
              </IonCol>

              {/* Debit Column (Payments Made) */}
              <IonCol size="12" sizeMd="6">
                <IonCard className="ledger-card debit-card">
                  <IonCardHeader>
                    <IonCardTitle>
                      {t('suppliers.ledger.debitPayments')}
                      <IonBadge color="success" style={{ marginLeft: '8px' }}>
                        {debitEntries.length}
                      </IonBadge>
                    </IonCardTitle>
                  </IonCardHeader>
                  <IonCardContent>
                    {debitEntries.length === 0 ? (
                      <EmptyState message={t('suppliers.ledger.noPaymentEntries')} />
                    ) : (
                      <IonList>
                        {debitEntries.map((entry) => (
                          <IonItem key={entry.id} className="ledger-item">
                            <IonLabel>
                              <div className="entry-header">
                                <IonBadge color={getEntryTypeColor(entry.ref_type)} mode="ios">
                                  {getEntryTypeLabel(entry.ref_type)}
                                </IonBadge>
                                <span className="entry-date">
                                  {formatDateTime(entry.created_at)}
                                </span>
                              </div>
                              {entry.payment_mode && (
                                <p
                                  className="entry-reference"
                                  style={{ color: 'var(--ion-color-medium)', fontSize: '0.85rem' }}
                                >
                                  💳 {entry.payment_mode}
                                </p>
                              )}
                              {entry.description && (
                                <p
                                  style={{
                                    color: 'var(--ion-color-medium)',
                                    fontSize: '0.85rem',
                                    fontStyle: 'italic',
                                  }}
                                >
                                  {entry.description}
                                </p>
                              )}
                              {entry.firm && (
                                <p>
                                  {t('suppliers.ledger.firm')}: {entry.firm.display_name}
                                </p>
                              )}
                            </IonLabel>
                            <div slot="end" className="entry-amount debit-amount">
                              {formatCurrency(entry.debit)}
                            </div>
                          </IonItem>
                        ))}
                      </IonList>
                    )}
                  </IonCardContent>
                </IonCard>
              </IonCol>
            </IonRow>
          </IonGrid>
        )}

        {/* Make Payment FAB */}
        {hasUpdatePermission && hasPayableFirmBalance(firmBalances) && (
          <IonFab vertical="bottom" horizontal="end" slot="fixed">
            <IonFabButton
              onClick={() => {
                setAmount('');
                setPaymentMode('CASH');
                setNotes('');
                setShowPaymentModal(true);
              }}
            >
              <IonIcon icon={cash} />
            </IonFabButton>
          </IonFab>
        )}

        {/* Payment Modal */}
        <IonModal isOpen={showPaymentModal} onDidDismiss={() => setShowPaymentModal(false)}>
          <IonHeader>
            <IonToolbar>
              <IonTitle>{t('suppliers.ledger.makePayment')}</IonTitle>
              <IonButtons slot="end">
                <IonButton onClick={() => setShowPaymentModal(false)}>
                  <IonIcon icon={close} />
                </IonButton>
              </IonButtons>
            </IonToolbar>
          </IonHeader>
          <IonContent className="ion-padding">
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
                  setAmount('');
                }}
                interface="popover"
              >
                {payableFirmBalances(firmBalances).map((item) => (
                  <SelectionOption key={item.firm_id} value={item.firm_id}>
                    {item.firm.display_name} · {formatCurrency(item.balance)}
                  </SelectionOption>
                ))}
              </SelectionControl>
            </div>
            <IonCard>
              <IonCardContent>
                <h2 style={{ margin: '0 0 8px', color: 'var(--ion-color-danger)' }}>
                  {t('suppliers.outstandingBalance')}: {formatCurrency(selectedFirmBalance)}
                </h2>
              </IonCardContent>
            </IonCard>

            <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end' }}>
              <div style={{ flex: 1 }}>
                <Input
                  error={fieldError(makePaymentError, 'amount')}
                  label={t('suppliers.ledger.amount')}
                  value={amount}
                  onChange={setAmount}
                  type="number"
                  placeholder="0.00"
                  required
                />
              </div>
              {paymentFirmId && selectedFirmBalance > 0 && (
                <IonButton
                  onClick={() => setAmount(selectedFirmBalance.toString())}
                  style={{ marginBottom: '0' }}
                >
                  {t('suppliers.ledger.payFull')}
                </IonButton>
              )}
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: '500' }}>
                {t('suppliers.ledger.paymentMode')}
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
                <SelectionOption value="CASH">{t('suppliers.ledger.cash')}</SelectionOption>
                <SelectionOption value="UPI">{t('suppliers.ledger.upi')}</SelectionOption>
                <SelectionOption value="CARD">{t('suppliers.ledger.card')}</SelectionOption>
                <SelectionOption value="BANK">{t('suppliers.ledger.bankTransfer')}</SelectionOption>
              </SelectionControl>
            </div>

            <Input
              error={fieldError(makePaymentError, 'notes')}
              label={t('suppliers.ledger.notesOptional')}
              value={notes}
              onChange={setNotes}
              placeholder={t('suppliers.ledger.addPaymentNotes')}
            />

            <Button
              onClick={handleMakePayment}
              loading={processingPayment}
              disabled={!paymentFirmId || !amount || Number.parseFloat(amount) <= 0}
              fullWidth
              size="large"
            >
              {t('suppliers.ledger.recordPayment')}
            </Button>
          </IonContent>
        </IonModal>
      </IonContent>

      {/* Bank Account Management Modal */}
      <BankAccountModal
        isOpen={showBankAccountsModal}
        onClose={() => {
          setShowBankAccountsModal(false);
        }}
        supplierId={id!}
        bankAccounts={bankAccounts}
        onAddClick={handleAddBankAccount}
        onEditClick={handleEditBankAccount}
        onDeleteClick={handleDeleteBankAccount}
        onSetPrimaryClick={handleSetPrimary}
      />

      {/* Bank Account Form Modal */}
      <BankAccountFormModal
        isOpen={showBankAccountFormModal}
        onClose={() => {
          setShowBankAccountFormModal(false);
          setEditingBankAccount(null);
        }}
        onSubmit={handleBankAccountFormSubmit}
        isLoading={creatingBankAccount || updatingBankAccount}
        editingAccount={editingBankAccount}
        validationError={editingBankAccount ? updateBankError : createBankError}
      />

      {/* Delete Confirmation Alert */}
      <IonAlert
        isOpen={!!deletingBankAccount}
        onDidDismiss={() => setDeletingBankAccount(null)}
        header={t('suppliers.deactivateBankAccount')}
        message={t('suppliers.deactivateBankAccountMessage', {
          bankName: deletingBankAccount?.bank_name,
        })}
        buttons={[
          {
            text: t('common.cancel'),
            role: 'cancel',
            handler: () => setDeletingBankAccount(null),
          },
          {
            text: t('suppliers.deactivate'),
            role: 'destructive',
            handler: confirmDeleteBankAccount,
          },
        ]}
      />
    </IonPage>
  );
};

export default SupplierLedgerPage;
