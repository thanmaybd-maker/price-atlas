import { backfillKeepaForUrl } from './keepa-backfill';
import { createHash, randomUUID } from 'node:crypto';
import {
  postgres,
  tx,
  catalog,
  findProduct,
  offers,
  importScraped,
  reusableListing,
} from '../database/postgres';
import {
  invalidateSearchCache,
  queryIndexedCandidates,
  syncProductSearchIndex,
} from '../database/hybrid-search';
import { interpretQuery } from '../domain/query-interpreter';
import { matchesQuery, normalizeQuery, stripConversationalFillers } from '../domain/search';
import { discoveryConflict } from '../domain/discovery-guard';
import { parseQueryIntent, applyIntent, soldAt } from '../domain/query-intent';
import {
  buildNearestQuery,
  findNearestProducts,
  nearestConflict,
  scoreNearestCandidate,
} from '../domain/nearest';
import { disambiguationChipsFor, discoveryExpansionsFor } from '../domain/synonyms';
import { canonicalRetailUrl, scrapeSearchHtml, ScrapeError } from '../providers/scraper';
import {
  parseSearchHtml,
  duckDuckGoProducts,
  bingProducts,
  type SearchCandidate,
} from '../providers/search';
import { livePolicy } from '../providers/live';
import { reserveSource, fetchProductWithBudget } from './index';
import {
  amazonSearchCards,
  flipkartSearchCards,
  tinyFishConfigured,
  tinyFishSearch,
  tinyFishSearchHtml,
} from '../providers/tinyfish';
import type { ScrapedProduct } from '../providers/scraper';
import { STORE_NAMES, eligible, type Store } from '../domain/index';
import { retailers, storesForCategory, retailerSearchUrl } from '../domain/retailers';
import { categoryFor } from '../matching/index';
import { MAX_PAID_CREDITS_PER_REQUEST } from './credit-budget';
import { cachedAgentResearch } from './agent-research-cache';

