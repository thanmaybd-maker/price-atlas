// Second product review (27 Dec 2026). Each case is the smallest failing example from the
// review plus a near neighbour that must keep passing. Case numbers match the review.
import { describe, expect, it } from 'vitest';
import type { Offer, Product, Rule } from '../packages/domain/index';
import { maxPaiseFromUrl } from '../packages/domain/budget-param';
import { optimizeBasket } from '../packages/domain/basket-optimizer';
import { findCompatibleAccessories } from '../packages/domain/compatibility';
import { landedCost } from '../packages/domain/landed-cost';
import { alertState, matchingRule } from '../packages/domain/offer-rules';
import { priceInsight } from '../packages/domain/price-insight';
import {
  applyIntent,
  matchesQueryText,
  parseQueryIntent,
  storeCounts,
} from '../packages/domain/query-intent';
import { buyNowOrWait, findCheaperEquivalents } from '../packages/domain/ranking';
import { resolveSearchDecision } from '../packages/domain/relaxation';
import { previewTarget } from '../packages/domain/target-status';
import { deliveryBreakEven } from '../packages/domain/break-even';
import { storeStatuses } from '../packages/domain/store-status';
import { unitPrice } from '../packages/domain/unit-price';

const NOW = Date.parse('2026-12-29T11:00:00+05:30');
const DAY = 86_400_000;

const product = (id: string, extra: Partial<Product> = {}): Product => ({
  id,
  slug: id,
  name: id,
  brand: 'Demo',
  category: 'accessories',
  color: '',
  subtitle: '',
  description: '',
  attributes: {},
  basePrice: 0,
  accent: '#000',
  ...extra,
});
const offer = (
  productId: string,
  store: Offer['store'],
  rupees: number,
  extra: Partial<Offer> = {},
): Offer => ({
  id: `${productId}-${store}-${rupees}`,
  productId,
  store,
  itemPrice: Math.round(rupees * 100),
  shipping: 0,
  charges: 0,
  discount: 0,
  currency: 'INR',
  stock: true,
  accepted: true,
  condition: 'new',
  observedAt: NOW - 60_000,
  validUntil: NOW + 3_600_000,
  historyAllowed: true,
  alertsAllowed: true,
  displayAllowed: true,
  seller: 'Seller',
  context: '',
  ...extra,
});
const rule = (extra: Partial<Rule> = {}): Rule => ({
  id: 'r1',
  productId: 'x',
  target: 95_000,
  operator: 'lte',
  basis: 'item',
  store: 'all',
  enabled: true,
  version: 3,
  episode: 8,
  activeEpisode: true,
  aboveCount: 0,
  lastTriggeredAt: NOW - 1000,
  ...extra,
});

describe('02 · an old delivery never stands in for the current alert', () => {
  const old = {
    productId: 'x',
    rule_id: 'r1',
    ruleVersion: 3,
    episode: 7,
    price: 95_000,
    state: 'delivered',
    created_at: NOW - DAY,
  };
  it('keeps episode 7 under earlier alerts while episode 8 is open', () => {
    const s = alertState(rule(), [old]);
    expect(s.current).toBeUndefined();
    expect(s.previous).toBe(old);
  });
  it('recognises the delivery of the open episode, in any order', () => {
    const now = { ...old, episode: 8, price: 94_000, created_at: NOW };
    expect(alertState(rule(), [old, now]).current).toBe(now);
    expect(alertState(rule(), [now, old]).current).toBe(now);
  });
  it('reports a pending or suppressed current alert as exactly that', () => {
    const pending = { ...old, episode: 8, state: 'pending', created_at: NOW };
    expect(alertState(rule(), [pending, old]).current?.state).toBe('pending');
  });
  it('has no current alert once the episode has closed', () => {
    const now = { ...old, episode: 8, created_at: NOW };
    expect(alertState(rule({ activeEpisode: false }), [now]).current).toBeUndefined();
  });
});

