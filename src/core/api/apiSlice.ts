import { currentDeviceProfile } from '@core/commercial/deviceAccess';
import { browserWorkspace } from '@core/workspace/browserWorkspace';
import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';
import type { BaseQueryFn, FetchArgs, FetchBaseQueryError } from '@reduxjs/toolkit/query';
import { API_BASE_URL, STORAGE_KEYS } from '../constants';
import {
  logout,
  setCommercialAccessForSession,
  setSessionContextForSession,
  updateTokens,
} from '../auth/authSlice';
import { apiFieldErrors, formatFieldErrors } from '../services/fieldErrors';
import { notificationService } from '../services/notificationService';
import {
  commercialDenialMessage,
  isCommercialDenial,
  type CommercialAccessSummary,
} from '@core/commercial';
import type { SessionContext } from '@core/types';
import { getDeviceDescriptor, isNativeMobile } from '@core/auth/deviceIdentity';
import { persistTokens } from '@core/auth/tokenVault';

export type ApiRequestArgs =
  | string
  | (FetchArgs & {
      suppressErrorToast?: boolean;
      /** Public authentication entry points must surface their own 401 without refreshing. */
      skipReauth?: boolean;
    });

const baseQuery = fetchBaseQuery({
  baseUrl: API_BASE_URL,
  prepareHeaders: (headers, { getState }) => {
    const auth = (
      getState() as {
        auth?: { accessToken?: string | null; sessionContext?: SessionContext | null };
      }
    ).auth;
    headers.set('x-pos-device-profile', currentDeviceProfile());
    const token = auth?.accessToken ?? localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN);
    if (token) {
      headers.set('authorization', `Bearer ${token}`);
    }
    const commercial = auth?.sessionContext?.commercialAccess;
    if (commercial && 'accessStateVersion' in commercial) {
      headers.set('x-access-state-version', commercial.accessStateVersion);
      const deviceVersion =
        commercial.deviceAccess?.versions?.[commercial.deviceProfile ?? currentDeviceProfile()] ??
        commercial.deviceAccess?.version;
      if (deviceVersion) headers.set('x-device-access-version', deviceVersion);
    }
    return headers;
  },
});

type QueryApi = Parameters<typeof baseQuery>[1];
type QueryExtraOptions = Parameters<typeof baseQuery>[2];

interface AuthSnapshot {
  sessionVersion: number;
  userId: string;
  refreshToken: string;
}

export const SESSION_SENSITIVE_TAGS = [
  'User',
  'Customer',
  'Product',
  'Inventory',
  'Invoice',
  'Payment',
  'Dashboard',
  'Category',
  'Import',
  'Supplier',
  'Purchase',
  'TenantSettings',
  'Firm',
  'Report',
  'FoodLicence',
  'Shift',
  'StorefrontOffer',
] as const;

const readAuthSnapshot = (api: QueryApi): AuthSnapshot | null => {
  const auth = (
    api.getState() as {
      auth?: {
        user?: { id?: string } | null;
        refreshToken?: string | null;
        sessionVersion?: number;
      };
    }
  ).auth;
  const refreshToken =
    auth?.refreshToken ??
    (isNativeMobile() ? null : localStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN));
  if (!auth?.user?.id || typeof auth.sessionVersion !== 'number' || !refreshToken) return null;
  return { userId: auth.user.id, sessionVersion: auth.sessionVersion, refreshToken };
};

const isCurrentSession = (api: QueryApi, expected: AuthSnapshot): boolean => {
  const current = readAuthSnapshot(api);
  return Boolean(
    current &&
    current.userId === expected.userId &&
    current.sessionVersion === expected.sessionVersion &&
    current.refreshToken === expected.refreshToken &&
    (isNativeMobile() || localStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN) === expected.refreshToken)
  );
};

const contextRefreshes = new Map<string, Promise<void>>();
const CONTEXT_REFRESH_TIMEOUT_MS = 5_000;

