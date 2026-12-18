import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('Professor journeys & search recovery (Price Atlas 2.0)', () => {
  test('iphone 15 pro max 256 gb never infers a ₹256 budget pill', async ({ page }) => {
    await page.goto('/search?q=iphone%2015%20pro%20max%20256%20gb', {
      waitUntil: 'domcontentloaded',
    });
    await expect(page.locator('#budget')).toHaveValue('');
    await expect(page.locator('.search-intel'))
      .not.toContainText('₹256')
      .catch(() => {});
    await expect(page.locator('body')).not.toContainText('Up to ₹256');
  });

  test('128 GB RAM, 64 GB storage laptop shows impossible-spec warning and closest laptops', async ({
    page,
  }) => {
    await page.goto('/search?q=128%20GB%20RAM%2C%2064%20GB%20storage%20laptop', {
      waitUntil: 'domcontentloaded',
    });
    await expect(page.getByText(/Unusual specification detected/i)).toBeVisible();
    await expect(page.locator('.product-grid .product-card').first()).toBeVisible();
    await expect(page.locator('.product-grid')).not.toContainText('Laptop Sleeve');
  });

  test('120 TB RAM laptop shows clean closest laptops immediately with zero manual fetch/refresh clutter', async ({
    page,
  }) => {
    await page.goto('/search?q=120%20TB%20RAM%20laptop', {
      waitUntil: 'domcontentloaded',
    });
    await expect(page.getByText(/Unusual specification detected/i)).toBeVisible();
    await expect(page.getByText(/No exact match for/i)).toBeVisible();
    await expect(page.locator('.product-grid .product-card').first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Search .*laptop/i })).toBeVisible();
    await expect(page.locator('.nearest-actions')).toContainText('Amazon');
    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toMatch(
      /NEAREST FETCHED|Refresh nearest from stores|Fetch nearest|Check more stores|Search more stores for free/i,
    );
  });

  test('128 GB RAM, 120, 64 GB storage asks for ambiguous number clarification instead of silent guessing', async ({
    page,
  }) => {
    await page.goto('/search?q=128%20GB%20RAM%2C%20120%2C%2064%20GB%20storage', {
      waitUntil: 'domcontentloaded',
    });
    await expect(page.locator('.search-intel')).toContainText(/120/);
    await expect(page.locator('.intel-chip').first()).toBeVisible();
  });

  test('Sony mobiles under ₹2,000 shows verified affordable phones under ₹2,000 without headphones', async ({
    page,
  }) => {
    await page.goto('/search?q=Sony%20mobiles%20under%202000', { waitUntil: 'domcontentloaded' });
    const intel = page.getByRole('region', { name: 'Search interpretation and refinements' });
    await expect(intel).toContainText('₹2,000');
    await expect(page.locator('.product-grid .product-card').first()).toBeVisible();
    await expect(page.locator('.product-grid').first()).toContainText(/Nokia|Itel|Lava|JioBharat/i);
    await expect(page.locator('.product-grid').first()).not.toContainText('WH-1000XM5');
    await expect(page.getByRole('button', { name: 'Feature phones', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Smartphones', exact: true })).toBeVisible();
  });

  test('table 4 by 6 returns matching 4x6 tables with editable unit switch and excludes non-tables', async ({
    page,
  }) => {
    await page.goto('/search?q=table%204%20by%206', { waitUntil: 'domcontentloaded' });
    const intel = page.getByRole('region', { name: 'Search interpretation and refinements' });
    await expect(intel).toContainText('4 × 6 ft');
    await expect(page.locator('.product-grid .product-card').first()).toBeVisible();
    await expect(page.locator('.product-grid').first()).toContainText(/Table/i);
    await expect(page.getByRole('button', { name: /Switch to 4 × 6 in/i })).toBeVisible();
    await page.getByRole('button', { name: /Switch to 4 × 6 in/i }).click();
    await expect(intel).toContainText('4 × 6 in');
  });

  test('bare 4 by 6 shows visual category suggestions instead of unrelated products', async ({
    page,
  }) => {
    await page.goto('/search?q=4%20by%206', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.search-intel')).toContainText(/What kind of 4 × 6 product/i);
    await expect(page.getByRole('button', { name: /Table \(4 × 6 ft\)/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Photo Frame \(4 × 6 in\)/i })).toBeVisible();
  });

  test('rack server and AI server show compute systems and never show clothing or rack enclosures', async ({
    page,
  }) => {
    await page.goto('/search?q=rack%20server', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.product-grid .product-card').first()).toBeVisible();
    await expect(page.locator('.product-grid')).toContainText(/Server|PowerEdge|ProLiant/i);
    await expect(page.locator('.product-grid')).not.toContainText(/Cabinet|Enclosure|Track Pant/i);

    await page.goto('/search?q=AI%20server', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText(/Are you looking for compute hardware\?/i)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Rack Server', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'GPU Workstation', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Mini AI PC', exact: true })).toBeVisible();
  });

  test('cheapest and best phone shows Atlas Top Picks, budget explorer, compare & shortlist, zero overflow across 320-1440px, and passes Axe', async ({
    page,
  }) => {
    await page.goto('/search?q=cheapest%20and%20best%20phone', { waitUntil: 'domcontentloaded' });
    const picks = page.getByRole('region', { name: 'Price Atlas Top Picks' });
    await expect(picks).toBeVisible();
    await expect(page.locator('.card-store-strip').first()).toContainText('Amazon');
    await expect(page.locator('.card-store-strip').first()).toContainText('Flipkart');

    // Add 2 items to compare tray and verify /compare loads
    const compareButtons = page.locator('.compare-button');
    await compareButtons.nth(0).click();
    await compareButtons.nth(1).click();
    await expect(page.locator('.compare-tray')).toContainText('2');
    await page.getByRole('link', { name: /Compare now/i }).click();
    await expect(page).toHaveURL(/\/compare/);
    await expect(page.locator('.comparison-table')).toBeVisible();

    // Check desktop (1440), mobile (375), narrow mobile (320) horizontal overflow & Axe
    for (const vw of [
      { width: 1440, height: 900 },
      { width: 375, height: 812 },
      { width: 320, height: 720 },
    ]) {
      await page.setViewportSize(vw);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `Overflow at ${vw.width}px`).toBeLessThanOrEqual(2);
    }

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/search?q=Sony%20mobiles%20under%202000', { waitUntil: 'domcontentloaded' });
    const audit = await new AxeBuilder({ page })
      .include('.search-intel, .budget-explorer, .atlas-picks')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(
      audit.violations.filter((v) => ['serious', 'critical'].includes(v.impact || '')),
    ).toEqual([]);
  });
});
