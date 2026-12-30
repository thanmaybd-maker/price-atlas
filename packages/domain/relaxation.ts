// Shared 6-stage search decision & zero-dead-end relaxation ladder.
// Consumed identically by GET /api/v1/search, autocomplete, discovery, and the search UI.
import { asksForDevice, goesWith, namesItself } from './discovery-guard';
import { money, type Category, type Offer, type Product } from './index';
import { matchesQuery } from './search';
import {
  applyIntent,
  knownPrice,
  parseQueryIntent,
  sameBrand,
  soldAt,
  type QueryIntent,
} from './query-intent';
import {
  buildNearestQuery,
  findNearestProducts,
  type ImpossibleSpecWarning,
  type NearestQuery,
} from './nearest';
import {
  compareDimensions,
  extractProductDimensions,
  type DimensionSpec,
  type DimUnit,
} from './dimensions';
import { disambiguationChipsFor, type DisambiguationPlan } from './synonyms';
import {
  classifyPhoneFormFactor,
  findCheaperEquivalents,
  matchesPhoneType,
  rankSearchResults,
  selectTopPicks,
  type PhoneType,
  type RankedResultItem,
  type TopPick,
} from './ranking';
import { interpretQuery, type InterpretedQuery } from './query-interpreter';
import { computerSubType, hasPositiveCategoryEvidence } from '../matching/index';
import { landedCost } from './landed-cost';
import { oddPrices } from './model-family';

export type SearchTierId =
  | 'exact'
  | 'near_spec'
  | 'budget_substitutes'
  | 'over_budget_brand'
  | 'category_fallback'
  | 'alternative_types';

export type SearchGroup = {
  id: SearchTierId;
  label: string;
  description: string;
  items: (RankedResultItem & { badge?: string; subGroup?: string })[];
  /** Opens the whole list where a group shows only its first few items. */
  query?: string;
};

export type BudgetExplorerStep = {
  budgetPaise: number;
  label: string;
  deltaLabel: string;
  count: number;
  highlights: string[];
};

export type SearchDecision = {
  tier: SearchTierId;
  intent: QueryIntent;
  interpreted: InterpretedQuery;
  nearest: NearestQuery;
  dimension: DimensionSpec | null;
  impossibleSpec: ImpossibleSpecWarning | null;
  disambiguation: DisambiguationPlan | null;
  groups: SearchGroup[];
  topPicks: TopPick[];
  budgetExplorer: BudgetExplorerStep[];
  cheaperEquivalents: {
    product: Product;
    paise: number;
    store: string;
    savingsPaise: number;
    note: string;
  }[];
  canWatchSearch: boolean;
  watchQuery: string;
  /** Clean relaxed query for automated live store discovery when exact matches = 0. */
  relaxedDiscoveryQuery: string;
  totalVisible: number;
  /** Matching items left out of a must-fit search because no measurements are listed. */
  unmeasured?: number;
  /** Only when asked for (the server): counts for every store, brand and price filter. */
  facets?: ResultFacets;
};

function groupOffersByProduct(offers: Offer[]) {
  const map = new Map<string, Offer[]>();
  for (const o of offers) {
    const list = map.get(o.productId);
    if (list) list.push(o);
    else map.set(o.productId, [o]);
  }
  return map;
}

/** What each filter choice would show, counted with the same filter that makes the results. */
export type ResultFacets = {
  /** Results with no store chosen and every other filter kept. */
  allStores: number;
  stores: { name: string; count: number }[];
  allBrands: number;
  brands: { name: string; count: number }[];
  /** Every known price with the budget lifted, lowest first, in paise. */
  prices: number[];
};

