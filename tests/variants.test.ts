import { describe, expect, it } from 'vitest';
import type { Offer, Product } from '../packages/domain/index';
import { modelKey, modelQuestion, narrowing, variantGroups } from '../packages/domain/variants';
import { kindOf, relatedTo } from '../packages/domain/related';

const NOW = Date.UTC(2026, 11, 30);
const thing = (id: string, name: string, more: Partial<Product> = {}): Product => ({
  id,
  name,
  slug: id,
  brand: name.split(' ')[0],
  color: 'Not supplied',
  accent: '#000',
  category: 'phones',
  subtitle: '',
  basePrice: 0,
  attributes: {},
  imageUrl: 'https://img.example/x.jpg',
  ...more,
});
const offer = (productId: string, rupees: number, more: Partial<Offer> = {}): Offer => ({
  id: `o-${productId}`,
  productId,
  store: 'Flipkart',
  seller: 'x',
  itemPrice: rupees * 100,
  shipping: 0,
  charges: 0,
  discount: 0,
  currency: 'INR',
  stock: true,
  accepted: true,
  condition: 'new',
  context: '',
  observedAt: NOW - 3_600_000,
  validUntil: NOW + 86_400_000,
  historyAllowed: true,
  alertsAllowed: true,
  displayAllowed: true,
  ...more,
});
const labels = (g: ReturnType<typeof variantGroups>, name: string) =>
  g.find((x) => x.name === name)?.options.map((o) => o.label);

describe('choose the version of a product', () => {
  const mine = thing('a', 'Apple iPhone 15 (Blue, 128 GB)');
  const all = [
    mine,
    thing('b', 'Apple iPhone 15 (Blue, 256 GB)'),
    thing('c', 'Apple iPhone 15 256 GB Green'),
    thing('d', 'Apple iPhone 15 (Black, 128 GB)'),
    thing('e', 'Apple iPhone 15 Plus (Pink, 512 GB)'),
    thing('f', 'Apple iPhone 15 (Yellow, 512 GB) (Refurbished)'),
  ];
  const offers = [offer('a', 59900), offer('b', 69900), offer('c', 64900), offer('d', 58900), offer('e', 90000), offer('f', 40000)];
  const groups = variantGroups(mine, all, offers, NOW);

  it('lists storage and colour of this model only, never a sister model or a used one', () => {
    expect(labels(groups, 'Storage')).toEqual(['128 GB', '256 GB']);
    expect(labels(groups, 'Colour')).toEqual(['Black', 'Blue', 'Green']);
  });
  it('changes only what was asked: 256 GB stays blue although green is cheaper', () => {
    const big = groups.find((g) => g.name === 'Storage')!.options[1];
    expect(big.slug).toBe('b');
    expect(big.price?.paise).toBe(6990000);
  });
  it('marks the version on the page', () => {
    expect(groups.flatMap((g) => g.options.filter((o) => o.current).map((o) => o.label))).toEqual(['128 GB', 'Blue']);
  });
  it('one version alone gives nothing to choose', () => {
    expect(variantGroups(mine, [mine], offers, NOW)).toEqual([]);
  });
  it('a listing without the RAM belongs to the one version with this storage', () => {
    const p = [
      thing('1', 'OnePlus Nord 6 5G (Mint, 12GB RAM, 256GB Storage)'),
      thing('2', 'OnePlus Nord 6 5G 256 GB, Pitch Black'),
      thing('3', 'OnePlus Nord 6 5G (Mint, 8GB RAM, 128GB Storage)'),
    ];
    expect(labels(variantGroups(p[0], p, [], NOW), 'Storage')).toEqual(['8 GB + 128 GB', '12 GB + 256 GB']);
  });
  it('sizes: millilitres, inches; three tubes are no size', () => {
    const wash = (id: string, name: string) => thing(id, name, { category: 'personal-care' });
    const w = [
      wash('1', 'Himalaya Purifying Neem Face Wash 100 ml'),
      wash('2', 'Himalaya Purifying Neem Face Wash (200ml)'),
      wash('3', 'Himalaya Purifying Neem Face Wash 100ml (Pack of 3)'),
    ];
    expect(labels(variantGroups(w[0], w, [], NOW), 'Size')).toEqual(['100 ml', '200 ml']);
    const pad = (id: string, name: string) => thing(id, name, { category: 'tablets' });
    const t = [pad('1', 'Apple iPad Air (M2) 128 GB 11.0 Inch'), pad('2', 'Apple iPad Air (M2) 128 GB 13.0 Inch')];
    expect(labels(variantGroups(t[0], t, [], NOW), 'Size')).toEqual(['11 inches', '13 inches']);
  });
  it('two names of one colour are one choice', () => {
    const iron = (id: string, name: string) => thing(id, name, { category: 'appliances', brand: 'Bajaj' });
    const i = [
      iron('1', 'Bajaj Majesty DX 11 1000 W Dry Iron (Blue/White)'),
      iron('2', 'Bajaj Majesty DX 11 1000 W Dry Iron (White and Blue)'),
      iron('3', 'Bajaj Majesty DX 11 1000 W Dry Iron (Navy Blue)'),
    ];
    expect(labels(variantGroups(i[0], i, [], NOW), 'Colour')).toEqual(['Blue and White', 'Navy Blue']);
  });
  it('a bare kind of thing is no model', () => {
    expect(modelKey(thing('1', 'Black Shirt', { category: 'fashion', brand: 'Unknown brand' }))).toBeNull();
  });
  it('asks the shops for the model without its version', () => {
    expect(modelQuestion(mine)).toBe('Apple iPhone 15');
    expect(modelQuestion(thing('x', 'Samsung Galaxy S25 5G Snapdragon (Mint, 256 GB)'))).toContain('Samsung Galaxy S25');
  });
});

