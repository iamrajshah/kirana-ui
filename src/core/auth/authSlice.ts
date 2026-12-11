import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { STORAGE_KEYS } from '../constants';
import type { SessionContext, User } from '../types';
import type { CommercialAccessSummary } from '@core/commercial';
import { isNativeMobile } from './deviceIdentity';
import type { StoredTokens } from './tokenVault';

interface AuthState {
  user: User | null;
  accessToken: string | null;
  refreshToken: string | null;
  sessionVersion: number;
  profileUpdateSequence: number;
  lastAppliedProfileUpdateSequence: number;
  profileUpdateRequests: Record<string, number>;
  mustChangePassword?: boolean;
  sessionContext?: SessionContext | null;
}

interface CredentialsPayload {
  user: User;
  tenant?: NonNullable<User['tenant']>;
  tokens?: {
    access_token?: string;
    accessToken?: string;
    access?: string;
    refresh_token?: string;
    refreshToken?: string;
    refresh?: string;
  };
  access_token?: string;
  refresh_token?: string;
  isFirstLogin?: boolean;
  sessionContext?: SessionContext;
}

type CurrentUserProfileUpdate = Pick<User, 'id'> &
  Partial<Pick<User, 'name' | 'phone' | 'email'>> & {
    sessionVersion: number;
    requestId: string;
  };

interface ProfileUpdateRequest {
  requestId: string;
  userId: string;
  sessionVersion: number;
}

interface SessionBoundPayload {
  sessionVersion: number;
  userId: string;
  refreshToken: string;
}

interface TokenRefreshPayload extends SessionBoundPayload {
  accessToken: string;
  nextRefreshToken: string;
}

function readStoredObject<T extends object>(key: string): T | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as T) : null;
  } catch {
    return null;
  }
}
const cachedUser = readStoredObject<User>(STORAGE_KEYS.USER);
const storedUser = cachedUser?.id && Array.isArray(cachedUser.roles) ? cachedUser : null;
const storeWebToken = (key: string, value: string) => {
  if (!isNativeMobile()) localStorage.setItem(key, value);
};
const webToken = (key: string) => (isNativeMobile() ? null : localStorage.getItem(key));
const isPersistedTokenCurrent = (key: string, expected: string | null) =>
  isNativeMobile() || localStorage.getItem(key) === expected;

