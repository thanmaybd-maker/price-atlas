// HELD-OUT round-3 gates written by Claude on 5 Dec 2026, after Antigravity's round-2 fixes.
// Rules: never edit an expected value here to make it pass. Change the code.
// Categories come from categoryFor() exactly like a live import.
// `RED` = fails on the 5 Dec 00:40 code. `GUARD` = passes now and must keep passing.
import { describe, expect, it } from 'vitest';
import type { Offer, Product } from '../packages/domain/index';
import { categoryFor } from '../packages/matching/index';
import { matchCrossStoreProduct } from '../packages/matching/entity-resolution';
import { resolveSearchDecision } from '../packages/domain/relaxation';

const now = Date.now();
let n = 0;
function live(name: string, brand: string, rupees: number) {
  const id = `r3-${++n}`;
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
  live('Samsung Galaxy M35 5G 6GB RAM 128GB', 'Samsung', 14999),
  live('Samsung Galaxy M35 Back Cover', 'Generic', 249),
  live('Phone Holder for Car Dashboard', 'Portronics', 399),
  live('HP 15s Laptop Intel Core i5 16GB RAM 512GB SSD', 'HP', 52990),
  live('Laptop Stand Aluminium Adjustable', 'Portronics', 1299),
  live('Logitech M331 Silent Wireless Mouse', 'Logitech', 899),
  live('Mouse Pad XL Gaming', 'Cosmic Byte', 349),
  live('Samsung 43 inch Crystal 4K Smart TV', 'Samsung', 28990),
  live('TV Wall Mount Stand 32-55 inch', 'Generic', 499),
];
const products = rows.map((r) => r.p);
const offers = rows.map((r) => r.o);
const first = (q: string) =>
  resolveSearchDecision({ products, offers, rawQuery: q, now }).groups[0]?.items[0]?.p.name ??
  '(none)';

describe('R3-A accessory searches lead with the accessory asked for', () => {
  it('RED "laptop stand" shows the laptop stand, not a TV wall mount', () =>
    expect(first('laptop stand')).toBe('Laptop Stand Aluminium Adjustable'));
  it('RED "phone holder for car" shows the holder, not a phone', () =>
    expect(first('phone holder for car')).toBe('Phone Holder for Car Dashboard'));
  it('RED "mouse" shows a mouse before a mouse pad (head noun wins)', () =>
    expect(first('mouse')).toBe('Logitech M331 Silent Wireless Mouse'));
  it('GUARD "iphone 15 case" shows the case', () =>
    expect(first('iphone 15 case')).toBe('iPhone 15 Silicone Case with MagSafe'));
  it('GUARD "samsung m35 back cover" shows the cover', () =>
    expect(first('samsung m35 back cover')).toBe('Samsung Galaxy M35 Back Cover'));
  it('GUARD "mouse pad" shows the pad', () =>
    expect(first('mouse pad')).toBe('Mouse Pad XL Gaming'));
  it('GUARD "tv wall mount" shows the mount', () =>
    expect(first('tv wall mount')).toBe('TV Wall Mount Stand 32-55 inch'));
  it('GUARD "iphone 15" shows the phone', () =>
    expect(first('iphone 15')).toBe('Apple iPhone 15 (Black, 128 GB)'));
});

describe('R3-B categories', () => {
  const cases: [string, string][] = [
    ['TV Remote for Samsung Smart TV', 'accessories'],
    ['Phone Stand for Desk', 'accessories'],
    ['Mattress Protector Queen Waterproof', 'home-kitchen'],
    ['Bed Sheet Double Cotton', 'home-kitchen'],
  ];
  for (const [t, want] of cases)
    it(`RED ${t} -> ${want}`, () => expect(categoryFor(t, {})).toBe(want));
  it('GUARD Sony Bravia TV -> tvs', () =>
    expect(categoryFor('Sony Bravia 55 inch 4K Google TV', {})).toBe('tvs'));
  it('GUARD Xperia case -> accessories', () =>
    expect(categoryFor('Sony Xperia 1 VI Phone Case', {})).toBe('accessories'));
});

describe('R3-C entity resolution: same phone written two ways still merges', () => {
  const ex = (name: string, brand: string) =>
    ({ name, brand, category: 'phones', color: '', attributes: {} }) as Product;
  const c = (title: string) => ({ title, category: 'phones' as const, attributes: {} });
  it('RED "Pro+" and "Pro Plus" are the same Redmi Note 13', () =>
    expect(
      matchCrossStoreProduct(
        ex('Redmi Note 13 Pro+ 5G (Fusion Purple, 256 GB)', 'Xiaomi'),
        c('Redmi Note 13 Pro Plus 5G (Fusion Purple, 8GB RAM, 256GB Storage)'),
      ).matched,
    ).toBe(true));
  it('GUARD S24 Ultra never merges with S24', () =>
    expect(
      matchCrossStoreProduct(
        ex('Samsung Galaxy S24 Ultra 5G (Titanium Gray, 256 GB)', 'Samsung'),
        c('Samsung Galaxy S24 5G (Titanium Gray, 256 GB)'),
      ).matched,
    ).toBe(false));
  it('GUARD Z Fold6 never merges with Z Flip6', () =>
    expect(
      matchCrossStoreProduct(
        ex('Samsung Galaxy Z Fold6 (Silver Shadow, 256 GB)', 'Samsung'),
        c('Samsung Galaxy Z Flip6 (Silver Shadow, 256 GB)'),
      ).matched,
    ).toBe(false));
});
