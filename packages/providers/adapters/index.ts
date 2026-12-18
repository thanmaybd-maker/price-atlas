// Registry and parallel Promise.allSettled runner for one-file-per-retailer adapters.
import type { Category, Store } from '../../domain/index';
import type { InterpretedQuery } from '../../domain/query-interpreter';
import type { SearchCandidate } from '../search';
import { amazonAdapter } from './amazon';
import { flipkartAdapter } from './flipkart';
import { cromaAdapter } from './croma';
import { relianceDigitalAdapter } from './reliance-digital';
import { vijaySalesAdapter } from './vijay-sales';
import { tataCliqAdapter } from './tata-cliq';
import { jiomartAdapter } from './jiomart';
import { googleShoppingSerpApiAdapter } from './google-shopping-serpapi';
import { createPageReadingAdapter } from './base';
import { getAdapterMetricsSummary, recordAdapterMetric, resetAdapterMetrics } from './metrics';
import type {
  AdapterSearchOptions,
  AdapterTelemetry,
  DualQueryResult,
  RetailerAdapter,
} from './types';

export * from './types';
export { applyAffiliateTag } from './affiliate';
export { createPageReadingAdapter } from './base';
export { getAdapterMetricsSummary, recordAdapterMetric, resetAdapterMetrics };
export {
  amazonAdapter,
  flipkartAdapter,
  cromaAdapter,
  relianceDigitalAdapter,
  vijaySalesAdapter,
  tataCliqAdapter,
  jiomartAdapter,
  googleShoppingSerpApiAdapter,
};

export const DEDICATED_STORE_ADAPTERS: Partial<Record<Store, RetailerAdapter>> = {
  Amazon: amazonAdapter,
  Flipkart: flipkartAdapter,
  Croma: cromaAdapter,
  'Reliance Digital': relianceDigitalAdapter,
  'Vijay Sales': vijaySalesAdapter,
  'Tata CLiQ': tataCliqAdapter,
  JioMart: jiomartAdapter,
};

export const RETAILER_ADAPTERS: Record<string, RetailerAdapter> = {
  amazon_in: amazonAdapter,
  flipkart: flipkartAdapter,
  croma: cromaAdapter,
  reliance_digital: relianceDigitalAdapter,
  vijay_sales: vijaySalesAdapter,
  tata_cliq: tataCliqAdapter,
  jiomart: jiomartAdapter,
  google_shopping_serpapi: googleShoppingSerpApiAdapter,
};

const CATEGORY_SEARCH_NOUN: Partial<Record<Category, string>> = {
  phones: 'mobile phone',
  laptops: 'laptop',
  tablets: 'tablet',
  wearables: 'smartwatch',
  audio: 'headphones',
  monitors: 'monitor',
  tvs: 'smart tv',
  computers: 'rack server workstation',
  furniture: 'table furniture',
  appliances: 'home appliance',
  beauty: 'beauty skincare',
  'personal-care': 'personal care',
  books: 'book',
  stationery: 'calculator stationery',
  accessories: 'accessory',
};

/** Return the dedicated adapter if present, otherwise a registry-backed adapter for that store. */
export function createStoreAdapter(store: Store): RetailerAdapter {
  return DEDICATED_STORE_ADAPTERS[store] || createPageReadingAdapter(store);
}

/** Enumerate registered first-class adapters for diagnostics and API reporting. */
export function listRegisteredAdapters() {
  return Object.values(RETAILER_ADAPTERS).map((a) => ({
    id: a.id,
    store: a.store || null,
    sourceLabel: a.sourceLabel,
    dedicatedFile: a.dedicatedFile,
    tier: a.capabilities.integrationTier,
  }));
}

