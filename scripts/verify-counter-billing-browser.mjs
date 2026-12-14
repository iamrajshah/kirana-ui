import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
const require = createRequire(
  process.env.PLAYWRIGHT_RUNTIME_ROOT
    ? path.resolve(process.env.PLAYWRIGHT_RUNTIME_ROOT, 'package.json')
    : import.meta.url
);
const { chromium } = require(
  process.env.PLAYWRIGHT_RUNTIME_ROOT ? 'playwright' : 'playwright-core'
);
const out = path.resolve(process.env.QA_OUTPUT || 'output/counter-billing');
const base = process.env.QA_URL || 'http://127.0.0.1:5183';
await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
});
const results = [];
try {
  for (const width of [360, 390, 820, 1440])
    for (const theme of ['light', 'dark'])
      for (const lang of ['en', 'hi', 'mr', 'gu']) {
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        await page.goto(`${base}/tests/browser/counter-billing.html?theme=${theme}&lang=${lang}`);
        await page.locator('tbody tr').last().waitFor();
        const rows = await page.locator('tbody tr').count();
        await page.locator('tbody tr').first().scrollIntoViewIfNeeded();
        const geometry = await page.evaluate(() => ({
          overflow: document.documentElement.scrollWidth - innerWidth,
          clipped: [
            ...document.querySelectorAll('.counter-quantity-control,.counter-price input'),
          ].filter((el) => {
            const r = el.getBoundingClientRect(),
              p = el.closest('td').getBoundingClientRect();
            return r.width > p.width + 1;
          }).length,
        }));
        await page.screenshot({ path: `${out}/table-${width}-${theme}-${lang}.png` });
        results.push({
          width,
          theme,
          lang,
          rows,
          ...geometry,
          errors,
          pass:
            rows === 120 && geometry.overflow <= 1 && geometry.clipped === 0 && errors.length === 0,
        });
        console.log(JSON.stringify(results.at(-1)));
        await page.close();
      }
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(base + '/tests/browser/counter-billing.html');
  await page.locator('tbody tr').last().waitFor();
  await page.locator('body').click({ position: { x: 2, y: 2 } });
  for (let i = 0; i < 100; i++) {
    await page.keyboard.type('8901234567890');
    await page.keyboard.press('Enter');
  }
  const quantity = await page.locator('.counter-quantity input').first().inputValue();
  results.push({ scenario: '100 browser keyboard bursts', quantity, pass: quantity === '101' });
  const quantityFields = page.locator('.counter-quantity input');
  const beforeInterrupted = await quantityFields.nth(1).inputValue();
  const warning = page.getByLabel('Interrupted scans');
  const beforeWarning = Number(await warning.textContent());
  await page.keyboard.type('8901234');
  await new Promise((resolve) => setTimeout(resolve, 160));
  await page.keyboard.type('567890');
  await page.keyboard.press('Enter');
  const afterInterrupted = await quantityFields.nth(1).inputValue();
  const warnings = Number(await warning.textContent());
  results.push({
    scenario: 'Interrupted frame cannot add an independently valid suffix SKU',
    beforeInterrupted,
    afterInterrupted,
    warnings,
    pass: beforeInterrupted === afterInterrupted && warnings === beforeWarning + 1,
  });
  await page.keyboard.type('567890');
  await page.keyboard.press('Tab');
  const afterClean = await quantityFields.nth(1).inputValue();
  results.push({
    scenario: 'Complete rescan accepts the short SKU once',
    afterClean,
    pass: Number(afterClean) === Number(beforeInterrupted) + 1,
  });
  const labelPage = await browser.newPage();
  await labelPage.goto(base + '/tests/browser/label-gallery.html');
  const label = labelPage.locator('.barcode-label-preview .store-barcode-svg');
  await label.waitFor();
  const storeCode = await label.locator('text').textContent();
  await labelPage.close();
  await page.bringToFront();
  await page.keyboard.type(storeCode, { delay: 8 });
  await page.keyboard.press('Enter');
  const storeQuantity = await quantityFields.nth(2).inputValue();
  results.push({
    scenario: 'Store label matches only its assigned product',
    pass: storeQuantity === '2' && (await quantityFields.nth(3).inputValue()) === '1',
  });
  await page.keyboard.type(storeCode.slice(0, -6));
  await new Promise((resolve) => setTimeout(resolve, 160));
  await page.keyboard.type(storeCode.slice(-6));
  await page.keyboard.press('Tab');
  results.push({
    scenario: 'Interrupted store label cannot add either the full item or its suffix',
    pass:
      (await quantityFields.nth(2).inputValue()) === storeQuantity &&
      (await quantityFields.nth(3).inputValue()) === '1' &&
      Number(await warning.textContent()) === warnings + 1,
  });
  await page.keyboard.type(storeCode);
  await page.keyboard.press('Tab');
  results.push({
    scenario: 'Clean store label rescan adds exactly one unit',
    pass:
      (await quantityFields.nth(2).inputValue()) === '3' &&
      (await quantityFields.nth(3).inputValue()) === '1',
  });
  await page.close();
} finally {
  await browser.close();
  await fs.writeFile(
    out + '/browser-report.json',
    JSON.stringify(
      {
        scope:
          'Real counter-table and HID hook, isolated synthetic browser fixture; no API/financial writes',
        results,
        summary: { passed: results.filter((x) => x.pass).length, total: results.length },
      },
      null,
      2
    )
  );
}
if (results.some((x) => !x.pass)) process.exitCode = 1;
