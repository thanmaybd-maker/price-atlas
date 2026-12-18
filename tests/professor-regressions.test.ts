// Professor & peer-review regression gates (4 Dec 2026 review).
// Combines Claude's 29 Appendix A gates + counterexample gates C1, C2, C4, C5, and P0.5.
import { describe, expect, it } from 'vitest';
import type { Offer, Product } from '../packages/domain/index';
import { matchesQuery } from '../packages/domain/search';
import { applyIntent, nearMisses, parseQueryIntent } from '../packages/domain/query-intent';
import { discoveryConflict } from '../packages/domain/discovery-guard';
import { buildNearestQuery, findNearestProducts } from '../packages/domain/nearest';
import { categoryFor } from '../packages/matching/index';
import { parseDimensions } from '../packages/domain/dimensions';

const P = (name: string, subtitle = '', attributes: Record<string, string> = {}) => ({
  name,
  brand: '',
  subtitle,
  attributes,
});
const now = Date.now();
let n = 0;
function row(name: string, brand: string, category: Product['category'], rupees: number) {
  const id = `fx${++n}`;
  const p = {
    id,
    slug: id,
    name,
    brand,
    category,
    color: '',
    subtitle: '',
    description: '',
    attributes: {},
    basePrice: rupees * 100,
    accent: '#000',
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
const fixture = [
  row('Nokia 105 Classic Keypad Phone Dual SIM', 'Nokia', 'phones', 1299),
  row('itel Ace 2 Keypad Mobile Phone', 'itel', 'phones', 899),
  row('Lava A1 Josh Feature Phone', 'Lava', 'phones', 1049),
  row('Sony Xperia 1 VI 5G 12GB RAM 256GB', 'Sony', 'phones', 119990),
  row('Sony WH-CH520 Wireless Bluetooth Headphones', 'Sony', 'audio', 2989),
  row('Sony Xperia Phone Case', 'Sony', 'accessories', 499),
];
const products = fixture.map((r) => r.p);
const offers = fixture.map((r) => r.o);

describe('tokenizer: whole words, not substrings', () => {
  it('RED T1 baby bed is not a "table 4 by 6"', () =>
    expect(matchesQuery(P('Portable Baby Bed 4 in 1 with 6 Toys'), 'table 4 by 6')).toBe(false));
  it('RED T2 tablet is not a table', () =>
    expect(matchesQuery(P('Samsung Galaxy Tablet 4 6'), 'table 4 6')).toBe(false));
  it('RED T7 "open box" does not contain the word "pen"', () =>
    expect(matchesQuery(P('Open Box Earphone'), 'pen')).toBe(false));
  it('RED T8 "ai" must be a whole word (not "details", "air", "chair")', () =>
    expect(matchesQuery(P('42U Server Rack Cabinet with Air Vents'), 'ai server')).toBe(false));
  it('RED T8b boilerplate subtitle must not satisfy query words', () =>
    expect(
      matchesQuery(P('Raise 1U DVR Cabinet', 'Amazon listing · variant details from source'), 'ai'),
    ).toBe(false));
  it('RED T10 headphones are not phones', () =>
    expect(matchesQuery(P('Sony WH-CH520 Wireless Bluetooth Headphones'), 'phone')).toBe(false));
  it('GUARD T3 table fan stays out of "table 4 by 6"', () =>
    expect(matchesQuery(P('Usha Table Fan 4 Blade 6 inch'), 'table 4 by 6')).toBe(false));
  it('GUARD T6 joined brand names still match ("firebolt" -> "Fire-Boltt")', () =>
    expect(matchesQuery(P('Fire-Boltt Ninja Smartwatch'), 'firebolt watch')).toBe(true));
  it('GUARD T9 plain model words still match', () =>
    expect(matchesQuery(P('boAt Airdopes 141 Earbud'), 'airdopes')).toBe(true));
});

describe('dimensions: "4 by 6", "4 into 6", "4x6", "48 x 72 in"', () => {
  it('RED T4 a 4x6 ft table matches "table 4 by 6"', () =>
    expect(matchesQuery(P('Wooden Dining Table 4x6 ft'), 'table 4 by 6')).toBe(true));
  it('RED T5 a 48 x 72 inch table matches "table 4 by 6" (4 ft = 48 in, 6 ft = 72 in)', () =>
    expect(matchesQuery(P('Dining Table 48 x 72 inch'), 'table 4 by 6')).toBe(true));
  it('RED T5b "4 into 6" means the same as "4 by 6"', () =>
    expect(matchesQuery(P('Wooden Dining Table 4x6 ft'), 'table 4 into 6')).toBe(true));
  it('RED D1 live discovery keeps a real 4x6 ft table', () =>
    expect(discoveryConflict('Dining Table 4x6 ft Teak', 'table 4 by 6')).toBe(false));
  it('RED D2 live discovery keeps a real 48 x 72 inch table', () =>
    expect(discoveryConflict('Wooden Dining Table 48 x 72 inch', 'table 4 by 6')).toBe(false));
  it('GUARD D3 a different storage variant is still rejected', () =>
    expect(discoveryConflict('Samsung Galaxy S24 256GB', 'samsung galaxy s24 128gb')).toBe(true));
  it('C4 noun-aware unit inference & package dimension exclusion', () => {
    expect(parseDimensions('photo frame 4 by 6')?.unit).toBe('in');
    expect(parseDimensions('table 4 by 6')?.unit).toBe('ft');
    expect(parseDimensions('Study Table (Package Dimensions: 4 x 6 ft)')).toBeNull();
  });
});

describe('price parser: specs and model numbers are not budgets', () => {
  it('RED N1 "pro max 256 gb" is not a ₹256 budget', () =>
    expect(parseQueryIntent('iphone 15 pro max 256 gb').maxPaise ?? null).toBeNull());
  it('RED N1b "pro max 1 tb" is not a ₹1 budget', () =>
    expect(parseQueryIntent('iphone 16 pro max 1 tb').maxPaise ?? null).toBeNull());
  it('RED N2 "above 55 inch" is not a ₹55 minimum', () =>
    expect(parseQueryIntent('sony tv above 55 inch').minPaise ?? null).toBeNull());
  it('RED N3 "up to 30 hours" is not a ₹30 budget', () =>
    expect(parseQueryIntent('earbuds up to 30 hours').maxPaise ?? null).toBeNull());
  it('RED N3b "less than 1 kg" is not a ₹1 budget', () =>
    expect(parseQueryIntent('laptop less than 1 kg').maxPaise ?? null).toBeNull());
  it('C1 bare model numbers after max ("pro max 256", "air max 270") are not budgets', () => {
    expect(parseQueryIntent('iphone 15 pro max 256').maxPaise ?? null).toBeNull();
    expect(parseQueryIntent('nike air max 270').maxPaise ?? null).toBeNull();
    expect(parseQueryIntent('redmi note 13 pro max 512').maxPaise ?? null).toBeNull();
    expect(parseQueryIntent('iphone 16 pro max 2024').maxPaise ?? null).toBeNull();
  });
  it('C2 single-letter "l" after capacity is liters, not lakhs', () => {
    expect(parseQueryIntent('kettle up to 1.5 l').maxPaise ?? null).toBeNull();
    expect(parseQueryIntent('water bottle under 2 l').maxPaise ?? null).toBeNull();
    expect(parseQueryIntent('air fryer under 5 l').maxPaise ?? null).toBeNull();
    expect(parseQueryIntent('laptop under ₹1.5l').maxPaise).toBe(15000000);
  });
  it('GUARD N5 "under 2000" is still ₹2,000', () =>
    expect(parseQueryIntent('phone under 2000').maxPaise).toBe(200000));
  it('GUARD N6 "under 1 lakh" is still ₹1,00,000', () =>
    expect(parseQueryIntent('laptop under 1 lakh').maxPaise).toBe(10000000));
});

describe('ranking words are intent, not product words', () => {
  for (const q of [
    'cheapest phone under 2000',
    'lowest price phone under 2000',
    'top phones under 2000',
  ])
    it(`RED N4 "${q}" leaves no ranking word in text`, () =>
      expect(parseQueryIntent(q).text).toBe(''));
  it('RED N4b "cheapest phone under 2000" finds the phones under ₹2,000', () =>
    expect(
      applyIntent(products, offers, parseQueryIntent('cheapest phone under 2000'), matchesQuery)
        .length,
    ).toBe(3));
});

describe('never dead-end: keep category + budget before brand & block accessory bleed', () => {
  it('RED R1 "Sony phones under 2000" leads with an in-budget phone', () => {
    const intent = parseQueryIntent('Sony phones under 2000');
    const near = nearMisses(products, offers, intent, matchesQuery);
    expect(near[0]?.price?.paise ?? Infinity).toBeLessThanOrEqual(200000);
  });
  it('RED R2 nearest list for "Sony phones under 2000" leads with an in-budget phone', () => {
    const { items } = findNearestProducts(products, offers, 'Sony phones under 2000');
    expect(items[0]?.price?.paise ?? Infinity).toBeLessThanOrEqual(200000);
  });
  it('RED R3 + C5 "sony phones" never returns Sony headphones or phone cases as phones', () => {
    const rows = applyIntent(products, offers, parseQueryIntent('sony phones'), matchesQuery);
    expect(rows.filter((r) => r.p.category === 'audio').length).toBe(0);
    expect(rows.filter((r) => r.p.category === 'accessories').length).toBe(0);
  });
});

describe('categories P0.5: furniture and computers vs enclosures', () => {
  it('classifies servers/workstations as computers, tables as furniture, and racks as accessories', () => {
    expect(categoryFor('Dell PowerEdge T160 Tower Server', {})).toBe('computers');
    expect(categoryFor('Wooden Dining Table 4x6 ft', {})).toBe('furniture');
    expect(categoryFor('1U CCTV DVR Rack Cabinet', {})).toBe('accessories');
    expect(categoryFor('42U Server Rack Cabinet with Air Vents', {})).toBe('accessories');
  });
});

describe('Round 2 regressions B7 & B9', () => {
  it('B9: ignores bare aspect ratios on smartphones/electronics without explicit dimension units', () => {
    expect(parseDimensions('iphone 15 4 by 6')).toBeNull();
  });

  it('B7: flags swapped RAM > storage even on phones under 128 GB', () => {
    expect(buildNearestQuery('phone 16gb ram 8gb storage').impossibleSpec).toBeTruthy();
  });
});
