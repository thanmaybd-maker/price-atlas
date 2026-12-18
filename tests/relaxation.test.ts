import { describe, expect, it } from 'vitest';
import { resolveSearchDecision } from '../packages/domain/relaxation';
import { buildNearestQuery } from '../packages/domain/nearest';
import { disambiguationChipsFor } from '../packages/domain/synonyms';
import {
  FIXTURE_NOW,
  INDIA_FIXTURE_HISTORY,
  INDIA_FIXTURE_OFFERS,
  INDIA_FIXTURE_PRODUCTS,
} from './fixtures/india-catalog';

const histMap = new Map(Object.entries(INDIA_FIXTURE_HISTORY));

describe('M2 search decision & zero-dead-end relaxation ladder', () => {
  it('detects impossible laptop specs and returns closest real laptops without dead-ending', () => {
    const nearest = buildNearestQuery('64 GB storage, 128 TB RAM laptop');
    expect(nearest.impossibleSpec).toBeTruthy();
    expect(nearest.impossibleSpec!.raw).toBe('128tb');
    expect(nearest.impossibleSpec!.suggestedRewrites.length).toBeGreaterThanOrEqual(2);

    const decision = resolveSearchDecision({
      products: INDIA_FIXTURE_PRODUCTS,
      offers: INDIA_FIXTURE_OFFERS,
      rawQuery: '64 GB storage, 128 TB RAM laptop',
      now: FIXTURE_NOW,
    });
    expect(decision.tier).toBe('near_spec');
    expect(decision.impossibleSpec?.reason).toContain('128TB RAM');
    expect(decision.groups[0].items.length).toBeGreaterThanOrEqual(4);
    expect(decision.groups[0].items.every((i) => i.p.category === 'laptops')).toBe(true);
  });

  it('provides compute disambiguation chips for "AI server" and blocks CCTV/rack cabinets', () => {
    const dis = disambiguationChipsFor('AI server');
    expect(dis).toBeTruthy();
    expect(dis!.chips.length).toBeGreaterThanOrEqual(4);
    expect(dis!.chips.map((c) => c.label)).toEqual(
      expect.arrayContaining(['Rack Server', 'GPU Workstation', 'Tower Server', 'Mini AI PC']),
    );

    const decision = resolveSearchDecision({
      products: INDIA_FIXTURE_PRODUCTS,
      offers: INDIA_FIXTURE_OFFERS,
      rawQuery: 'AI server',
      now: FIXTURE_NOW,
    });
    const allIds = decision.groups.flatMap((g) => g.items.map((i) => i.p.id));
    expect(allIds).not.toContain('cctv-rack-1u');
    expect(allIds).not.toContain('rack-cab-42u');
    expect(decision.disambiguation?.chips.length).toBeGreaterThanOrEqual(4);
  });

  it('relaxes brand while preserving ₹2,000 budget for "Sony phones under 2000" and isolates over-budget Sony rail', () => {
    const decision = resolveSearchDecision({
      products: INDIA_FIXTURE_PRODUCTS,
      offers: INDIA_FIXTURE_OFFERS,
      rawQuery: 'Sony phones under 2000',
      now: FIXTURE_NOW,
    });
    expect(decision.tier).toBe('budget_substitutes');
    expect(decision.groups[0].id).toBe('budget_substitutes');
    expect(decision.groups[0].items.length).toBe(4);
    expect(decision.groups[0].items.every((i) => (i.price?.paise ?? Infinity) <= 200000)).toBe(
      true,
    );
    expect(decision.groups[0].items.every((i) => i.p.category === 'phones')).toBe(true);

    const overGroup = decision.groups.find((g) => g.id === 'over_budget_brand');
    expect(overGroup).toBeTruthy();
    expect(overGroup!.items[0].p.id).toBe('sony-xperia-1vi');
    expect(overGroup!.items[0].badge).toContain('over budget');
  });

  it('matches exact 4x6 ft and 48x72 in tables for "table 4 by 6" and excludes baby bed / tablet / cover / fan', () => {
    const decision = resolveSearchDecision({
      products: INDIA_FIXTURE_PRODUCTS,
      offers: INDIA_FIXTURE_OFFERS,
      rawQuery: 'table 4 by 6',
      now: FIXTURE_NOW,
    });
    expect(decision.tier).toBe('exact');
    const ids = decision.groups[0].items.map((i) => i.p.id);
    expect(ids).toEqual(expect.arrayContaining(['dining-table-4x6', 'study-table-48x72']));
    expect(ids).not.toContain('baby-bed-4-6');
    expect(ids).not.toContain('galaxy-tab-4-6');
    expect(ids).not.toContain('table-cover-4x6');
    expect(ids).not.toContain('usha-table-fan');
    expect(ids).not.toContain('small-pkg-table');
    expect(decision.disambiguation?.chips.some((c) => c.unitOverride === 'in')).toBe(true);
  });

  it('ranks nearest measured tables when an exact table size has zero catalog matches', () => {
    const decision = resolveSearchDecision({
      products: INDIA_FIXTURE_PRODUCTS,
      offers: INDIA_FIXTURE_OFFERS,
      rawQuery: 'table 4 by 5',
      now: FIXTURE_NOW,
    });
    expect(decision.tier).toBe('near_spec');
    expect(decision.groups[0].items[0].p.id).toBe('conf-table-near');
    expect(decision.groups[0].items[0].badge).toContain('larger');

    const fitOnly = resolveSearchDecision({
      products: INDIA_FIXTURE_PRODUCTS,
      offers: INDIA_FIXTURE_OFFERS,
      rawQuery: 'table 4 by 5',
      mustFit: true,
      now: FIXTURE_NOW,
    });
    expect(fitOnly.groups[0].items[0].p.id).toBe('folding-table-3x5');
    expect(fitOnly.groups[0].items.map((i) => i.p.id)).not.toContain('conf-table-near');
  });

  it('orders "best phone under 10000" differently from "cheapest phone under 10000" and penalizes fake discounts', () => {
    const best = resolveSearchDecision({
      products: INDIA_FIXTURE_PRODUCTS,
      offers: INDIA_FIXTURE_OFFERS,
      rawQuery: 'best phone under 10000',
      now: FIXTURE_NOW,
      historyByProduct: histMap,
    });
    const cheapest = resolveSearchDecision({
      products: INDIA_FIXTURE_PRODUCTS,
      offers: INDIA_FIXTURE_OFFERS,
      rawQuery: 'cheapest phone under 10000',
      now: FIXTURE_NOW,
      historyByProduct: histMap,
    });
    expect(best.tier).toBe('exact');
    expect(cheapest.tier).toBe('exact');
    // Cheapest puts ₹899 itel Ace 2 first; Best promotes Redmi A3 (smartphone at 30-day low) over fake-discounted Samsung M05 and keypad phones!
    expect(cheapest.groups[0].items[0].p.id).toBe('itel-ace2');
    expect(best.groups[0].items[0].p.id).toBe('redmi-a3');
    expect(best.topPicks.length).toBeGreaterThanOrEqual(2);
    expect(best.topPicks.map((t) => t.product.id)).toContain('redmi-a3');
    expect(best.topPicks.map((t) => t.product.id)).toContain('itel-ace2');
    const m05 = best.groups[0].items.find((r) => r.p.id === 'samsung-m05');
    expect(m05?.insight?.raisedBeforeDrop).toBeTruthy();
  });
});
