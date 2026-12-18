// HELD-OUT review gates written by Claude on 5 Dec 2026, AFTER Antigravity's M1–M4.
// Rules: never edit an expected value in this file to make it pass. Change the code.
// Products here get their category from categoryFor() (what a live import does), never hand-set.
// `RED` = fails on the 5 Dec code (must be fixed). `GUARD` = passes today (must stay passing).
import { describe, expect, it } from 'vitest';
import type { Offer, Product } from '../packages/domain/index';
import { categoryFor } from '../packages/matching/index';
import { matchCrossStoreProduct } from '../packages/matching/entity-resolution';
import { parseQueryIntent } from '../packages/domain/query-intent';
import { resolveSearchDecision } from '../packages/domain/relaxation';

const now = Date.now();
let n = 0;
function live(name: string, brand: string, rupees: number) {
  const id = `h${++n}`;
  const p = {
    id,
    slug: id,
    name,
    brand,
    category: categoryFor(name, {}),
    color: '',
    subtitle: '',
    description: '',
    attributes: {},
    basePrice: rupees * 100,
    accent: '',
  } as Product;
  const o = {
    id,
    productId: id,
    store: 'Amazon',
    itemPrice: rupees * 100,
    shipping: 0,
    charges: 0,
    discount: 0,
    currency: 'INR',
    stock: true,
    accepted: true,
    condition: 'new',
    observedAt: now - 60_000,
    validUntil: now + 3_600_000,
    historyAllowed: true,
    alertsAllowed: true,
    displayAllowed: true,
    seller: '',
    context: '',
  } as Offer;
  return { p, o };
}
const rows = [
  live('Apple iPhone 15 (Black, 128 GB)', 'Apple', 61999),
  live('iPhone 15 Silicone Case with MagSafe', 'Spigen', 899),
  live('Tempered Glass for iPhone 15', 'Generic', 199),
  live('Nokia 105 Classic Keypad Phone Dual SIM', 'Nokia', 1299),
  live('JioBharat V3 4G Keypad Phone', 'Jio', 1099),
  live('Redmi 13C 4GB RAM 128GB', 'Xiaomi', 7499),
  live('Samsung Galaxy M35 5G 6GB RAM 128GB', 'Samsung', 14999),
  live('Noise ColorFit Pro 5 Smart Watch', 'Noise', 3499),
  live('Smart Watch Strap 22mm Silicone', 'Generic', 299),
  live('Logitech M331 Silent Wireless Mouse', 'Logitech', 899),
  live('Mouse Pad XL Gaming', 'Cosmic Byte', 349),
  live('Samsung 43 inch Crystal 4K Smart TV', 'Samsung', 28990),
  live('TV Wall Mount Stand 32-55 inch', 'Generic', 499),
  live('Dining Table 6 Seater with 4 Chairs', 'Home', 18999),
];
const products = rows.map((r) => r.p);
const offers = rows.map((r) => r.o);
const search = (q: string) => resolveSearchDecision({ products, offers, rawQuery: q, now });
const first = (q: string) => search(q).groups[0]?.items[0]?.p.name ?? '(none)';
const names = (q: string) => search(q).groups.flatMap((g) => g.items.map((i) => i.p.name));

describe('H1 categories a live import assigns (no hand-set fixture categories)', () => {
  for (const t of [
    'Nokia 105 Classic Keypad Phone Dual SIM',
    'JioBharat V3 4G Keypad Phone',
    'Lava A1 Josh Dual SIM Keypad Mobile',
    'itel it2163 Feature Phone',
    'Sony Xperia 1 VI 5G (12GB RAM, 256GB Storage)',
  ])
    it(`RED keypad/feature/Xperia phone is a phone: ${t}`, () =>
      expect(categoryFor(t, {})).toBe('phones'));
  it('RED a TV is not "other" (add a TV category or file under monitors)', () =>
    expect(categoryFor('Samsung 43 inch Crystal 4K Smart TV', {}) === 'other').toBe(false));
  it('RED a mini PC is a computer', () =>
    expect(categoryFor('Apple Mac mini M4 16GB 256GB', {})).toBe('computers'));
  it('GUARD Dell PowerEdge is a computer', () =>
    expect(categoryFor('Dell PowerEdge T160 Tower Server', {})).toBe('computers'));
});

describe('H2 a device query leads with the device, not its accessories', () => {
  it('RED "iphone 15" shows the iPhone first, not a ₹199 tempered glass', () =>
    expect(first('iphone 15')).toBe('Apple iPhone 15 (Black, 128 GB)'));
  it('RED "smart watch" shows the watch first, not a strap', () =>
    expect(first('smart watch')).toBe('Noise ColorFit Pro 5 Smart Watch'));
  it('RED "tv" shows the TV first, not a wall mount', () =>
    expect(first('tv')).toBe('Samsung 43 inch Crystal 4K Smart TV'));
  it('RED "mouse" never returns phone cases or tempered glass', () =>
    expect(names('mouse').some((x) => /case|tempered/i.test(x))).toBe(false));
});

