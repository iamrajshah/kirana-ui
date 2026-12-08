// Run against a disposable local shop with Tea at ₹100, twenty units, a ₹500 QA-OPEN bill,
// a named customer and an open shift. The local QA API must share the optional test clock.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const base = process.env.POS_TEST_URL,
  api = process.env.POS_TEST_API;
for (const url of [base, api]) assert.equal(new URL(url).hostname, '127.0.0.1');
const login = JSON.parse(fs.readFileSync(process.env.OFFLINE_TEST_SHOP, 'utf8'));
const clock = process.env.OFFLINE_TEST_CLOCK;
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
      localStorage.setItem('access_token', d.tokens.accessToken);
      localStorage.setItem('refresh_token', d.tokens.refreshToken);
      localStorage.setItem('user', JSON.stringify({ ...d.user, tenant: d.tenant }));
      localStorage.setItem('session_context', JSON.stringify(d.sessionContext));
    }, data);
    await page.goto(base + '/offline-counter');
    await page.getByLabel(/Assign this firm/).check();
    await page.getByRole('button', { name: 'Prepare offline counter' }).click();
    await page.getByText('Ready for offline billing', { exact: true }).waitFor();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    console.log('Prepared counter through real API; browser shell saved.');
    await context.setOffline(true);
    await page.getByText(/Offline for \d+ min/).waitFor();
    const start = Date.now();
    const jump = async (hours) => {
      if (!clock) return;
      fs.writeFileSync(clock, String(hours * 3600000));
      await page.clock.setFixedTime(new Date(Date.now() + hours * 3600000));
    };
    await jump(3);
    const product = page.getByRole('button', { name: /^Tea ·/ });
    await product.click();
    await page.getByRole('button', { name: 'Issue bill' }).click();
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
    await page.goto(base + '/billing');
    await page.waitForURL('**/offline-counter');
    await product.waitFor();
    console.log('Offline cash sale, print document and cold reload passed.');
    await page.getByLabel('Customer', { exact: true }).selectOption(login.customer);
    await product.click();
    await product.click();
    await page.getByLabel('Payment', { exact: true }).selectOption('credit');
    await page.getByRole('button', { name: 'Issue bill' }).click();
    await page.getByText('₹700.00', { exact: true }).waitFor();
    await jump(6);
    await page.getByLabel('Outstanding invoice').selectOption('QA-OPEN');
    await page.getByLabel('Collection amount').fill('300');
    await page.getByRole('button', { name: 'Record cash collection' }).click();
    await page.getByText('₹400.00', { exact: true }).first().waitFor();
    console.log('Khata ₹500 + ₹200 − ₹300 = ₹400 before reconnect.');
    let lost = false,
      blocked = false,
      release;
    const gate = new Promise((r) => (release = r));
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
        await gate;
      }
      await route.continue();
    });
    await context.setOffline(false);
    for (let n = 0; n < 80 && !blocked; n++) await page.waitForTimeout(500);
    assert(lost && blocked, 'Committed response loss and retry must both occur');
    await product.click();
    await page.getByLabel('Payment', { exact: true }).selectOption('mixed');
    await page.getByLabel('Cash received', { exact: true }).fill('50');
    await page.getByRole('button', { name: 'Issue bill' }).click();
    await page.getByText('₹450.00', { exact: true }).first().waitFor();
    release();
    await page.getByText(/0 pending · 4 confirmed/).waitFor({ timeout: 30000 });
    console.log('New bill issued while retry pending; all four receipts acknowledged.');
    const receiptCount = await page.getByRole('button', { name: /Confirmed$/ }).count();
    assert.equal(receiptCount, 4);
    const toast = page.getByText(/All 4 transactions synced. Offline for (35[89]|36[0-2]) min/);
    if (clock) await toast.waitFor({ timeout: 15000 });
    await page.getByRole('button', { name: /Finish counter/ }).click();
    await page.getByRole('button', { name: 'Prepare offline counter' }).waitFor();
    await page.getByText(/Receipts from/).click();
    await page.getByRole('button', { name: /^OQ/ }).first().click();
    await page
      .getByRole('article', { name: 'Issued receipt' })
      .getByText('Walk-in customer')
      .waitFor();
    assert.deepEqual(errors, []);
    console.log(
      'Reprint history retained; counter finished; browser errors 0.',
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
