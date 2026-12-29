// The numbers are real listings from the catalogue, 18 Nov to 28 Dec 2026.
import { describe, expect, it } from 'vitest';
import type { Offer, Product } from '../packages/domain/index';
import { familyKey, familyListings, oddPrices } from '../packages/domain/model-family';
import { resolveSearchDecision } from '../packages/domain/relaxation';
import { matchesQuery } from '../packages/domain/search';
import { tidyName } from '../packages/domain/tidy';
import { categoryFor, hasPositiveCategoryEvidence } from '../packages/matching/index';

const NOW = Date.parse('2026-12-29T22:52:00+05:30');
const product = (id: string, name: string, category: Product['category'] = 'phones'): Product => ({
  id,
  slug: id,
  name,
  brand: name.split(' ')[0],
  category,
  color: '',
  subtitle: '',
  description: '',
  attributes: {},
  basePrice: 0,
  accent: '#000',
});
const offer = (productId: string, store: Offer['store'], rupees: number, day = '12-18'): Offer => {
  const observedAt = Date.parse(`2026-${day}T12:00:00+05:30`);
  return {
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
    observedAt,
    validUntil: observedAt + 86_400_000,
    historyAllowed: true,
    alertsAllowed: true,
    displayAllowed: true,
    seller: store,
    context: '',
  };
};
const ultra: [string, string, Offer['store'], number][] = [
  ['a1', 'Samsung Galaxy S25 Ultra 5G AI Smartphone (Titanium Gray, 12GB RAM, 256GB Storage)', 'Amazon', 104_999],
  ['a2', 'Samsung Galaxy S25 Ultra 5G AI Smartphone (Titanium Black, 12GB RAM, 256GB Storage)', 'Amazon', 104_999],
  ['f1', 'Samsung Galaxy S25 Ultra 5G (Titanium Jetblack, 256 GB) (12 GB RAM)', 'Flipkart', 90_999],
  ['f2', 'Samsung Galaxy S25 Ultra 5G (256 GB Storage, 12 GB RAM)', 'Flipkart', 88_599],
  ['f3', 'Samsung Galaxy S25 Ultra 5G (256 GB Storage, 12 GB RAM)', 'Flipkart', 50_999],
  ['f4', 'Samsung Galaxy S25 Ultra 5G (256 GB Storage, 12 GB RAM)', 'Flipkart', 48_999],
  ['f5', 'Samsung Galaxy S25 Ultra 5G (512 GB Storage, 12 GB RAM)', 'Flipkart', 109_999],
];
const products = ultra.map(([id, name]) => product(id, name));
const offers = ultra.map(([id, , store, rupees]) => offer(id, store, rupees));

describe('one model, many listings', () => {
  it('knows the same phone and memory in any colour and wording', () => {
    const keys = new Set(products.slice(0, 6).map(familyKey));
    expect(keys.size).toBe(1);
    expect(familyKey(products[6])).not.toBe(familyKey(products[0]));
    expect(familyKey(product('x', 'Samsung S25 Ultra (Titanium Silverblue, 256 GB) (12 GB RAM)'))).toBe(
      familyKey(products[0]),
    );
  });
  it('knows a maker’s code, and refuses a bundle of two', () => {
    const calc = (id: string, name: string) => familyKey(product(id, name, 'stationery'));
    const es = calc('c1', 'Casio FX-991ES Plus Blue 2nd Gen Non-Programmable Scientific Calculator');
    expect(es).toBe(calc('c2', 'CASIO FX-991ES Plus-2nd Edition Scientific Calculator'));
    expect(es).not.toBe(calc('c3', 'CASIO FX-991MS Scientific Calculator (12 Digit)'));
    expect(calc('c4', 'Casio FX-991ES Plus & FX-100MS 2nd Gen Scientific Calculators')).toBeNull();
    const sony = (n: string) => familyKey(product('s', n, 'audio'));
    expect(sony('Sony WH-1000XM5 Wireless Headphones (Black)')).toBe(
      sony('SONY WH-1000XM5 with 30Hrs Battery, Bluetooth 5.2'),
    );
    expect(sony('Generic Earbuds with 48Hrs Playtime, IPX5')).toBeNull();
  });
  it('finds the lowest believable price per store and names the odd ones', () => {
    const f = familyListings(products[0], products, offers, NOW)!;
    expect(f.best).toMatchObject({ price: { paise: 8_859_900, store: 'Flipkart' } });
    expect(f.stores.map((s) => [s.price.store, s.price.paise / 100])).toEqual([
      ['Flipkart', 88_599],
      ['Amazon', 104_999],
    ]);
    expect(f.odd.map((o) => o.product.id).sort()).toEqual(['f3', 'f4']);
  });
});