describe('05 · a new target never overwrites a different basis or store', () => {
  const rules = [
    rule({ id: 'a', store: 'Amazon', basis: 'delivered', enabled: false }),
    rule({ id: 'b', store: 'Croma', basis: 'item' }),
  ];
  it('matches only the same product, store and basis', () => {
    expect(matchingRule(rules, { productId: 'x', store: 'Amazon', basis: 'item' })).toBeUndefined();
    expect(matchingRule(rules, { productId: 'x', store: 'Amazon', basis: 'delivered' })?.id).toBe(
      'a',
    );
    expect(matchingRule(rules, { productId: 'y', store: 'Croma', basis: 'item' })).toBeUndefined();
  });
});

describe('09 · one public amount unit', () => {
  it('reads rupees from the address and converts once', () => {
    expect(maxPaiseFromUrl('40000')).toBe(4_000_000);
    expect(maxPaiseFromUrl('399.50')).toBe(39_950);
  });
  it('keeps absent, cleared and invalid apart', () => {
    expect(maxPaiseFromUrl('')).toBeUndefined();
    expect(maxPaiseFromUrl(undefined)).toBeUndefined();
    expect(maxPaiseFromUrl('0')).toBeNull();
    expect(maxPaiseFromUrl('-5')).toBeUndefined();
    expect(maxPaiseFromUrl('abc')).toBeUndefined();
  });
  it('gives the inclusive ₹40,000 set for the frozen fixture', () => {
    const rows = [399, 39_999, 40_000, 40_000.01].map((r, i) => ({
      p: product(`l${i}`, { name: `Laptop ${i}`, category: 'laptops' }),
      o: offer(`l${i}`, 'Amazon', r),
    }));
    const d = resolveSearchDecision({
      products: rows.map((r) => r.p),
      offers: rows.map((r) => r.o),
      rawQuery: 'laptop',
      maxPaiseOverride: maxPaiseFromUrl('40000'),
      now: NOW,
    });
    expect(d.tier).toBe('exact');
    expect(
      d.groups[0].items
        .map((i) => i.p.id)
        .slice(0, 3)
        .sort(),
    ).toEqual(['l0', 'l1', 'l2']);
    expect(d.groups[0].items.map((i) => i.p.id)).not.toContain('l3');
  });
});

describe('10 · a store count uses that store’s own price', () => {
  const p = product('one', { name: 'Exact Mouse' });
  const offers = [offer('one', 'Amazon', 900), offer('one', 'Croma', 1200)];
  const intent = { ...parseQueryIntent('exact mouse'), maxPaise: 100_000 };
  it('does not lend Amazon’s price to Croma', () => {
    const counts = storeCounts([p], offers, intent, matchesQueryText, { now: NOW });
    expect(counts.get('Amazon')).toEqual({ within: 1, listed: 1 });
    expect(counts.get('Croma')).toEqual({ within: 0, listed: 1 });
  });
  it('follows the delivered basis', () => {
    const counts = storeCounts(
      [p],
      [offer('one', 'Croma', 950, { shipping: 10_000 })],
      intent,
      matchesQueryText,
      { now: NOW, budgetBasis: 'delivered' },
    );
    expect(counts.get('Croma')).toEqual({ within: 0, listed: 1 });
  });
  it('agrees with what choosing the store shows', () => {
    const counts = storeCounts([p], offers, intent, matchesQueryText, { now: NOW });
    for (const store of ['Amazon', 'Croma'])
      expect(
        applyIntent([p], offers, intent, matchesQueryText, { store, now: NOW }),
      ).toHaveLength(counts.get(store)!.within);
  });
});

