import { apiSlice } from './apiSlice';
import type { ApiResponse, PaginatedApiResponse } from '../types';

export interface ReportFirmScopeParams {
  firmId?: string;
  scope?: 'FIRM' | 'CONSOLIDATED';
}

export interface SalesReport {
  date: string;
  total_sales: number;
  invoice_count: number;
  total_gst: number;
  paid_count: number;
  unpaid_count: number;
}

export type SalesReportData = SalesReport[] | { breakdown: SalesReport[] };

export interface OutstandingCustomer {
  id: string;
  name: string;
  phone: string;
  email?: string;
  outstanding_balance: number;
}

export type OutstandingCustomersData =
  | OutstandingCustomer[]
  | {
      summary: { total_customers: number; total_outstanding: number };
      customers: OutstandingCustomer[];
    };

export interface InventorySummaryItem {
  variant_id: string;
  product_name: string;
  sku: string;
  quantity: number;
  low_stock_threshold: number;
  is_low_stock: boolean;
  stock_value: number;
}

export type InventorySummaryData =
  | InventorySummaryItem[]
  | {
      summary: {
        total_items: number;
        low_stock_items: number;
        out_of_stock_items: number;
        total_inventory_value: number;
      };
      items: InventorySummaryItem[];
    };

export interface DailyCashbook {
  date: string;
  summary?: { total_collection: number; total_transactions: number };
  breakdown: { payment_mode: string; transaction_count: number; total_amount: number }[];
}

export interface ProfitLoss {
  revenue?: {
    gross_revenue: number;
    gst_collected: number;
    net_revenue: number;
  };
  collections?: {
    total_payments: number;
    outstanding_amount: number;
    collection_efficiency: number;
  };
  summary?: {
    cash_in_hand: number;
    receivables: number;
  };
  total_revenue: number;
  total_cost: number;
  gross_profit: number;
  profit_margin: number;
}

export interface TopSellingProduct {
  variant_id: string;
  product_name: string;
  sku: string;
  total_sold: number;
  total_revenue: number;
}

export type TopSellingData = TopSellingProduct[] | { products: TopSellingProduct[] };

export interface SupplierOutstanding {
  id: string;
  name: string;
  phone: string;
  email: string;
  outstanding_balance: number;
  total_invoices: number;
  last_transaction_date: string;
}

export interface PurchaseRegister {
  id: string;
  invoice_number: string;
  invoice_date: string;
  total_amount: number;
  paid_amount: number;
  pending_amount: number;
  status: string;
  supplier_name: string;
  supplier_phone: string;
  item_count: number;
  created_at: string;
}

export interface TopPayable {
  id: string;
  name: string;
  phone: string;
  email: string;
  outstanding_amount: number;
  unpaid_invoices: number;
  latest_invoice_date: string;
  last_transaction_date: string;
}

export interface SupplierLedgerSummary {
  supplier_id: string;
  supplier_name: string;
  phone?: string;
  supplier_phone?: string;
  total_credit?: number;
  total_debit?: number;
  balance: number;
  transaction_count: number;
}