describe('narrow down a page of results', () => {
  const found = [
    thing('a', 'Apple iPhone 15 (Blue, 128 GB)'),
    thing('b', 'Apple iPhone 15 (Black, 256 GB)'),
    thing('c', 'Apple iPhone 15 (Green, 128 GB)'),
  ];
  it('offers the versions as the next question', () => {
    const [storage, colour] = narrowing('iphone 15', found);
    expect(storage.options.map((o) => o.ask)).toEqual(['iphone 15 128 GB', 'iphone 15 256 GB']);
    expect(colour.options).toHaveLength(3);
  });
  it('stays silent for a mixed page', () => {
    expect(narrowing('phone', [...found.slice(0, 1), thing('x', 'Vivo T4 5G (Blue, 128 GB)'), thing('y', 'Redmi 15 (Blue, 128 GB)')])).toEqual([]);
  });
});

describe('people also look at', () => {
  const phone = thing('a', 'Apple iPhone 15 (Blue, 128 GB)');
  const others = [
    thing('b', 'Apple iPhone 15 (Black, 128 GB)'),
    thing('c', 'Samsung Galaxy S25 5G (Mint, 128 GB)'),
    thing('d', 'Google Pixel 10 (Black, 128 GB)'),
    thing('e', 'Redmi 15C (Black, 64 GB)'),
  ];
  const offers = [offer('b', 58900), offer('c', 62000), offer('d', 70000), offer('e', 8000)];
  it('other models near the price, nearest first, never the same model or another world', () => {
    expect(relatedTo(phone, 5990000, others, offers, 8, NOW).map((r) => r.id)).toEqual(['c', 'd']);
  });
  it('knows the kind of a thing from the end of its name', () => {
    expect(kindOf(thing('1', 'Bajaj Majesty DX 11 1000 W Dry Iron (Blue)', { category: 'appliances' }))).toBe('dry iron');
    expect(kindOf(phone)).toBe('');
  });
});
