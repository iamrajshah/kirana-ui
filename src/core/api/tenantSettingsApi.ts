import { apiSlice } from './apiSlice';
import type {
  ApiResponse,
  TenantDocumentSettings,
  UpdateTenantDocumentSettings,
} from '../types';

export const tenantSettingsApi = apiSlice.injectEndpoints({
  endpoints: (builder) => ({
    getShopAppearance: builder.query<ApiResponse<{ style: string }>, void>({
      query: () => '/tenant-settings/appearance',
      providesTags: ['TenantSettings'],
    }),
    updateShopAppearance: builder.mutation<ApiResponse<{ style: string }>, { style: string }>({
      query: (body) => ({ url: '/tenant-settings/appearance', method: 'PATCH', body }),
      invalidatesTags: ['TenantSettings'],
    }),
    getTenantSettings: builder.query<ApiResponse<TenantDocumentSettings>, void>({
      query: () => '/tenant-settings',
      providesTags: ['TenantSettings'],
    }),
    updateTenantSettings: builder.mutation<
      ApiResponse<TenantDocumentSettings>,
      UpdateTenantDocumentSettings
    >({
      query: (body) => ({ url: '/tenant-settings', method: 'PATCH', body }),
      invalidatesTags: ['TenantSettings'],
    }),
  }),
});

export const { useGetTenantSettingsQuery, useUpdateTenantSettingsMutation, useGetShopAppearanceQuery, useUpdateShopAppearanceMutation } = tenantSettingsApi;
