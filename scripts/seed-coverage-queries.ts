// Free-first catalog coverage seeder for under-covered categories requested in review:
// keypad/budget phones, 4x6 tables/furniture, servers/workstations, and multi-store popular models.
// Run manually in live mode: `pnpm exec tsx scripts/seed-coverage-queries.ts`
import 'dotenv/config';
import { discoverProducts } from '../packages/jobs/discovery';
import { importScraped } from '../packages/database/postgres';
import { fetchProductWithBudget } from '../packages/jobs/index';
import { randomUUID } from 'node:crypto';

const COVERAGE_QUERIES = [
  'keypad phone',
  'feature phone',
  'nokia 105 phone',
  'jiobharat 4g phone',
  'smartphone under 10000',
  '4x6 dining table',
  'dining table 48 x 72 inch',
  'study table',
  'office table',
  'rack server',
  'tower server',
  'dell poweredge server',
  'gpu workstation',
  'mini pc',
  'samsung galaxy s24 fe',
  'sony wh-1000xm5',
];

// Direct public category/product URLs discovered during review to try free-first (zero paid credits).
const DIRECT_SEED_URLS: string[] = [
  'https://www.croma.com/phones-wearables/mobile-phones/feature-phones/c/100001',
  'https://www.jiomart.com/collection/classic-phones',
  'https://www.dell.com/en-in/shop/dell-emc-poweredge-tower-servers/sr/servers',
];

async function main() {
  if (process.env.APP_MODE !== 'live') {
    console.log(
      JSON.stringify({
        event: 'seed_coverage_skipped',
        reason: 'APP_MODE is not live',
        queries: COVERAGE_QUERIES,
      }),
    );
    return;
  }
  const summary: { query: string; products: number; message?: string }[] = [];
  const urlsOnly = process.argv.includes('--urls-only');
  if (!urlsOnly) {
    for (const query of COVERAGE_QUERIES) {
      try {
        const res = await discoverProducts(query, 'all', { searchMore: false });
        summary.push({
          query,
          products: res?.products?.length || 0,
          message: res?.message,
        });
      } catch (error) {
        summary.push({
          query,
          products: 0,
          message: error instanceof Error ? error.message : 'failed',
        });
      }
    }
  }
  // Try any explicit product URLs passed via CLI args (`--url=https://...`) free-first
  const cliUrls = process.argv
    .filter((a) => a.startsWith('--url='))
    .map((a) => a.slice(6))
    .filter((u) => /^https:\/\//i.test(u));
  let directImported = 0;
  for (const u of cliUrls) {
    try {
      const scraped = await fetchProductWithBudget(u, 15000, () => false);
      await importScraped(scraped, `seed-${randomUUID()}`);
      directImported++;
    } catch {
      /* Ignore blocked or non-product links */
    }
  }
  console.log(
    JSON.stringify(
      {
        event: 'seed_coverage_complete',
        directCatalogLeads: DIRECT_SEED_URLS.length,
        directImported,
        summary,
      },
      null,
      2,
    ),
  );
}

void main();