describe('13 · delivery charges survive without evidence that they are waived', () => {
  const items = [
    { productId: 'x', qty: 1 },
    { productId: 'y', qty: 1 },
  ];
  const products = [product('x'), product('y')];
  it('keeps a confirmed ₹60 order fee above ₹500 when the store publishes no waiver', () => {
    const r = optimizeBasket(
      items,
      products,
      [
        offer('x', 'MDComputers', 300, { shipping: 6000 }),
        offer('y', 'MDComputers', 250, { shipping: 6000 }),
      ],
      NOW,
    );
    expect(r.bestSingleStore?.totalKnownPaise).toBe(61_000);
  });
  it('shows a known subtotal and no saving when delivery is unknown', () => {
    const r = optimizeBasket(
      items,
      products,
      [
        offer('x', 'MDComputers', 300, { shipping: null }),
        offer('y', 'MDComputers', 250, { shipping: null }),
      ],
      NOW,
    );
    expect(r.bestSingleStore?.totalKnownPaise).toBe(55_000);
    expect(r.bestSingleStore?.hasUnknownShipping).toBe(true);
    expect(r.comparable).toBe(false);
    expect(r.savingsPaise).toBe(0);
    expect(r.explanation).toMatch(/delivery/i);
  });
  it('applies a published free-delivery rule to the whole cart', () => {
    const r = optimizeBasket(
      items,
      products,
      [
        offer('x', 'Flipkart', 300, { shipping: 4000 }),
        offer('y', 'Flipkart', 250, { shipping: 4000 }),
      ],
      NOW,
    );
    expect(r.bestSingleStore?.totalKnownPaise).toBe(55_000);
    expect(r.bestSingleStore?.hasEstimatedShipping).toBe(true);
  });
  it('adds both charges when two sellers ship separately', () => {
    const r = optimizeBasket(
      items,
      products,
      [
        offer('x', 'Meesho', 300, { shipping: 4000, seller: 'One' }),
        offer('y', 'Meesho', 250, { shipping: 6000, seller: 'Two' }),
      ],
      NOW,
    );
    expect(r.bestSingleStore?.totalKnownPaise).toBe(65_000);
  });
});

describe('14 · an incomplete basket says so', () => {
  it('counts from the requested lines, not from what resolved', () => {
    const r = optimizeBasket(
      ['x', 'y', 'z'].map((productId) => ({ productId, qty: 1 })),
      [product('x', { name: 'X' }), product('y', { name: 'Y' })],
      [
        offer('x', 'Amazon', 600),
        offer('y', 'Amazon', 700, { observedAt: NOW - 3 * DAY, validUntil: NOW - 2 * DAY }),
      ],
      NOW,
    );
    expect(r.requested).toBe(3);
    expect(r.confirmed).toBe(1);
    expect(r.requestLines.map((l) => l.status)).toEqual(['confirmed', 'dated', 'unknown_product']);
    expect(r.recommended).toBe('partial');
    expect(r.savingsPaise).toBe(0);
    expect(r.explanation).toContain('1 of 3');
  });
  it('still totals a fully confirmed basket', () => {
    const r = optimizeBasket(
      ['x', 'y'].map((productId) => ({ productId, qty: 2 })),
      [product('x'), product('y')],
      [offer('x', 'Amazon', 600), offer('y', 'Amazon', 700)],
      NOW,
    );
    expect(r.confirmed).toBe(2);
    expect(r.bestSingleStore?.totalKnownPaise).toBe(260_000);
    expect(r.bestSingleStore?.complete).toBe(true);
  });
});

describe('15 and 16 · the cheapest grouping, told honestly', () => {
  const items = ['x', 'y', 'z'].map((productId) => ({ productId, qty: 1 }));
  const products = ['x', 'y', 'z'].map((id) => product(id));
  it('finds the ₹330 grouping that one-at-a-time choices miss (₹360)', () => {
    const r = optimizeBasket(
      items,
      products,
      [
        offer('x', 'MDComputers', 100, { shipping: 5000 }),
        offer('y', 'MDComputers', 100, { shipping: 5000 }),
        offer('x', 'Croma', 140),
        offer('y', 'Nykaa', 140),
        offer('z', 'Amazon', 80),
      ],
      NOW,
    );
    expect(r.optimalSplit?.totalKnownPaise).toBe(33_000);
    expect(r.exhaustive).toBe(true);
  });
  it('reports a ₹30 difference even when one order is more convenient', () => {
    const r = optimizeBasket(
      items.slice(0, 2),
      products.slice(0, 2),
      [offer('x', 'Amazon', 500), offer('y', 'Amazon', 500), offer('y', 'Croma', 470)],
      NOW,
    );
    expect(r.savingsPaise).toBe(3000);
    expect(r.recommended).toBe('single-store');
    expect(r.explanation).toContain('₹30');
    expect(r.explanation).not.toMatch(/matches or beats/);
  });
});

