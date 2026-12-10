// Run against a disposable local shop with Tea at ₹100, twenty units, a ₹500 QA-OPEN bill,
// a named customer and no shift. The local QA API must share the optional test clock.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.POS_TEST_URL,
  api = process.env.POS_TEST_API;
for (const url of [base, api]) assert.equal(new URL(url).hostname, '127.0.0.1');
const login = JSON.parse(fs.readFileSync(process.env.OFFLINE_TEST_SHOP, 'utf8'));
const clock = process.env.OFFLINE_TEST_CLOCK;
const apiOutage = process.env.OFFLINE_TEST_TRANSPORT === 'api';
const browserArgs = {
  headless: true,
  args: ['--disable-dev-shm-usage'],
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
};
(async () => {
  if (clock) fs.writeFileSync(clock, '0');
  const browser = await chromium.launch(browserArgs);
  try {
    const context = await browser.newContext();
    const debug = await browser.newBrowserCDPSession();
    const { browserContextIds } = await debug.send('Target.getBrowserContexts');
    await debug.send('Browser.grantPermissions', {
      permissions: ['durableStorage'],
      origin: base,
      browserContextId: browserContextIds[0],
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const auth = await context.request.post(api + '/auth/login', {
      data: {
        email: login.email,
        password: login.password,
        device: {
          installationId: 'offline-counter-' + login.tenant,
          platform: 'WEB',
          name: 'Offline Chromium QA',
        },
      },
    });
    assert.equal(auth.status(), 200, await auth.text().then((s) => (auth.ok() ? '' : s)));
    const { data } = await auth.json();
    await page.goto(base + '/login');
    await page.evaluate((d) => {
      localStorage.setItem('kirana_installation_id', 'offline-counter-' + d.tenant.id);
      localStorage.setItem('access_token', d.tokens.accessToken);
      localStorage.setItem('refresh_token', d.tokens.refreshToken);
      localStorage.setItem('user', JSON.stringify({ ...d.user, tenant: d.tenant }));
      localStorage.setItem('session_context', JSON.stringify(d.sessionContext));
    }, data);
    page.on('response', (r) => {
      if (r.status() >= 400 && r.url().includes('/offline-counter/'))
        console.warn('Counter API', r.status(), new URL(r.url()).pathname);
    });
    page.on('pageerror', (e) => console.error('Browser error:', e.message));
    await page.goto(base + '/billing');
    console.log('Billing navigation:', new URL(page.url()).pathname);
    await page
      .getByText('Ready for offline billing', { exact: true })
      .waitFor({ timeout: 75000 })
      .catch(async (error) => {
        console.error(
          'Readiness:',
          new URL(page.url()).pathname,
          (await page.locator('body').innerText()).slice(0, 900)
        );
        throw error;
      });
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const assignExisting = process.env.OFFLINE_TEST_ASSIGN_DEBT === '1';
    if (process.env.OFFLINE_TEST_RELEASE_CASES === '1') {
      await require('./verify-offline-release-cases.cjs')({
        page,
        context,
        base,
        api,
        token: data.tokens.accessToken,
        customer: login.customer,
      });
      assert.deepEqual(errors, []);
      return;
    }
    if (assignExisting) {
      await page.getByRole('button', { name: 'Receipts and collections' }).click();
      await page.getByText('Offline stock and collections', { exact: true }).click();
      await page.getByLabel(/Assign this firm/).check();
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      const customers = page.getByLabel('Customer', { exact: true });
      await customers.selectOption(login.customer);
      const outstanding = page.getByLabel('Outstanding invoice');
      // The rollover is asynchronous. Wait for the new allowance before starting a bill.
      for (let i = 0; i < 40; i++) {
        if (await outstanding.locator('option[value="QA-OPEN"]').count()) break;
        if (await customers.isVisible()) await customers.selectOption(login.customer);
        await page.waitForTimeout(500);
      }
      await outstanding.selectOption('QA-OPEN');
      await page.getByRole('link', { name: 'Back to billing' }).click();
    }
    const product = page.locator(
      'ion-searchbar[aria-controls="counter-product-results"] input:visible'
    );
    const addTea = async () => {
      await product.fill('Tea');
      await page.locator('[id="counter-product-0"]:visible').click();
    };
    await addTea();
    console.log('Regular bill started online without a shift or manual preparation.');
    const denyApi = (route) => route.abort('internetdisconnected');
    if (apiOutage) await context.route(api + '/**', denyApi);
    else await context.setOffline(true);
    await page
      .getByText(/Offline for .* pending/)
      .first()
      .waitFor({ timeout: 60000 });
    if (apiOutage) assert.equal(await page.evaluate(() => navigator.onLine), true);
    const start = Date.now();
    const jump = async (hours) => {
      if (!clock) return;
      fs.writeFileSync(clock, String(hours * 3600000));
      await page.clock.setFixedTime(new Date(Date.now() + hours * 3600000));
    };
    await jump(3);
    const cash = page.locator('ion-button:visible').filter({ hasText: /^Pay cash$/i });
    await cash.click();
    await page
      .getByRole('article', { name: 'Issued receipt' })
      .getByText('Walk-in customer')
      .waitFor();
    // Exercise the actual print click. Chromium's native dialog is replaced at its final boundary.
    await page.evaluate(() => {
      const focus = window.focus;
      window.__printed = '';
      const append = Node.prototype.appendChild;
      Node.prototype.appendChild = function (node) {
        const result = append.call(this, node);
        if (node.tagName === 'IFRAME' && node.dataset.counterPrint) {
          const onload = node.onload;
          node.onload = function (...args) {
            this.contentWindow.focus = focus.bind(window);
            this.contentWindow.print = () => {
              window.__printed = this.contentDocument.body.innerText;
            };
            return onload.apply(this, args);
          };
        }
        return result;
      };
    });
    await page.getByRole('button', { name: 'Print receipt', exact: true }).click();
    await page.waitForFunction(
      () => window.__printed?.includes('Tea') && window.__printed?.includes('100.00')
    );
    const printable = page.frames().find((f) => f.url() === 'about:srcdoc');
    await printable.locator('article').waitFor({ state: 'attached' });
    const printPage = await context.newPage();
    await printPage.setContent(await printable.content());
    const pdf = await printPage.pdf({ format: 'A4' });
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    assert(pdf.length > 1000);
    await printPage.close();
    await page.reload();
    await page.waitForURL('**/billing');
    await addTea();
    const quantity = page.locator('.counter-quantity input:visible');
    await quantity.fill('2');
    assert.equal(await quantity.inputValue(), '2');
    const khata = page.locator('.billing-khata-action ion-button:visible').first();
    await khata.click().catch(async (e) => {
      console.error('Khata action:', (await page.locator('body').innerText()).slice(-1650));
      throw e;
    });
    const customer = page.locator('ion-searchbar[aria-controls="counter-customer-results"] input');
    await customer.fill('QA');
    await page.locator('#counter-customer-0').click();
    await khata.click().catch(async (e) => {
      console.error('Khata action:', (await page.locator('body').innerText()).slice(-1650));
      throw e;
    });
    await page
      .getByRole('article', { name: 'Issued receipt' })
      .getByText(/Added to Khata.*200.00/i)
      .waitFor()
      .catch(async (e) => {
        console.error(
          'Khata receipt:',
          await page.locator('article').evaluateAll((nodes) =>
            nodes.map((el) => ({
              label: el.getAttribute('aria-label'),
              hidden: el.closest('[aria-hidden=true]')?.tagName,
              text: el.innerText.slice(-210),
            }))
          )
        );
        throw e;
      });
    await jump(6);
    await page.getByRole('button', { name: 'Receipts and collections' }).click();
    await page.getByText(/2 pending · 0 confirmed/).waitFor();
    const pendingNumbers = () =>
      page
        .locator('main.offline-counter')
        .getByRole('button', { name: /Pending$/ })
        .allTextContents();
    const beforeReload = await pendingNumbers();
    assert.equal(beforeReload.length, 2);
    await page.reload();
    await page.getByText(/2 pending · 0 confirmed/).waitFor();
    assert.deepEqual(await pendingNumbers(), beforeReload);
    console.log('Billing and Receipts both reloaded with the original pending receipts.');
    await page.getByLabel('Customer', { exact: true }).selectOption(login.customer);
    await page.getByText('₹700.00', { exact: true }).first().waitFor();
    const invoice = page.getByLabel('Outstanding invoice');
    await invoice.selectOption(assignExisting ? 'QA-OPEN' : { index: 1 });
    await page.getByLabel('Collection amount').fill('100');
    await page.getByRole('button', { name: 'Record cash collection' }).click();
    await page.getByText('₹600.00', { exact: true }).first().waitFor();
    const encrypted = await page.evaluate(async () => {
      const db = await new Promise((res, rej) => {
        const q = indexedDB.open('kirana-offline-counter-v1');
        q.onsuccess = () => res(q.result);
        q.onerror = () => rej(q.error);
      });
      const rows = await new Promise((res, rej) => {
        const q = db.transaction('journals').objectStore('journals').getAll();
        q.onsuccess = () => res(q.result);
        q.onerror = () => rej(q.error);
      });
      const drafts = Object.keys(localStorage)
        .filter((k) => k.startsWith('kirana:sealed:'))
        .map((k) => localStorage.getItem(k));
      return (
        rows.length > 0 &&
        rows.every((row) => Object.keys(row).length === 2 && row.sealed.startsWith('kv1.')) &&
        drafts.length > 0 &&
        drafts.every((d) => d.startsWith('kv1.')) &&
        !Object.keys(localStorage).some((k) => k.startsWith('kirana:bill-workspaces:')) &&
        !JSON.stringify(rows).includes('QA Khata')
      );
    });
    assert(
      encrypted,
      'Saved journals and regular drafts must contain only encrypted business data'
    );
    console.log(
      '3h cash sale and PDF, offline reload, Khata sale and 6h cash collection passed; stored records encrypted.'
    );
    let lost = false,
      blocked = false,
      release;
    const gate = new Promise((r) => (release = r));
    const retryStarted = Promise.withResolvers();
    await context.route('**/offline-counter/*/receipts', async (route) => {
      if (!lost) {
        const posted = await route.fetch();
        assert.equal(posted.status(), 200, await posted.text());
        lost = true;
        await route.abort('connectionreset');
        return;
      }
      if (!blocked) {
        blocked = true;
        retryStarted.resolve();
        await gate;
      }
      await route.continue();
    });
    page.on('requestfailed', (r) => {
      if (r.url().includes('/offline-counter/'))
        console.warn('Counter retry:', new URL(r.url()).pathname, r.failure()?.errorText);
    });
    if (apiOutage) await context.unroute(api + '/**', denyApi);
    else await context.setOffline(false);
    await Promise.race([
      retryStarted.promise,
      require('node:timers/promises').setTimeout(110000, undefined, { ref: false }),
    ]);
    if (!lost || !blocked)
      console.error(
        'Sync state:',
        { lost, blocked },
        await page.evaluate(() => ({
          path: location.pathname,
          online: navigator.onLine,
          text: document.body.innerText.slice(0, 1400),
        }))
      );
    assert(lost && blocked, 'Committed response loss and retry must both occur');
    await page.getByRole('link', { name: 'Back to billing' }).click();
    await addTea();
    await cash.click();
    await page
      .getByRole('article', { name: 'Issued receipt' })
      .getByText('Walk-in customer')
      .waitFor();
    await page.getByRole('button', { name: 'Receipts and collections' }).click();
    release();
    await page.getByText(/0 pending · 4 confirmed/).waitFor({ timeout: 30000 });
    console.log(
      'New cash bill finished on Billing while committed receipt was retried. All four acknowledged.'
    );
    const receiptCount = await page.getByRole('button', { name: /Confirmed$/ }).count();
    assert.equal(receiptCount, 4);
    const toast = page.getByText(/All 4 transactions synced. Offline for (35[89]|36[0-2]) min/);
    if (clock) await toast.waitFor({ timeout: 15000 });
    // A fresh tab must unlock the same saved receipts using the authenticated server key.
    // Closing the first tab drops its tab-only capability and in-memory copy.
    await page.close();
    const reopened = await context.newPage();
    reopened.on('pageerror', (e) => errors.push(e.message));
    await reopened.goto(base + '/offline-counter');
    await reopened.getByText(/0 pending · 4 confirmed/).waitFor({ timeout: 30000 });
    assert.equal(await reopened.getByRole('button', { name: /Confirmed$/ }).count(), 4);
    assert.equal(await reopened.locator('main.offline-counter [role=alert]:visible').count(), 0);
    const anonymous = await context.request.post(api + '/offline-counter/vault-key');
    assert.equal(anonymous.status(), 401);
    console.log(
      'Fresh tab decrypted the four saved receipts after online sign-in recovery; anonymous unlock refused.'
    );
    assert.deepEqual(errors, []);
    console.log(
      'Reconciliation passed; browser errors 0.',
      clock
        ? '3h and 6h checkpoints used a controlled clock.'
        : 'Wall time ' + (Date.now() - start) + ' ms.'
    );
  } finally {
    await browser.close();
    if (clock) fs.writeFileSync(clock, '0');
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
