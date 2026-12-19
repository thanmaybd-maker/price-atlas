import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

function arg(name: string, fallback: string): string {
  const prefix = `--${name}=`;
  const found = process.argv.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}

const baseUrl = arg('base', 'http://127.0.0.1:3000').replace(/\/+$/, '');
const outDir = path.resolve(arg('out', 'data/qa-pass1'));
const mode = arg('mode', 'demo') === 'live' ? 'live' : 'demo';

mkdirSync(outDir, { recursive: true });

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(`QA assertion failed: ${msg}`);
}

async function checkOverflow(page: import('@playwright/test').Page, label: string) {
  const ok = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  if (!ok) {
    const dims = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    throw new Error(`Horizontal overflow at ${label}: ${dims.scrollWidth} > ${dims.innerWidth}`);
  }
}

async function submitSearch(page: import('@playwright/test').Page, queryText: string) {
  const input = page.getByRole('combobox', { name: 'Search products or paste a retailer link' });
  await input.waitFor({ state: 'visible' });
  await input.fill(queryText);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.waitForFunction(
    (expectedQ: string) => {
      const u = new URL(window.location.href);
      return (
        u.pathname === '/search' && (u.searchParams.get('q') || '').trim() === expectedQ.trim()
      );
    },
    queryText,
    { timeout: 10000 },
  );
  await page.waitForSelector('.search-intel, .product-card', { timeout: 10000 }).catch(() => {});
}