const withTimeout = async <T>(request: Promise<T>): Promise<T | null> => {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<null>((resolve) => {
        timeout = setTimeout(() => resolve(null), CONTEXT_REFRESH_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return null;
  } finally {
    if (timeout) clearTimeout(timeout);
  }
};

const synchronizeSessionState = (
  api: QueryApi,
  extraOptions: QueryExtraOptions,
  expected: AuthSnapshot,
  observedAccessVersion?: string
): Promise<void> => {
  const key = `${expected.sessionVersion}:${expected.userId}:${expected.refreshToken}:${observedAccessVersion ?? 'refresh'}`;
  const existing = contextRefreshes.get(key);
  if (existing !== undefined) return existing;

  const synchronization = (async () => {
    if (!isCurrentSession(api, expected)) return;
    const previousVersion = (
      (api.getState() as { auth?: { sessionContext?: SessionContext | null } }).auth?.sessionContext
        ?.commercialAccess as CommercialAccessSummary | undefined
    )?.accessStateVersion;
    const previousDeviceVersion = (
      (api.getState() as { auth?: { sessionContext?: SessionContext } }).auth?.sessionContext
        ?.commercialAccess as CommercialAccessSummary | undefined
    )?.deviceAccess?.version;
    const [sessionResult, accessResult] = await Promise.all([
      withTimeout(Promise.resolve(baseQuery('/auth/session-context', api, extraOptions))),
      withTimeout(Promise.resolve(baseQuery('/subscription/access', api, extraOptions))),
    ]);
    if (!isCurrentSession(api, expected)) return;

    const session = (sessionResult?.data as { data?: unknown } | undefined)?.data;
    if (session && typeof session === 'object' && 'identity' in session) {
      api.dispatch(
        setSessionContextForSession({
          ...expected,
          sessionContext: session as SessionContext,
        })
      );
    }
    const access = (accessResult?.data as { data?: unknown } | undefined)?.data;
    if (access && typeof access === 'object' && 'planCode' in access) {
      const commercialAccess = access as CommercialAccessSummary;
      api.dispatch(
        setCommercialAccessForSession({
          ...expected,
          commercialAccess,
        })
      );
      if (
        (previousVersion && previousVersion !== commercialAccess.accessStateVersion) ||
        previousDeviceVersion !== commercialAccess.deviceAccess?.version
      ) {
        api.dispatch(apiSlice.util.invalidateTags([...SESSION_SENSITIVE_TAGS]));
      }
    }
  })().finally(() => {
    if (contextRefreshes.get(key) === synchronization) contextRefreshes.delete(key);
  });
  contextRefreshes.set(key, synchronization);
  return synchronization;
};

type RefreshOutcome = boolean | 'unavailable';
let refreshInFlight: { snapshot: AuthSnapshot; promise: Promise<RefreshOutcome> } | null = null;

const refreshSession = (
  api: QueryApi,
  extraOptions: QueryExtraOptions
): Promise<RefreshOutcome> => {
  const snapshot = readAuthSnapshot(api);
  if (!snapshot) {
    notificationService.error('Session expired. Please login again.');
    api.dispatch(logout());
    return Promise.resolve(false);
  }
  if (
    refreshInFlight &&
    refreshInFlight.snapshot.sessionVersion === snapshot.sessionVersion &&
    refreshInFlight.snapshot.userId === snapshot.userId &&
    refreshInFlight.snapshot.refreshToken === snapshot.refreshToken
  ) {
    return refreshInFlight.promise;
  }

  const promise = (async () => {
    const refreshResult = await baseQuery(
      {
        url: '/auth/refresh-token',
        method: 'POST',
        body: {
          refresh_token: snapshot.refreshToken,
          device: await getDeviceDescriptor(),
        },
      },
      api,
      extraOptions
    );
    const payload = refreshResult.data as
      { data?: { accessToken?: string; refreshToken?: string } } | undefined;
    if (!payload?.data?.accessToken || !payload.data.refreshToken) {
      const status = refreshResult.error?.status;
      if (
        !isNativeMobile() &&
        (status === 'FETCH_ERROR' ||
          status === 'TIMEOUT_ERROR' ||
          status === 429 ||
          (typeof status === 'number' && status >= 500))
      )
        return 'unavailable' as const;
      if (isCurrentSession(api, snapshot)) {
        notificationService.error('Session expired. Please login again.');
        api.dispatch(logout());
      }
      return false;
    }
    if (!isCurrentSession(api, snapshot)) return false;

    // A rotated native refresh token must be durable before Redux accepts it; otherwise a
    // native process kill between those steps can strand the installation on the old token.
    if (isNativeMobile()) {
      await persistTokens({
        accessToken: payload.data.accessToken,
        refreshToken: payload.data.refreshToken,
      });
    }

    api.dispatch(
      updateTokens({
        ...snapshot,
        accessToken: payload.data.accessToken,
        nextRefreshToken: payload.data.refreshToken,
      })
    );
    const refreshedSession = { ...snapshot, refreshToken: payload.data.refreshToken };
    if (!isCurrentSession(api, refreshedSession)) return false;
    void synchronizeSessionState(api, extraOptions, refreshedSession);
    return true;
  })();
  const entry = { snapshot, promise };
  refreshInFlight = entry;
  void promise.finally(() => {
    if (refreshInFlight === entry) refreshInFlight = null;
  });
  return promise;
};

const notifyApiError = (error: FetchBaseQueryError): void => {
  const data = error.data;
  const validation = formatFieldErrors(apiFieldErrors(error));
  if (validation) {
    notificationService.error(validation, 0);
    return;
  }
  if (
    data &&
    typeof data === 'object' &&
    'commercial' in data &&
    isCommercialDenial(data.commercial)
  ) {
    notificationService.error(commercialDenialMessage(data.commercial));
    return;
  }
  if (error.status === 'FETCH_ERROR') {
    notificationService.error(
      'Network error. Please check your connection and server configuration.'
    );
  } else if (error.status === 'PARSING_ERROR') {
    notificationService.error('Server response error. Please try again.');
  } else if (error.status === 403) {
    notificationService.error('Access denied. You do not have permission.');
  } else if (error.status === 404) {
    notificationService.error('Resource not found.');
  } else if (error.status === 500) {
    notificationService.error('Server error. Please try again later.');
  } else {
    const errorData = error.data;
    if (
      errorData &&
      typeof errorData === 'object' &&
      'message' in errorData &&
      typeof errorData.message === 'string' &&
      errorData.message
    ) {
      notificationService.error(errorData.message);
    } else {
      notificationService.error('An error occurred. Please try again.');
    }
  }
};

function requestPolicy(args: ApiRequestArgs, forced: boolean) {
  if (typeof args === 'string')
    return { requestArgs: args, suppressErrorToast: false, skipReauth: false };
  const { suppressErrorToast, skipReauth, ...requestArgs } = args;
  return {
    requestArgs,
    suppressErrorToast: suppressErrorToast === true && !forced,
    skipReauth: skipReauth === true,
  };
}

async function checkDeviceRequest(
  requestArgs: string | FetchArgs,
  api: QueryApi,
  suppressErrorToast: boolean
): Promise<FetchBaseQueryError | undefined> {
  const currentAccess = (api.getState() as { auth?: { sessionContext?: SessionContext } }).auth
    ?.sessionContext?.commercialAccess as CommercialAccessSummary | undefined;
  const requestPath = typeof requestArgs === 'string' ? requestArgs : requestArgs.url;
  const method = typeof requestArgs === 'string' ? 'GET' : (requestArgs.method ?? 'GET');
  const blockedFeature = currentAccess?.deviceAccess
    ? (await import('@core/commercial/deviceRequestPolicy')).deviceRequestBlocked(
        currentAccess,
        requestPath,
        method
      )
    : null;
  if (blockedFeature) {
    const denial = {
      code: 'COMMERCIAL_DEVICE_DENIED' as const,
      reason: 'Device access is restricted.',
      action: 'CONTACT_SUPPORT' as const,
      feature: blockedFeature,
      accessStateVersion: currentAccess?.accessStateVersion,
    };
    if (!suppressErrorToast) notificationService.error(commercialDenialMessage(denial));
    return { status: 403, data: { success: false, commercial: denial } };
  }
}

function reconcileCommercialDenial(
  error: FetchBaseQueryError,
  api: QueryApi,
  extraOptions: QueryExtraOptions
) {
  const errorData = error.data;
  const commercialDenial =
    errorData && typeof errorData === 'object' && 'commercial' in errorData
      ? errorData.commercial
      : null;
  if (isCommercialDenial(commercialDenial)) {
    const snapshot = readAuthSnapshot(api);
    const previousVersion = (
      (api.getState() as { auth?: { sessionContext?: SessionContext } }).auth?.sessionContext
        ?.commercialAccess as CommercialAccessSummary | undefined
    )?.accessStateVersion;
    if (
      snapshot &&
      (commercialDenial.code === 'COMMERCIAL_DEVICE_DENIED' ||
        commercialDenial.code === 'COMMERCIAL_ACCESS_STALE' ||
        !commercialDenial.accessStateVersion ||
        commercialDenial.accessStateVersion !== previousVersion)
    ) {
      void synchronizeSessionState(
        api,
        extraOptions,
        snapshot,
        commercialDenial.accessStateVersion
      );
    }
  }
}

function shouldReportRequestError(
  error: FetchBaseQueryError,
  api: QueryApi,
  suppressErrorToast: boolean,
  skipReauth: boolean
) {
  if (suppressErrorToast || (skipReauth && error.status === 401)) return false;
  return api.type !== 'query' || navigator.onLine || error.status !== 'FETCH_ERROR';
}

const baseQueryWithReauth: BaseQueryFn<ApiRequestArgs, unknown, FetchBaseQueryError> = async (
  args,
  api,
  extraOptions
) => {
  const lease = browserWorkspace?.isStarted() ? browserWorkspace : null;
  const finish = lease?.beginRequest();
  if (lease && !finish)
    return { error: { status: 'CUSTOM_ERROR', error: 'This POS tab is inactive.' } };
  try {
    const { requestArgs, suppressErrorToast, skipReauth } = requestPolicy(
      args,
      api.forced === true
    );
    const blocked = await checkDeviceRequest(requestArgs, api, suppressErrorToast);
    if (blocked) return { error: blocked };
    let result = await baseQuery(requestArgs, api, extraOptions);

    if (result.error) {
      reconcileCommercialDenial(result.error, api, extraOptions);
      // Handle different error types
      if (result.error.status === 401 && !skipReauth) {
        const refreshed = await refreshSession(api, extraOptions);
        if (refreshed === 'unavailable')
          return {
            error: {
              status: 503,
              data: { message: 'Could not reach the sign-in service. Try again when connected.' },
            },
          };
        if (refreshed) {
          result = await baseQuery(requestArgs, api, extraOptions);
        }
      } else if (shouldReportRequestError(result.error, api, suppressErrorToast, skipReauth)) {
        notifyApiError(result.error);
      }
    }

    return result;
  } finally {
    finish?.();
  }
};

export const apiSlice = createApi({
  baseQuery: baseQueryWithReauth,
  tagTypes: [
    'User',
    'Customer',
    'Product',
    'Inventory',
    'Invoice',
    'Payment',
    'Dashboard',
    'Category',
    'Import',
    'Supplier',
    'Purchase',
    'TenantSettings',
    'Firm',
    'FoodLicence',
    'Report',
    'Account',
    'Renewal',
    'Shift',
    'StorefrontOffer',
  ],
  endpoints: () => ({}),
});
