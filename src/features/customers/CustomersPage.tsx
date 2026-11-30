import { fieldError } from '@core/services/fieldErrors';
import { focusFirstEditable } from '@components/keyboardNavigation';
import { SelectionControl } from '@components/SelectionControl';
import { useDeviceWriteAccess } from '@core/commercial/useDeviceWriteAccess';
import React, { useMemo, useState, useEffect } from 'react';
import type { Customer } from '@core/types';
import {
  IonContent,
  IonPage,
  IonList,
  IonItem,
  IonLabel,
  IonButton,
  IonIcon,
  IonFab,
  IonFabButton,
  IonModal,
  IonButtons,
  IonHeader,
  IonToolbar,
  IonTitle,
  IonItemSliding,
  IonItemOptions,
  IonItemOption,
  IonInfiniteScroll,
  IonInfiniteScrollContent,
} from '@ionic/react';
import { add, close, pencil } from 'ionicons/icons';
import { useTranslation } from 'react-i18next';
import { useHistory } from 'react-router';
import {
  useGetCustomersQuery,
  useCreateCustomerMutation,
  useUpdateCustomerMutation,
  type CustomerSort,
} from '@core/api/customerApi';
import { SearchBar, Input, Button, EmptyState, Loading } from '@components';
import { Navbar } from '@components/Navbar';
import { formatCurrency } from '@utils/helpers';
import { useAppSelector } from '@core/hooks';
import { selectCurrentUser } from '@core/auth/authSlice';
import { hasPermission } from '@core/permissions/permissions';
import notificationService from '@core/services/notificationService';
import './CustomersPage.css';
import { validatePartyForm, type PartyFieldError } from '@utils/formValidation';
import { filterCustomers } from '@utils/localSearch';
import { useDebouncedValue } from '@hooks/useDebouncedValue';
import { useRequestSettledInfiniteScroll } from '@hooks/useRequestSettledInfiniteScroll';

const PAGE_SIZE = 50;

