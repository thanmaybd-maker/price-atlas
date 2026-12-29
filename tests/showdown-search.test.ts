// Seen on the live site on 29 Dec 2026, the evening before the exhibition. Each case is a
// result a judge could have pointed at.
import { describe, expect, it } from 'vitest';
import type { Offer, Product } from '../packages/domain/index';
import { findCheaperEquivalents } from '../packages/domain/ranking';
import { resolveSearchDecision } from '../packages/domain/relaxation';
import { hasPositiveCategoryEvidence } from '../packages/matching/index';
import { searchCatalogServer } from '../packages/database/hybrid-search';

const NOW = Date.parse('2026-12-29T21:18:00+05:30');
const DAY = 86_400_000;
const product = (id: string, name: string, extra: Partial<Product> = {}): Product => ({
  id,
  slug: id,
  name,
  brand: name.split(' ')[0],
  category: 'audio',
  color: '',
  subtitle: '',
  description: '',
  attributes: {},
  basePrice: 0,
  accent: '#000',
  ...extra,
});
/** `daysOld` 0 is a price checked today; anything older is dated, exactly as on the site. */
const offer = (
  productId: string,
  store: Offer['store'],
  rupees: number,
  daysOld = 0,
): Offer => ({
  id: `${productId}-${store}`,
  productId,
  store,
  itemPrice: rupees * 100,
  shipping: 0,
  charges: 0,
  discount: 0,
  currency: 'INR',
  stock: true,
  accepted: true,
  condition: 'new',
  observedAt: NOW - daysOld * DAY - 60_000,
  validUntil: NOW - daysOld * DAY + DAY - 60_000,
  historyAllowed: true,
  alertsAllowed: true,
  displayAllowed: true,
  seller: store,
  context: '',
});
const decide = (rawQuery: string, rows: [Product, Offer][]) =>
  resolveSearchDecision({
    products: rows.map((r) => r[0]),
    offers: rows.map((r) => r[1]),
    rawQuery,
    now: NOW,
  });

describe('a price checked today does not outrank a better answer', () => {
  const headphones: [Product, Offer][] = [
    [
      product('snow', 'snowbudy Nuclear A1 MINI, 48Hrs Playtime Earbuds Bluetooth Gaming'),
      offer('snow', 'Flipkart', 478),
    ],
    [
      product('ult', 'Sony ULT Wear Wireless Noise Cancellation Headphones'),
      offer('ult', 'Amazon', 14_989, 5),
    ],
    [
      product('jbl', 'JBL Tune 770NC Wireless Over Ear Headphones'),
      offer('jbl', 'Flipkart', 5999, 6),
    ],
    [
      product('sony520', 'Sony WH-CH520 Wireless Headphones'),
      offer('sony520', 'Amazon', 4490, 4),
    ],
  ];
  it('“wireless headphones under 15000” leads with real wireless headphones', () => {
    const d = decide('wireless headphones under 15000', headphones);
    const order = d.groups[0].items.map((i) => i.p.id);
    expect(order[0]).not.toBe('snow');
    expect(order.at(-1)).toBe('snow');
    expect(d.topPicks[0].product.id).not.toBe('snow');
  });
  it('still names the ₹478 item as the lowest price, on its own card', () => {
    const d = decide('wireless headphones under 15000', headphones);
    const lowest = d.topPicks.find((t) => t.slot === 'lowest-price');
    expect(lowest?.product.id).toBe('snow');
  });
  it('“cheapest and best phone” prefers value over today’s flagships', () => {
    const phones: [string, number, number, string][] = [
      ['Google Pixel 9 (Obsidian, 256 GB) (12 GB RAM)', 64_999, 0, 'pixel'],
      ['Samsung Galaxy S25 Ultra 5G (12 GB RAM, 256 GB)', 104_999, 0, 'ultra'],
      ['Samsung Galaxy M35 5G (8 GB RAM, 128 GB)', 14_999, 6, 'm35'],
      ['itel Ace 2 Keypad Mobile Phone', 899, 0, 'itel'],
    ];
    const d = decide(
      'Cheapest and best phone',
      phones.map(([name, rs, age, id]) => [
        product(id, name, { category: 'phones' }),
        offer(id, 'Amazon', rs, age),
      ]),
    );
    expect(d.groups[0].items[0].p.id).toBe('m35');
  });
});