describe('18 · a separate discount counts once everywhere', () => {
  it('gives ₹940 for ₹1,000 less ₹100 plus ₹40, and for ₹900 already reduced', () => {
    const a = offer('x', 'Croma', 1000, { discount: 10_000, shipping: 4000 });
    const b = offer('x', 'Croma', 900, { shipping: 4000 });
    expect(landedCost(a, 'accessories').totalPaise).toBe(94_000);
    expect(landedCost(b, 'accessories').totalPaise).toBe(94_000);
    const basket = optimizeBasket([{ productId: 'x', qty: 1 }], [product('x')], [a], NOW);
    expect(basket.bestSingleStore?.totalKnownPaise).toBe(94_000);
  });
});

describe('22 · an accessory must name the exact model', () => {
  const pixel = product('px', {
    name: 'Google Pixel 9 (128GB)',
    category: 'phones',
    attributes: { Model: 'Pixel 9' },
  });
  const names = {
    exact: 'Spigen Case for Google Pixel 9',
    list: 'Rugged Cover for Pixel 9 / 9 Pro',
    pro: 'Case for Pixel 9 Pro only',
    xl: 'Case for Google Pixel 9 Pro XL',
    a: 'Case for Google Pixel 9a',
    not: 'Clear Case, not for Pixel 9',
    generic: 'USB-C Cable 1m',
  };
  const found = findCompatibleAccessories(
    pixel,
    Object.entries(names).map(([id, name]) => product(id, { name })),
    20,
  );
  const status = (id: string) => found.find((m) => m.product.id === id)?.status;
  it('confirms only an explicit match', () => {
    expect(status('exact')).toBe('confirmed');
    expect(status('list')).toBe('confirmed');
  });
  it('leaves out a sibling model and an explicit exclusion', () => {
    for (const id of ['pro', 'xl', 'a', 'not']) expect(status(id)).toBeUndefined();
  });
  it('asks the shopper to check a generic accessory', () => {
    expect(status('generic')).toBe('check');
  });
});

describe('23 · a lower price is current and says what it matches', () => {
  const target = product('t', {
    name: 'Laptop 16GB RAM 512GB SSD',
    category: 'laptops',
    attributes: { RAM: '16 GB', Storage: '512 GB' },
  });
  const cheap = product('c', {
    name: 'Laptop Lite 16GB RAM 512GB SSD',
    category: 'laptops',
    attributes: { RAM: '16 GB', Storage: '512 GB' },
  });
  it('skips an expired quote', () => {
    const stale = offer('c', 'Amazon', 40_000, {
      observedAt: NOW - 5 * DAY,
      validUntil: NOW - 4 * DAY,
    });
    expect(
      findCheaperEquivalents(target, 6_000_000, [cheap], new Map([['c', [stale]]]), NOW),
    ).toEqual([]);
    expect(
      findCheaperEquivalents(
        target,
        6_000_000,
        [cheap],
        new Map([['c', [offer('c', 'Amazon', 40_000)]]]),
        NOW,
      ),
    ).toHaveLength(1);
  });
});

describe('24 · must fit never admits an unmeasured item', () => {
  it('sets it aside and counts it', () => {
    const table = (id: string, attributes: Record<string, string>) =>
      product(id, { name: `Study table ${id}`, category: 'furniture', attributes });
    const products = [table('measured', { 'Product Dimensions': '4 x 6 ft' }), table('bare', {})];
    const d = resolveSearchDecision({
      products,
      offers: [offer('measured', 'Pepperfry', 5000), offer('bare', 'Pepperfry', 4000)],
      rawQuery: 'table 4 by 6 ft',
      mustFit: true,
      now: NOW,
    });
    expect(d.groups.flatMap((g) => g.items.map((i) => i.p.id))).not.toContain('bare');
  });
});

describe('25 · unit prices share one scale', () => {
  it('ranks 50 ml at ₹90 below 40 ml at ₹80', () => {
    const a = unitPrice('Serum 40ml', {}, 8000, 'beauty', 100)!;
    const b = unitPrice('Serum 50ml', {}, 9000, 'beauty', 100)!;
    expect(a).toEqual({ paise: 20_000, per: '100 ml' });
    expect(b).toEqual({ paise: 18_000, per: '100 ml' });
  });
});

