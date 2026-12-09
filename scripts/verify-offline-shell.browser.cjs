// Exercise Chrome's navigation rules with the built worker and Pages' canonical URL redirect.
// The marker document isolates the service worker from authentication and any live API.
const { strict: assert } = require('node:assert');
const { readFileSync } = require('node:fs');
const { createServer } = require('node:http');
const { once } = require('node:events');
const { join } = require('node:path');
const { test } = require('node:test');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');

test(
  'Pages supports offline reload on both counter routes without caching API responses',
  {
    timeout: 60000,
  },
  async (t) => {
    const dist = join(process.cwd(), 'dist');
    const worker = readFileSync(join(dist, 'counter-sw.js'));
    const server = createServer((req, res) => {
      const { pathname } = new URL(req.url, 'http://localhost');
      if (pathname === '/index.html') {
        res.writeHead(308, { Location: '/' }).end();
      } else if (pathname === '/counter-sw.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript' }).end(worker);
      } else if (pathname.startsWith('/assets/')) {
        res.end(readFileSync(join(dist, pathname)));
      } else if (pathname.startsWith('/api/')) {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}');
      } else {
        res
          .writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
          .end('<main>QA shell</main>');
      }
    });
    server.listen(0, '127.0.0.1');
    t.after(() => server.close());
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port;
    const browser = await chromium.launch(
      process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }
    );
    t.after(() => browser.close());
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(base + '/billing');
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('/counter-sw.js');
      await navigator.serviceWorker.ready;
    });
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    assert.equal(await page.evaluate(async () => (await fetch('/api/v1/invoices')).status), 200);
    await context.setOffline(true);
    for (const path of ['/billing', '/offline-counter']) {
      if (path !== '/billing') await page.goto(base + path);
      const navigation = await page.reload({ waitUntil: 'domcontentloaded' });
      assert.equal(navigation.status(), 200);
      assert.equal(navigation.fromServiceWorker(), true);
      assert.equal(page.url(), base + path);
      assert.equal(await page.locator('main').textContent(), 'QA shell');
    }
    assert.equal(
      await page.evaluate(async () =>
        fetch('/api/v1/invoices').then(
          () => true,
          () => false
        )
      ),
      false
    );
    await context.setOffline(false);
    assert.equal((await page.reload()).status(), 200);
  }
);