export type LookupData = {
  productIds: string[];
  candidates: SearchCandidate[];
  sources: { store: Store; method: string; status: string }[];
  message?: string;
  searchLinks?: { store: Store; url: string }[];
  nearest?: boolean;
  nearestQuery?: string;
};
export function lookupIdentity(value: string, store: Store | 'all' = 'all', nearest = false) {
  const q = value.trim();
  if (q.length < 2 || q.length > 2000 || (!/^https?:\/\//i.test(q) && q.length > 160))
    throw new ScrapeError(
      'invalid_query',
      'Enter a product name (2–160 characters) or a supported product URL.',
    );
  let url: string | null = null;
  if (/^https?:\/\//i.test(q)) {
    try {
      url = canonicalRetailUrl(q).url;
    } catch {
      throw new ScrapeError(
        'invalid_query',
        `Use a direct HTTPS product URL from: ${STORE_NAMES.join(', ')}.`,
      );
    }
  }
  if (!url && normalizeQuery(q).length < 2)
    throw new ScrapeError('invalid_query', 'Enter a product name or model.');
  const keyTarget =
    nearest && !url
      ? normalizeQuery(buildNearestQuery(q).query) || normalizeQuery(q)
      : url || normalizeQuery(q);
  return {
    q,
    url,
    key: createHash('sha256')
      .update(
        `retailers-v7:${nearest && !url ? `nearest:${store}` : url ? 'url' : store}:${keyTarget}`,
      )
      .digest('hex'),
  };
}
export async function lookupStatus(
  value: string,
  store: Store | 'all' = 'all',
  options: { nearest?: boolean } = {},
) {
  const { key } = lookupIdentity(value, store, Boolean(options.nearest));
  const row = (
    await postgres().query(
      'SELECT state,data FROM atlas.search_cache WHERE query_key=$1 AND expires_at>$2',
      [key, Date.now()],
    )
  ).rows[0];
  if (!row) return null;
  const data = row.data as LookupData;
  const requestedStore = store === 'all' ? parseQueryIntent(value).store : store;
  const products =
    row.state === 'complete'
      ? (await Promise.all((data.productIds || []).map((id) => findProduct(id)))).filter(Boolean)
      : [];
  const ids = data.productIds || [];
  const current =
    row.state === 'complete' && ids.length
      ? (await Promise.all(ids.map((id) => offers(id))))
          .flat()
          .filter((o) => !requestedStore || o.store === requestedStore)
      : [];
  return { state: row.state, ...data, products, offers: current, cached: true };
}
const MAX_ACTIVE_DISCOVERIES = 2;
let activeNetworkDiscoveries = 0;

const GENERAL_DISCOVERY_STORES: Store[] = [
  'Amazon',
  'Flipkart',
  'Meesho',
  'JioMart',
  'Croma',
  'Reliance Digital',
];

export async function discoverProducts(
  value: string,
  scope: Store | 'all' = 'all',
  options: {
    searchMore?: boolean;
    nearest?: boolean;
    beforeNetwork?: () => Promise<void>;
    signal?: AbortSignal;
  } = {},
) {
  const nearestMode = Boolean(options.nearest);
  const { q, url, key } = lookupIdentity(value, scope, nearestMode);
  const nearestPlan = nearestMode && !url ? buildNearestQuery(q) : null;
  const intent = parseQueryIntent(q);
  const effectiveScope = scope === 'all' ? intent.store || scope : scope;
  const disambiguation = !url ? disambiguationChipsFor(q) : null;
  const expansions = nearestPlan ? discoveryExpansionsFor(q) : [];
  const baseNearest = !url ? buildNearestQuery(q) : null;
  const rawSearchPhrase = nearestPlan
    ? nearestPlan.brand && nearestPlan.maxPaise != null
      ? `${nearestPlan.category === 'phones' ? 'phones' : nearestPlan.category || ''} under ${Math.round(nearestPlan.maxPaise / 100)}`.trim()
      : expansions[0] || nearestPlan.query
    : intent.text || intent.category?.replace(/-/g, ' ') || q;
  // Clean conversational filler words (e.g. "huge one", "collection") and split compounds
  // ("bat man" -> "batman") for long non-spec queries before searching external store pages.
  const searchPhrase = (() => {
    if (nearestPlan || !baseNearest || baseNearest.specs.length > 0 || baseNearest.dimension) {
      return rawSearchPhrase;
    }
    const normTokens = normalizeQuery(rawSearchPhrase).split(' ').filter(Boolean);
    const cleanedTokens = stripConversationalFillers(normTokens);
    if (cleanedTokens.length < normTokens.length && cleanedTokens.length >= 2) {
      return cleanedTokens.join(' ');
    }
    return rawSearchPhrase;
  })();
  const fillerRelaxed =
    !nearestPlan && normalizeQuery(searchPhrase) !== normalizeQuery(rawSearchPhrase);
  const claimed = await tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`search:${key}`]);
    const prior = (
      await c.query(
        'SELECT state,data FROM atlas.search_cache WHERE query_key=$1 AND expires_at>$2',
        [key, Date.now()],
      )
    ).rows[0];
    const priorEmptyNearest =
      Boolean(nearestPlan) &&
      prior?.state === 'complete' &&
      !(Array.isArray(prior.data?.productIds) && prior.data.productIds.length > 0);
    if (prior && ((!options.searchMore && !priorEmptyNearest) || prior.state === 'pending'))
      return false;
    await c.query(
      "INSERT INTO atlas.search_cache VALUES($1,'pending','{}'::jsonb,$2) ON CONFLICT(query_key) DO UPDATE SET state='pending',data='{}'::jsonb,expires_at=excluded.expires_at",
      [key, Date.now() + 90000],
    );
    return true;
  });
  if (!claimed) return lookupStatus(q, scope, { nearest: nearestMode });
  const data: LookupData = {
    productIds: [],
    candidates: [],
    sources: [],
    ...(nearestPlan ? { nearest: true, nearestQuery: nearestPlan.query } : {}),
  };
  let plannedStores: Store[] = [];
  let networkAllowed = false;
  const beforeNetwork = async () => {
    if (networkAllowed) return;
    await options.beforeNetwork?.();
    networkAllowed = true;
  };
  let credits = 0;
  const maximumCredits = url
    ? Math.max(
        0,
        Math.min(MAX_PAID_CREDITS_PER_REQUEST, Number(process.env.LOOKUP_MAX_CREDITS || 10)),
      )
    : 0;
  const allowPaid = (cost: number) => {
    // Names and broad searches are always free. A direct supported URL is an
    // explicit request to verify that one listing, within the shared budgets.
    if (!url && cost > 0) return false;
    if (credits + cost > maximumCredits || !Number.isFinite(maximumCredits)) return false;
    credits += cost;
    return true;
  };
  // Direct URL verification keeps 45 s for proxied store pages; name searches finish
  // quickly so results arrive together instead of trickling in 20+ seconds later.
  const deadline = Date.now() + (url ? 45000 : 14000);
  // Priced search-result cards (Amazon), imported without a second page read.
  const searchCards = new Map<string, ScrapedProduct>();
  const importUrl = async (destination: string) => {
    const cached = await reusableListing(destination);
    if (cached && !options.searchMore) return cached.productId;
    await beforeNetwork();
    if (Date.now() > deadline - 5000)
      throw new ScrapeError(
        'lookup_timeout',
        'Lookup time limit reached. Try a direct product link.',
      );
    const scraped = await fetchProductWithBudget(
      destination,
      // A single pasted/selected product page gets time for a proxied fetch (Amazon via
      // Firecrawl often needs 15-25 s); broad searches keep the short limit.
      Math.min(destination === url ? 30000 : 10000, deadline - Date.now() - 1000),
      allowPaid,
    );
    const imported = await importScraped(scraped, `lookup-${randomUUID()}`);
    // New Amazon products get their real past prices at once (no-op without a Keepa key).
    await backfillKeepaForUrl(destination).catch(() => null);
    return imported.productId;
  };
  try {
    if (url) {
      const identity = canonicalRetailUrl(url);
      data.candidates.push({
        store: identity.store,
        url,
        title: 'Submitted product link · live price unverified',
      });
      data.productIds.push(await importUrl(url));
      data.sources.push({ store: identity.store, method: 'product-page', status: 'complete' });
    } else {
      const interpreted = interpretQuery(nearestPlan ? searchPhrase : q);
      const indexed = await queryIndexedCandidates(interpreted, {
        category: nearestPlan?.category || intent.category,
        store: effectiveScope,
        limit: 160,
      }).catch(() => ({ products: [], offers: [], indexed: false }));
      const allProducts = indexed.indexed ? indexed.products : await catalog();
      const currentOffers = indexed.indexed ? indexed.offers : await offers();
      const existing = nearestPlan
        ? findNearestProducts(allProducts, currentOffers, q, {
            store: effectiveScope,
            limit: 24,
          }).items.map((row) => row.p)
        : applyIntent(allProducts, currentOffers, intent, matchesQuery, {
            store: effectiveScope,
          }).map((row) => row.p);
      const scoped = existing.filter(
        (p) =>
          effectiveScope === 'all' ||
          p.attributes.Retailer === effectiveScope ||
          currentOffers.some((o) => o.productId === p.id && o.store === effectiveScope),
      );
      const inferredCategory = nearestPlan?.category || categoryFor(searchPhrase, {});
      const effectiveCategory =
        inferredCategory !== 'other'
          ? inferredCategory
          : intent.category || scoped[0]?.category || 'other';
      plannedStores =
        effectiveScope === 'all'
          ? effectiveCategory === 'other'
            ? GENERAL_DISCOVERY_STORES
            : storesForCategory(effectiveCategory)
          : [effectiveScope];
      data.searchLinks = plannedStores.map((store) => ({
        store,
        url: retailerSearchUrl(store, searchPhrase),
      }));
      data.productIds.push(...scoped.slice(0, 40).map((p) => p.id));
      const researched = await cachedAgentResearch(nearestPlan ? searchPhrase : q).catch(
        () => null,
      );
      // "iphone 16 amazon and flipkart" checks exactly those two.
      if (effectiveScope === 'all' && intent.stores?.length) plannedStores = [...intent.stores];
      else if (effectiveScope === 'all')
        plannedStores = [
          ...new Set([...plannedStores, ...(researched?.candidates.map((c) => c.store) || [])]),
        ];
      const recordedStores = new Set(
        currentOffers
          .filter((o) => data.productIds.includes(o.productId) && eligible(o))
          .map((o) => o.store),
      );
      const uncheckedStores = plannedStores.filter(
        (store) =>
          options.searchMore ||
          // A thin catalog result still checks the stores: one recorded product must not
          // stop a search from finding the other models and retailers.
          scoped.length < 12 ||
          !recordedStores.has(store) ||
          Boolean(researched?.candidates.some((c) => c.store === store)),
      );
      for (const store of plannedStores.filter((store) => !uncheckedStores.includes(store)))
        data.sources.push({ store, method: 'recorded-catalog', status: 'complete' });
      if (scoped.length && !nearestPlan)
        data.message =
          'Showing recorded catalog matches and retailer check outcomes. Open a retailer link to verify checkout details.';
      if (uncheckedStores.length) {
        if (options.signal?.aborted || activeNetworkDiscoveries >= MAX_ACTIVE_DISCOVERIES) {
          for (const store of uncheckedStores) {
            data.sources.push({
              store,
              method: 'deferred',
              status: options.signal?.aborted ? 'aborted' : 'busy',
            });
          }
        } else {
          await beforeNetwork();
          activeNetworkDiscoveries++;
          try {
            await Promise.all(
              uncheckedStores.map(async (store) => {
                if (options.signal?.aborted) return;
                let candidates: SearchCandidate[] = [],
                  method = 'direct';
                const agentLeads = researched?.candidates.filter((c) => c.store === store) || [];
                let blocked = false;
                try {
                  if (!livePolicy(store).search)
                    throw new ScrapeError('disabled', 'Search is disabled for this retailer.');
                  try {
                    if (agentLeads.length) {
                      candidates = agentLeads;
                      method = 'antigravity-research-cache';
                    }
                    // The store's own search page through TinyFish (free tier, real browser):
                    // many listings per store instead of one or two.
                    if (candidates.length < 6 && tinyFishConfigured()) {
                      const searchUrl = retailerSearchUrl(store, searchPhrase);
                      const wait = Math.max(5000, Math.min(10000, deadline - Date.now() - 4000));
                      let listed: SearchCandidate[] = [];
                      if (store === 'Amazon') {
                        // Amazon cards carry their own ASIN and printed price.
                        const html = await tinyFishSearchHtml(searchUrl, wait, [
                          '[data-component-type="s-search-result"]',
                        ]).catch(() => null);
                        if (html) {
                          try {
                            listed = parseSearchHtml(html, store, 30);
                          } catch {}
                          for (const card of amazonSearchCards(html))
                            searchCards.set(card.url, card);
                        }
                      } else if (store === 'Flipkart') {
                        // Flipkart cards carry their own product id and selling price too.
                        const html = await tinyFishSearchHtml(searchUrl, wait, [
                          'div[data-id]',
                        ]).catch(() => null);
                        const cards = html ? flipkartSearchCards(html) : [];
                        for (const card of cards) searchCards.set(card.url, card);
                        listed = cards.slice(0, 30).map((card) => ({
                          url: card.url,
                          store,
                          title: card.title,
                        }));
                        if (!listed.length)
                          listed = (await tinyFishSearch(searchUrl, store, wait).catch(
                            () => [],
                          )) as SearchCandidate[];
                      } else
                        listed = (await tinyFishSearch(searchUrl, store, wait).catch(
                          () => [],
                        )) as SearchCandidate[];
                      if (listed.length) {
                        const known = new Set(candidates.map((c) => c.url));
                        candidates = [...candidates, ...listed.filter((c) => !known.has(c.url))];
                        method = agentLeads.length ? method : 'tinyfish-search';
                      }
                    }
                    if (!candidates.length && !retailers[store].discoveryFirst) {
                      await reserveSource(store, { transport: 'direct' });
                      const rawHtml = await scrapeSearchHtml(searchPhrase, store, {
                        transport: 'direct',
                        timeoutMs: 4500,
                      });
                      if (store === 'Amazon') {
                        for (const card of amazonSearchCards(rawHtml))
                          searchCards.set(card.url, card);
                      } else if (store === 'Flipkart') {
                        for (const card of flipkartSearchCards(rawHtml))
                          searchCards.set(card.url, card);
                      }
                      candidates = parseSearchHtml(rawHtml, store);
                    }
                  } catch (e) {
                    blocked = e instanceof ScrapeError && e.code === 'blocked';
                    if (
                      e instanceof ScrapeError &&
                      ['daily_budget', 'monthly_budget', 'paused', 'rate_limited'].includes(e.code)
                    )
                      throw e;
                  }
                  if (!candidates.length && Date.now() < deadline - 5000) {
                    method = 'web-search';
                    try {
                      await reserveSource(store, { transport: 'direct' });
                      candidates = await duckDuckGoProducts(searchPhrase, store);
                    } catch (e) {
                      blocked ||= e instanceof ScrapeError && e.code === 'blocked';
                      if (
                        e instanceof ScrapeError &&
                        ['daily_budget', 'monthly_budget', 'paused', 'rate_limited'].includes(
                          e.code,
                        )
                      )
                        throw e;
                    }
                  }
                  if (!candidates.length && Date.now() < deadline - 5000) {
                    method = 'web-search-rss';
                    await reserveSource(store, { transport: 'direct' });
                    candidates = await bingProducts(searchPhrase, store);
                  }
                  const rawWords = normalizeQuery(searchPhrase)
                    .split(' ')
                    .filter(
                      (w) => w.length > 2 && !['the', 'and', 'for', 'buy', 'price'].includes(w),
                    );
                  const words = stripConversationalFillers(rawWords);
                  let relevant: SearchCandidate[];
                  const excludePatterns = disambiguation?.excludePatterns || [];
                  const notExcluded = (title: string) =>
                    !excludePatterns.some((re) => re.test(title));
                  if (nearestPlan) {
                    const scoredCandidates = candidates
                      .filter((c) => notExcluded(c.title))
                      .map((c) => ({
                        c,
                        match: scoreNearestCandidate(
                          {
                            name: c.title,
                            brand: '',
                            subtitle: '',
                            category: categoryFor(c.title, {}),
                          },
                          nearestPlan,
                          q,
                        ),
                      }))
                      .filter(
                        (
                          row,
                        ): row is {
                          c: SearchCandidate;
                          match: NonNullable<ReturnType<typeof scoreNearestCandidate>>;
                        } => row.match !== null,
                      );
                    const sameBrandPool =
                      nearestPlan.brand &&
                      nearestPlan.maxPaise == null &&
                      scoredCandidates.some((r) => r.match.sameBrand)
                        ? scoredCandidates.filter((r) => r.match.sameBrand)
                        : scoredCandidates;
                    relevant = sameBrandPool
                      .sort((a, b) => b.match.score - a.match.score)
                      .map(({ c }) => c);
                  } else {
                    relevant = candidates
                      .filter((c) => notExcluded(c.title) && !discoveryConflict(c.title, q))
                      .map((c) => {
                        const normTitle = normalizeQuery(c.title);
                        const matchedCount = words.filter((w) => normTitle.includes(w)).length;
                        return {
                          c,
                          matchedCount,
                          score: matchedCount / Math.max(1, words.length),
                        };
                      })
                      .filter(
                        ({ c, matchedCount, score }) =>
                          score >= 0.6 ||
                          (words.length >= 3 && matchedCount >= 2) ||
                          matchesQuery({ name: c.title, brand: '', subtitle: '' }, searchPhrase),
                      )
                      .sort((a, b) => b.score - a.score || b.matchedCount - a.matchedCount)
                      .map(({ c }) => c);
                  }
                  data.candidates.push(...relevant.slice(0, 12));
                  let imported = false;
                  let failure: unknown;
                  // Priced result cards become products straight away; other listings are verified
                  // on their product pages in parallel, so one search spans many products and stores.
                  const exactCards = relevant.filter((c) => searchCards.has(c.url));
                  // Neighbouring results fill out model searches only when they share the primary
                  // brand/keyword (never pulling sponsored HP laptops into a Lenovo/ASUS search).
                  const leadWord = words[0];
                  const padSimilar =
                    !nearestPlan &&
                    Boolean(intent.text) &&
                    intent.maxPaise == null &&
                    intent.minPaise == null &&
                    Boolean(leadWord);
                  const similar = padSimilar
                    ? candidates.filter(
                        (c) =>
                          searchCards.has(c.url) &&
                          !relevant.includes(c) &&
                          normalizeQuery(c.title).includes(leadWord) &&
                          (inferredCategory === 'other' ||
                            categoryFor(c.title, {}) === inferredCategory),
                      )
                    : [];
                  const carded = [...exactCards, ...similar].slice(0, 16);
                  const loose = new Set(similar.map((c) => c.url));
                  const toVerify = relevant
                    .filter((c) => !searchCards.has(c.url))
                    .slice(0, effectiveScope === 'all' ? Math.max(0, 5 - carded.length) + 1 : 10);
                  const keep = async (id: string) => {
                    const p = await findProduct(id);
                    if (!p) return null;
                    if (nearestPlan) {
                      if (nearestConflict(p.name, nearestPlan, q) || !notExcluded(p.name))
                        return null;
                      if (effectiveScope !== 'all' && !soldAt(p, await offers(id), effectiveScope))
                        return null;
                      return id;
                    }
                    if (!notExcluded(p.name)) return null;
                    const pOffers = await offers(id);
                    if (
                      applyIntent([p], pOffers, intent, matchesQuery, {
                        store: effectiveScope,
                      }).length
                    ) {
                      return id;
                    }
                    if (
                      fillerRelaxed &&
                      baseNearest &&
                      baseNearest.specs.length === 0 &&
                      !baseNearest.dimension &&
                      intent.maxPaise == null &&
                      intent.minPaise == null &&
                      scoreNearestCandidate(p, baseNearest, q) !== null &&
                      (effectiveScope === 'all' || soldAt(p, pOffers, effectiveScope))
                    ) {
                      return id;
                    }
                    return null;
                  };
                  const tasks: Array<() => Promise<string | null>> = [
                    ...carded.map((c) => async () => {
                      if (options.signal?.aborted || Date.now() > deadline - 3000) return null;
                      const id = (
                        await importScraped(searchCards.get(c.url)!, `lookup-${randomUUID()}`)
                      ).productId;
                      if (!loose.has(c.url)) return keep(id);
                      const p = await findProduct(id);
                      return p &&
                        applyIntent([p], await offers(id), { ...intent, text: '' }, () => true, {
                          store: effectiveScope,
                        }).length
                        ? id
                        : null;
                    }),
                    ...toVerify.map((selected) => async () => {
                      if (options.signal?.aborted || Date.now() > deadline - 4000) return null;
                      return keep(await importUrl(selected.url));
                    }),
                  ];
                  let taskIdx = 0;
                  const settled: PromiseSettledResult<string | null>[] = [];
                  const runWorker = async () => {
                    while (taskIdx < tasks.length) {
                      if (options.signal?.aborted || Date.now() > deadline - 3000) break;
                      const fn = tasks[taskIdx++];
                      try {
                        settled.push({ status: 'fulfilled', value: await fn() });
                      } catch (reason) {
                        settled.push({ status: 'rejected', reason });
                      }
                    }
                  };
                  await Promise.all([runWorker(), runWorker()]);
                  for (const r of settled) {
                    if (r.status === 'fulfilled' && r.value) {
                      data.productIds.push(r.value);
                      imported = true;
                    } else if (r.status === 'rejected') failure = r.reason;
                  }
                  data.sources.push({
                    store,
                    method,
                    status: imported
                      ? 'complete'
                      : failure instanceof ScrapeError
                        ? failure.code
                        : blocked && !relevant.length
                          ? 'blocked'
                          : relevant.length
                            ? 'candidates_only'
                            : 'no_results',
                  });
                } catch (error) {
                  data.sources.push({
                    store,
                    method,
                    status: error instanceof ScrapeError ? error.code : 'unavailable',
                  });
                }
              }),
            );
          } finally {
            activeNetworkDiscoveries = Math.max(0, activeNetworkDiscoveries - 1);
          }
        }
      }
    }
  } catch (error) {
    data.message =
      error instanceof ScrapeError
        ? error.message
        : 'Product details could not be verified. Try the direct retailer product URL.';
    if (url) {
      const { store } = canonicalRetailUrl(url);
      data.sources.push({
        store,
        method: 'product-page',
        status: error instanceof ScrapeError ? error.code : 'unavailable',
      });
    }
  }
  data.productIds = [...new Set(data.productIds)];
  for (const store of plannedStores)
    if (!data.sources.some((source) => source.store === store))
      data.sources.push({ store, method: 'not-started', status: 'not_checked' });
  if (url && !data.sources.length) {
    const { store } = canonicalRetailUrl(url);
    data.sources.push({
      store,
      method: 'product-page',
      status: data.productIds.length ? 'complete' : 'unavailable',
    });
  }
  if (nearestPlan) {
    data.message = data.productIds.length
      ? `Found ${data.productIds.length} closest option${data.productIds.length === 1 ? '' : 's'} for “${nearestPlan.query}”. Specs or variants differ from your exact search.`
      : data.sources.some((s) => s.status === 'rate_limited')
        ? 'The stores are busy. Please try again in a minute, or open a store link below.'
        : `No closest verified listings were returned for “${nearestPlan.query}” right now. Try the store links below or paste a direct product URL.`;
  } else if (!data.productIds.length && !data.message)
    data.message = data.sources.some((s) => s.status === 'rate_limited')
      ? 'The stores are busy. Please try again in a minute, or paste a direct product URL.'
      : data.sources.some((s) => ['daily_budget', 'monthly_budget'].includes(s.status))
        ? 'The shared collection allowance has been reached. Recorded results and store search links remain available; collection resumes after the budget resets.'
        : 'No verified product details were available. Try a more specific model name or paste a supported retailer product URL.';
  if (data.productIds.length > 0) {
    await syncProductSearchIndex(data.productIds).catch(() => {});
    invalidateSearchCache();
  }
  await postgres().query(
    "UPDATE atlas.search_cache SET state='complete',data=$2,expires_at=$3 WHERE query_key=$1",
    [key, data, Date.now() + (data.productIds.length ? 6 * 3600000 : 120000)],
  );
  return { ...(await lookupStatus(q, scope, { nearest: nearestMode })), cached: false };
}