describe('26 · percentages name their own base', () => {
  const series = (prices: number[]) =>
    prices.map((r, i) => offer('p', 'Amazon', r, { id: `h${i}`, observedAt: NOW - (i + 1) * DAY }));
  it('says today is 25% above the low, never that the low was 25% cheaper', () => {
    const r = priceInsight(series([100, 110, 112, 108, 109, 111, 110]), 'item', 12_500, 30, NOW);
    expect(r.verdict).toBe('high');
    expect(r.reason).toContain('25% above');
    expect(r.reason).toContain('₹25');
    expect(r.reason).not.toMatch(/cheaper/);
  });
  it('does not call an equal price below average', () => {
    const r = priceInsight(series([90, 110, 90, 110, 100, 100, 100]), 'item', 10_000, 30, NOW);
    expect(r.reason).toMatch(/^At the/);
  });
});

describe('27 · a missing store is not a price rise', () => {
  const days = [6, 5, 4, 3, 2, 1, 0];
  const a = days.filter((d) => d !== 3).map((d) => offer('p', 'Amazon', 100, day(d, 'a')));
  const b = days.map((d) => offer('p', 'Flipkart', 120, day(d, 'b')));
  function day(d: number, k: string): Partial<Offer> {
    return { id: `${k}${d}`, observedAt: NOW - d * DAY };
  }
  it('explains the ₹120 day as coverage and accuses nobody', () => {
    const r = priceInsight([...a, ...b], 'item', 10_000, 30, NOW);
    expect(r.raisedBeforeDrop).toBeNull();
    expect(r.coverageShift).toEqual({ stores: 1, usualStores: 2, peak: 12_000, usual: 10_000 });
  });
  it('still reports one store’s own rise and return, without a verdict on intent', () => {
    const own = [100, 100, 100, 125, 125, 100, 100, 100].map((r, i) =>
      offer('p', 'Amazon', r, { id: `s${i}`, observedAt: NOW - (7 - i) * DAY }),
    );
    const r = priceInsight(own, 'item', 10_000, 30, NOW);
    expect(r.raisedBeforeDrop).toEqual({ peak: 12_500, usual: 10_000, risePercent: 25 });
    const advice = buyNowOrWait(r, {
      paise: 10_000,
      store: 'Amazon',
      observedAt: NOW,
      fresh: true,
      inStock: true,
    });
    expect(`${advice.label} ${advice.reason}`).not.toMatch(/fake|warning|integrity/i);
    expect(advice.label).toMatch(/earlier price/i);
  });
});

describe('28 · the middle of an even sample', () => {
  it('uses the midpoint median', () => {
    // Four days at 100 and four at 120: usual is 110, so a 119 peak is no longer 10% above it.
    const prices = [100, 120, 100, 120, 100, 120, 100, 120];
    const obs = prices.map((r, i) =>
      offer('p', 'Amazon', r, { id: `m${i}`, observedAt: NOW - (i + 1) * DAY }),
    );
    expect(priceInsight(obs, 'item', 11_000, 30, NOW).usual).toBe(11_000);
  });
});

describe('retailer recovery 02 · a typed store means the same as a chosen one', () => {
  it.each([
    ['sunscreen 50 ml from Purplle', 'Purplle'],
    ['cotton shirt on meesho', 'Meesho'],
    ['jiomart atta 5kg', 'JioMart'],
    ['vijay sales laptop', 'Vijay Sales'],
    ['tata cliq watch', 'Tata CLiQ'],
    ['graphics card at md computers', 'MDComputers'],
    ['laptop from lenovo india', 'Lenovo'],
    ['desk from ikea', 'IKEA India'],
  ])('%s', (query, store) => {
    const i = parseQueryIntent(query);
    expect(i.store).toBe(store);
    expect(i.text).not.toMatch(/purplle|meesho|jiomart|vijay|cliq|md computers|lenovo|ikea/);
  });
  it('keeps a brand a brand', () => {
    for (const q of ['lenovo laptop', 'dell laptop on flipkart', 'wakefit mattress'])
      expect(['Lenovo', 'Dell India', 'Wakefit']).not.toContain(parseQueryIntent(q).store);
  });
  it('never drops the second of two named stores', () => {
    const i = parseQueryIntent('iphone 16 amazon and flipkart');
    expect(i.store).toBeUndefined();
    expect(i.stores).toEqual(['Amazon', 'Flipkart']);
  });
});

