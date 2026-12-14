import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '@core/constants';
import type { SessionContext, User } from '@core/types';

const platform = vi.hoisted(() => ({ native: false }));
vi.mock('./deviceIdentity', () => ({ isNativeMobile: () => platform.native }));
const user: User = {
  id: '7',
  name: 'Local Owner',
  email: null,
  phone: '9000000000',
  roles: ['OWNER'],
  tenant: { id: '11', name: 'Test Store', status: 'ACTIVE' },
};
const context: SessionContext = {
  identity: { id: '100', email: null, displayName: null, status: 'ACTIVE', accessStateVersion: 1 },
  memberships: [],
  selected: { userId: '7', tenantId: '11' },
  commercialAccess: null,
  provisioning: { state: 'ACTIVE' },
};
beforeEach(() => {
  localStorage.clear();
  platform.native = false;
  vi.resetModules();
});
afterEach(() => {
  vi.restoreAllMocks();
});

it.each(['{unfinished', '["old"]', '42', '{}'])(
  'keeps the POS sign-in available with damaged cached user data (%s)',
  async (stored) => {
    localStorage.setItem(STORAGE_KEYS.USER, stored);
    localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, 'old-access');
    localStorage.setItem(STORAGE_KEYS.MUST_CHANGE_PASSWORD, 'true');
    const auth = await import('./authSlice');
    const state = auth.default(undefined, { type: 'init' });
    expect(auth.selectIsAuthenticated({ auth: state })).toBe(false);
    expect(auth.selectCurrentUser({ auth: state })).toBeNull();
    expect(auth.selectMustChangePassword({ auth: state })).toBe(false);
  }
);

it('restores a valid legacy user when optional cached commercial context is corrupt', async () => {
  localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(user));
  localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, 'valid');
  localStorage.setItem(STORAGE_KEYS.SESSION_CONTEXT, 'corrupt');
  const auth = await import('./authSlice');
  const state = auth.default(undefined, { type: 'init' });
  expect(auth.selectIsAuthenticated({ auth: state })).toBe(true);
  expect(auth.selectSessionContext({ auth: state })).toBeNull();
  expect(auth.selectUserRole({ auth: state })).toBe('OWNER');
});

it('preserves a legacy embedded tenant and removes prior commercial/password context when a new membership signs in', async () => {
  const auth = await import('./authSlice');
  const first = auth.default(
    undefined,
    auth.setCredentials({
      user,
      tokens: { access: 'one', refresh: 'refresh-one' },
      sessionContext: context,
      isFirstLogin: true,
    })
  );
  expect(first.user?.tenant?.id).toBe('11');
  expect(first.sessionContext).toEqual(context);
  const second = auth.default(
    first,
    auth.setCredentials({
      user,
      tenant: { id: '12', name: 'Other shop', status: 'ACTIVE' },
      tokens: { access_token: 'two', refresh_token: 'refresh-two' },
    })
  );
  expect(second.user?.tenant?.id).toBe('12');
  expect(second.sessionVersion).toBe(first.sessionVersion + 1);
  expect(second.mustChangePassword).toBe(false);
  expect(second.sessionContext).toBeNull();
  expect(localStorage.getItem(STORAGE_KEYS.SESSION_CONTEXT)).toBeNull();
  const old = auth.default(
    second,
    auth.setSessionContextForSession({
      userId: user.id,
      sessionVersion: first.sessionVersion,
      refreshToken: 'refresh-one',
      sessionContext: context,
    })
  );
  expect(old.sessionContext).toBeNull();
});

it('rejects incomplete legacy credentials and accepts both top-level tokens without losing tenant identity', async () => {
  const auth = await import('./authSlice');
  const blank = auth.default(undefined, { type: 'init' });
  expect(auth.default(blank, auth.setCredentials({ user }))).toEqual(blank);
  expect(
    auth.default(blank, auth.setCredentials({ user, tokens: { accessToken: 'one' } }))
  ).toEqual(blank);
  const state = auth.default(
    blank,
    auth.setCredentials({ user, access_token: 'one', refresh_token: 'two' })
  );
  expect(state.user).toEqual(user);
  expect(state.accessToken).toBe('one');
  expect(auth.default(state, auth.setSessionContext(context)).sessionContext).toEqual(context);
});

