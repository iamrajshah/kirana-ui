import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { platformApi } from './platformApi';
import { STORAGE_KEYS } from '@core/constants';

describe('platformApi', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps Platform Admin authentication separate from POS tokens', async () => {
    localStorage.setItem(STORAGE_KEYS.PLATFORM_ACCESS_TOKEN, 'platform-token');
    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify({ success: true, data: [] }), {
        headers: { 'content-type': 'application/json' },
      })
    );

    await platformApi.listTenants('Shah');

    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('/platform/tenants?search=Shah'),
      expect.objectContaining({
        headers: expect.objectContaining({ authorization: 'Bearer platform-token' }),
      })
    );
  });

  it('clears only platform credentials after an unauthorized response', async () => {
    localStorage.setItem(STORAGE_KEYS.PLATFORM_ACCESS_TOKEN, 'expired');
    localStorage.setItem(STORAGE_KEYS.PLATFORM_ADMIN, '{}');
    localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, 'pos-token');
    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify({ success: false, message: 'Expired' }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      })
    );

    await expect(platformApi.listTenants()).rejects.toThrow('Expired');

    expect(localStorage.getItem(STORAGE_KEYS.PLATFORM_ACCESS_TOKEN)).toBeNull();
    expect(localStorage.getItem(STORAGE_KEYS.PLATFORM_ADMIN)).toBeNull();
    expect(localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN)).toBe('pos-token');
  });

  it('loads tenant details and resets an owner password through platform endpoints', async () => {
    localStorage.setItem(STORAGE_KEYS.PLATFORM_ACCESS_TOKEN, 'platform-token');
    vi.mocked(fetch).mockImplementation(
      async () =>
        new Response(JSON.stringify({ success: true, data: {} }), {
          headers: { 'content-type': 'application/json' },
        })
    );

    await platformApi.getTenantDetails('11');
    await platformApi.resetOwnerPassword('11', 'Welcome1!');

    expect(fetch).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('/platform/tenants/11'),
      expect.objectContaining({
        headers: expect.objectContaining({ authorization: 'Bearer platform-token' }),
      })
    );
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('/platform/tenants/11/owner-password'),
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ temporaryPassword: 'Welcome1!' }),
      })
    );
  });
});

describe('platform operations wire contracts', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ success: true, data: { accessToken: 'refreshed' } }))
    );
  });
  afterEach(() => vi.unstubAllGlobals());
  function sent(path: string, method?: string, body?: unknown) {
    const [url, init] = vi.mocked(fetch).mock.calls.at(-1)!;
    expect(new URL(String(url)).pathname + new URL(String(url)).search).toBe('/api/v1' + path);
    expect(init?.method ?? 'GET').toBe(method ?? 'GET');
    expect(init?.body ? JSON.parse(String(init.body)) : undefined).toEqual(body);
  }
  it('stores a reauthenticated platform credential without changing staff device credentials', async () => {
    localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, 'staff-session');
    await platformApi.login('operator@example.test', 'test-fixture');
    sent('/platform-auth/login', 'POST', {
      email: 'operator@example.test',
      password: 'test-fixture',
    });
    await platformApi.reauthenticate('test-fixture');
    sent('/platform-auth/reauthenticate', 'POST', { password: 'test-fixture' });
    expect(localStorage.getItem(STORAGE_KEYS.PLATFORM_ACCESS_TOKEN)).toBe('refreshed');
    expect(localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN)).toBe('staff-session');
  });
  it('scopes provisioning, lead and plan commands to the intended entity and billing cycle', async () => {
    const contact = {
      shopName: 'Fixture Store',
      ownerName: 'Fixture',
      phone: '9990000000',
      email: 'shop@example.test',
    };
    const temporaryPassword = crypto.randomUUID();
    await platformApi.createTenant({ ...contact, temporaryPassword });
    sent('/platform/tenants', 'POST', { ...contact, temporaryPassword });
    await platformApi.updateTenantStatus('17', 'SUSPENDED');
    sent('/platform/tenants/17/status', 'PATCH', { status: 'SUSPENDED' });
    await platformApi.listLeads(' ABC + Co ');
    sent('/platform/leads?search=ABC%20%2B%20Co');
    await platformApi.listLeads();
    sent('/platform/leads');
    await platformApi.getLeadDetails('4');
    sent('/platform/leads/4');
    const plan = { planCode: 'PRO' as const, billingCycle: 'QUARTERLY' as const };
    await platformApi.activateLead('4', { ...contact, ...plan });
    sent('/platform/leads/4/activate', 'POST', { ...contact, ...plan });
    await platformApi.listPlans();
    sent('/platform/plans');
    const version = {
      monthlyPricePaise: 10000,
      quarterlyPricePaise: 25000,
      halfYearlyPricePaise: 50000,
      yearlyPricePaise: 100000,
      staffLimit: 5,
      firmLimit: 1,
      entitlements: ['CORE_POS'],
    };
    await platformApi.createPlanVersion('PRO', version);
    sent('/platform/plans/PRO/versions', 'POST', version);
    await platformApi.previewSubscriptionChange('17', 'TIER + A');
    sent('/platform/tenants/17/subscription/preview?planCode=TIER%20%2B%20A');
    await platformApi.changeSubscription('17', 'PRO', 'QUARTERLY');
    sent('/platform/tenants/17/subscription', 'PATCH', plan);
  });
  it('includes decision reasons and explicitly selected records in audit-changing requests', async () => {
    await platformApi.transitionSubscription('17', 'GRACE', 'Review', '2026-12-31');
    sent('/platform/tenants/17/lifecycle', 'PATCH', {
      state: 'GRACE',
      reason: 'Review',
      graceExpiresAt: '2026-12-31',
    });
    await platformApi.repairIdentityMembership('8', '13', '17', 'Confirmed by shop');
    sent('/platform/identities/8/repair', 'POST', {
      userId: '13',
      tenantId: '17',
      reason: 'Confirmed by shop',
    });
    await platformApi.decideDeletionRequest('4', 'REJECTED', 'Retained by owner');
    sent('/platform/deletion-requests/4', 'PATCH', {
      decision: 'REJECTED',
      notes: 'Retained by owner',
    });
    await platformApi.previewDemoCleanup();
    sent('/platform/maintenance/demo-cleanup');
    await platformApi.executeDemoCleanup(['demo-fixture']);
    sent('/platform/maintenance/demo-cleanup', 'POST', {
      provisioningIds: ['demo-fixture'],
      confirmation: 'PURGE DEMO OPERATIONAL DATA',
    });
  });
});