describe('feature 1 · would this alert fire now?', () => {
  const draft = { productId: 'x', target: 3_990_000, operator: 'lte', basis: 'delivered' } as const;
  const at = { observedAt: NOW - 600_000 };
  it('states the gap to the target', () => {
    const r = previewTarget({ ...draft, store: 'Croma' }, [offer('x', 'Croma', 39_950, at)], NOW);
    expect(r.code).toBe('above');
    expect(r.headline).toContain('₹50 above');
  });
  it('explains a lower price at a store the target ignores', () => {
    const r = previewTarget(
      { ...draft, store: 'Croma' },
      [offer('x', 'Croma', 39_950, at), offer('x', 'Amazon', 39_700, at)],
      NOW,
    );
    expect(r.code).toBe('above');
    expect(r.detail).toMatch(/Amazon is lower.*watches Croma only/);
  });
  it('separates a qualifying item price from an unknown delivery fee', () => {
    const r = previewTarget(
      { ...draft, store: 'Croma' },
      [offer('x', 'Croma', 39_800, { ...at, shipping: null })],
      NOW,
    );
    expect(r.code).toBe('delivery_unknown');
  });
  it('fires at the exact target and not one paisa above', () => {
    const fire = (r: number) =>
      previewTarget({ ...draft, store: 'all' }, [offer('x', 'Croma', r, at)], NOW).code;
    expect(fire(39_900)).toBe('fires');
    expect(fire(39_900.01)).toBe('above');
  });
  it('waits when the chosen store has no current offer, and never swaps the store', () => {
    const r = previewTarget({ ...draft, store: 'Nykaa' }, [offer('x', 'Amazon', 100, at)], NOW);
    expect(r.code).toBe('waiting');
    expect(r.headline).toContain('Nykaa');
  });
});

describe('feature 2 · why is this store missing?', () => {
  it('keeps the earlier price and today’s failure as two facts', () => {
    const s = storeStatuses({
      stores: ['Croma', 'Nykaa', 'Myntra', 'Amazon'],
      offers: [
        offer('x', 'Croma', 699, { observedAt: NOW - 2 * DAY, validUntil: NOW - DAY }),
        offer('x', 'Amazon', 720),
      ],
      sources: [
        { store: 'Croma', method: 'direct', status: 'timeout' },
        { store: 'Nykaa', method: 'direct', status: 'no_results' },
      ],
      now: NOW,
    });
    const by = (n: string) => s.find((r) => r.store === n)!;
    expect(by('Croma').code).toBe('dated_and_failed');
    expect(by('Croma').message).toMatch(/₹699/);
    expect(by('Croma').message).toMatch(/could not|failed|timed out/i);
    expect(by('Nykaa').code).toBe('no_match');
    expect(by('Myntra').code).toBe('link_only');
    expect(by('Amazon').code).toBe('current');
  });
  it('never turns an unchecked store into "no match" or "out of stock"', () => {
    const [r] = storeStatuses({ stores: ['Poorvika'], offers: [], sources: [], now: NOW });
    expect(r.code).toBe('not_checked');
    expect(r.message).not.toMatch(/no match|stock/i);
  });
});

describe('feature 3 · delivery break-even', () => {
  it('A at ₹39,800 beats B at ₹39,950 delivered only under ₹150', () => {
    const a = offer('x', 'Croma', 39_800, { shipping: null, store: 'Meesho' });
    const b = offer('x', 'Amazon', 39_950, { shipping: 0 });
    const r = deliveryBreakEven([a, b], NOW)!;
    expect(r.store).toBe('Meesho');
    expect(r.against).toBe('Amazon');
    expect(r.breakEvenPaise).toBe(15_000);
  });
  it('is silent when both fees are unknown or the known store is already cheaper', () => {
    const u = { shipping: null };
    expect(
      deliveryBreakEven([offer('x', 'Meesho', 100, u), offer('x', 'MDComputers', 90, u)], NOW),
    ).toBeNull();
    expect(
      deliveryBreakEven([offer('x', 'Meesho', 100, u), offer('x', 'Amazon', 90)], NOW),
    ).toBeNull();
  });
});