it('hydrates the native identity without placing the secure session tokens in browser storage', async () => {
  platform.native = true;
  const auth = await import('./authSlice');
  const empty = auth.default(undefined, { type: 'init' });
  expect(auth.default(empty, auth.hydrateSessionTokens(null))).toEqual(empty);
  expect(
    auth.default(empty, auth.hydrateSessionTokens({ accessToken: 'one', refreshToken: 'two' }))
  ).toEqual(empty);
  const hydrated = auth.default(
    empty,
    auth.hydrateSessionTokens({
      accessToken: 'one',
      refreshToken: 'two',
      identity: { user, sessionContext: context, mustChangePassword: true },
    })
  );
  expect(hydrated.user).toEqual(user);
  expect(hydrated.mustChangePassword).toBe(true);
  expect(hydrated.sessionContext).toEqual(context);
  expect(localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN)).toBeNull();
  expect(localStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN)).toBeNull();
  const unlocked = auth.default(hydrated, auth.completeFirstLogin());
  expect(auth.selectMustChangePassword({ auth: unlocked })).toBe(false);
});

it('keeps sign-in available when a legacy cached access summary has the wrong shape', async () => {
  localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(user));
  localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, 'web-access');
  localStorage.setItem(
    STORAGE_KEYS.SESSION_CONTEXT,
    JSON.stringify({ ...context, commercialAccess: 'old' })
  );
  const auth = await import('./authSlice');
  const state = auth.default(undefined, { type: 'init' });
  expect(auth.selectIsAuthenticated({ auth: state })).toBe(true);
  expect(auth.selectCommercialAccess({ auth: state })).toBeNull();
});

const plan = {
  planCode: 'BUSINESS',
  state: 'ACTIVE',
  accessStateVersion: '2',
  entitlements: ['MULTI_FIRM'],
  limits: { staff: 3, firms: 2 },
  demoExpiresAt: null,
  endsAt: null,
  graceExpiresAt: null,
} satisfies import('@core/commercial/types').CommercialAccessSummary;

it('applies session-bound plan and membership updates only for the current login and shared refresh token', async () => {
  const auth = await import('./authSlice');
  const initial = auth.default(undefined, { type: 'init' });
  const state = auth.default(
    initial,
    auth.setCredentials({
      user,
      tokens: { access: 'access', refresh: 'refresh' },
      sessionContext: context,
    })
  );
  const bound = { userId: user.id, refreshToken: 'refresh', sessionVersion: state.sessionVersion };
  const updated = { ...context, memberships: [], provisioning: { ...context.provisioning } };
  const apply = (source: typeof state, fields: typeof bound) => {
    const withMembership = auth.default(
      source,
      auth.setSessionContextForSession({ ...fields, sessionContext: updated })
    );
    return auth.default(
      withMembership,
      auth.setCommercialAccessForSession({ ...fields, commercialAccess: plan })
    );
  };
  const valid = apply(state, bound);
  expect(auth.selectCommercialAccess({ auth: valid })).toEqual(plan);
  expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.SESSION_CONTEXT)!)).toEqual({
    ...updated,
    commercialAccess: plan,
  });
  const withoutSummary = auth.default(initial, auth.setCommercialAccess(plan));
  expect(withoutSummary.sessionContext).toBeNull();
  expect(
    auth.default(state, auth.setCommercialAccess(plan)).sessionContext?.commercialAccess
  ).toEqual(plan);
  const withoutContext = auth.default(
    initial,
    auth.setCredentials({ user, tokens: { access: 'access', refresh: 'refresh' } })
  );
  expect(
    auth.default(
      withoutContext,
      auth.setCommercialAccessForSession({ ...bound, commercialAccess: plan })
    )
  ).toEqual(withoutContext);
  for (const invalid of [
    { ...bound, userId: 'outgoing' },
    { ...bound, sessionVersion: bound.sessionVersion + 1 },
    { ...bound, refreshToken: 'retired' },
  ]) {
    expect(apply(state, invalid)).toEqual(state);
  }
  localStorage.setItem(STORAGE_KEYS.REFRESH_TOKEN, 'newer-tab');
  expect(apply(state, bound)).toEqual(state);
  expect(apply(initial, bound)).toEqual(initial);
});