/** `rows` are the matching products at any price, so a step's count is what choosing it shows. */
function buildBudgetExplorer(
  rows: { p: Product; paise: number }[],
  effectiveCat: Category | undefined,
  currentMaxPaise: number | undefined,
): BudgetExplorerStep[] {
  if (!effectiveCat || currentMaxPaise == null || currentMaxPaise <= 0) return [];
  const stepUnit =
    currentMaxPaise <= 500000
      ? 50000 // ₹500 steps for <= ₹5,000
      : currentMaxPaise <= 2500000
        ? 200000 // ₹2,000 steps for <= ₹25,000
        : 500000; // ₹5,000 steps above

  const candidateBudgets = [
    Math.max(50000, currentMaxPaise - stepUnit),
    currentMaxPaise,
    currentMaxPaise + stepUnit,
    currentMaxPaise + stepUnit * 3,
    currentMaxPaise + stepUnit * 6,
  ].filter((v, idx, arr) => arr.indexOf(v) === idx && v > 0);

  return candidateBudgets.map((budgetPaise) => {
    const matching = rows.filter((r) => r.paise <= budgetPaise);
    const highlights: string[] = [];
    if (effectiveCat === 'phones') {
      const smartCount = matching.filter(
        (r) => classifyPhoneFormFactor(r.p) === 'smartphone',
      ).length;
      const featCount = matching.filter(
        (r) => classifyPhoneFormFactor(r.p) === 'feature-phone',
      ).length;
      if (smartCount > 0) highlights.push(`${smartCount} smartphone${smartCount > 1 ? 's' : ''}`);
      if (featCount > 0) highlights.push(`${featCount} feature phone${featCount > 1 ? 's' : ''}`);
      if (matching.some((r) => /\b5g\b/i.test(r.p.name))) highlights.push('5G unlocked');
    } else if (effectiveCat === 'laptops') {
      if (matching.some((r) => /\b16\s*gb\b/i.test(r.p.name))) highlights.push('16 GB RAM');
      if (matching.some((r) => /\brtx\b/i.test(r.p.name))) highlights.push('Dedicated RTX GPU');
    }
    const diff = budgetPaise - currentMaxPaise;
    const deltaLabel =
      diff === 0 ? 'Current budget' : diff > 0 ? `+${money(diff)}` : `-${money(Math.abs(diff))}`;
    return {
      budgetPaise,
      label: money(budgetPaise),
      deltaLabel,
      count: matching.length,
      highlights,
    };
  });
}

function splitComputeGroups(
  items: (RankedResultItem & { badge?: string; subGroup?: string })[],
  subType: InterpretedQuery['subType'],
): SearchGroup[] {
  if (subType === 'rack-server') {
    const racks = items.filter((i) => {
      const st = computerSubType(i.p.name);
      return st === 'rack-server' || st === 'gpu-server';
    });
    const towersAndWorkstations = items.filter((i) => !racks.includes(i));
    const groups: SearchGroup[] = [];
    if (racks.length) {
      groups.push({
        id: 'exact',
        label: 'Complete rack servers',
        description: 'Enterprise rackmount server systems (cabinets & enclosures excluded).',
        items: racks.map((r) => ({
          ...r,
          subGroup: 'Rack server',
          badge: r.badge || 'Rack server',
        })),
      });
    }
    if (towersAndWorkstations.length) {
      groups.push({
        id: 'near_spec',
        label: 'Tower servers & workstations',
        description: 'Related standalone compute servers and workstations.',
        items: towersAndWorkstations.map((r) => {
          const st = computerSubType(r.p.name);
          const tag =
            st === 'tower-server'
              ? 'Tower server'
              : st === 'workstation'
                ? 'Workstation'
                : 'Compute system';
          return { ...r, subGroup: tag, badge: tag };
        }),
      });
    }
    return groups;
  }

  if (subType === 'gpu-server') {
    const gpuServers = items.filter((i) => {
      const st = computerSubType(i.p.name);
      return st === 'gpu-server' || st === 'rack-server';
    });
    const workstations = items.filter((i) => computerSubType(i.p.name) === 'workstation');
    const compact = items.filter((i) => !gpuServers.includes(i) && !workstations.includes(i));
    const groups: SearchGroup[] = [];
    if (gpuServers.length) {
      groups.push({
        id: 'exact',
        label: 'GPU & AI servers',
        description: 'Multi-GPU rackmount and enterprise AI server hardware.',
        items: gpuServers.map((r) => ({
          ...r,
          subGroup: 'GPU server',
          badge: r.badge || 'GPU / AI server',
        })),
      });
    }
    if (workstations.length) {
      groups.push({
        id: 'near_spec',
        label: 'AI & GPU workstations',
        description: 'Desktop and mobile workstations built for ML & local inference.',
        items: workstations.map((r) => ({
          ...r,
          subGroup: 'AI workstation',
          badge: 'AI workstation',
        })),
      });
    }
    if (compact.length) {
      groups.push({
        id: 'category_fallback',
        label: 'Edge AI & developer compute systems',
        description: 'Jetson developer kits and compact AI compute units.',
        items: compact.map((r) => ({ ...r, subGroup: 'Compact AI', badge: 'Edge AI compute' })),
      });
    }
    return groups;
  }

  return [];
}