const initialState: AuthState = {
  user: storedUser,
  accessToken: storedUser ? webToken(STORAGE_KEYS.ACCESS_TOKEN) : null,
  refreshToken: storedUser ? webToken(STORAGE_KEYS.REFRESH_TOKEN) : null,
  sessionVersion: storedUser ? 1 : 0,
  profileUpdateSequence: 0,
  lastAppliedProfileUpdateSequence: 0,
  profileUpdateRequests: {},
  mustChangePassword:
    !!storedUser && localStorage.getItem(STORAGE_KEYS.MUST_CHANGE_PASSWORD) === 'true',
  sessionContext: storedUser
    ? readStoredObject<SessionContext>(STORAGE_KEYS.SESSION_CONTEXT)
    : null,
};

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    setCredentials: (state, action: PayloadAction<CredentialsPayload>) => {
      const payload = action.payload;

      const user: User = payload.tenant
        ? { ...payload.user, tenant: payload.tenant }
        : payload.user;
      let access_token: string;
      let refresh_token: string;

      // Handle response format: {user, tenant, tokens: {accessToken, refreshToken}}
      if (payload.tokens) {
        // Try different possible property names
        access_token =
          payload.tokens.access_token || payload.tokens.accessToken || payload.tokens.access || '';
        refresh_token =
          payload.tokens.refresh_token ||
          payload.tokens.refreshToken ||
          payload.tokens.refresh ||
          '';
      }
      // Handle format: {user, access_token, refresh_token}
      else if (payload.access_token) {
        access_token = payload.access_token;
        refresh_token = payload.refresh_token;
      } else {
        return;
      }

      if (!access_token || !refresh_token) {
        return;
      }

      if (
        !state.user ||
        state.user.id !== user.id ||
        state.user.tenant?.id !== user.tenant?.id ||
        !state.accessToken
      ) {
        state.mustChangePassword = false;
        state.sessionContext = null;
        localStorage.removeItem(STORAGE_KEYS.SESSION_CONTEXT);
        state.sessionVersion += 1;
        state.profileUpdateSequence = 0;
        state.lastAppliedProfileUpdateSequence = 0;
        state.profileUpdateRequests = {};
      }
      state.user = user;
      state.accessToken = access_token;
      state.refreshToken = refresh_token;
      if (payload.isFirstLogin !== undefined) {
        state.mustChangePassword = payload.isFirstLogin === true;
      }
      if (payload.sessionContext !== undefined) {
        state.sessionContext = payload.sessionContext;
        localStorage.setItem(STORAGE_KEYS.SESSION_CONTEXT, JSON.stringify(payload.sessionContext));
      }

      localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(user));
      storeWebToken(STORAGE_KEYS.ACCESS_TOKEN, access_token);
      storeWebToken(STORAGE_KEYS.REFRESH_TOKEN, refresh_token);
      localStorage.setItem(STORAGE_KEYS.MUST_CHANGE_PASSWORD, String(state.mustChangePassword));
    },
    updateTokens: (state, action: PayloadAction<TokenRefreshPayload>) => {
      if (!state.user || !action.payload.accessToken || !action.payload.nextRefreshToken) return;
      if (state.user.id !== action.payload.userId) return;
      if (state.sessionVersion !== action.payload.sessionVersion) return;
      if (state.refreshToken !== action.payload.refreshToken) return;
      if (!isPersistedTokenCurrent(STORAGE_KEYS.REFRESH_TOKEN, action.payload.refreshToken)) return;
      state.accessToken = action.payload.accessToken;
      state.refreshToken = action.payload.nextRefreshToken;
      storeWebToken(STORAGE_KEYS.ACCESS_TOKEN, action.payload.accessToken);
      storeWebToken(STORAGE_KEYS.REFRESH_TOKEN, action.payload.nextRefreshToken);
    },
    setCommercialAccess: (state, action: PayloadAction<CommercialAccessSummary>) => {
      if (!state.sessionContext) return;
      state.sessionContext.commercialAccess = action.payload;
      localStorage.setItem(STORAGE_KEYS.SESSION_CONTEXT, JSON.stringify(state.sessionContext));
    },
    setSessionContext: (state, action: PayloadAction<SessionContext>) => {
      state.sessionContext = action.payload;
      localStorage.setItem(STORAGE_KEYS.SESSION_CONTEXT, JSON.stringify(action.payload));
    },
    setSessionContextForSession: (
      state,
      action: PayloadAction<SessionBoundPayload & { sessionContext: SessionContext }>
    ) => {
      if (!state.user || state.user.id !== action.payload.userId) return;
      if (state.sessionVersion !== action.payload.sessionVersion) return;
      if (state.refreshToken !== action.payload.refreshToken) return;
      if (!isPersistedTokenCurrent(STORAGE_KEYS.REFRESH_TOKEN, action.payload.refreshToken)) return;
      state.sessionContext = action.payload.sessionContext;
      localStorage.setItem(
        STORAGE_KEYS.SESSION_CONTEXT,
        JSON.stringify(action.payload.sessionContext)
      );
    },
    setCommercialAccessForSession: (
      state,
      action: PayloadAction<SessionBoundPayload & { commercialAccess: CommercialAccessSummary }>
    ) => {
      if (!state.user || state.user.id !== action.payload.userId) return;
      if (state.sessionVersion !== action.payload.sessionVersion) return;
      if (state.refreshToken !== action.payload.refreshToken) return;
      if (!isPersistedTokenCurrent(STORAGE_KEYS.REFRESH_TOKEN, action.payload.refreshToken)) return;
      if (!state.sessionContext) return;
      state.sessionContext.commercialAccess = action.payload.commercialAccess;
      localStorage.setItem(STORAGE_KEYS.SESSION_CONTEXT, JSON.stringify(state.sessionContext));
    },
    beginCurrentUserProfileUpdate: (state, action: PayloadAction<ProfileUpdateRequest>) => {
      if (!state.user || action.payload.userId !== state.user.id) return;
      if (action.payload.sessionVersion !== state.sessionVersion) return;

      state.profileUpdateSequence += 1;
      state.profileUpdateRequests[action.payload.requestId] = state.profileUpdateSequence;
    },
    updateCurrentUser: (state, action: PayloadAction<CurrentUserProfileUpdate>) => {
      if (!state.user) return;
      const requestSequence = state.profileUpdateRequests[action.payload.requestId];
      if (requestSequence === undefined) return;
      delete state.profileUpdateRequests[action.payload.requestId];
      if (action.payload.id !== state.user.id) return;
      if (action.payload.sessionVersion !== state.sessionVersion) return;
      if (requestSequence < state.lastAppliedProfileUpdateSequence) return;
      if (!isPersistedTokenCurrent(STORAGE_KEYS.ACCESS_TOKEN, state.accessToken)) return;

      const { name, phone, email } = action.payload;
      state.user = {
        ...state.user,
        ...(name !== undefined && { name }),
        ...(phone !== undefined && { phone }),
        ...(email !== undefined && { email }),
      };
      state.lastAppliedProfileUpdateSequence = requestSequence;
      localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(state.user));
    },
    finishCurrentUserProfileUpdate: (state, action: PayloadAction<ProfileUpdateRequest>) => {
      delete state.profileUpdateRequests[action.payload.requestId];
    },
    completeFirstLogin: (state) => {
      state.mustChangePassword = false;
      localStorage.setItem(STORAGE_KEYS.MUST_CHANGE_PASSWORD, 'false');
    },
    hydrateSessionTokens: (state, action: PayloadAction<StoredTokens | null>) => {
      if (!action.payload) return;
      const identity = action.payload.identity;
      if (
        identity &&
        (state.user?.id !== identity.user.id ||
          state.user?.tenant?.id !== identity.user.tenant?.id ||
          !state.sessionContext)
      ) {
        state.user = identity.user;
        state.sessionContext = identity.sessionContext;
        state.mustChangePassword = identity.mustChangePassword;
        localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(identity.user));
        localStorage.setItem(STORAGE_KEYS.SESSION_CONTEXT, JSON.stringify(identity.sessionContext));
        localStorage.setItem(
          STORAGE_KEYS.MUST_CHANGE_PASSWORD,
          String(identity.mustChangePassword)
        );
      }
      if (!state.user) return;
      state.accessToken = action.payload.accessToken;
      state.refreshToken = action.payload.refreshToken;
      state.sessionVersion += 1;
    },
    logout: (state) => {
      window.dispatchEvent(new Event('kirana-lock-counter'));
      state.user = null;
      state.accessToken = null;
      state.refreshToken = null;
      state.sessionVersion += 1;
      state.profileUpdateSequence = 0;
      state.lastAppliedProfileUpdateSequence = 0;
      state.profileUpdateRequests = {};
      state.mustChangePassword = false;

      localStorage.removeItem(STORAGE_KEYS.USER);
      localStorage.removeItem(STORAGE_KEYS.ACCESS_TOKEN);
      localStorage.removeItem(STORAGE_KEYS.REFRESH_TOKEN);
      localStorage.removeItem(STORAGE_KEYS.MUST_CHANGE_PASSWORD);
      localStorage.removeItem(STORAGE_KEYS.SESSION_CONTEXT);
      state.sessionContext = null;
      localStorage.removeItem('kirana_billing_completion_invoice');
      localStorage.removeItem('kirana_billing_pending_checkout');
    },
  },
});

export const {
  setCredentials,
  updateTokens,
  setCommercialAccess,
  setSessionContext,
  setCommercialAccessForSession,
  setSessionContextForSession,
  beginCurrentUserProfileUpdate,
  updateCurrentUser,
  finishCurrentUserProfileUpdate,
  completeFirstLogin,
  hydrateSessionTokens,
  logout,
} = authSlice.actions;
export default authSlice.reducer;

// Selectors
export const selectCurrentUser = (state: { auth: AuthState }) => state.auth.user;
export const selectSessionContext = (state: { auth: AuthState }) => state.auth.sessionContext;
export const selectIsAuthenticated = (state: { auth: AuthState }) => !!state.auth.accessToken;
export const selectMustChangePassword = (state: { auth: AuthState }) =>
  state.auth.mustChangePassword === true;
export const selectUserRole = (state: { auth: AuthState }) => state.auth.user?.roles?.[0];
export const selectCommercialAccess = (state: { auth: AuthState }) => {
  const access = state.auth.sessionContext?.commercialAccess;
  return access && typeof access === 'object' && 'planCode' in access ? access : null;
};