describe('a price far below its siblings', () => {
  it('is odd at ₹50,999 and at ₹48,999, and nothing else is', () => {
    const odd = oddPrices(products.map((p, i) => ({ p, paise: ultra[i][3] * 100 })));
    expect([...odd.keys()].sort()).toEqual(['f3', 'f4']);
  });
  it('needs two others that agree with each other', () => {
    expect(
      oddPrices([
        { p: products[0], paise: 10_499_900 },
        { p: products[4], paise: 5_099_900 },
      ]).size,
    ).toBe(0);
  });
  it('is noticed when only sold-out siblings and a budget are left to prove it', () => {
    const soldOut = offers.map((o) => (o.itemPrice > 6_000_000 ? { ...o, stock: false } : o));
    const d = resolveSearchDecision({
      products,
      offers: soldOut,
      rawQuery: 'phone under 60000',
      now: NOW,
    });
    for (const item of d.groups.flatMap((g) => g.items)) expect(item.odd, item.p.id).toBe(true);
    expect(d.topPicks).toEqual([]);
  });
  it('never becomes the lowest price of a search', () => {
    const d = resolveSearchDecision({
      products,
      offers,
      rawQuery: 'samsung galaxy s25 ultra',
      now: NOW,
    });
    const lowest = d.topPicks.find((t) => t.slot === 'lowest-price') ?? d.topPicks[0];
    expect(lowest.price.paise).toBe(8_859_900);
    const last = d.groups[0].items.slice(-2).map((i) => i.p.id);
    expect(last.sort()).toEqual(['f3', 'f4']);
  });
});

describe('what a student would type', () => {
  it('finds every fx-991 without its letters', () => {
    for (const name of [
      'Casio FX-991ES Plus Blue 2nd Gen Scientific Calculator',
      'CASIO FX-991CW fx-991CW Scientific Calculator (12 Digit)',
      'CASIO FX-991MS Scientific Calculator',
    ])
      for (const q of ['casio fx-991', 'casio fx 991', 'casio fx991'])
        expect(matchesQuery(product('c', name, 'stationery'), q), `${q} · ${name}`).toBe(true);
  });
  it('keeps other numbers apart', () => {
    const p = product('p', 'Samsung Galaxy S25 FE 5G');
    expect(matchesQuery(p, 'galaxy s2')).toBe(false);
    expect(matchesQuery(product('c', 'Casio FX-9910 Calculator', 'stationery'), 'fx-991')).toBe(false);
  });
});

describe('names and kinds', () => {
  it('knows the Galaxy without its family name', () => {
    expect(categoryFor('Samsung S25 Ultra (Titanium Silverblue, 256 GB) (12 GB RAM)', {})).toBe(
      'phones',
    );
    expect(categoryFor('DIZORO Samsung S25 Ultra Case, Compatible with Mag Safe', {})).toBe(
      'accessories',
    );
  });
  it.each([
    ['Samsung Galaxy S25 Ultra 5G (256 GB Storage, 12 GB RAM) Online at Best Price On Flipkart.com', 'Samsung Galaxy S25 Ultra 5G (256 GB Storage, 12 GB RAM)'],
    ['Samsung Galaxy S25 Ultra 5G (Titanium Jetblack, 256 GB) (12 GB RA... more', 'Samsung Galaxy S25 Ultra 5G (Titanium Jetblack, 256 GB)'],
    ['Flipkart.com | CASIO FX-991ES Plus-2nd Edition Scientific Calculator', 'CASIO FX-991ES Plus-2nd Edition Scientific Calculator'],
  ])('%s', (raw, clean) => {
    expect(tidyName(raw)).toBe(clean);
  });
  it.each([
    'Gooyo GY-2020A Educational Learning Laptop with LED Screen',
    'NCS Intel Core i7 - 6700 - ThinkCentre Micro PC',
  ])('%s is no laptop', (name) => {
    expect(hasPositiveCategoryEvidence({ name, category: 'laptops' }, 'laptops')).toBe(false);
  });
});