const MIXED_CATEGORIES = new Set<Category>([
  'fashion',
  'appliances',
  'furniture',
  'personal-care',
  'beauty',
  'accessories',
  'books',
  'stationery',
  'other',
]);

export function resolveSearchDecision(input: {
  products: Product[];
  offers: Offer[];
  rawQuery: string;
  category?: string;
  brand?: string;
  store?: string;
  sort?: string;
  maxPaiseOverride?: number | null;
  unitOverride?: DimUnit;
  mustFit?: boolean;
  budgetBasis?: 'item' | 'delivered';
  now?: number;
  extraTextMatch?: (p: Product, text: string) => boolean;
  historyByProduct?: Map<string, Offer[]>;
  withFacets?: boolean;
  phoneType?: PhoneType;
}): SearchDecision {
  const now = input.now ?? Date.now();
  const interpreted = interpretQuery(input.rawQuery, {
    unitOverride: input.unitOverride,
    budgetBasis: input.budgetBasis,
  });
  const intent = parseQueryIntent(interpreted.corrected);
  if (interpreted.productType && !intent.category) intent.category = interpreted.productType;
  if (input.maxPaiseOverride === null) {
    intent.maxPaise = undefined;
    interpreted.maxPaise = undefined;
  } else if (input.maxPaiseOverride != null) {
    intent.maxPaise = input.maxPaiseOverride;
    interpreted.maxPaise = input.maxPaiseOverride;
  }
  if (input.category) {
    intent.category = input.category as Category;
    interpreted.productType = input.category as Category;
  }

  const store = input.store && input.store !== 'all' ? input.store : intent.store || 'all';
  const budgetBasis = input.budgetBasis ?? 'item';
  const nearest = buildNearestQuery(interpreted.corrected, { defaultDimUnit: input.unitOverride });
  const disambiguation = disambiguationChipsFor(input.rawQuery, {
    unitOverride: input.unitOverride,
  });
  const offersByProduct = groupOffersByProduct(input.offers);

  const excludePatterns = disambiguation?.excludePatterns || [];
  const excludedTerms = intent.excludedTerms || [];
  const isExcluded = (p: Product) => {
    if (excludePatterns.some((re) => re.test(p.name))) return true;
    if (excludedTerms.length) {
      const hay = `${p.name} ${p.category}`.toLowerCase();
      if (excludedTerms.some((term) => new RegExp(`\\b${term}s?\\b`, 'i').test(hay))) return true;
    }
    return false;
  };

  const anyBrand = input.products.filter(
    (p) =>
      (!input.category || p.category === input.category) &&
      matchesPhoneType(p, input.phoneType) &&
      !isExcluded(p),
  );
  const pool = anyBrand.filter((p) => !input.brand || sameBrand(p.brand, input.brand));

  const effectiveCat =
    (input.category as Category | undefined) || intent.category || nearest.category;
  const matcher = (p: Product, text: string) => {
    if (matchesQuery(p, text, { defaultDimUnit: input.unitOverride })) return true;
    return input.extraTextMatch ? input.extraTextMatch(p, text) : false;
  };
  // "Must fit" is a promise: an item without measurements is set aside, never assumed.
  const mustFit = input.mustFit ? nearest.dimension : undefined;
  const fits = (p: Product) => {
    if (!mustFit) return true;
    const size = extractProductDimensions(p);
    return Boolean(size) && compareDimensions(mustFit, size!, { mustFit: true }).fits;
  };
  // The costly part, words and category against the whole catalogue, runs once and only when
  // needed. Every list and count below narrows what it found.
  let found:
    | {
        any: Product[];
        brand: Product[];
        offers: Offer[];
        odd: ReturnType<typeof oddPrices>;
      }
    | undefined;
  const matching = () => {
    if (found) return found;
    const open: QueryIntent = {
      ...intent,
      maxPaise: undefined,
      minPaise: undefined,
      store: undefined,
      stores: undefined,
    };
    const rows = applyIntent(anyBrand, input.offers, open, matcher, { now });
    const any = rows.map((r) => r.p);
    const ids = new Set(any.map((p) => p.id));
    found = {
      any,
      brand: input.brand ? any.filter((p) => sameBrand(p.brand, input.brand!)) : any,
      offers: input.offers.filter((o) => ids.has(o.productId)),
      odd: oddPrices(
        rows.map(({ p, price }) => ({
          p,
          paise: price?.paise,
          seen: price
            ? null
            : knownPrice(p.id, offersByProduct.get(p.id) || [], undefined, now, true)?.paise,
        })),
      ),
    };
    return found;
  };
  /** The results for one set of filters. Every count below goes through here. */
  const rowsWith = (from: Product[], at: string, maxPaise: number | undefined) =>
    applyIntent(from, matching().offers, { ...intent, maxPaise }, matcher, {
      store: at,
      now,
      budgetBasis,
    }).filter(({ p }) => fits(p));
  const pricesOf = (rows: ReturnType<typeof rowsWith>) =>
    rows.flatMap(({ p, price, deliveredPaise }) => {
      const paise = budgetBasis === 'delivered' ? deliveredPaise : price?.paise;
      return paise == null ? [] : [{ p, paise }];
    });

  const budgetExplorer = (() => {
    if (intent.maxPaise == null || !effectiveCat) return [];
    const steps = (rows: { p: Product; paise: number }[]) =>
      buildBudgetExplorer(rows, effectiveCat, intent.maxPaise);
    const asked = steps(pricesOf(rowsWith(matching().brand, store, undefined)));
    if (asked.some((s) => s.count > 0)) return asked;
    // Nothing fits the words at any of these budgets: count the category, which is what the
    // page then shows as alternatives.
    return steps(
      input.products
        .filter((p) => hasPositiveCategoryEvidence(p, effectiveCat))
        .flatMap((p) => {
          const price = knownPrice(p.id, offersByProduct.get(p.id) || [], store, now, false);
          return price?.inStock ? [{ p, paise: price.paise }] : [];
        }),
    );
  })();

  const resultFacets = (): ResultFacets => {
    const mine = matching().brand;
    const everywhere = rowsWith(mine, 'all', intent.maxPaise);
    // A store chip answers "what would I see there?", also at stores the cheapest price hides.
    const present = new Set<string>();
    for (const p of mine) {
      if (p.attributes?.Retailer) present.add(p.attributes.Retailer);
      for (const o of offersByProduct.get(p.id) || []) if (o.displayAllowed) present.add(o.store);
    }
    const sameBrands = new Map<string, { name: string; count: number }>();
    const brandRows = rowsWith(matching().any, store, intent.maxPaise);
    for (const { p } of brandRows) {
      const name = p.brand?.trim();
      if (!name || /^unknown brand$/i.test(name)) continue;
      const held = sameBrands.get(name.toLowerCase());
      if (held) held.count++;
      else sameBrands.set(name.toLowerCase(), { name, count: 1 });
    }
    const byCount = (a: { name: string; count: number }, b: { name: string; count: number }) =>
      b.count - a.count || a.name.localeCompare(b.name);
    return {
      allStores: everywhere.length,
      stores: [...present]
        .map((name) => ({ name, count: rowsWith(mine, name, intent.maxPaise).length }))
        .filter((s) => s.count > 0)
        .sort(byCount),
      allBrands: brandRows.length,
      brands: [...sameBrands.values()].sort(byCount),
      prices: pricesOf(rowsWith(mine, store, undefined))
        .map((r) => r.paise)
        .sort((a, b) => a - b),
    };
  };

  // Stage 5 fast-path for bare ambiguous queries like "4 by 6" (no product noun/category/brand)
  if (disambiguation?.blockExactOnAmbiguity && !input.category && !input.brand) {
    return {
      tier: 'alternative_types',
      intent,
      interpreted,
      nearest,
      dimension: nearest.dimension ?? null,
      impossibleSpec: nearest.impossibleSpec ?? null,
      disambiguation,
      groups: [],
      topPicks: [],
      budgetExplorer,
      cheaperEquivalents: [],
      canWatchSearch: false,
      watchQuery: input.rawQuery.trim(),
      relaxedDiscoveryQuery: disambiguation.chips[0]?.query || input.rawQuery.trim(),
      totalVisible: 0,
    };
  }

  // Stage 1 (Tier 0): Exact match satisfying all stated constraints
  const askedRows = applyIntent(matching().brand, matching().offers, intent, matcher, {
    store,
    sort: input.sort,
    now,
    budgetBasis,
  });
  const exactRows = askedRows.filter(({ p }) => fits(p));
  const unmeasured = mustFit ? askedRows.filter(({ p }) => !extractProductDimensions(p)).length : 0;

  if (exactRows.length > 0) {
    const inOrder = rankSearchResults(exactRows, {
      intent,
      offersByProduct,
      historyByProduct: input.historyByProduct,
      sort: input.sort,
      now,
      rawQuery: interpreted.corrected,
      intendedUse: interpreted.intendedUse,
      odd: matching().odd,
    });
    // A guide to the drone stands behind the drones and wins no medal among them.
    const aside = (r: (typeof inOrder)[number]) =>
      input.category !== 'books' && goesWith(r.p, interpreted.corrected);
    const right = inOrder.filter((r) => !aside(r));
    const ranked = [...right, ...inOrder.filter(aside)];
    const worthy = right.length || asksForDevice(interpreted.corrected) ? right : ranked;
    // The best price for a guitar is not the price of a bracelet with a guitar on it.
    const own = worthy.filter((r) => namesItself(r.p.name, interpreted.corrected));
    const shortlist = own.length >= 2 ? own : worthy;
    const topPicks = shortlist.length >= 2 ? selectTopPicks(shortlist) : [];
    const items: (RankedResultItem & { badge?: string; subGroup?: string })[] = ranked.map((r) => {
      let badge: string | undefined;
      let subGroup: string | undefined;
      if (nearest.dimension) {
        const cd = extractProductDimensions(r.p);
        if (cd) badge = compareDimensions(nearest.dimension, cd).deltaLabel;
      } else if (r.formFactor === 'feature-phone') {
        badge = 'Feature phone';
        subGroup = 'Feature phones';
      } else if (r.formFactor === 'smartphone') {
        badge = 'Smartphone';
        subGroup = 'Smartphones';
      }
      return { ...r, badge, subGroup };
    });

    const groups: SearchGroup[] =
      interpreted.subType === 'rack-server' || interpreted.subType === 'gpu-server'
        ? splitComputeGroups(items, interpreted.subType)
        : [
            {
              id: 'exact',
              label: 'Matching products',
              description: `${items.length} exact ${items.length === 1 ? 'match' : 'matches'}`,
              items,
            },
          ];

    // For sized queries like "Table 4 by 6", also append measured near-size tables when exact matches < 6
    if (nearest.dimension && items.length < 6) {
      const exactSet = new Set(items.map((i) => i.p.id));
      const nearRes = findNearestProducts(pool, input.offers, interpreted.corrected, {
        store,
        category: effectiveCat,
        brand: input.brand,
        now,
        limit: 8,
        defaultDimUnit: input.unitOverride,
        mustFit: input.mustFit,
      });
      const nearSized = nearRes.items.filter((m) => {
        if (exactSet.has(m.p.id) || isExcluded(m.p)) return false;
        if (intent.maxPaise != null && (!m.price || m.price.paise > intent.maxPaise)) return false;
        const cd = extractProductDimensions(m.p);
        if (!cd) return false;
        return compareDimensions(nearest.dimension!, cd).maxAxisDeltaRatio <= 0.35;
      });
      if (nearSized.length > 0) {
        groups.push({
          id: 'near_spec',
          label: 'Closest measured sizes',
          description: 'Measured alternatives close to your requested dimensions.',
          items: nearSized.map((m) => ({
            p: m.p,
            price: m.price,
            deliveredTotal: null,
            score: m.score,
            storeCount: m.price ? 1 : 0,
            reasons: [m.reason],
            badge: m.reason,
          })),
        });
      }
    }

    const lead = items[0];
    const cheaperEquivalents =
      lead && lead.price
        ? findCheaperEquivalents(lead.p, lead.price.paise, pool, offersByProduct, now, 4).map(
            (eq) => ({
              product: eq.product,
              paise: eq.price.paise,
              store: eq.price.store,
              savingsPaise: eq.savingsPaise,
              note: eq.note,
            }),
          )
        : [];

    return {
      tier: 'exact',
      ...(input.withFacets ? { facets: resultFacets() } : {}),
      unmeasured,
      intent,
      interpreted,
      nearest,
      dimension: nearest.dimension ?? null,
      impossibleSpec: nearest.impossibleSpec ?? null,
      disambiguation,
      groups,
      topPicks,
      budgetExplorer,
      cheaperEquivalents,
      canWatchSearch: Boolean(intent.maxPaise != null || effectiveCat),
      watchQuery: input.rawQuery.trim(),
      relaxedDiscoveryQuery: nearest.query || input.rawQuery.trim(),
      totalVisible: groups.reduce((s, g) => s + g.items.length, 0),
    };
  }

  const groups: SearchGroup[] = [];

  // Stage 2 (Tier 2): Keep Category + Budget, relax Brand ("Sony mobiles under ₹2,000").
  // In broad mixed categories (fashion, appliances, personal-care, etc.), only allow brand relaxation
  // when a brand was requested AND the non-brand subtype tokens (e.g. "shoes", "table") still match.
  const isMixedCategory = Boolean(effectiveCat && MIXED_CATEGORIES.has(effectiveCat));
  const requestedBrand = nearest.brand || interpreted.brand;
  const nonBrandText = requestedBrand
    ? intent.text
        .replace(
          new RegExp(`\\b${requestedBrand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'),
          ' ',
        )
        .replace(/\s+/g, ' ')
        .trim()
    : intent.text;
  const allowBudgetSubstitutes = Boolean(
    intent.maxPaise != null &&
    effectiveCat &&
    (intent.text || nearest.brand) &&
    (!isMixedCategory || Boolean(requestedBrand)),
  );
  if (allowBudgetSubstitutes) {
    const catPool = input.products.filter(
      (p) =>
        hasPositiveCategoryEvidence(p, effectiveCat!) &&
        (!input.brand || sameBrand(p.brand, input.brand)) &&
        !isExcluded(p) &&
        (!isMixedCategory || !nonBrandText || matcher(p, nonBrandText)),
    );
    const inCapRows = catPool
      .filter((p) => soldAt(p, offersByProduct.get(p.id) || [], store))
      .map((p) => {
        const pOffers = offersByProduct.get(p.id) || [];
        const price = knownPrice(p.id, pOffers, store, now, false);
        const deliv =
          budgetBasis === 'delivered' && price
            ? (pOffers
                .filter((o) => o.stock && (store === 'all' || o.store === store))
                .map((o) => landedCost(o, p.category).totalPaise)
                .filter((v): v is number => v !== null)
                .sort((a, b) => a - b)[0] ?? null)
            : (price?.paise ?? null);
        return { p, price, deliv };
      })
      .filter(
        ({ price, deliv }) =>
          price &&
          price.inStock &&
          deliv != null &&
          deliv <= intent.maxPaise! &&
          (intent.minPaise == null || deliv >= intent.minPaise),
      )
      .map(({ p, price }) => ({ p, price }));

    if (inCapRows.length > 0) {
      const ranked = rankSearchResults(inCapRows, {
        intent,
        offersByProduct,
        historyByProduct: input.historyByProduct,
        sort: input.sort,
        now,
        rawQuery: interpreted.corrected,
        intendedUse: interpreted.intendedUse,
      });
      // For phones, place smartphones & feature phones in clean labeled subGroups (never mixed silently)
      const ordered =
        effectiveCat === 'phones'
          ? [
              ...ranked.filter((r) => r.formFactor === 'smartphone'),
              ...ranked.filter((r) => r.formFactor !== 'smartphone'),
            ]
          : ranked;
      const brandName = nearest.brand
        ? nearest.brand[0].toUpperCase() + nearest.brand.slice(1)
        : intent.text;
      groups.push({
        id: 'budget_substitutes',
        label: `No ${brandName} options under ${money(intent.maxPaise)} — Best ${effectiveCat} under ${money(intent.maxPaise)}`,
        description: `Kept your ${money(intent.maxPaise)} budget and relaxed the brand constraint.`,
        items: ordered.map((r) => ({
          ...r,
          subGroup:
            r.formFactor === 'feature-phone'
              ? 'Feature phones'
              : r.formFactor === 'smartphone'
                ? 'Smartphones'
                : undefined,
          badge:
            r.formFactor === 'feature-phone'
              ? `Feature phone · Under ${money(intent.maxPaise)}`
              : r.formFactor === 'smartphone'
                ? `Smartphone · Under ${money(intent.maxPaise)}`
                : `Within ${money(intent.maxPaise)} budget`,
        })),
      });
    }

    // Stage 4 (Tier 3): Requested brand above budget, clearly separated
    const brandOverRows = catPool
      .filter((p) =>
        intent.text
          ? matcher(p, intent.text)
          : Boolean(nearest.brand && sameBrand(p.brand, nearest.brand)),
      )
      .filter((p) => soldAt(p, offersByProduct.get(p.id) || [], store))
      .map((p) => ({
        p,
        price: knownPrice(p.id, offersByProduct.get(p.id) || [], store, now, true),
      }))
      .filter(({ price }) => !price || !price.inStock || price.paise > intent.maxPaise!)
      .sort((a, b) => (a.price?.paise ?? Infinity) - (b.price?.paise ?? Infinity));

    if (brandOverRows.length > 0) {
      const rankedOver = rankSearchResults(brandOverRows, {
        intent: { ...intent, rankingMode: 'cheapest' },
        offersByProduct,
        historyByProduct: input.historyByProduct,
        sort: 'price-asc',
        now,
        rawQuery: interpreted.corrected,
      });
      groups.push({
        id: 'over_budget_brand',
        label: `Requested brand above ${money(intent.maxPaise)}`,
        description: 'Same brand options that exceed your budget cap.',
        items: rankedOver.map((r) => ({
          ...r,
          badge:
            r.price && r.price.paise > intent.maxPaise!
              ? `${money(r.price.paise - intent.maxPaise!)} over budget`
              : 'Out of stock / unpriced',
        })),
      });
    }
  }

  // Stage 3 (Tier 1): Closest genuine configurations / measured near sizes
  if (groups.length === 0 && input.rawQuery.trim().length >= 2) {
    const nearestRes = findNearestProducts(pool, input.offers, interpreted.corrected, {
      store,
      category: input.category,
      brand: input.brand,
      now,
      limit: 12,
      defaultDimUnit: input.unitOverride,
      mustFit: input.mustFit,
    });
    const nearItems = nearestRes.items.filter((m) => !isExcluded(m.p));
    if (nearItems.length > 0) {
      const asRanked: (RankedResultItem & { badge?: string; subGroup?: string })[] = nearItems.map(
        (m) => ({
          p: m.p,
          price: m.price,
          deliveredTotal: null,
          score: m.score,
          storeCount: m.price ? 1 : 0,
          formFactor: m.p.category === 'phones' ? classifyPhoneFormFactor(m.p) : undefined,
          reasons: [m.reason],
          badge: m.reason,
        }),
      );
      if (interpreted.subType === 'rack-server' || interpreted.subType === 'gpu-server') {
        groups.push(...splitComputeGroups(asRanked, interpreted.subType));
      } else {
        groups.push({
          id: 'near_spec',
          label: nearest.impossibleSpec
            ? 'Closest real configurations'
            : nearest.dimension
              ? 'Closest measured sizes'
              : 'Closest matches',
          description:
            nearest.impossibleSpec?.reason ||
            'Specs, sizes, price, or brand differ from your exact search.',
          items: asRanked,
        });
      }
    }
  }

  // Stage 5 (Tier 4): Relevant alternative products within the verified category (never cross-subtype junk in mixed categories)
  if (
    groups.length === 0 &&
    effectiveCat &&
    effectiveCat !== 'other' &&
    (!MIXED_CATEGORIES.has(effectiveCat) || !intent.text)
  ) {
    const fallbackRows = pool
      .filter(
        (p) =>
          hasPositiveCategoryEvidence(p, effectiveCat) &&
          soldAt(p, offersByProduct.get(p.id) || [], store) &&
          (!nearest.dimension || Boolean(extractProductDimensions(p))),
      )
      .map((p) => ({
        p,
        price: knownPrice(p.id, offersByProduct.get(p.id) || [], store, now, true),
      }))
      .sort(
        (a, b) =>
          (a.price ? 0 : 1) - (b.price ? 0 : 1) ||
          (a.price?.paise ?? Infinity) - (b.price?.paise ?? Infinity),
      )
      .slice(0, 12);
    if (fallbackRows.length > 0) {
      const ranked = rankSearchResults(fallbackRows, {
        intent,
        offersByProduct,
        historyByProduct: input.historyByProduct,
        sort: input.sort,
        now,
        rawQuery: interpreted.corrected,
        intendedUse: interpreted.intendedUse,
      });
      if (interpreted.subType === 'rack-server' || interpreted.subType === 'gpu-server') {
        groups.push(...splitComputeGroups(ranked, interpreted.subType));
      } else {
        groups.push({
          id: 'category_fallback',
          label: `Related ${effectiveCat} options`,
          description: 'No exact match found; showing verified items in this category.',
          items: ranked.map((r) => ({ ...r, badge: 'Category alternative' })),
        });
      }
    }
  }

  const primaryGroup = groups[0];
  const topPicks =
    primaryGroup &&
    (primaryGroup.id === 'budget_substitutes' || interpreted.rankingMode === 'cheapest-and-best') &&
    primaryGroup.items.length >= 2
      ? selectTopPicks(primaryGroup.items)
      : [];

  const relaxedDiscoveryQuery =
    intent.maxPaise != null && effectiveCat && nearest.brand
      ? `${effectiveCat === 'phones' ? 'phones' : effectiveCat} under ${Math.round(intent.maxPaise / 100)}`
      : nearest.query || input.rawQuery.trim();

  const tier: SearchTierId = primaryGroup
    ? primaryGroup.id
    : disambiguation
      ? 'alternative_types'
      : 'category_fallback';
  const totalVisible = groups.reduce((sum, g) => sum + g.items.length, 0);

  return {
    tier,
    unmeasured,
    intent,
    interpreted,
    nearest,
    dimension: nearest.dimension ?? null,
    impossibleSpec: nearest.impossibleSpec ?? null,
    disambiguation,
    groups,
    topPicks,
    budgetExplorer,
    cheaperEquivalents: [],
    canWatchSearch: Boolean(
      intent.maxPaise != null || effectiveCat || input.rawQuery.trim().length >= 3,
    ),
    watchQuery: input.rawQuery.trim(),
    relaxedDiscoveryQuery,
    totalVisible,
  };
}
