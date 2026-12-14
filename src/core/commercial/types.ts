import type { DeviceProfile } from './deviceAccess';

export type CommercialPlanCode = 'DEMO' | 'STARTER' | 'PRO' | 'BUSINESS' | 'LEGACY_COMPAT';
export type CommercialState =
  | 'PROVISIONING'
  | 'TRIALING'
  | 'ACTIVE'
  | 'GRACE'
  | 'READ_ONLY'
  | 'SUSPENDED'
  | 'CANCELLED'
  | 'EXPIRED';
export type CommercialFeatureCode =
  | 'CORE_POS'
  | 'DASHBOARD'
  | 'BILLING'
  | 'INVOICES'
  | 'CUSTOMERS_KHATA'
  | 'PAYMENTS'
  | 'PRODUCTS'
  | 'INVENTORY'
  | 'PURCHASES'
  | 'SUPPLIERS'
  | 'REPORTS'
  | 'SHIFTS'
  | 'STAFF'
  | 'FIRMS_SETTINGS'
  | 'IMPORT_EXPORT'
  | 'ONLINE_ORDERS'
  | 'ESSENTIAL_REPORTS'
  | 'ADVANCED_REPORTS'
  | 'IMPORT_CUSTOMER_PRODUCT'
  | 'IMPORT_INVENTORY_CATEGORY_SUPPLIER'
  | 'EXPORT_CSV_SIX_DATASETS'
  | 'EXPORT_EXCEL'
  | 'CUSTOM_BARCODE'
  | 'BACKUP_RESTORE'
  | 'MULTI_FIRM'
  | 'BUSINESS_DOCUMENTS'
  | 'LIVE_MARGIN_PREVIEW'
  | 'CUSTOMER_STOREFRONT'
  | 'EXPIRY_TRACKING'
  | 'PURCHASE_BILL_IMPORT'
  | 'FOOD_LICENCES'
  | 'GST_CA_REPORTS';
export type CommercialDenialCode =
  | 'COMMERCIAL_SUSPENDED'
  | 'COMMERCIAL_READ_ONLY'
  | 'COMMERCIAL_TRIAL_EXPIRED'
  | 'COMMERCIAL_ENTITLEMENT_MISSING'
  | 'COMMERCIAL_LIMIT_REACHED'
  | 'COMMERCIAL_ACCESS_STALE'
  | 'COMMERCIAL_PROVISIONING'
  | 'COMMERCIAL_ROLE_DENIED'
  | 'COMMERCIAL_DEVICE_DENIED';

export interface CommercialAccessSummary {
  planCode: CommercialPlanCode;
  planLabel?: string;
  state: CommercialState;
  accessStateVersion: string;
  entitlements: readonly CommercialFeatureCode[];
  deviceProfile?: DeviceProfile;
  deviceAccess?: {
    revision: number;
    version?: string;
    versions?: Partial<Record<DeviceProfile, string>>;
    profiles: Record<
      DeviceProfile,
      Partial<Record<CommercialFeatureCode, 'HIDDEN' | 'READ_ONLY' | 'FULL'>>
    >;
  };
  featureRoles?: Partial<Record<CommercialFeatureCode, readonly string[]>>;
  limits: { staff: number | null; firms: number | null };
  demoExpiresAt: string | null;
  endsAt: string | null;
  graceExpiresAt: string | null;
}

export interface CommercialDenial {
  code: CommercialDenialCode;
  reason: string;
  action: 'UPGRADE' | 'RENEW' | 'CONTACT_SUPPORT' | 'WAIT' | 'REFRESH';
  feature?: CommercialFeatureCode;
  accessStateVersion?: string;
}
