import { apiSlice } from './apiSlice';
import type { ApiResponse, PaginatedApiResponse, Inventory } from '../types';

interface LowStockItem {
  variant_id: string;
  product_name?: string | null;
  sku?: string | null;
  quantity: number;
  low_stock_threshold: number;
}

interface InventoryListApiResponse {
  success: boolean;
  data: Inventory[];
  meta?: PaginatedApiResponse<Inventory>['meta'];
  pagination?: {
    total: number;
    skip?: number;
    take?: number;
  };
}

export const normalizeInventoryListResponse = (
  response: InventoryListApiResponse
): PaginatedApiResponse<Inventory> => ({
  success: response.success,
  data: response.data,
  meta: response.meta ?? {
    total: response.pagination?.total ?? response.data.length,
    ...(response.pagination?.take ? { limit: response.pagination.take } : {}),
  },
});

export const inventoryApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    getInventory: builder.query<
      PaginatedApiResponse<Inventory>,
      { skip?: number; take?: number; search?: string } | void
    >({
      query: (params = {}) => ({
        url: '/inventory',
        params: params || {},
      }),
      transformResponse: normalizeInventoryListResponse,
      providesTags: ['Inventory'],
    }),
    getLowStock: builder.query<ApiResponse<LowStockItem[]>, void>({
      query: () => '/inventory/low-stock',
      providesTags: ['Inventory'],
    }),
    reconcileStockCount: builder.mutation<
      ApiResponse<{ reconciled: number }>,
      {
        reason: string;
        lines: { variant_id: string; quantity: number; expected_version: number }[];
      }
    >({
      query: (body) => ({ url: '/inventory/counts', method: 'POST', body }),
      invalidatesTags: ['Inventory', 'Dashboard'],
    }),
    updateInventory: builder.mutation<
      ApiResponse<Inventory>,
      {
        variant_id: string;
        quantity: number;
        low_stock_threshold?: number;
        expected_version?: number;
        count_reason?: string;
      }
    >({
      query: ({ variant_id, ...body }) => ({
        url: `/inventory/${variant_id}`,
        method: 'PATCH',
        body,
      }),
      invalidatesTags: ['Inventory', 'Dashboard'],
    }),
  }),
});

export const {
  useGetInventoryQuery,
  useGetLowStockQuery,
  useUpdateInventoryMutation,
  useReconcileStockCountMutation,
} = inventoryApi;