interface ReportPageResponse<Row> extends ApiResponse<Row[]> {
  pagination?: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export interface PurchaseRegisterResponse extends ReportPageResponse<PurchaseRegister> {
  summary?: {
    total_purchases?: number;
    total_count?: number;
    total_amount?: number;
    total_paid?: number;
    total_outstanding?: number;
    total_pending?: number;
  };
}

export interface PurchaseTrendMonth {
  month: string;
  year: number;
  purchase_count: number;
  total_amount: number;
  avg_purchase_value: number;
}

export interface SupplierPaymentHistory {
  id: string;
  transaction_type: string;
  transaction_date: string;
  amount: number;
  invoice_number: string;
  balance_after: number;
  notes: string;
}

export const reportsApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    getSalesReport: builder.query<
      ApiResponse<SalesReportData>,
      | ({ from?: string; to?: string; groupBy?: 'day' | 'week' | 'month' } & ReportFirmScopeParams)
      | void
    >({
      query: (params) => ({
        url: '/reports/sales',
        params: params || {},
      }),
      providesTags: ['Report'],
    }),
    getOutstandingCustomers: builder.query<
      ApiResponse<OutstandingCustomersData>,
      ReportFirmScopeParams | void
    >({
      query: (params) => ({ url: '/reports/outstanding-customers', params: params || {} }),
      providesTags: ['Report'],
    }),
    getInventorySummary: builder.query<ApiResponse<InventorySummaryData>, void>({
      query: () => '/reports/inventory-summary',
      providesTags: ['Report'],
    }),
    getDailyCashbook: builder.query<
      ApiResponse<DailyCashbook>,
      ({ date?: string } & ReportFirmScopeParams) | void
    >({
      query: (params) => ({
        url: '/reports/daily-cashbook',
        params: params || {},
      }),
      providesTags: ['Report'],
    }),
    getProfitLoss: builder.query<
      ApiResponse<ProfitLoss>,
      ({ from?: string; to?: string } & ReportFirmScopeParams) | void
    >({
      query: (params) => ({
        url: '/reports/profit-loss',
        params: params || {},
      }),
      providesTags: ['Report'],
    }),
    getTopSelling: builder.query<
      ApiResponse<TopSellingData>,
      ({ limit?: number } & ReportFirmScopeParams) | void
    >({
      query: (params) => ({
        url: '/reports/top-selling',
        params: params || {},
      }),
      providesTags: ['Report'],
    }),
    // Supplier & Purchase Reports
    getSupplierOutstanding: builder.query<
      ReportPageResponse<SupplierOutstanding>,
      ({ page?: number; limit?: number; minAmount?: number } & ReportFirmScopeParams) | void
    >({
      query: (params) => ({
        url: '/reports/supplier-outstanding',
        params: params || {},
      }),
      providesTags: ['Report'],
    }),
    getPurchaseRegister: builder.query<
      PurchaseRegisterResponse,
      | ({
          page?: number;
          limit?: number;
          from?: string;
          to?: string;
          supplierId?: string;
          status?: string;
        } & ReportFirmScopeParams)
      | void
    >({
      query: (params) => ({
        url: '/reports/purchase-register',
        params: params || {},
      }),
      providesTags: ['Report'],
    }),
    getTopPayables: builder.query<
      ApiResponse<TopPayable[]>,
      ({ limit?: number } & ReportFirmScopeParams) | void
    >({
      query: (params) => ({
        url: '/reports/top-payables',
        params: params || {},
      }),
      providesTags: ['Report'],
    }),
    getSupplierLedgerSummary: builder.query<
      PaginatedApiResponse<SupplierLedgerSummary>,
      | ({
          page?: number;
          limit?: number;
          from?: string;
          to?: string;
          supplierId?: string;
        } & ReportFirmScopeParams)
      | void
    >({
      query: (params) => ({
        url: '/reports/supplier-ledger-summary',
        params: params || {},
      }),
      providesTags: ['Report'],
    }),
    getPurchaseTrend: builder.query<
      ApiResponse<PurchaseTrendMonth[]>,
      ({ months?: number } & ReportFirmScopeParams) | void
    >({
      query: (params) => ({
        url: '/reports/purchase-trend',
        params: params || {},
      }),
      providesTags: ['Report'],
    }),
    getSupplierPaymentHistory: builder.query<
      ApiResponse<SupplierPaymentHistory[]>,
      { supplierId: string; page?: number; limit?: number; from?: string; to?: string }
    >({
      query: ({ supplierId, ...params }) => ({
        url: `/reports/supplier/${supplierId}/payment-history`,
        params,
      }),
    }),
  }),
});

export const {
  useGetSalesReportQuery,
  useGetOutstandingCustomersQuery,
  useGetInventorySummaryQuery,
  useGetDailyCashbookQuery,
  useGetProfitLossQuery,
  useGetTopSellingQuery,
  useGetSupplierOutstandingQuery,
  useGetPurchaseRegisterQuery,
  useGetTopPayablesQuery,
  useGetSupplierLedgerSummaryQuery,
  useGetPurchaseTrendQuery,
  useGetSupplierPaymentHistoryQuery,
} = reportsApi;
