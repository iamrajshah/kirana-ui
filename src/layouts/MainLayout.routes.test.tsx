// @vitest-environment jsdom
import React, { type PropsWithChildren } from 'react';
import { MemoryRouter } from 'react-router';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MainLayout } from './MainLayout';

// Mark the loaded page at the route boundary. The page suites exercise their own contents.
const state = vi.hoisted(() => ({ ios: false }));
vi.mock('@core/constants/storeBuild', () => ({
  get isIOSStoreBuild() {
    return state.ios;
  },
}));
vi.mock('../core/hooks', () => ({
  useAppSelector: (select: (state: unknown) => unknown) => select({}),
}));
vi.mock('@core/auth/authSlice', () => ({
  selectCurrentUser: () => ({ roles: ['OWNER'] }),
  selectCommercialAccess: () => null,
}));
vi.mock('@core/api/subscriptionApi', () => ({ useGetCommercialAccessQuery: () => ({}) }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('@components', () => ({ SideMenu: () => null }));
vi.mock('@components/TrialCountdownBanner', () => ({ TrialCountdownBanner: () => null }));
vi.mock('@core/commercial/DeviceAccessNotice', () => ({ DeviceAccessNotice: () => null }));
vi.mock('./BackgroundDataWarmup', () => ({ BackgroundDataWarmup: () => null }));
vi.mock('./SessionLifecycleSync', () => ({ SessionLifecycleSync: () => null }));
vi.mock('./routePreload', () => ({ scheduleRoutePreload: () => undefined }));
vi.mock('./PrivateRoute', () => ({
  PrivateRoute: ({
    permission,
    commercialFeature,
    children,
  }: PropsWithChildren<{ permission?: string; commercialFeature?: string }>) => (
    <section
      aria-label="page access"
      data-role-permission={permission}
      data-commercial-feature={commercialFeature}
    >
      {children}
    </section>
  ),
}));
vi.mock('@ionic/react', () => {
  const Box = ({ children }: PropsWithChildren) => <div>{children}</div>;
  return {
    IonTabs: Box,
    IonTabBar: Box,
    IonTabButton: Box,
    IonContent: Box,
    IonIcon: () => null,
    IonLabel: Box,
    IonRouterOutlet: Box,
    IonSplitPane: Box,
  };
});
vi.mock('@features/dashboard/DashboardPage', () => ({ DashboardPage: () => 'DashboardPage' }));
vi.mock('@features/billing/BillingPage', () => ({ BillingPage: () => 'BillingPage' }));
vi.mock('@features/customers/CustomersPage', () => ({ CustomersPage: () => 'CustomersPage' }));
vi.mock('@features/products/ProductsPage', () => ({ ProductsPage: () => 'ProductsPage' }));
vi.mock('@features/inventory/InventoryPage', () => ({ InventoryPage: () => 'InventoryPage' }));
vi.mock('@features/invoices/InvoicesPage', () => ({ InvoicesPage: () => 'InvoicesPage' }));
vi.mock('@features/payments/PaymentsPage', () => ({ PaymentsPage: () => 'PaymentsPage' }));
vi.mock('@features/reports/ReportsPage', () => ({ ReportsPage: () => 'ReportsPage' }));
vi.mock('@features/users/UsersPage', () => ({ UsersPage: () => 'UsersPage' }));
vi.mock('@features/import-export/ImportExportPage', () => ({
  ImportExportPage: () => 'ImportExportPage',
}));
vi.mock('@features/categories/CategoriesPage', () => ({ CategoriesPage: () => 'CategoriesPage' }));
vi.mock('@features/suppliers/SuppliersPage', () => ({ default: () => 'SuppliersPage' }));
vi.mock('@features/purchases/PurchasesPage', () => ({ default: () => 'PurchasesPage' }));
vi.mock('@features/about/AboutPage', () => ({ AboutPage: () => 'AboutPage' }));
vi.mock('@features/profile/ProfilePage', () => ({
  ShopSettingsPage: () => 'ShopSettingsPage',
  ProfilePage: () => 'ProfilePage',
}));
vi.mock('@features/profile/ChangePasswordPage', () => ({
  ChangePasswordPage: () => 'ChangePasswordPage',
}));
vi.mock('@features/account/SubscriptionAccountPage', () => ({
  SubscriptionAccountPage: () => 'SubscriptionAccountPage',
}));
vi.mock('@features/account/RenewalPage', () => ({ RenewalPage: () => 'RenewalPage' }));
vi.mock('@features/account/RestrictedPage', () => ({ RestrictedPage: () => 'RestrictedPage' }));
vi.mock('@features/account/AccountExportPage', () => ({
  AccountExportPage: () => 'AccountExportPage',
}));
vi.mock('@features/customers/CustomerLedgerPage', () => ({
  CustomerLedgerPage: () => 'CustomerLedgerPage',
}));
vi.mock('@features/products/ProductDetailPage', () => ({
  ProductDetailPage: () => 'ProductDetailPage',
}));
vi.mock('@features/products/AddProductBarcodePage', () => ({
  AddProductBarcodePage: () => 'AddProductBarcodePage',
}));
vi.mock('@features/invoices/InvoiceDetailPage', () => ({ default: () => 'InvoiceDetailPage' }));
vi.mock('@features/suppliers/SupplierLedgerPage', () => ({ default: () => 'SupplierLedgerPage' }));
vi.mock('@features/purchases/CreatePurchasePage', () => ({ default: () => 'CreatePurchasePage' }));
vi.mock('@features/purchases/PurchaseDetailPage', () => ({ default: () => 'PurchaseDetailPage' }));
vi.mock('@features/shifts/ShiftsPage', () => ({ default: () => 'ShiftsPage' }));
vi.mock('@features/onboarding/GettingStartedPage', () => ({ default: () => 'GettingStartedPage' }));
vi.mock('@features/storefront-orders/StorefrontOrdersPage', () => ({
  default: () => 'StorefrontOrdersPage',
}));
vi.mock('@features/purchases/PurchaseBillImportPage', () => ({
  default: () => 'PurchaseBillImportPage',
}));
vi.mock('@features/inventory/ExpiryAlertsPage', () => ({ default: () => 'ExpiryAlertsPage' }));
vi.mock('@features/reports/GstReportsPage', () => ({ default: () => 'GstReportsPage' }));

const routeCases = [
  ['/dashboard', 'DashboardPage', 'dashboard', 'DASHBOARD'],
  ['/billing', 'BillingPage', 'billing', 'BILLING'],
  ['/customers', 'CustomersPage', 'customers', 'CUSTOMERS_KHATA'],
  ['/products', 'ProductsPage', 'products', 'PRODUCTS'],
  ['/inventory', 'InventoryPage', 'inventory', 'INVENTORY'],
  ['/invoices', 'InvoicesPage', 'invoices', 'INVOICES'],
  ['/payments', 'PaymentsPage', 'payments', 'PAYMENTS'],
  ['/reports', 'ReportsPage', 'reports', 'REPORTS'],
  ['/users', 'UsersPage', 'users', 'STAFF'],
  ['/import-export', 'ImportExportPage', 'import-export', 'IMPORT_EXPORT'],
  ['/categories', 'CategoriesPage', 'products', 'PRODUCTS'],
  ['/suppliers', 'SuppliersPage', 'suppliers', 'SUPPLIERS'],
  ['/purchases', 'PurchasesPage', 'purchases', 'PURCHASES'],
  ['/about', 'AboutPage', null, null],
  ['/settings', 'ShopSettingsPage', 'settings', 'FIRMS_SETTINGS'],
  ['/profile', 'ProfilePage', null, null],
  ['/change-password', 'ChangePasswordPage', null, null],
  ['/account', 'SubscriptionAccountPage', null, null],
  ['/account/renewal', 'RenewalPage', null, null],
  ['/restricted', 'RestrictedPage', null, null],
  ['/account/export', 'AccountExportPage', null, null],
  ['/customers/55/ledger', 'CustomerLedgerPage', 'customers', 'CUSTOMERS_KHATA'],
  ['/products/55', 'ProductDetailPage', 'products', 'PRODUCTS'],
  ['/products/barcode/add', 'AddProductBarcodePage', 'products', 'CUSTOM_BARCODE'],
  ['/invoices/55', 'InvoiceDetailPage', 'invoices', 'INVOICES'],
  ['/suppliers/55/ledger', 'SupplierLedgerPage', 'suppliers', 'SUPPLIERS'],
  ['/purchases/create', 'CreatePurchasePage', 'purchases', 'PURCHASES'],
  ['/purchases/55', 'PurchaseDetailPage', 'purchases', 'PURCHASES'],
  ['/shifts', 'ShiftsPage', 'shifts', 'SHIFTS'],
  ['/getting-started', 'GettingStartedPage', null, null],
  ['/storefront-orders', 'StorefrontOrdersPage', 'invoices', 'ONLINE_ORDERS'],
  ['/purchases/import-bill', 'PurchaseBillImportPage', 'purchases', 'PURCHASE_BILL_IMPORT'],
  ['/inventory/expiry-alerts', 'ExpiryAlertsPage', 'inventory', 'EXPIRY_TRACKING'],
  ['/reports/gst-ca', 'GstReportsPage', 'reports', 'GST_CA_REPORTS'],
] as const;
function openPage(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <MainLayout />
    </MemoryRouter>
  );
}
afterEach(() => {
  cleanup();
  state.ios = false;
});
describe('staff navigation and page permissions', () => {
  it.each(routeCases)(
    'opens %s with its assigned page and access gates',
    async (path, page, permission, feature) => {
      openPage(path);
      const guard = screen.getByRole('region', { name: 'page access' });
      expect(await within(guard).findByText(page)).toBeTruthy();
      expect(guard.getAttribute('data-role-permission')).toBe(permission);
      expect(guard.getAttribute('data-commercial-feature')).toBe(feature);
    }
  );
  it('redirects renewal deep links to the account page on iOS store builds', async () => {
    state.ios = true;
    openPage('/account/renewal');
    expect(await screen.findByText('SubscriptionAccountPage')).toBeTruthy();
    expect(screen.queryByText('RenewalPage')).toBeNull();
  });
  it('leaves an unknown purchase URL unmatched instead of presenting a financial document', () => {
    openPage('/purchases/bogus');
    expect(screen.queryByRole('region', { name: 'page access' })).toBeNull();
  });
});