it('keeps the latest confirmed profile and releases obsolete request tracking across logout', async () => {
  const auth = await import('./authSlice');
  const blank = auth.default(undefined, { type: 'init' });
  const state = auth.default(
    blank,
    auth.setCredentials({ user, access_token: 'one', refresh_token: 'two' })
  );
  const ref = { userId: user.id, sessionVersion: state.sessionVersion, requestId: 'earlier' };
  const update = {
    id: user.id,
    sessionVersion: state.sessionVersion,
    requestId: ref.requestId,
    email: 'prior@example.test',
  };
  expect(auth.default(blank, auth.beginCurrentUserProfileUpdate(ref))).toEqual(blank);
  expect(auth.default(blank, auth.updateCurrentUser(update))).toEqual(blank);
  expect(
    auth.default(state, auth.beginCurrentUserProfileUpdate({ ...ref, sessionVersion: 0 }))
  ).toEqual(state);
  expect(auth.default(state, auth.updateCurrentUser(update))).toEqual(state);
  const older = auth.default(state, auth.beginCurrentUserProfileUpdate(ref));
  const both = auth.default(
    older,
    auth.beginCurrentUserProfileUpdate({ ...ref, requestId: 'later' })
  );
  const latest = auth.default(
    both,
    auth.updateCurrentUser({ ...update, requestId: 'later', email: 'latest@example.test' })
  );
  expect(auth.default(latest, auth.updateCurrentUser(update)).user?.email).toBe(
    'latest@example.test'
  );
  expect(
    auth.default(older, auth.finishCurrentUserProfileUpdate(ref)).profileUpdateRequests
  ).toEqual({});
  localStorage.setItem('kirana_billing_pending_checkout', 'old');
  const locked = vi.fn();
  window.addEventListener('kirana-lock-counter', locked, { once: true });
  const signedOut = auth.default(latest, auth.logout());
  expect(signedOut.sessionVersion).toBe(state.sessionVersion + 1);
  expect(signedOut.sessionContext).toBeNull();
  expect(auth.selectIsAuthenticated({ auth: signedOut })).toBe(false);
  expect(locked).toHaveBeenCalledOnce();
  expect(localStorage.getItem('kirana_billing_pending_checkout')).toBeNull();
});

it('rotates a session once and ignores obsolete token responses', async () => {
  const auth = await import('./authSlice');
  const blank = auth.default(undefined, { type: 'init' });
  const state = auth.default(
    blank,
    auth.setCredentials({ user, access_token: 'one', refresh_token: 'two' })
  );
  const refresh = {
    userId: user.id,
    sessionVersion: state.sessionVersion,
    refreshToken: 'two',
    accessToken: 'new-access',
    nextRefreshToken: 'new-refresh',
  };
  expect(auth.default(blank, auth.updateTokens(refresh))).toEqual(blank);
  for (const changes of [
    { accessToken: '' },
    { nextRefreshToken: '' },
    { userId: 'other' },
    { refreshToken: 'stale' },
  ]) {
    expect(auth.default(state, auth.updateTokens({ ...refresh, ...changes }))).toEqual(state);
  }
  const rotated = auth.default(state, auth.updateTokens(refresh));
  expect(rotated.refreshToken).toBe('new-refresh');
  expect(localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN)).toBe('new-access');
  expect(auth.default(state, auth.updateTokens(refresh))).toEqual(state);
});
