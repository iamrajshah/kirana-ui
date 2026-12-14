// Runs inside the authenticated disposable-shop browser fixture.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { setTimeout: delay } = require('node:timers/promises');
module.exports = async function verifyReleaseCases({ page, context, base, api, token }) {
  const headers = { Authorization: 'Bearer ' + token, 'x-pos-device-profile': 'WEB' };
  async function status() {
    const r = await context.request.get(api + '/offline-counter/status', { headers });
    assert.equal(r.status(), 200);
    return (await r.json()).data;
  }
  async function waitForCounterStatus(matches) {
    const deadline = Date.now() + 40000;
    let interval = 100;
    do {
      if (matches(await status())) return;
      await delay(interval);
      interval = Math.min(interval * 2, 1000);
    } while (Date.now() < deadline);
    throw Error('Counter status did not settle within 40 seconds');
  }
  async function addTea(n) {
    await page
      .locator('ion-searchbar[aria-controls="counter-product-results"] input:visible')
      .fill('Tea');
    await page.locator('[id="counter-product-0"]:visible').click();
    if (n > 1) await page.locator('.counter-quantity input:visible').fill(String(n));
  }
  const pay = () =>
    page
      .locator('ion-button:visible')
      .filter({ hasText: /^Pay cash$/i })
      .click();
  async function payOnline() {
    const [sale, payment] = await Promise.all([
      page.waitForResponse(
        (r) => r.request().method() === 'POST' && r.url() === api + '/invoices',
        { timeout: 20000 }
      ),
      page.waitForResponse(
        (r) => r.request().method() === 'POST' && r.url() === api + '/payments',
        { timeout: 20000 }
      ),
      pay(),
    ]);
    assert.equal(sale.status(), 201);
    assert.ok(payment.ok());
    return sale;
  }
  const original = await status();
  await addTea(16);
  const sale = await payOnline();
  assert.equal(sale.request().postDataJSON().offline_handoff.id, original.id);
  await waitForCounterStatus((current) => current && current.id !== original.id);
  console.log('Own reservation plus shared stock: one online bill for 16 of 20 units.');

  await page.getByRole('button', { name: 'Receipts and collections' }).click();
  await page.getByRole('button', { name: 'Finish counter and release unused stock' }).click();
  await page.getByRole('button', { name: 'Resume offline billing' }).waitFor();
  await page.reload();
  await page.getByRole('button', { name: 'Resume offline billing' }).waitFor();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  assert.equal(await status(), null);
  const backup = await context.request.get(api + '/tenant-backup/export', { headers });
  assert.equal(backup.status(), 200);
  await page.getByRole('button', { name: 'Resume offline billing' }).click();
  await waitForCounterStatus(Boolean);
  await page.goto(base + '/billing');
  await page.getByText('Ready for offline billing', { exact: true }).waitFor();
  console.log('Maintenance pause survived reload, backup exported, preparation resumed.');

  await addTea(1);
  await context.setOffline(true);
  await page
    .getByText(/Offline for .* pending/)
    .first()
    .waitFor();
  await pay();
  await page.getByRole('article', { name: 'Issued receipt' }).waitFor();
  await page.getByRole('button', { name: 'Receipts and collections' }).click();
  await page.getByText('Recover saved receipts', { exact: true }).click();
  const saved = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Pause and download encrypted receipts' }).click();
  const file = JSON.parse(await fs.readFile(await (await saved).path(), 'utf8'));
  assert.ok(file.sealed.startsWith('kv1.'));
  assert.ok(!JSON.stringify(file).includes('Tea'));
  async function policy(action) {
    const { promisify } = require('node:util');
    await promisify(require('node:child_process').execFile)(
      process.execPath,
      [
        '--import',
        'tsx',
        'scripts/set-offline-browser-policy.cjs',
        process.env.OFFLINE_TEST_SHOP,
        action,
      ],
      { cwd: process.env.OFFLINE_TEST_SERVER_ROOT }
    );
  }
  await policy('expire');
  await context.setOffline(false);
  const denied = await context.request.get(api + '/offline-counter/status', { headers });
  assert.ok(
    [402, 403].includes(denied.status()),
    'Expired shop must be denied ordinary operations: ' + denied.status()
  );
  const read = await context.request.post(api + '/offline-counter/recovery/preview', {
    headers,
    data: file,
  });
  assert.equal(read.status(), 200);
  const preview = (await read.json()).data;
  assert.equal(preview.receipts.length, 1);
  assert.equal(preview.receipts[0].cash, 10000);
  const review = { file, digest: preview.digest, retired: true };
  const mismatch = await context.request.post(api + '/offline-counter/recovery/approve', {
    headers,
    data: { ...review, digest: '0'.repeat(64) },
  });
  assert.equal(mismatch.status(), 409);
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await context.request.post(api + '/offline-counter/recovery/approve', {
      headers,
      data: review,
    });
    assert.equal(res.status(), 200);
    assert.equal((await res.json()).data.confirmed, 1);
  }
  await policy('restore');
  await page.evaluate(() => window.dispatchEvent(new Event('kirana-counter-sync')));
  await page.getByRole('button', { name: 'Resume offline billing' }).waitFor();
  assert.equal(await status(), null);
  console.log('Encrypted owner settlement acknowledged and released, including identical retry.');

  await page.close();
  page = await context.newPage();
  await page.route('**/offline-counter/vault-key', (route) =>
    route.fulfill({ status: 503, body: 'temporarily unavailable' })
  );
  await page.goto(base + '/billing');
  await page.getByRole('button', { name: 'Start a separate online bill' }).click();
  const fallbackUrl = page.url();
  await addTea(1);
  await payOnline();
  await page.goto(fallbackUrl);
  await page
    .getByRole('link', { name: 'Open the invoice already issued for this checkout' })
    .waitFor();
  console.log('Known-new online sale during vault failure; reload retrieved the issued invoice.');
  await page.close();
  page = await context.newPage();
  await page.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name, ...args) {
      if (name === 'kirana-offline-counter-v1')
        throw new DOMException('Storage unavailable', 'InvalidStateError');
      return open.call(this, name, ...args);
    };
  });
  await page.goto(base + '/billing');
  await addTea(1);
  await pay();
  await page.getByRole('button', { name: 'Start a separate online bill' }).click();
  await addTea(1);
  await payOnline();
  console.log('Online-only payment also passed after the browser refused journal storage.');
};