async function main() {
  const browser = await chromium
    .launch({ channel: 'chrome', headless: true })
    .catch(() => chromium.launch({ headless: true }));
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const serverErrors: string[] = [];

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const txt = msg.text();
      if (!/favicon/i.test(txt)) consoleErrors.push(txt);
    }
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('response', async (res) => {
    if (
      res.status() >= 400 &&
      !res.url().includes('/api/v1/ai-discover') &&
      !/favicon/i.test(res.url())
    ) {
      const txt = await res.text().catch(() => '');
      serverErrors.push(`${res.status()} ${res.url()} ${txt.slice(0, 180)}`);
    }
  });

  const checks: Record<string, unknown> = { mode, baseUrl };

  try {
    // 1. Home Light 1440 + Dark 1440
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.locator('h1').waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(400);
    await checkOverflow(page, 'home-1440');
    await page.screenshot({ path: path.join(outDir, 'home-light-1440.png'), fullPage: false });

    const themeBtn = page.locator('button.appearance-toggle');
    await themeBtn.click();
    await page.waitForTimeout(200);
    assert(
      (await page.locator('html').getAttribute('data-theme')) === 'dark',
      'Dark theme toggle did not switch html[data-theme]',
    );
    await page.screenshot({ path: path.join(outDir, 'home-dark-1440.png'), fullPage: false });
    await themeBtn.click();
    await page.waitForTimeout(200);
    assert(
      (await page.locator('html').getAttribute('data-theme')) === 'light',
      'Light theme toggle did not switch back',
    );

    // Query 0: 120 TB RAM laptop (automatic closest laptops, non-zero filters, cards visible above fold)
    await submitSearch(page, '120 TB RAM laptop');
    await page
      .locator('.product-grid .product-card')
      .first()
      .waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(1200);
    const body120Tb = await page.locator('body').innerText();
    assert(
      !/NEAREST FETCHED|Refresh nearest from stores|Fetch nearest|Check more stores|Search more stores for free|Track Unknown Product/i.test(
        body120Tb,
      ),
      `Unwanted manual fetch/refresh UI found on 120 TB RAM laptop`,
    );
    assert(
      /No exact match for/i.test(body120Tb) && /Search “laptop”/i.test(body120Tb),
      'Expected clean "No exact match" and Search "laptop" link on 120 TB RAM laptop',
    );
    const firstCardBox = await page.locator('.product-grid .product-card').first().boundingBox();
    assert(
      firstCardBox && firstCardBox.y < 860,
      `First product card pushed off initial viewport (y=${firstCardBox?.y})`,
    );
    if (mode === 'live') {
      const allChipText = await page.locator('.retailer-chip').first().innerText();
      assert(
        !/\b0\b/.test(allChipText),
        `Retailer "All Retailers" chip showed 0 on recovery search: ${allChipText}`,
      );
      const brandOption0 = await page.locator('#brand option').first().innerText();
      assert(
        !/\(0\)/.test(brandOption0),
        `Brand dropdown showed (0) on recovery search: ${brandOption0}`,
      );
    }
    await page.screenshot({ path: path.join(outDir, '120tb-laptop-1440.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await checkOverflow(page, '120tb-laptop-390');
    await page.screenshot({ path: path.join(outDir, '120tb-laptop-390.png'), fullPage: false });
    await page.setViewportSize({ width: 1440, height: 900 });
    checks.q0Laptop120Tb = 'ok';

    // Everyday queries + pagination + autocomplete + cross-page compare persistence in live mode
    if (mode === 'live') {
      // Autocomplete test ("table 4 by 6" displays "4 × 6 ft")
      const searchInput = page.getByRole('combobox', {
        name: 'Search products or paste a retailer link',
      });
      await searchInput.click();
      await searchInput.fill('table 4 by 6');
      await page.waitForFunction(
        () => /4 × 6 ft/i.test(document.querySelector('.autocomplete-hint')?.textContent || ''),
        { timeout: 8000 },
      );

      // Sunscreen query (real sunscreens, not face wash)
      await submitSearch(page, 'sunscreen');
      await page
        .locator('.product-grid .product-card')
        .first()
        .waitFor({ state: 'visible', timeout: 10000 });
      const sunscreenText = await page.locator('.product-grid').first().innerText();
      assert(
        /sunscreen|spf/i.test(sunscreenText),
        `Sunscreen query returned wrong items: ${sunscreenText.slice(0, 200)}`,
      );
      checks.everydaySunscreen = 'ok';

      // Conversational unknown/long query ("hot wheels bat man collection huge one")
      await submitSearch(page, 'hot wheels bat man collection huge one');
      await page
        .locator('.product-grid .product-card')
        .first()
        .waitFor({ state: 'visible', timeout: 10000 });
      await page
        .waitForFunction(
          () => {
            const imgs = [
              ...document.querySelectorAll('.product-grid .product-card img.product-art'),
            ];
            return (
              imgs.length > 0 &&
              imgs
                .slice(0, 4)
                .every(
                  (i) =>
                    (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0,
                )
            );
          },
          undefined,
          { timeout: 10000 },
        )
        .catch(() => {});
      const hwText = await page.locator('.product-grid').first().innerText();
      assert(
        /hot\s*wheels/i.test(hwText),
        `Conversational Hot Wheels query returned wrong items: ${hwText.slice(0, 200)}`,
      );
      await page.screenshot({
        path: path.join(outDir, 'hot-wheels-batman-1440.png'),
        fullPage: false,
      });
      checks.everydayConversationalHotWheels = 'ok';

      // Out-of-catalog book/topic query ("nuclear weapon") — must show relevant books/results like Amazon
      await submitSearch(page, 'nuclear weapon');
      await page
        .locator('.product-grid .product-card')
        .first()
        .waitFor({ state: 'visible', timeout: 10000 });
      await page
        .waitForFunction(
          () => {
            const imgs = [
              ...document.querySelectorAll('.product-grid .product-card img.product-art'),
            ];
            return (
              imgs.length > 0 &&
              imgs
                .slice(0, 4)
                .every(
                  (i) =>
                    (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0,
                )
            );
          },
          undefined,
          { timeout: 10000 },
        )
        .catch(() => {});
      const nwText = await page.locator('.product-grid').first().innerText();
      assert(
        /nuclear/i.test(nwText),
        `Nuclear weapon query returned wrong items: ${nwText.slice(0, 200)}`,
      );
      await page.screenshot({
        path: path.join(outDir, 'nuclear-weapon-1440.png'),
        fullPage: false,
      });
      checks.everydayNuclearWeapon = 'ok';

      // Coding + light gaming laptop under 50k (must prefer capable laptops over Celeron eBooks)
      await submitSearch(page, 'laptop for coding and light gaming under 50k');
      await page
        .locator('.product-grid .product-card')
        .first()
        .waitFor({ state: 'visible', timeout: 10000 });
      const topLaptopTitle = await page
        .locator('.product-grid .product-card .product-name')
        .first()
        .innerText();
      assert(
        !/\b(?:celeron|ebook)\b/i.test(topLaptopTitle),
        `Top coding laptop was a Celeron/eBook: ${topLaptopTitle}`,
      );
      checks.everydayCodingLaptop = 'ok';

      // Pagination + cross-page Compare hydration without ?items=
      await submitSearch(page, 'iphone 15');
      await page
        .locator('.product-grid .product-card')
        .first()
        .waitFor({ state: 'visible', timeout: 10000 });
      const nextBtn = page.getByRole('button', { name: 'Next page' });
      if (await nextBtn.isVisible().catch(() => false)) {
        await nextBtn.click();
        await page.waitForURL(/page=2/, { timeout: 8000 });
        await page.waitForTimeout(700);
        const page2Count = await page.locator('.product-grid .product-card').count();
        assert(page2Count > 0, `Pagination page=2 rendered 0 cards!`);
        checks.paginationPage2 = `ok:${page2Count}`;
      }

      // Add 2 items from iPhone 15 results, go Home, then open Compare WITHOUT ?items=
      await submitSearch(page, 'iphone 15');
      await page.locator('.product-grid .compare-button').first().waitFor({ state: 'visible' });
      const btns = page.locator('.product-grid .compare-button');
      await btns.nth(0).click();
      await btns.nth(1).click();
      await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
      await page.locator('.compare-tray').waitFor({ state: 'visible', timeout: 8000 });
      await page.goto(`${baseUrl}/compare`, { waitUntil: 'domcontentloaded' });
      await page.locator('.comparison-table').waitFor({ state: 'visible', timeout: 10000 });
      const cmpHeaders = await page
        .locator('.comparison-table thead th .product-name')
        .allInnerTexts();
      assert(
        cmpHeaders.length >= 2,
        `Compare without ?items= lost products: ${cmpHeaders.join(', ')}`,
      );
      // Clear comparison so subsequent Compare test starts clean
      for (let r = 0; r < cmpHeaders.length; r++) {
        await page.locator('.comparison-table thead button', { hasText: 'Remove' }).first().click();
      }
      checks.comparePersistence = 'ok';

      // Utility pages check
      for (const route of ['/categories', '/watchlist', '/alerts', '/settings']) {
        await page.goto(`${baseUrl}${route}`, { waitUntil: 'domcontentloaded' });
        await page.locator('h1').first().waitFor({ state: 'visible', timeout: 10000 });
        await checkOverflow(page, `route-${route}`);
      }
      await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' });
      checks.utilityRoutes = 'ok';
    }

    // Query 1: Sony mobiles under ₹2,000
    await submitSearch(page, 'Sony mobiles under ₹2,000');
    await page
      .locator('.product-grid .product-card')
      .first()
      .waitFor({ state: 'visible', timeout: 10000 });
    const q1FirstGridText = await page.locator('.product-grid').first().innerText();
    assert(
      !q1FirstGridText.includes('WH-1000XM5'),
      'Headphones leaked into Sony mobiles under 2000',
    );
    const featBtn = page.getByRole('button', { name: 'Feature phones', exact: true });
    const smartBtn = page.getByRole('button', { name: 'Smartphones', exact: true });
    assert(await featBtn.isVisible(), 'Feature phones pill not visible');
    assert(await smartBtn.isVisible(), 'Smartphones pill not visible');
    await featBtn.click();
    await page.waitForTimeout(200);
    await page.getByRole('button', { name: 'All phones', exact: true }).click();
    await page.screenshot({ path: path.join(outDir, 'sony-2k-1440.png'), fullPage: false });
    await page.setViewportSize({ width: 375, height: 812 });
    await checkOverflow(page, 'sony-2k-375');
    await page.screenshot({ path: path.join(outDir, 'sony-2k-375.png'), fullPage: false });
    await page.setViewportSize({ width: 1440, height: 900 });
    checks.q1SonyUnder2k = 'ok';

    // Query 2: 128 GB RAM, 64 GB storage phone (in demo + live)
    await submitSearch(page, '128 GB RAM, 64 GB storage phone');
    await page.waitForSelector('.search-intel', { timeout: 10000 });
    const q2Intel = await page.locator('.search-intel').innerText();
    assert(/unusual/i.test(q2Intel), `Unusual spec warning missing: ${q2Intel}`);
    await page
      .locator('.product-grid .product-card')
      .first()
      .waitFor({ state: 'visible', timeout: 10000 });
    checks.q2ImpossibleSpec = 'ok';

    // Query 3: 128 GB RAM, 120, 64 GB storage
    await submitSearch(page, '128 GB RAM, 120, 64 GB storage');
    await page.waitForSelector('.search-intel', { timeout: 10000 });
    const q3Intel = await page.locator('.search-intel').innerText();
    assert(q3Intel.includes('120'), `Ambiguous 120 clarification missing: ${q3Intel}`);
    checks.q3Ambiguous120 = 'ok';

    // Query 4: Rack server
    await submitSearch(page, 'Rack server');
    await page
      .locator('.product-grid .product-card')
      .first()
      .waitFor({ state: 'visible', timeout: 10000 });
    const q4Body = (await page.locator('.product-grid').allInnerTexts()).join('\n');
    assert(
      !/track pant|foot|shoe|stool/i.test(q4Body),
      `Leakage in rack server: ${q4Body.slice(0, 200)}`,
    );
    await page.screenshot({ path: path.join(outDir, 'rack-server-1440.png'), fullPage: false });
    checks.q4RackServer = 'ok';

    // Query 5: AI server
    await submitSearch(page, 'AI server');
    await page
      .locator('.product-grid .product-card')
      .first()
      .waitFor({ state: 'visible', timeout: 10000 });
    checks.q5AiServer = 'ok';

    // Query 6: Table 4 by 6
    await submitSearch(page, 'Table 4 by 6');
    await page
      .locator('.product-grid .product-card')
      .first()
      .waitFor({ state: 'visible', timeout: 10000 });
    const q6Text = (await page.locator('.product-grid').allInnerTexts()).join('\n');
    assert(/table/i.test(q6Text), `Expected Table in 4x6 result: ${q6Text.slice(0, 200)}`);
    const switchIn = page.getByRole('button', { name: /Switch to 4 × 6 in/i });
    assert(await switchIn.isVisible(), 'Switch to 4 x 6 in button missing');
    await switchIn.click();
    await page.waitForFunction(() =>
      (document.querySelector('.search-intel')?.textContent || '').includes('4 × 6 in'),
    );
    await page.screenshot({ path: path.join(outDir, 'table-4x6-1440.png'), fullPage: false });
    checks.q6Table4x6 = 'ok';

    // Query 7: 4 by 6 bare dimension disambiguation
    await submitSearch(page, '4 by 6');
    await page.waitForSelector('.search-intel', { timeout: 10000 });
    const q7Intel = await page.locator('.search-intel').innerText();
    assert(/4 × 6|Table|Mattress|Photo/i.test(q7Intel), `Missing 4x6 visual choices: ${q7Intel}`);
    assert(!/face wash|vitamin/i.test(q7Intel), `Leakage in bare 4 by 6`);
    await page.screenshot({ path: path.join(outDir, 'bare-4x6-1440.png'), fullPage: false });
    checks.q7Bare4x6 = 'ok';

    // Query 8: Cheapest and best phone + Top Picks + Compare + Shortlist + Basket
    await submitSearch(page, 'Cheapest and best phone');
    await page
      .getByRole('region', { name: 'Price Atlas Top Picks' })
      .waitFor({ state: 'visible', timeout: 10000 });
    await page.screenshot({ path: path.join(outDir, 'cheapest-best-1440.png'), fullPage: false });

    // Remove a compare item if pre-selected, then add first 2 distinct cards
    const compareButtons = page.locator('.product-grid .compare-button');
    assert((await compareButtons.count()) >= 2, 'Need >= 2 compare buttons on search');
    await compareButtons.nth(0).click();
    await compareButtons.nth(1).click();
    await page.locator('.compare-tray').waitFor({ state: 'visible', timeout: 5000 });
    const trayText = await page.locator('.compare-tray').innerText();
    assert(trayText.includes('2'), `Compare tray did not reach 2: ${trayText}`);
    await page.getByRole('link', { name: /Compare now/i }).click();
    await page.waitForURL(/\/compare/, { timeout: 10000 });
    await page.locator('.comparison-table').waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(outDir, 'compare-1440.png'), fullPage: false });

    const basketBtn = page.getByRole('button', { name: /Optimize multi-item basket/i });
    if (await basketBtn.isVisible()) {
      await Promise.all([
        page.waitForResponse(
          (r) => r.url().includes('/api/v1/basket-optimize') && r.request().method() === 'POST',
          { timeout: 10000 },
        ),
        basketBtn.click(),
      ]);
      await page
        .getByRole('region', { name: 'Basket optimizer result' })
        .waitFor({ state: 'visible', timeout: 8000 });
    }

    const shortlistBtn = page.getByRole('button', { name: /Create shareable shortlist/i });
    await shortlistBtn.waitFor({ state: 'visible', timeout: 8000 });
    await Promise.all([
      page.waitForResponse(
        (r) => r.url().includes('/api/v1/shortlists') && r.request().method() === 'POST',
        { timeout: 12000 },
      ),
      shortlistBtn.click(),
    ]);
    const shortlistLink = page.getByRole('link', { name: /Open shared shortlist/i });
    await shortlistLink.waitFor({ state: 'visible', timeout: 10000 });
    await shortlistLink.click();
    await page.waitForURL(/\/s\//, { timeout: 10000 });
    await page.locator('.product-card').first().waitFor({ state: 'visible', timeout: 10000 });
    await page.screenshot({ path: path.join(outDir, 'shortlist-1440.png'), fullPage: false });
    checks.q8CompareShortlistBasket = 'ok';

    // Product detail page
    await page.locator('.product-card a.product-name').first().click();
    await page.waitForURL(/\/p\//, { timeout: 10000 });
    await page
      .getByRole('region', { name: 'Buy now or wait recommendation' })
      .waitFor({ state: 'visible', timeout: 10000 });
    if (mode === 'demo') {
      await page
        .getByRole('button', { name: 'View data table' })
        .waitFor({ state: 'visible', timeout: 10000 });
    }
    await checkOverflow(page, 'product-detail-1440');
    await page.screenshot({ path: path.join(outDir, 'product-detail-1440.png'), fullPage: false });
    checks.productDetail = 'ok';

    // /help 28-retailer table + 320px overflow check
    await page.goto(`${baseUrl}/help`, { waitUntil: 'domcontentloaded' });
    await page
      .locator('table.retailer-cap-table tbody tr')
      .first()
      .waitFor({ state: 'visible', timeout: 10000 });
    const rowCount = await page.locator('table.retailer-cap-table tbody tr').count();
    assert(rowCount === 28, `Expected 28 rows in /help retailer table, got ${rowCount}`);
    await page.screenshot({ path: path.join(outDir, 'help-retailers-1440.png'), fullPage: false });
    await page.setViewportSize({ width: 320, height: 740 });
    await checkOverflow(page, 'help-320');
    checks.help28Retailers = 'ok';
    checks.overflow = 'zero-across-1440-375-320';
  } catch (err) {
    console.error(
      'QA_AUDIT_DIAG',
      JSON.stringify({ consoleErrors, pageErrors, serverErrors, url: page.url() }, null, 2),
    );
    throw err;
  } finally {
    await context.close();
    await browser.close();
  }

  console.log(
    JSON.stringify(
      {
        ok: consoleErrors.length === 0 && pageErrors.length === 0 && serverErrors.length === 0,
        checks,
        consoleErrors,
        pageErrors,
        serverErrors,
      },
      null,
      2,
    ),
  );
  if (consoleErrors.length || pageErrors.length || serverErrors.length) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
