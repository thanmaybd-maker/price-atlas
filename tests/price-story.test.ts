import { describe, expect, it } from 'vitest';
import { backtestTarget, suggestTarget } from '../packages/domain/target-backtest';
import { shortName, variantFacts } from '../packages/domain/display-name';
import { priceStory } from '../packages/domain/price-story';
import type { Offer, Product } from '../packages/domain/index';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 29, 12);
const seen = (daysAgo: number, rupees: number, extra: Partial<Offer> = {}): Offer => ({
  id: `o-${daysAgo}-${rupees}-${extra.store ?? 'Amazon'}-${extra.productId ?? 'p'}`,
  productId: 'p',
  store: 'Amazon',
  itemPrice: rupees * 100,
  shipping: 0,
  charges: 0,
  discount: 0,
  currency: 'INR',
  stock: true,
  accepted: true,
  condition: 'new',
  observedAt: NOW - daysAgo * DAY,
  validUntil: NOW - daysAgo * DAY + 3_600_000,
  historyAllowed: true,
  alertsAllowed: true,
  displayAllowed: true,
  seller: '',
  context: '',
  ...extra,
});
const rule = (rupees: number) => ({
  productId: 'p',
  target: rupees * 100,
  basis: 'item' as const,
  store: 'all' as const,
});

describe('a target replayed over recorded checks', () => {
  const line = [
    seen(20, 100),
    seen(18, 90),
    seen(16, 90),
    seen(14, 105),
    seen(12, 104),
    seen(8, 88),
    seen(2, 101),
  ];
  it('alerts once per drop and again after the price came back up', () => {
    const r = backtestTarget(line, rule(92));
    expect(r.alerts.map((a) => a.paise)).toEqual([9000, 8800]);
    expect(r.checks).toBe(7);
  });
  it('does not repeat itself while the price stays low', () => {
    expect(backtestTarget(line, rule(200)).alerts).toHaveLength(1);
  });
  it('needs two checks above the target before it arms again', () => {
    const r = backtestTarget([seen(9, 90), seen(7, 110), seen(5, 90)], rule(92));
    expect(r.alerts).toHaveLength(1);
  });
  it('never counts sold-out or rejected checks', () => {
    const r = backtestTarget(
      [seen(9, 50, { stock: false }), seen(7, 60, { accepted: false })],
      rule(92),
    );
    expect(r.alerts).toEqual([]);
  });
  it('watches only the chosen store', () => {
    const both = [seen(9, 90), seen(7, 80, { store: 'Flipkart' })];
    const r = backtestTarget(both, { ...rule(85), store: 'Amazon' });
    expect(r.alerts).toEqual([]);
  });
  it('answers without any history', () => {
    expect(backtestTarget([], rule(92))).toEqual({ alerts: [], checks: 0, from: null, to: null });
  });
  it('suggests a round price between the low and today', () => {
    expect(suggestTarget([seen(9, 94999), seen(2, 104999)], 10_499_900)).toBe(10_000_000);
    expect(suggestTarget([], 100_000)).toBe(90_000);
    expect(suggestTarget([], null)).toBeNull();
  });
});

describe('names people can read', () => {
  it.each([
    [
      'Samsung Galaxy S25 Ultra 5G AI Smartphone (Titanium Silverblue, 12GB RAM, 256GB Storage), 200MP Camera',
      'Samsung Galaxy S25 Ultra 5G',
    ],
    [
      'Apple iPhone 16 128 GB: 5G Mobile Phone with Camera Control, A18 Chip',
      'Apple iPhone 16 128 GB',
    ],
    [
      'Sony WH-1000XM5 Best Active Noise Cancelling Wireless Bluetooth Over Ear Headphones with Mic',
      'Sony WH-1000XM5 Active Noise Cancelling Wireless',
    ],
    [
      'ASUS ExpertBook P1 Intel Core 3 100U - (8 GB/512 GB SSD/Windows 11 Home)',
      'ASUS ExpertBook P1 Intel Core 3 100U',
    ],
    ['CASIO FX-991MS Scientific Scientific Calculator (12 Digit)', 'CASIO FX-991MS Scientific Calculator'],
    ['OnePlus Nord 6', 'OnePlus Nord 6'],
    ['Nothing Phone (4a) (Black, 256 GB) (8 GB RAM)', 'Nothing Phone 4a'],
    ['Samsung S25 Ultra 5G (256 GB Storage, 12 GB RAM)', 'Samsung Galaxy S25 Ultra 5G'],
  ])('%s', (long, short) => expect(shortName(long)).toBe(short));
  it('keeps what sets the variant apart', () => {
    expect(
      variantFacts({
        name: 'Samsung Galaxy S25 Ultra 5G AI Smartphone (Titanium Silverblue, 12GB RAM, 256GB Storage)',
        attributes: {},
        category: 'phones',
        color: 'Not supplied',
      }),
    ).toEqual(['256 GB', '12 GB RAM', 'Titanium Silverblue']);
  });
  it('writes the memory of a keypad phone in MB', () => {
    expect(
      variantFacts({
        name: 'Nokia 105 (32 MB RAM, 32 MB Storage)',
        attributes: {},
        category: 'phones',
        color: '',
      })[0],
    ).toBe('32 MB');
  });
});

describe('the story of the home page', () => {
  const phone = (id: string, name: string): Product => ({
    id,
    slug: id,
    name,
    brand: 'Samsung',
    category: 'phones',
    subtitle: '',
    description: '',
    color: '',
    accent: '',
    attributes: {},
  });
  const products = [
    phone('p', 'Samsung Galaxy S25 5G (Navy, 128 GB) (12 GB RAM)'),
    phone('q', 'Samsung Galaxy S25 5G (Mint, 128 GB) (12 GB RAM)'),
  ];
  const history = Array.from({ length: 12 }, (_, i) => seen(i * 2, i === 5 ? 57848 : 76999));
  const story = priceStory({
    products,
    offers: [
      seen(1, 76999, { store: 'Reliance Digital' }),
      seen(1, 57999, { productId: 'q', store: 'Flipkart' }),
    ],
    history,
    takenAt: NOW,
  });
  it('finds the valley', () => {
    expect(story.relief).toHaveLength(1);
    expect(story.relief[0].low).toBe(5_784_800);
    expect(story.relief[0].lowDay).toBe(12);
    expect(story.relief[0].nowDay).toBe(story.dayCount - 1);
  });
  it('measures the gap between two stores', () => {
    expect(story.gaps[0].gapPaise).toBe(1_900_000);
    expect(story.gaps[0].stores.map((s) => s.store)).toEqual(['Flipkart', 'Reliance Digital']);
    expect(story.gaps[0].name).toBe('Samsung Galaxy S25 5G');
  });
});