describe("H3 sir's query on importer-assigned categories", () => {
  it('RED "phones under 2000" finds the ₹1,299 Nokia keypad phone', () =>
    expect(names('phones under 2000').includes('Nokia 105 Classic Keypad Phone Dual SIM')).toBe(
      true,
    ));
  it('RED "sony phones under 2000" leads with an in-budget phone', () => {
    const top = search('sony phones under 2000').groups[0]?.items[0];
    expect(top?.price?.paise ?? Infinity).toBeLessThanOrEqual(200000);
  });
  it('RED "samsung tv under 3000" never offers a Samsung phone', () =>
    expect(names('samsung tv under 3000').some((x) => /galaxy/i.test(x))).toBe(false));
  it('RED "table 4 by 6" does not list a table with no size under "measured sizes"', () =>
    expect(names('table 4 by 6').includes('Dining Table 6 Seater with 4 Chairs')).toBe(false));
});

describe('H4 entity resolution must NOT merge different phones', () => {
  const ex = (name: string, brand: string) =>
    ({ name, brand, category: 'phones', color: '', attributes: {} }) as Product;
  const c = (title: string) => ({ title, category: 'phones' as const, attributes: {} });
  const pairs: [string, string, string][] = [
    [
      'Samsung Galaxy S24 5G (Onyx Black, 256 GB)',
      'Samsung',
      'Samsung Galaxy S24+ 5G (Onyx Black, 256 GB)',
    ],
    [
      'MOTOROLA g37 (PANTONE Capri, 64 GB)',
      'Motorola',
      'MOTOROLA g37 power (PANTONE Capri, 64 GB)',
    ],
    [
      'MOTOROLA g06 (Pantone Tapestry, 64 GB)',
      'Motorola',
      'MOTOROLA g06 power (Pantone Tapestry, 64 GB)',
    ],
    [
      'Google Pixel 9 Pro (Obsidian, 256 GB)',
      'Google',
      'Google Pixel 9 Pro Fold (Obsidian, 256 GB)',
    ],
    [
      'OnePlus Nord CE4 (Dark Chrome, 128 GB)',
      'OnePlus',
      'OnePlus Nord CE4 Lite 5G (Dark Chrome, 128 GB)',
    ],
    ['iQOO Z9 5G (Graphene Blue, 128 GB)', 'iQOO', 'iQOO Z9 Lite 5G (Graphene Blue, 128 GB)'],
  ];
  for (const [a, brand, b] of pairs)
    it(`RED ${a}  ≠  ${b}`, () =>
      expect(matchCrossStoreProduct(ex(a, brand), c(b)).matched).toBe(false));
  const guards: [string, string, string][] = [
    [
      'Samsung Galaxy S24 5G (Onyx Black, 256 GB)',
      'Samsung',
      'Samsung Galaxy S24 Plus 5G (Onyx Black, 256 GB)',
    ],
    [
      'Redmi Note 13 Pro 5G (Arctic White, 256 GB)',
      'Xiaomi',
      'Redmi Note 13 Pro+ 5G (Arctic White, 256 GB)',
    ],
    ['Apple iPhone 15 (Black, 128 GB)', 'Apple', 'Apple iPhone 15 Plus (Black, 128 GB)'],
    [
      'Samsung Galaxy S24 FE 5G (Graphite, 128 GB)',
      'Samsung',
      'Samsung Galaxy S24 FE 5G (Graphite, 256 GB)',
    ],
  ];
  for (const [a, brand, b] of guards)
    it(`GUARD ${a}  ≠  ${b}`, () =>
      expect(matchCrossStoreProduct(ex(a, brand), c(b)).matched).toBe(false));
  it('GUARD genuine same phone across stores still merges (S24 FE Graphite 128 GB)', () =>
    expect(
      matchCrossStoreProduct(
        ex('Samsung Galaxy S24 FE 5G (Graphite, 128 GB)', 'Samsung'),
        c('Samsung Galaxy S24 FE 5G AI Smartphone (Graphite, 8GB RAM, 128GB Storage)'),
      ).matched,
    ).toBe(true));
  it('RED "Expandable upto 1TB" in a title is not the storage size', () =>
    expect(
      matchCrossStoreProduct(
        ex('Samsung Galaxy M35 5G (Moonlight Blue, 128 GB)', 'Samsung'),
        c('Samsung Galaxy M35 5G (Moonlight Blue, 6GB RAM, 128GB Storage) | Expandable upto 1TB'),
      ).matched,
    ).toBe(true));
});

describe('H5 price parser leftovers', () => {
  it('RED "earbuds max 1500" is a ₹1,500 budget', () =>
    expect(parseQueryIntent('earbuds max 1500').maxPaise ?? null).toBe(150000));
  it('GUARD "fridge 250 l under 25000" is ₹25,000 (250 l is litres)', () =>
    expect(parseQueryIntent('fridge 250 l under 25000').maxPaise).toBe(2500000));
  it('GUARD "power bank 20000 mah" has no budget', () =>
    expect(parseQueryIntent('power bank 20000 mah').maxPaise ?? null).toBeNull());
});