export const CustomersPage: React.FC = () => {
  const { t } = useTranslation();
  const deviceWrite = useDeviceWriteAccess('CUSTOMERS_KHATA');
  const history = useHistory();
  const user = useAppSelector(selectCurrentUser);
  const userRoles = user?.roles || [];
  const canCreateCustomer = deviceWrite && hasPermission(userRoles, 'CUSTOMER_CREATE');
  const canUpdateCustomer = deviceWrite && hasPermission(userRoles, 'CUSTOMER_UPDATE');

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search.trim(), 300);
  const [querySearch, setQuerySearch] = useState('');
  const [skip, setSkip] = useState(0);
  const [sort, setSort] = useState<CustomerSort>('OUTSTANDING_DESC');
  const [allCustomers, setAllCustomers] = useState<Customer[]>([]);
  const [totalCustomers, setTotalCustomers] = useState(0);

  const {
    currentData: pageData,
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useGetCustomersQuery({
    skip,
    take: PAGE_SIZE,
    sort,
    ...(querySearch ? { search: querySearch } : {}),
  });
  const [createCustomer, { isLoading: creating, error: createCustomerError }] =
    useCreateCustomerMutation();
  const [updateCustomer, { isLoading: updating, error: updateCustomerError }] =
    useUpdateCustomerMutation();
  const beginLoadMore = useRequestSettledInfiniteScroll({
    currentData: pageData,
    isError,
    isFetching,
    requestKey: `${querySearch}:${sort}:${skip}`,
  });

  useEffect(() => {
    if (debouncedSearch === querySearch) return;
    setSkip(0);
    setAllCustomers([]);
    setTotalCustomers(0);
    setQuerySearch(debouncedSearch);
  }, [debouncedSearch, querySearch]);

  // Keep an accumulated page window so scrolling remains instant after each fetch.
  useEffect(() => {
    if (pageData?.data) {
      setTotalCustomers(pageData.meta.total);
      if (skip === 0) {
        setAllCustomers(pageData.data);
      } else {
        setAllCustomers((prev) => {
          const existingIds = new Set(prev.map((c) => c.id));
          const newCustomers = pageData.data.filter((c) => !existingIds.has(c.id));
          return [...prev, ...newCustomers];
        });
      }
    }
  }, [pageData, skip]);

  const [showModal, setShowModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [creditBalance, setCreditBalance] = useState('0');
  const [showTaxDetails, setShowTaxDetails] = useState(false);
  const [addressLine1, setAddressLine1] = useState('');
  const [addressLine2, setAddressLine2] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [stateCode, setStateCode] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [gstin, setGstin] = useState('');
  const [formErrors, setFormErrors] = useState<Partial<Record<PartyFieldError, string>>>({});

  const handleCreateCustomer = async () => {
    const errors = validatePartyForm({
      name,
      phone,
      email,
      openingBalance: editingCustomer ? undefined : creditBalance,
    });
    if (Object.keys(errors).length > 0) {
      setFormErrors({
        name: errors.name ? t('validation.validName') : undefined,
        phone: errors.phone ? t('validation.validPhone') : undefined,
        email: errors.email ? t('validation.validEmail') : undefined,
        openingBalance: errors.openingBalance ? t('validation.nonNegativeAmount') : undefined,
      });
      return;
    }
    setFormErrors({});
    const taxFields = {
      address_line1: addressLine1.trim() || null,
      address_line2: addressLine2.trim() || null,
      city: city.trim() || null,
      state: stateName.trim() || null,
      state_code: stateCode.trim() || null,
      postal_code: postalCode.trim() || null,
      gstin: gstin.trim().toUpperCase() || null,
    };
    try {
      if (editingCustomer) {
        await updateCustomer({
          id: editingCustomer.id,
          name,
          phone,
          email: email || undefined,
          ...taxFields,
        }).unwrap();
        notificationService.success(t('customers.customerUpdated'));
      } else {
        await createCustomer({
          name,
          phone,
          email: email || undefined,
          opening_balance: Number(creditBalance),
          ...taxFields,
        }).unwrap();
        notificationService.success(t('customers.customerCreated'));
      }

      setShowModal(false);
      resetForm();
      setAllCustomers([]);
      setTotalCustomers(0);
      setSkip(0);
    } catch (error: unknown) {
      if (
        fieldError(
          error,
          'gstin',
          'address_line1',
          'address_line2',
          'city',
          'state',
          'state_code',
          'postal_code'
        )
      )
        setShowTaxDetails(true);
      notificationService.handleApiError(error);
    }
  };

  const handleEditCustomer = (customer: Customer) => {
    setEditingCustomer(customer);
    setName(customer.name);
    setPhone(customer.phone || '');
    setEmail(customer.email || '');
    setCreditBalance(customer.credit_balance?.toString() || '0');
    setAddressLine1(customer.address_line1 || '');
    setAddressLine2(customer.address_line2 || '');
    setCity(customer.city || '');
    setStateName(customer.state || '');
    setStateCode(customer.state_code || '');
    setPostalCode(customer.postal_code || '');
    setGstin(customer.gstin || '');
    setShowTaxDetails(Boolean(customer.gstin || customer.address_line1));
    setShowModal(true);
  };

  const resetForm = () => {
    setEditingCustomer(null);
    setName('');
    setPhone('');
    setEmail('');
    setCreditBalance('0');
    setShowTaxDetails(false);
    setAddressLine1('');
    setAddressLine2('');
    setCity('');
    setStateName('');
    setStateCode('');
    setPostalCode('');
    setGstin('');
    setFormErrors({});
  };

  const hasMore = allCustomers.length < totalCustomers;
  const visibleCustomers = useMemo(
    () => filterCustomers(allCustomers, search),
    [allCustomers, search]
  );

  const loadMore = (event: CustomEvent) => {
    if (!beginLoadMore(event, hasMore && !isFetching)) return;
    setSkip((previous) => previous + PAGE_SIZE);
  };

  return (
    <IonPage>
      <Navbar title={t('customers.title')} />
      <IonContent>
        <div className="workspace-page">
          <div className="workspace-header">
            <div>
              <h1>{t('customers.title')}</h1>
              <p>{t('customers.pageHint')}</p>
            </div>
            {canCreateCustomer && (
              <div className="workspace-actions customers-desktop-action">
                <Button
                  onClick={() => {
                    resetForm();
                    setShowModal(true);
                  }}
                >
                  <IonIcon icon={add} className="mr-2" />
                  {t('customers.addCustomer')}
                </Button>
              </div>
            )}
          </div>
          <SearchBar
            value={search}
            onChange={setSearch}
            placeholder={t('common.search')}
            debounce={0}
          />
          <div className="customers-sort-control">
            <label htmlFor="customer-sort">{t('customers.sortLabel')}</label>
            <SelectionControl
              id="customer-sort"
              className="customers-sort-select"
              value={sort}
              onChange={(event) => {
                setSort(event.target.value as CustomerSort);
                setSkip(0);
                setAllCustomers([]);
                setTotalCustomers(0);
              }}
            >
              <option value="OUTSTANDING_DESC">{t('customers.sortOutstanding')}</option>
              <option value="NAME_ASC">{t('customers.sortNameAsc')}</option>
              <option value="NAME_DESC">{t('customers.sortNameDesc')}</option>
              <option value="NEWEST">{t('customers.sortNewest')}</option>
            </SelectionControl>
          </div>

          {(isLoading || isFetching) && allCustomers.length === 0 ? (
            <Loading isOpen={true} />
          ) : isError && allCustomers.length === 0 ? (
            <div className="workspace-state">
              <p>{t('customers.loadError')}</p>
              <Button onClick={refetch} variant="outline">
                {t('common.retry')}
              </Button>
            </div>
          ) : visibleCustomers.length === 0 ? (
            <EmptyState
              message={search ? t('customers.noCustomersSearch') : t('customers.noCustomers')}
              action={
                canCreateCustomer ? (
                  <Button
                    onClick={() => {
                      resetForm();
                      setShowModal(true);
                    }}
                  >
                    <IonIcon icon={add} className="mr-2" />
                    {t('customers.addCustomer')}
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <IonList className="workspace-grid customers-grid">
                {visibleCustomers.map((customer) => (
                  <div key={customer.id} className="workspace-record customer-record">
                    <IonItemSliding>
                      <IonItem
                        button
                        onClick={() => history.push(`/customers/${customer.id}/ledger`)}
                      >
                        <IonLabel>
                          <h2 className="customer-record-name">{customer.name}</h2>
                          <p>{customer.phone}</p>
                          {customer.credit_balance !== 0 && (
                            <p
                              className="font-medium"
                              style={{
                                color:
                                  customer.credit_balance > 0
                                    ? 'var(--ion-color-danger)'
                                    : 'var(--ion-color-success)',
                              }}
                            >
                              {customer.credit_balance > 0
                                ? `${t('customers.owesYou')}: ${formatCurrency(customer.credit_balance)}`
                                : `${t('customers.youOwe')}: ${formatCurrency(Math.abs(customer.credit_balance))}`}
                            </p>
                          )}
                        </IonLabel>
                      </IonItem>
                      {canUpdateCustomer && (
                        <IonItemOptions side="end">
                          <IonItemOption
                            color="primary"
                            onClick={() => handleEditCustomer(customer)}
                            aria-label={t('common.edit')}
                          >
                            <IonIcon slot="icon-only" icon={pencil} />
                          </IonItemOption>
                        </IonItemOptions>
                      )}
                    </IonItemSliding>
                    <div className="customer-record-actions">
                      <IonButton
                        fill="clear"
                        onClick={() => history.push(`/customers/${customer.id}/ledger`)}
                      >
                        {t('customers.viewLedger')}
                      </IonButton>
                      {canUpdateCustomer && (
                        <IonButton fill="clear" onClick={() => handleEditCustomer(customer)}>
                          <IonIcon icon={pencil} slot="start" />
                          {t('common.edit')}
                        </IonButton>
                      )}
                    </div>
                  </div>
                ))}
              </IonList>

              {isError && allCustomers.length > 0 && (
                <div className="workspace-state" role="alert">
                  <p>{t('common.loadMoreError')}</p>
                  <Button onClick={refetch} variant="outline">
                    {t('common.retry')}
                  </Button>
                </div>
              )}
              <IonInfiniteScroll
                threshold="50%"
                onIonInfinite={loadMore}
                disabled={!hasMore || isError}
              >
                <IonInfiniteScrollContent loadingText={t('customers.loadingMore')} />
              </IonInfiniteScroll>
            </>
          )}
        </div>

        {/* FAB Button */}
        {canCreateCustomer && (
          <IonFab
            vertical="bottom"
            horizontal="end"
            slot="fixed"
            className="customers-mobile-action"
          >
            <IonFabButton
              onClick={() => {
                resetForm();
                setShowModal(true);
              }}
              aria-label={t('customers.addCustomer')}
            >
              <IonIcon icon={add} />
            </IonFabButton>
          </IonFab>
        )}

        {/* Add Customer Modal */}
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
                {editingCustomer ? t('customers.editCustomer') : t('customers.addCustomer')}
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
              label={t('customers.customerName')}
              value={name}
              onChange={setName}
              error={
                [
                  formErrors.name,
                  fieldError(createCustomerError, 'name') ??
                    fieldError(updateCustomerError, 'name'),
                ]
                  .filter(Boolean)
                  .join('\n') || undefined
              }
              maxLength={150}
              required
            />
            <Input
              label={t('customers.customerPhone')}
              value={phone}
              onChange={setPhone}
              type="tel"
              error={
                [
                  formErrors.phone,
                  fieldError(createCustomerError, 'phone') ??
                    fieldError(updateCustomerError, 'phone'),
                ]
                  .filter(Boolean)
                  .join('\n') || undefined
              }
              maxLength={10}
              inputMode="numeric"
              required
            />
            <Input
              label={t('customers.customerEmail')}
              value={email}
              onChange={setEmail}
              type="email"
              error={
                [
                  formErrors.email,
                  fieldError(createCustomerError, 'email') ??
                    fieldError(updateCustomerError, 'email'),
                ]
                  .filter(Boolean)
                  .join('\n') || undefined
              }
              maxLength={254}
            />
            {!editingCustomer && (
              <Input
                label={t('customers.creditBalance')}
                value={creditBalance}
                onChange={setCreditBalance}
                type="number"
                error={
                  [
                    formErrors.openingBalance,
                    fieldError(createCustomerError, 'opening_balance') ??
                      fieldError(updateCustomerError, 'opening_balance'),
                  ]
                    .filter(Boolean)
                    .join('\n') || undefined
                }
                min={0}
                inputMode="decimal"
              />
            )}
            <details
              className="customer-tax-details"
              open={showTaxDetails}
              onToggle={(event) => setShowTaxDetails(event.currentTarget.open)}
            >
              <summary>{t('taxFields.customerDetails')}</summary>
              <p>{t('taxFields.customerDetailsHint')}</p>
              <Input
                error={
                  fieldError(createCustomerError, 'gstin') ??
                  fieldError(updateCustomerError, 'gstin')
                }
                label={t('taxFields.gstin')}
                value={gstin}
                onChange={(value) => setGstin(value.toUpperCase())}
                maxLength={15}
              />
              <Input
                error={
                  fieldError(createCustomerError, 'address_line1') ??
                  fieldError(updateCustomerError, 'address_line1')
                }
                label={t('taxFields.addressLine1')}
                value={addressLine1}
                onChange={setAddressLine1}
              />
              <Input
                error={
                  fieldError(createCustomerError, 'address_line2') ??
                  fieldError(updateCustomerError, 'address_line2')
                }
                label={t('taxFields.addressLine2')}
                value={addressLine2}
                onChange={setAddressLine2}
              />
              <Input
                error={
                  fieldError(createCustomerError, 'city') ?? fieldError(updateCustomerError, 'city')
                }
                label={t('taxFields.city')}
                value={city}
                onChange={setCity}
              />
              <Input
                error={
                  fieldError(createCustomerError, 'state') ??
                  fieldError(updateCustomerError, 'state')
                }
                label={t('taxFields.state')}
                value={stateName}
                onChange={setStateName}
              />
              <Input
                error={
                  fieldError(createCustomerError, 'state_code') ??
                  fieldError(updateCustomerError, 'state_code')
                }
                label={t('taxFields.stateCode')}
                value={stateCode}
                onChange={setStateCode}
                maxLength={2}
                inputMode="numeric"
              />
              <Input
                error={
                  fieldError(createCustomerError, 'postal_code') ??
                  fieldError(updateCustomerError, 'postal_code')
                }
                label={t('taxFields.postalCode')}
                value={postalCode}
                onChange={setPostalCode}
                maxLength={6}
                inputMode="numeric"
              />
            </details>
            <Button
              onClick={handleCreateCustomer}
              loading={creating || updating}
              fullWidth
              size="large"
            >
              {t('common.save')}
            </Button>
          </IonContent>
        </IonModal>
      </IonContent>
    </IonPage>
  );
};