async function runSingleAdapter(
  adapter: RetailerAdapter,
  q: InterpretedQuery,
  opts: AdapterSearchOptions,
): Promise<{ candidates: SearchCandidate[]; telemetry: AdapterTelemetry }> {
  const timeoutMs = opts.timeoutMs ?? 4000;
  const queryText = (opts.queryOverride ?? q.corrected ?? q.raw).trim();
  const t0 = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const res = await Promise.race([
      adapter.search(q, { ...opts, timeoutMs }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
      }),
    ]);
    const latencyMs = Math.round(performance.now() - t0);
    const status = res.disabled
      ? ('disabled' as const)
      : adapter.capabilities.integrationTier === 'search_link'
        ? ('search_link_only' as const)
        : ('ok' as const);
    const telemetry: AdapterTelemetry = {
      id: adapter.id,
      store: adapter.store,
      sourceLabel: adapter.sourceLabel,
      latencyMs,
      status,
      count: res.candidates.length,
      queryText,
    };
    recordAdapterMetric(telemetry);
    return { candidates: res.candidates, telemetry };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - t0);
    const msg = err instanceof Error ? err.message : 'failed';
    const status = msg === 'timeout' ? ('timeout' as const) : ('error' as const);
    const telemetry: AdapterTelemetry = {
      id: adapter.id,
      store: adapter.store,
      sourceLabel: adapter.sourceLabel,
      latencyMs,
      status,
      count: 0,
      queryText,
      error: msg,
    };
    recordAdapterMetric(telemetry);
    return { candidates: [], telemetry };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function runRetailerAdapters(
  targets: (Store | RetailerAdapter)[],
  q: InterpretedQuery,
  opts: AdapterSearchOptions = {},
): Promise<{ candidates: SearchCandidate[]; telemetry: AdapterTelemetry[] }> {
  const adapters = targets.map((t) => (typeof t === 'string' ? createStoreAdapter(t) : t));
  const settled = await Promise.allSettled(adapters.map((a) => runSingleAdapter(a, q, opts)));

  const candidates: SearchCandidate[] = [];
  const telemetry: AdapterTelemetry[] = [];
  for (const r of settled) {
    if (r.status === 'fulfilled') {
      candidates.push(...r.value.candidates);
      telemetry.push(r.value.telemetry);
    }
  }
  return { candidates, telemetry };
}

/**
 * B1 dual-query retrieval: runs the full parsed query alongside a category-only
 * price-sorted query (when a brand + category constraint exist) so cross-brand
 * budget recovery has genuine low-price alternatives from all retailers.
 */
export async function runDualQueryAdapters(
  targets: (Store | RetailerAdapter)[],
  q: InterpretedQuery,
  opts: AdapterSearchOptions = {},
): Promise<DualQueryResult> {
  const catNoun = q.productType ? CATEGORY_SEARCH_NOUN[q.productType] : undefined;
  const budgetStr = q.maxPaise != null ? ` under ${Math.round(q.maxPaise / 100)}` : '';
  const needsCategoryFallback = Boolean(catNoun && (q.brand || q.maxPaise != null));

  const primaryPromise = runRetailerAdapters(targets, q, opts);
  const fallbackPromise = needsCategoryFallback
    ? runRetailerAdapters(targets, q, {
        ...opts,
        sortByPrice: true,
        queryOverride: `${catNoun}${budgetStr}`.trim(),
      })
    : Promise.resolve({ candidates: [] as SearchCandidate[], telemetry: [] as AdapterTelemetry[] });

  const [primaryRes, fallbackRes] = await Promise.all([primaryPromise, fallbackPromise]);
  const seenUrls = new Set<string>();
  const combined: SearchCandidate[] = [];
  for (const cand of [...primaryRes.candidates, ...fallbackRes.candidates]) {
    if (seenUrls.has(cand.url)) continue;
    seenUrls.add(cand.url);
    combined.push(cand);
  }

  return {
    primary: primaryRes.candidates,
    categoryFallback: fallbackRes.candidates,
    combined,
    telemetry: [...primaryRes.telemetry, ...fallbackRes.telemetry],
  };
}
