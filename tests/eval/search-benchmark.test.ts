import { describe, expect, it } from 'vitest';
import benchmark from './search-benchmark.json';
import { resolveSearchDecision } from '../../packages/domain/relaxation';
import {
  FIXTURE_NOW,
  INDIA_FIXTURE_HISTORY,
  INDIA_FIXTURE_OFFERS,
  INDIA_FIXTURE_PRODUCTS,
} from '../fixtures/india-catalog';

type Case = {
  id: string;
  slice: string;
  holdout?: boolean;
  query: string;
  expectedIds?: string[];
  expectedTopId?: string;
  expectedCategory?: string;
  forbiddenIds?: string[];
  maxPaisePrimary?: number;
  requireNoBudget?: boolean;
  requireImpossibleWarning?: boolean;
  requireDisambiguation?: boolean;
  mustFit?: boolean;
  allowEmpty?: boolean;
};

const histMap = new Map(Object.entries(INDIA_FIXTURE_HISTORY));

describe('1,000-query India search, recovery & holdout benchmark (Section 6)', () => {
  const cases = benchmark as Case[];
  expect(cases).toHaveLength(1000);
  expect(cases.filter((c) => c.holdout)).toHaveLength(250);

  let hardViolations = 0;
  let deadEnds = 0;
  let positiveTotal = 0;
  let positiveTop5Hits = 0;
  let holdoutTotal = 0;
  let holdoutTop5Hits = 0;
  let recoveryTotal = 0;
  let recoveryHits = 0;

  for (const c of cases) {
    it(`${c.id} [${c.slice}${c.holdout ? '/holdout' : ''}] "${c.query}"`, () => {
      const decision = resolveSearchDecision({
        products: INDIA_FIXTURE_PRODUCTS,
        offers: INDIA_FIXTURE_OFFERS,
        rawQuery: c.query,
        mustFit: c.mustFit,
        now: FIXTURE_NOW,
        historyByProduct: histMap,
      });

      const primaryItems = decision.groups[0]?.items || [];
      const allIds = decision.groups.flatMap((g) => g.items.map((i) => i.p.id));
      const top5Ids = primaryItems.slice(0, 5).map((i) => i.p.id);

      if (c.requireNoBudget) {
        if (decision.intent.maxPaise != null || decision.intent.minPaise != null) hardViolations++;
        expect(decision.intent.maxPaise ?? null).toBeNull();
        expect(decision.intent.minPaise ?? null).toBeNull();
      }

      if (c.requireImpossibleWarning) {
        expect(decision.impossibleSpec).toBeTruthy();
      }

      if (c.requireDisambiguation) {
        expect(
          (decision.disambiguation?.chips.length || 0) +
            (decision.interpreted.ambiguousNumbers.length || 0),
        ).toBeGreaterThanOrEqual(1);
      }

      if (c.forbiddenIds?.length) {
        const leaked = c.forbiddenIds.filter((fid) => allIds.includes(fid));
        if (leaked.length) hardViolations++;
        expect(leaked, `Forbidden IDs leaked for "${c.query}"`).toEqual([]);
      }

      if (c.maxPaisePrimary != null) {
        const over = primaryItems.filter(
          (i) => i.price != null && i.price.paise > c.maxPaisePrimary!,
        );
        if (over.length) hardViolations++;
        expect(over, `Over-budget items in primary group for "${c.query}"`).toEqual([]);
      }

      if (c.expectedTopId) {
        expect(primaryItems[0]?.p.id).toBe(c.expectedTopId);
      }

      if (c.expectedIds?.length) {
        positiveTotal++;
        const hit = c.expectedIds.some((eid) => top5Ids.includes(eid));
        if (hit) positiveTop5Hits++;
        if (c.holdout) {
          holdoutTotal++;
          if (hit) holdoutTop5Hits++;
        }
        expect(
          hit,
          `Expected one of ${c.expectedIds.join(',')} in top 5 (${top5Ids.join(',')})`,
        ).toBe(true);
      }

      if (c.expectedCategory && primaryItems.length > 0) {
        expect(primaryItems[0].p.category).toBe(c.expectedCategory);
      }

      const hasActionableOutput =
        allIds.length > 0 ||
        Boolean(decision.disambiguation?.chips.length) ||
        Boolean(decision.impossibleSpec?.suggestedRewrites.length) ||
        Boolean(decision.interpreted.ambiguousNumbers.length);

      if (!c.allowEmpty && decision.tier !== 'exact') {
        recoveryTotal++;
        if (hasActionableOutput) recoveryHits++;
      }

      if (!c.allowEmpty && !hasActionableOutput) deadEnds++;
      if (!c.allowEmpty) {
        expect(hasActionableOutput, `Dead-end empty result for "${c.query}"`).toBe(true);
      }
    });
  }

  it('meets Section 6 release gates (0 violations, >=95% holdout top-5, >=98% actionable recovery)', () => {
    expect(hardViolations).toBe(0);
    expect(deadEnds).toBe(0);
    expect(positiveTop5Hits / Math.max(1, positiveTotal)).toBeGreaterThanOrEqual(0.95);
    expect(holdoutTop5Hits / Math.max(1, holdoutTotal)).toBeGreaterThanOrEqual(0.95);
    expect(recoveryHits / Math.max(1, recoveryTotal)).toBeGreaterThanOrEqual(0.98);
  });
});
