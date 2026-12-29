// Seen in our own data on 29 Dec 2026: Sony WH-1000XM5 at ₹1,799 on Flipkart and ₹23,499 on
// Amazon. A price far below every other store is not a bargain until it is checked.
import { describe, expect, it } from 'vitest';
import {
  doubtfulOffers,
  evaluate,
  rank,
  type Offer,
  type Product,
  type Rule,
} from '../packages/domain/index';
import { optimizeBasket } from '../packages/domain/basket-optimizer';
import { priceInsight } from '../packages/domain/price-insight';
import { knownPrice } from '../packages/domain/query-intent';
import { storeStatuses } from '../packages/domain/store-status';
import { previewTarget } from '../packages/domain/target-status';

const NOW = Date.parse('2026-12-30T10:00:00+05:30');
const DAY = 86_400_000;
const headphones: Product = {
  id: 'wh',
  slug: 'wh',
  name: 'Sony WH-1000XM5 Headphones',
  brand: 'Sony',
  category: 'audio',
  color: '',
  subtitle: '',
  description: '',
  attributes: {},
  basePrice: 0,
  accent: '#000',
};
const offer = (store: Offer['store'], rupees: number, extra: Partial<Offer> = {}): Offer => ({
  id: `${store}-${rupees}`,
  productId: 'wh',
  store,
  itemPrice: rupees * 100,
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
const wrong = offer('Flipkart', 1799);
const real = offer('Amazon', 23_499);

describe('a price far below every other store', () => {
  it('never wins the ranking, the known price or the history', () => {
    expect(rank([wrong, real], NOW, 'item').winners.map((o) => o.store)).toEqual(['Amazon']);
    expect(knownPrice('wh', [wrong, real], undefined, NOW)?.paise).toBe(2_349_900);
    expect(knownPrice('wh', [wrong, real], 'Flipkart', NOW)).toBeNull();
    const week = [6, 5, 4, 3, 2, 1, 0].flatMap((d) => [
      offer('Amazon', 23_499, { id: `a${d}`, observedAt: NOW - d * DAY }),
      offer('Flipkart', 1799, { id: `f${d}`, observedAt: NOW - d * DAY }),
    ]);
    expect(priceInsight(week, 'item', 2_349_900, 30, NOW).low).toBe(2_349_900);
  });

  it('is judged against a slightly older price at the other store', () => {
    const older = { ...real, observedAt: NOW - 3 * DAY, validUntil: NOW - 2 * DAY };
    expect([...doubtfulOffers([wrong, older])]).toEqual([wrong.id]);
  });

  it('fires no alert, even for a target that watches only that store', () => {
    const rule: Rule = {
      id: 'r',
      productId: 'wh',
      target: 200_000,
      operator: 'lte',
      basis: 'item',
      store: 'Flipkart',
      enabled: true,
      version: 1,
      episode: 0,
      activeEpisode: false,
      aboveCount: 0,
      lastTriggeredAt: null,
    };
    expect(evaluate(rule, [wrong, real], NOW).trigger).toBeNull();
    // The same target fires as soon as the price is believable.
    expect(evaluate(rule, [wrong], NOW).trigger?.id).toBe(wrong.id);
    const preview = previewTarget(rule, [wrong, real], NOW);
    expect(preview.code).toBe('waiting');
    expect(preview.detail).toMatch(/less than half/);
  });

  it('is shown with its reason instead of being hidden', () => {
    const [row] = storeStatuses({
      stores: ['Flipkart'],
      offers: [wrong, real],
      sources: [],
      now: NOW,
    });
    expect(row.code).toBe('doubtful');
    expect(row.message).toMatch(/₹1,799/);
  });

  it('is not counted as a saving in a basket', () => {
    const r = optimizeBasket([{ productId: 'wh', qty: 1 }], [headphones], [wrong, real], NOW);
    expect(r.bestSingleStore?.store).toBe('Amazon');
    expect(r.savingsPaise).toBe(0);
  });

  it('leaves a real 45% deal alone, and two stores that agree', () => {
    expect(doubtfulOffers([offer('Flipkart', 550), offer('Amazon', 1000)]).size).toBe(0);
    const agreed = [offer('Flipkart', 1799), offer('Croma', 1899), offer('Amazon', 23_499)];
    expect(rank(agreed, NOW, 'item').lowest).toBe(179_900);
  });
});
