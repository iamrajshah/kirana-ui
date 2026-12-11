// Real Ionic UI and browser IndexedDB against a synthetic API. No live tenant requests.
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const origin = process.env.KIRANA_RECOVERY_TEST_ORIGIN || 'http://127.0.0.1:3128';
if (!['127.0.0.1', 'localhost'].includes(new URL(origin).hostname)) {
  throw new Error('Payment recovery browser checks require a local POS server');
}

const user = {
  id: '71',
  name: 'Test Cashier',
  phone: '9000000001',
  email: null,
  roles: ['OWNER'],
  tenant: { id: '49', name: 'Test Shop', status: 'ACTIVE' },
};
const customer = { id: '27', name: 'Local Customer', phone: '9000000027', credit_balance: 300 };
const access = {
  state: 'ACTIVE',
  planCode: 'BUSINESS',
  entitlements: ['CORE_POS', 'DASHBOARD', 'BILLING', 'INVOICES', 'PAYMENTS', 'CUSTOMERS_KHATA'],
  accessStateVersion: 'test',
  limits: {},
  demoExpiresAt: null,
  endsAt: null,
  graceExpiresAt: null,
};
async function run(browser, wasRecorded) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.addInitScript(
      ({ user, access }) => {
        localStorage.setItem('user', JSON.stringify(user));
        localStorage.setItem('access_token', 'local-recovery-fixture');
        localStorage.setItem('refresh_token', 'local-refresh-fixture');
        localStorage.setItem('session_context', JSON.stringify({ commercialAccess: access }));
      },
      { user, access }
    );
    let original;
    const posts = [];
    let resolves = 0;
    let booked = false;
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (!url.pathname.startsWith('/api/v1/')) {
        return url.origin === origin ? route.continue() : route.abort();
      }
      const path = url.pathname.slice('/api/v1'.length);
      const ok = (data) =>
        route.fulfill({
          json: {
            success: true,
            data,
            pagination: { total: 0, take: 50, skip: 0 },
            meta: { total: 0 },
          },
        });
      switch (path) {
        case '/auth/session-context':
          return ok({ commercialAccess: access, user });
        case '/subscription/access':
          return ok(access);
        case '/customers':
        case '/customers/search':
          return ok([customer]);
        case '/payments/recovery/prepare':
          original = route.request().postDataJSON();
          return ok({ token: 'synthetic-server-ciphertext' });
        case '/payments/recovery/resolve':
          assert.deepEqual(route.request().postDataJSON(), {
            token: 'synthetic-server-ciphertext',
          });
          resolves++;
          return ok(
            booked
              ? { state: 'RECORDED', paymentId: '704' }
              : { state: 'UNCONFIRMED', request: original }
          );
        case '/payments':
          if (route.request().method() !== 'POST') return ok([]);
          posts.push(route.request().postDataJSON());
          assert.deepEqual(posts.at(-1), original);
          if (posts.length === 1) {
            booked = wasRecorded;
            return route.abort('failed');
          }
          assert.equal(booked, false);
          booked = true;
          return ok({ id: '704' });
        default:
          return ok([]);
      }
    });
    await page.goto(origin + '/payments');
    await page
      .getByRole('button', { name: /record payment/i })
      .first()
      .click();
    const modal = page.locator('ion-modal.show-modal');
    await modal.locator('ion-input input').first().fill('Local');
    await modal.getByRole('option').first().click();
    await modal.locator('ion-input input[type=number]').fill('53.75');
    await modal.getByRole('button', { name: /^save$/i }).click();
    await page.waitForFunction(
      () =>
        document.querySelector('ion-toast')?.isOpen === true ||
        !!document.querySelector('[aria-label="Pending payment"]')
    );
    assert.equal(posts.length, 1);
    await page.reload();
    await page.getByRole('button', { name: 'Check original payment' }).click();
    if (wasRecorded) {
      await page
        .getByRole('status')
        .filter({ hasText: /Payment recorded.*#704/ })
        .waitFor();
      assert.equal(posts.length, 1);
    } else {
      await page.getByText(/Original payment: 53.75 \(CASH\)/).waitFor();
      assert.equal(posts.length, 1);
      await page.getByRole('button', { name: 'Retry original payment' }).click();
      await page.getByRole('status').filter({ hasText: 'Payment recorded.' }).waitFor();
      assert.equal(posts.length, 2);
      assert.deepEqual(posts[0], posts[1]);
    }
    assert.equal(resolves, wasRecorded ? 1 : 2);
    await page.reload();
    await page
      .getByRole('button', { name: /record payment/i })
      .first()
      .waitFor();
    assert.equal(await page.getByRole('button', { name: 'Check original payment' }).count(), 0);
    assert.deepEqual(errors, []);
    console.log(
      wasRecorded
        ? 'Confirmed a previously recorded payment after reload without another POST.'
        : 'Replayed the original immutable payment after reload only on explicit confirmation.'
    );
  } finally {
    await context.close();
  }
}
async function main() {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.KIRANA_CHROME_PATH || undefined,
  });
  try {
    await run(browser, true);
    await run(browser, false);
  } finally {
    await browser.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