describe('the budget explorer counts what each budget would really show', () => {
  it('gives a different, correct number per step', () => {
    const prices = [2000, 9000, 12_500, 14_000, 16_500, 20_000, 26_000, 40_000];
    const rows = prices.map((rs, i): [Product, Offer] => [
      product(`h${i}`, `Brand${i} Wireless Headphones`),
      offer(`h${i}`, 'Amazon', rs, 1),
    ]);
    const d = decide('wireless headphones under 15000', rows);
    const steps = Object.fromEntries(d.budgetExplorer.map((s) => [s.budgetPaise / 100, s.count]));
    for (const [budget, count] of Object.entries(steps))
      expect(count).toBe(prices.filter((p) => p <= Number(budget)).length);
    expect(steps[15_000]).toBe(d.groups[0].items.length);
    expect(new Set(Object.values(steps)).size).toBeGreaterThan(2);
  });
  it('ignores products of the same category that do not match the words', () => {
    const d = decide('wireless headphones under 15000', [
      [product('a', 'Sony Wireless Headphones'), offer('a', 'Amazon', 9000)],
      [product('b', 'JBL Party Speaker 200W'), offer('b', 'Amazon', 9000)],
    ]);
    expect(d.budgetExplorer.find((s) => s.budgetPaise === 1_500_000)?.count).toBe(
      d.groups[0].items.length,
    );
  });
});

describe('a cheaper equivalent has to be believable', () => {
  const target = product('s25u', 'Samsung Galaxy S25 Ultra 5G (12GB RAM, 256GB Storage)', {
    category: 'phones',
  });
  const twin = product('s25u-f', 'Samsung Galaxy S25 Ultra 5G (256 GB Storage, 12 GB RAM)', {
    category: 'phones',
  });
  const equivalents = (rupees: number) =>
    findCheaperEquivalents(
      target,
      10_499_900,
      [twin],
      new Map([['s25u-f', [offer('s25u-f', 'Flipkart', rupees)]]]),
      NOW,
    );
  it('never offers the same phone at half the price', () => {
    expect(equivalents(50_999)).toEqual([]);
  });
  it('keeps an ordinary saving', () => {
    expect(equivalents(89_490)).toHaveLength(1);
  });
});

describe('a part is not the machine it goes into', () => {
  it.each([
    'EVM M.2 (2280) SATA 128 GB SSD',
    'Crucial 16GB DDR5 Laptop RAM SODIMM',
    'Samsung 990 PRO 1TB NVMe Internal SSD',
  ])('%s is no laptop', (name) => {
    expect(hasPositiveCategoryEvidence({ name, category: 'laptops' }, 'laptops')).toBe(false);
  });
  it('a laptop that lists its SSD stays a laptop', () => {
    const name = 'Lenovo LOQ Intel Core i7 13th Gen (16 GB/512 GB SSD/Windows 11 Home) Laptop';
    expect(hasPositiveCategoryEvidence({ name, category: 'laptops' }, 'laptops')).toBe(true);
  });
});

describe('server counts equal what the click shows', () => {
  it('for every store, brand and price step of a real result', async () => {
    const all = await searchCatalogServer({ query: 'phone', limit: 2 });
    expect(all.decision.tier).toBe('exact');
    expect(all.total).toBeGreaterThan(2);
    for (const { name, count } of all.facets.stores) {
      const chosen = await searchCatalogServer({ query: 'phone', store: name, limit: 2 });
      expect(chosen.total, name).toBe(count);
      // The other chips keep their numbers while one store is selected.
      expect(chosen.facets.stores).toEqual(all.facets.stores);
    }
    for (const { name, count } of all.facets.brands) {
      const chosen = await searchCatalogServer({ query: 'phone', brand: name, limit: 2 });
      expect(chosen.total, name).toBe(count);
    }
    const middle = all.facets.prices[Math.floor(all.facets.prices.length / 2)];
    const capped = await searchCatalogServer({
      query: 'phone',
      maxPaiseOverride: middle,
      limit: 2,
    });
    expect(capped.total).toBe(all.facets.prices.filter((p) => p <= middle).length);
  });
});
