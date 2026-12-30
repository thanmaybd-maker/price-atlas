// A visitor's question becomes products from the stores. Every fitting store is asked at the same
// time, what arrives is saved and can be read at once, and one search answers everybody who asks
// the same thing. How one store is asked lives in `ask-store.ts`.
import { createHash, randomUUID } from 'node:crypto';
import {
  cardOffer,
  cardProduct,
  importCards,
  importScraped,
  offers,
  postgres,
  productsByIds,
  reusableListing,
  tx,
} from '../database/postgres';
import {
  invalidateSearchCache,
  wholeCatalog,
  queryIndexedCandidates,
  syncProductSearchIndex,
} from '../database/hybrid-search';
import {
  discoveryConflict,
  goesWith,
  isExtraFor,
  anotherModel,
  isWrongBook,
  isKit,
  isImageOf,
  namesItself,
} from '../domain/discovery-guard';
import { STORE_NAMES, type Offer, type Product, type Store } from '../domain/index';
import {
  buildNearestQuery,
  findNearestProducts,
  nearestConflict,
  scoreNearestCandidate,
} from '../domain/nearest';
import {
  difference,
  farness,
  isKind,
  namesModel,
  nearByRules,
  namesNumber,
  nearestFirst,
  nearNote,
  withoutTrifles,
} from '../domain/nearness';
import { detectBrand } from '../domain/nearest';
import { applyIntent, parseQueryIntent, sameBrand, shopWords } from '../domain/query-intent';
import { meantWords } from './meant';
import { interpretQuery } from '../domain/query-interpreter';
import { retailers, retailerSearchUrl, storesToAsk } from '../domain/retailers';
import { matchesQuery, normalizeQuery, stripConversationalFillers } from '../domain/search';
import { disambiguationChipsFor, discoveryExpansionsFor } from '../domain/synonyms';
import { categoryFor } from '../matching/index';
import {
  canonicalRetailUrl,
  ScrapeError,
  scrapeSearchHtml,
  type ScrapedProduct,
} from '../providers/scraper';
import { assistQuery, geminiConfigured } from '../providers/gemini';
import { bingProducts, duckDuckGoProducts, type SearchCandidate } from '../providers/search';
import { readsOwnPage } from '../providers/store-cards';
import { cachedAgentResearch } from './agent-research-cache';
import { askStore, within, type StoreAnswer, type StoreHelp } from './ask-store';
import { MAX_PAID_CREDITS_PER_REQUEST } from './credit-budget';
import { fetchProductWithBudget, openShops, reserveSource, reserveStores } from './index';
import { backfillKeepaForUrl } from './keepa-backfill';
import { setting } from './settings';
import { storeLinks } from './web-search';

export type StoreNote = {
  store: Store;
  method: string;
  status: string;
  ms?: number;
  /** How many fitting products it showed, and the lowest price among them in paise. */
  count?: number;
  best?: number;
  loose?: boolean;
  over?: number;
};
export type LookupData = {
  productIds: string[];
  /** The thing asked for, but above the budget: shown apart, never as a match. */
  overIds?: string[];
  candidates: SearchCandidate[];
  sources: StoreNote[];
  /** Every store that is asked, known before the first one answers. */
  asked?: Store[];
  /** Place in the line while the site is full. */
  place?: number;
  /** The question as it was understood, when it was typed another way. */
  meant?: string;
  /** Things that go with what was asked: the filter for the vacuum cleaner. */
  extras?: { title: string; url: string; store: Store; itemPrice: number }[];
  message?: string;
  searchLinks?: { store: Store; url: string }[];
  nearest?: boolean;
  nearestQuery?: string;
  /** The nearest real things, when (almost) nobody sells exactly this. */
  near?: {
    busy?: boolean;
    note: string;
    /** What the shops were asked instead. */
    words: string[];
    ids: string[];
    /** What is different about each one. */
    why: Record<string, string>;
  };
  /** "Did you mean Hot Wheels?" with what the shops have for it. Offered, never forced. */
  guess?: { words: string; ids: string[]; busy?: boolean };
};
/** May this question cost so many credits of a paid service? */
export type Pay = (credits: number) => Promise<boolean>;
type Found = Map<string, { product: Product; offers: Offer[] }>;

export function lookupIdentity(
  value: string,
  store: Store | 'all' = 'all',
  nearest = false,
  exact = false,
) {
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
        `retailers-v14:${nearest && !url ? `nearest:${store}` : url ? 'url' : exact ? `exact:${store}` : store}:${keyTarget}`,
      )
      .digest('hex'),
  };
}

/** Searches that run in this process, readable while the stores are still answering. */
const running = new Map<string, { data: LookupData; found: Found }>();

async function load(ids: string[]): Promise<Found> {
  if (!ids.length) return new Map();
  const [products, prices] = await Promise.all([productsByIds(ids), offers(ids)]);
  return new Map(
    products.map((product) => [
      product.id,
      { product, offers: prices.filter((o) => o.productId === product.id) },
    ]),
  );
}

function view(state: string, data: LookupData, found: Found, store: string | undefined) {
  const items = (data.productIds || []).flatMap((id) => found.get(id) || []);
  const over = (data.overIds || []).flatMap((id) => found.get(id) || []);
  const near = (data.near?.ids || []).flatMap((id) => found.get(id) || []);
  const guess = (data.guess?.ids || []).flatMap((id) => found.get(id) || []);
  return {
    ...data,
    state,
    products: items.map((x) => x.product),
    over: over.map((x) => x.product),
    nearProducts: near.map((x) => x.product),
    guessProducts: guess.map((x) => x.product),
    offers: [...new Set([...items, ...over, ...near, ...guess])]
      .flatMap((x) => x.offers)
      .filter((o) => !store || o.store === store),
  };
}

export async function lookupStatus(
  value: string,
  store: Store | 'all' = 'all',
  options: { nearest?: boolean; exact?: boolean } = {},
) {
  const { key } = lookupIdentity(value, store, Boolean(options.nearest), options.exact);
  const requested = store === 'all' ? parseQueryIntent(value).store : store;
  const now = running.get(key);
  if (now) return { ...view('pending', now.data, now.found, requested), cached: false };
  const row = (
    await postgres().query(
      'SELECT state,data FROM atlas.search_cache WHERE query_key=$1 AND expires_at>$2',
      [key, Date.now()],
    )
  ).rows[0];
  if (!row) return null;
  const data = row.data as LookupData;
  const found =
    row.state === 'complete'
      ? await load([
          ...new Set([
            ...(data.productIds || []),
            ...(data.overIds || []),
            ...(data.near?.ids || []),
            ...(data.guess?.ids || []),
          ]),
        ])
      : new Map();
  return { ...view(row.state, data, found, requested), cached: true };
}

// ---- the line: a full site makes people wait a moment instead of turning them away ----
let active = 0;
const line: { go: () => void; note: (place: number) => void; later: boolean }[] = [];
const renumber = () => line.forEach((one, i) => one.note(i + 1));
/** Everybody's first round goes before anybody's search for nearest things. */
async function takeTurn(note: (place: number) => void, later = false) {
  if (active < setting('ATLAS_SEARCHES_AT_ONCE', 2, 30)) {
    active++;
    return true;
  }
  if (line.length >= 100) return false;
  return new Promise<boolean>((done) => {
    const one = {
      note,
      later,
      go: () => {
        clearTimeout(timer);
        active++;
        note(0);
        done(true);
      },
    };
    const timer = setTimeout(() => {
      line.splice(line.indexOf(one), 1);
      renumber();
      done(false);
    }, 30_000);
    const behind = later ? -1 : line.findIndex((other) => other.later);
    if (behind < 0) line.push(one);
    else line.splice(behind, 0, one);
    renumber();
  });
}
function giveTurn() {
  active = Math.max(0, active - 1);
  line.shift()?.go();
  renumber();
}

// ---- saving: results of several stores and several visitors go into one database step ----
/** A lost answer leaves a trace: the step and the error code, never the question or a key. */
const lost = (step: string, error: unknown) =>
  console.error(
    JSON.stringify({
      event: 'search_step_failed',
      step,
      code: (error as { code?: string })?.code || (error as Error)?.message?.slice(0, 120),
    }),
  );
type Batch = { cards: ScrapedProduct[]; done: (ids: string[]) => void; fail: (e: unknown) => void };
const waiting: Batch[] = [];
/** Small steps, a few side by side: one step for a full hall would run into the database's limits. */
const CARDS_AT_ONCE = 120;
const LANES = 3;
let lanes = 0;
async function saveGroup(group: Batch[]): Promise<void> {
  try {
    const results = await importCards(
      group.flatMap((g) => g.cards),
      `lookup-${randomUUID()}`,
    );
    let at = 0;
    for (const g of group) {
      g.done(results.slice(at, at + g.cards.length).map((r) => r.productId));
      at += g.cards.length;
    }
  } catch (error) {
    if (group.length === 1) return group[0].fail(error);
    // One bad listing must not cost the others: each half is tried again, down to the bad one.
    const half = Math.ceil(group.length / 2);
    await saveGroup(group.slice(0, half));
    await saveGroup(group.slice(half));
  }
}
async function saveWaiting() {
  if (lanes >= LANES) return;
  lanes++;
  try {
    while (waiting.length) {
      let cards = 0;
      const full = waiting.findIndex((one) => (cards += one.cards.length) > CARDS_AT_ONCE);
      await saveGroup(waiting.splice(0, full < 0 ? waiting.length : Math.max(1, full)));
    }
  } finally {
    lanes--;
  }
}
const saveCards = (cards: ScrapedProduct[]) =>
  new Promise<string[]>((done, fail) => {
    waiting.push({ cards, done, fail });
    void saveWaiting();
  });

/** What the words mean: which stores to ask, with which words, and what counts as an answer. */
export function planLookup(q: string, scope: Store | 'all' = 'all', nearest = false) {
  const closest = buildNearestQuery(q);
  const nearestPlan = nearest ? closest : null;
  const intent = parseQueryIntent(q);
  const store = scope === 'all' ? intent.store || scope : scope;
  const raw = nearestPlan
    ? nearestPlan.brand && nearestPlan.maxPaise != null
      ? `${nearestPlan.category === 'phones' ? 'phones' : nearestPlan.category || ''} under ${Math.round(nearestPlan.maxPaise / 100)}`.trim()
      : discoveryExpansionsFor(q)[0] || nearestPlan.query
    : shopWords(q) || intent.category?.replace(/-/g, ' ') || q;
  // Clean conversational filler words (e.g. "huge one", "collection") and split compounds
  // ("bat man" -> "batman") for long non-spec queries before searching external store pages.
  let phrase = raw;
  if (!nearestPlan && !closest.specs.length && !closest.dimension) {
    const all = normalizeQuery(raw).split(' ').filter(Boolean);
    const kept = stripConversationalFillers(all);
    if (kept.length < all.length && kept.length >= 2) phrase = kept.join(' ');
  }
  const relaxed =
    !nearestPlan &&
    normalizeQuery(phrase) !== normalizeQuery(raw) &&
    !closest.specs.length &&
    !closest.dimension &&
    intent.maxPaise == null &&
    intent.minPaise == null;
  const inferred = nearestPlan?.category || categoryFor(phrase, {});
  const category = inferred !== 'other' ? inferred : intent.category || 'other';
  const excluded = disambiguationChipsFor(q)?.excludePatterns || [];
  const allowed = (title: string) => !excluded.some((re) => re.test(title));

  /**
   * Does this listing answer the question? `extra` goes with the answer but is not it, `over` is
   * the right thing above the budget.
   */
  const judge = (card: ScrapedProduct): 'yes' | 'extra' | 'over' | 'no' => {
    const product = cardProduct(card);
    const offer = cardOffer(card, product.id, 'look');
    if (!offer || !allowed(product.name)) return 'no';
    const among = { store: store === 'all' ? undefined : store };
    if (nearestPlan)
      return !nearestConflict(product.name, nearestPlan, q) &&
        scoreNearestCandidate(product, nearestPlan, q)
        ? 'yes'
        : 'no';
    const book = /^97[89]/.test(card.attributes.ISBN || '');
    if (book ? isWrongBook(product.name, q) : isExtraFor(product.name, q)) return 'extra';
    if (applyIntent([product], [offer], intent, matchesQuery, among).length) return 'yes';
    const { maxPaise, ...open } = intent;
    if (
      maxPaise != null &&
      offer.itemPrice > maxPaise &&
      offer.itemPrice <= maxPaise * 1.5 &&
      applyIntent([product], [offer], open, matchesQuery, among).length
    )
      return 'over';
    return relaxed && scoreNearestCandidate(product, closest, q) ? 'yes' : 'no';
  };
  /** Is a page worth opening, going by its title alone? */
  const fits = (title: string) => {
    if (!allowed(title) || (!nearestPlan && discoveryConflict(title, q))) return false;
    const words = stripConversationalFillers(
      normalizeQuery(nearestPlan ? phrase : intent.text || phrase)
        .split(' ')
        .filter((w) => w.length > 2 && !['the', 'and', 'for', 'buy', 'price'].includes(w)),
    );
    const name = normalizeQuery(title);
    const hits = words.filter((w) => name.includes(w)).length;
    return (
      hits / Math.max(1, words.length) >= 0.6 ||
      (words.length >= 3 && hits >= 2) ||
      matchesQuery({ name: title, brand: '', subtitle: '' }, phrase)
    );
  };
  return {
    nearestPlan,
    intent,
    store,
    phrase,
    category,
    judge,
    fits,
    impossible: Boolean(closest.impossibleSpec),
  };
}
type Plan = ReturnType<typeof planLookup>;

async function savedMatches(q: string, plan: Plan) {
  const { nearestPlan, intent, store } = plan;
  const indexed = await queryIndexedCandidates(interpretQuery(nearestPlan ? plan.phrase : q), {
    category: nearestPlan?.category || intent.category,
    store,
    limit: 160,
  }).catch((error) => {
    // No index at all is one thing. A busy database is another: asking it for everything instead
    // would make it busier, and the shops are being asked anyway.
    if (error?.code === '42P01') return { products: [], offers: [], indexed: false };
    lost('saved', error);
    return { products: [], offers: [], indexed: true };
  });
  const { products, offers: prices } = indexed.indexed ? indexed : await wholeCatalog();
  const matches = nearestPlan
    ? findNearestProducts(products, prices, q, { store, limit: 24 }).items.map((row) => row.p)
    : applyIntent(products, prices, intent, matchesQuery, { store }).map((row) => row.p);
  return matches
    .filter(
      (p) =>
        store === 'all' ||
        p.attributes.Retailer === store ||
        prices.some((o) => o.productId === p.id && o.store === store),
    )
    .filter((p) => nearestPlan || !goesWith(p, q))
    .slice(0, 40)
    .map((p) => p.id);
}

const STATUS: Record<StoreAnswer['end'], string> = {
  found: 'complete',
  nothing: 'no_results',
  no_answer: 'unavailable',
  link_only: 'candidates_only',
  busy: 'busy',
  off: 'disabled',
};
const METHOD = { 1: 'store-search', 2: 'web-search', 3: 'store-link' } as const;

/** Asks the stores and writes into `data` and `found` as the answers arrive. */
async function askStores(
  q: string,
  plan: Plan,
  data: LookupData,
  found: Found,
  options: {
    beforeNetwork?: () => Promise<void>;
    pay?: Pay;
    signal?: AbortSignal;
    /** Our own limit is reached: only what is saved, no shop is asked. */
    refused?: unknown;
    /** The second round: only shops whose page can be read, and not for long. */
    second?: boolean;
  },
) {
  const place = new Map<string, number>();
  const spots = new Map<string, { later: number; first: number; at: number }>();
  /** The thing itself before its sister model, what can be bought before what is sold out. */
  const show = (ids: string[], first: number) => {
    ids.forEach((id, i) => {
      const one = found.get(id);
      const later =
        (one && anotherModel(one.product.name, q) ? 2000 : 0) +
        (one && !namesItself(one.product.name, q) ? 1500 : 0) +
        (one && isImageOf(one.product.name, q) ? 60 : 0) +
        (one && isKit(one.product.name, q) ? 20 : 0) +
        (one && !one.offers.some((o) => o.stock) ? 500 : 0);
      const seen = spots.get(id);
      if (!seen || first + i < seen.first + seen.at) spots.set(id, { later, first, at: i });
      place.set(id, Math.min(place.get(id) ?? Infinity, first + i + later));
    });
    data.productIds = [...place.keys()].sort((a, b) => place.get(a)! - place.get(b)!);
  };
  /**
   * The last word, when every shop has answered: what is equally right stands by price. For an
   * exact model that is everything in one group; for "guitar" what the shops themselves put in
   * front stays in front. A price far below all the others is doubtful and waits behind them.
   */
  const cheapestFirst = () => {
    const exact = namesModel(q);
    const lowest = (id: string) => {
      const prices = (found.get(id)?.offers || []).filter((o) => o.stock).map((o) => o.itemPrice);
      return prices.length ? Math.min(...prices) : null;
    };
    const rows = [...spots].map(([id, s]) => ({
      id,
      group: [s.later, s.first, exact ? 0 : s.at < 3 ? 0 : s.at < 8 ? 1 : 2],
      paise: lowest(id),
    }));
    const middle = new Map<string, number>();
    for (const r of rows) {
      const key = r.group.join();
      if (middle.has(key)) continue;
      const all = rows
        .filter((o) => o.group.join() === key && o.paise)
        .map((o) => o.paise!)
        .sort((a, b) => a - b);
      middle.set(key, all.length >= 4 ? all[Math.floor(all.length / 2)] : 0);
    }
    const odd = (r: (typeof rows)[number]) =>
      Number(r.paise == null || r.paise < middle.get(r.group.join())! * 0.35);
    data.productIds = rows
      .sort(
        (a, b) =>
          a.group[0] - b.group[0] ||
          a.group[1] - b.group[1] ||
          a.group[2] - b.group[2] ||
          odd(a) - odd(b) ||
          (a.paise ?? Infinity) - (b.paise ?? Infinity),
      )
      .map((r) => r.id);
  };
  const leads = await cachedAgentResearch(plan.nearestPlan ? plan.phrase : q).catch(() => null);
  const open = await openShops().catch(() => new Set<Store>());
  const brand = detectBrand(q);
  const wide: Store[] =
    plan.store !== 'all'
      ? [plan.store]
      : plan.intent.stores?.length
        ? [...plan.intent.stores]
        : [
            ...new Set([
              ...storesToAsk(plan.category, q),
              ...(leads?.candidates.map((c) => c.store) || []),
            ]),
          ].filter((store) => {
            const { agent, ownBrand } = retailers[store];
            // A shop that sells only its own brand has nothing to say about a Sony.
            return (
              !agent || (open.has(store) && !(ownBrand && brand && !sameBrand(ownBrand, brand)))
            );
          });
  const stores =
    options.second && plan.store === 'all' ? wide.filter((s) => readsOwnPage(s)).slice(0, 7) : wide;
  data.asked = stores;
  data.searchLinks = stores.map((store) => ({ store, url: retailerSearchUrl(store, plan.phrase) }));
  // What is already known is on the page before the first store answers.
  const known = savedMatches(q, plan)
    .then(async (ids) => {
      for (const [id, one] of await load(ids)) if (!found.has(id)) found.set(id, one);
      show(
        ids.filter((id) => found.has(id)),
        1000,
      );
    })
    .catch((error) => lost('saved matches', error));
  const everyone = (status: string) => {
    for (const store of stores) data.sources.push({ store, method: 'deferred', status });
  };
  let turn = false;
  try {
    if (options.signal?.aborted) return everyone('aborted');
    if (options.refused) return everyone('busy');
    try {
      await options.beforeNetwork?.();
    } catch (error) {
      data.message = error instanceof ScrapeError ? error.message : undefined;
      return everyone('busy');
    }
    turn = await takeTurn((n) => (data.place = n || undefined), options.second);
    if (!turn) return everyone('busy');
    const deadline = Date.now() + (options.second ? 8_000 : 14_000);
    const listed = (store: Store) => leads?.candidates.filter((c) => c.store === store) || [];
    // One step for all search pages; a store with a known listing may never need its page.
    const room = await reserveStores(stores.filter((s) => readsOwnPage(s) && !listed(s).length));
    const closed = stores.filter((store) => !readsOwnPage(store));
    let shared: Promise<SearchCandidate[]> | undefined;
    const help: StoreHelp = {
      deadline,
      fits: plan.fits,
      page: async (store, question, ms) => {
        const refused = room.get(store);
        if (refused) throw new ScrapeError(refused, 'Our own limit for this store is reached.');
        if (listed(store).length) await reserveSource(store, { transport: 'direct' });
        const max = plan.nearestPlan ? null : plan.intent.maxPaise;
        return scrapeSearchHtml(
          question,
          store,
          { transport: 'direct', timeoutMs: ms },
          undefined,
          max ? Math.floor(max / 100) : undefined,
        );
      },
      leads: listed,
      web: async (store, question, ms) => {
        // One web search covers all stores without a readable page; a store that failed gets its own.
        if (closed.includes(store))
          return (
            await (shared ||= storeLinks(
              question,
              closed,
              ms,
              fetch,
              async () => (await options.pay?.(2)) || false,
            ))
          ).filter((link) => link.store === store);
        const free = await within(duckDuckGoProducts(question, store), ms / 2).catch(() => []);
        return free.length ? free : within(bingProducts(question, store), ms / 2).catch(() => []);
      },
      product: (url, ms) =>
        fetchProductWithBudget(url, Math.min(9000, Math.max(1500, ms)), () => false),
    };
    const most = plan.store === 'all' ? 12 : 30;
    await Promise.all(
      stores.map(async (store) => {
        const answer = await askStore(store, plan.phrase, help);
        const note: StoreNote = {
          store,
          method: METHOD[answer.road],
          status:
            answer.end === 'no_answer' && answer.why === 'blocked' ? 'blocked' : STATUS[answer.end],
          ms: answer.ms,
        };
        const right: ScrapedProduct[] = [];
        const over: ScrapedProduct[] = [];
        for (const card of answer.cards) {
          const verdict = plan.judge(card);
          if (verdict === 'yes') right.push(card);
          else if (verdict === 'over') over.push(card);
          else if (verdict === 'extra' && (data.extras ||= []).length < 12)
            data.extras.push({
              title: card.title,
              url: card.url,
              store,
              itemPrice: card.itemPrice!,
            });
        }
        data.candidates.push(...answer.links.filter((link) => plan.fits(link.title)).slice(0, 4));
        const sister = (card: ScrapedProduct) => anotherModel(card.title, q);
        const about = (card: ScrapedProduct) =>
          (sister(card) ? 2 : 0) +
          (namesItself(card.title, q) && !isImageOf(card.title, q) ? 0 : 1);
        const cards = right.sort((a, b) => about(a) - about(b)).slice(0, most);
        if (cards.length) {
          try {
            const ids = await saveCards(cards);
            for (const [id, one] of await load([...new Set(ids)])) found.set(id, one);
            // A shop where the word mostly stands on other things comes after the shops that sell it.
            const sells = right.filter((c) => namesItself(c.title, q) && !isImageOf(c.title, q));
            show(
              [...new Set(ids)].filter((id) => found.has(id)),
              sells.length * 2 >= right.length ? 0 : 40,
            );
            note.count = right.length;
            const same = cards.filter((c) => about(c) === about(cards[0]));
            if (about(cards[0]) % 2) note.loose = true;
            note.best = Math.min(
              ...(same.length ? same : cards).filter((c) => c.stock).map((c) => c.itemPrice!),
            );
            if (!Number.isFinite(note.best)) delete note.best;
          } catch (error) {
            lost(`save ${store}`, error);
            note.status = 'not_saved';
          }
        } else if (answer.end === 'found') note.status = 'no_results';
        if (!cards.length && over.length) {
          over.sort((a, b) => a.itemPrice! - b.itemPrice!);
          note.over = over[0].itemPrice!;
          const ids = await saveCards(over.slice(0, 3)).catch(() => []);
          for (const [id, one] of await load(ids)) found.set(id, one);
          const price = (id: string) =>
            Math.min(...(found.get(id)?.offers || []).map((o) => o.itemPrice));
          data.overIds = [...new Set([...(data.overIds || []), ...ids])]
            .filter((id) => found.has(id))
            .sort((a, b) => price(a) - price(b))
            .slice(0, 8);
        }
        data.sources.push(note);
      }),
    );
  } finally {
    if (turn) giveTurn();
    await known;
    cheapestFirst();
  }
}

/**
 * With fewer right things than this, the nearest ones are looked up as well. One exact model that
 * is found is enough; for "guitar" a single one would be a poor shelf.
 */
const enough = (q: string) => (namesModel(q) ? 1 : 3);

/** The things on the page that are what was asked for and can be bought. */
function rightOnes(q: string, data: LookupData, found: Found) {
  return data.productIds.filter((id) => {
    const one = found.get(id);
    const name = one?.product.name || '';
    return (
      one &&
      one.offers.some((o) => o.stock) &&
      !goesWith(one.product, q) &&
      !anotherModel(name, q) &&
      !isImageOf(name, q) &&
      namesItself(name, q)
    );
  });
}

/** "2 GB storage 128 GB RAM phone" is the same question in another order. */
const sameWords = (a: string, b: string) => {
  const sorted = (text: string) =>
    normalizeQuery(text)
      .replace(/(\d) (?=(?:gb|tb|mb|mah|inch|kg|ml|cm|mm|feet|ft|l|w)\b)/g, '$1')
      .split(' ')
      .filter((w) => w && !/^(?:by|x|with|and|of|the|a|an|for)$/.test(w))
      .sort()
      .join(' ');
  return sorted(a) === sorted(b);
};

/** The words only sound right: the shops are asked for what was probably meant, too. */
async function askGuess(
  words: string,
  scope: Store | 'all',
  data: LookupData,
  found: Found,
  options: { signal?: AbortSignal },
) {
  data.guess = { words, ids: [], busy: true };
  const part: LookupData = { productIds: [], candidates: [], sources: [] };
  await askStores(words, planLookup(words, scope), part, found, { ...options, second: true }).catch(
    (error) => lost('guess', error),
  );
  const ids = rightOnes(words, part, found);
  data.guess = { words, ids: (ids.length ? ids : part.productIds).slice(0, 12) };
}

/**
 * Nobody sells a pen drive of 10 TB. The shops are asked for what comes closest, and the answers
 * stand by how far they are from the wish. Gemini may say what to ask for; what is shown and what
 * it costs always comes from the shops.
 */
async function askNearest(
  q: string,
  scope: Store | 'all',
  data: LookupData,
  found: Found,
  options: { refused?: unknown; signal?: AbortSignal },
) {
  const rules = nearByRules(q);
  const wise =
    geminiConfigured() && !options.refused
      ? (await within(assistQuery(q), 5000).catch(() => null))?.near
      : undefined;
  const near = { ...rules, ...(wise || {}) };
  const budget = parseQueryIntent(q).maxPaise;
  // Which phone is the newest the shops know better than Gemini: they are asked for the line.
  const order = namesNumber(q) ? [...rules.tries, ...near.tries] : [...near.tries, ...rules.tries];
  // The question itself has just been asked.
  const tries = [...new Set(order.map((t) => t.trim()))]
    .filter((t) => normalizeQuery(t) !== normalizeQuery(q))
    .slice(0, 2);
  if (!tries.length) tries.push(near.thing);
  data.near = { busy: true, note: '', words: tries, ids: [], why: {} };
  // What Gemini calls the thing is safer than the last words of the question.
  const kind = (name: string) => isKind(name, near.thing);
  const rounds = [
    { words: tries[0], max: undefined as number | undefined },
    // Something inside the budget is asked for with the plain thing, whatever brand it is.
    ...(budget != null
      ? [{ words: near.thing, max: budget as number | undefined }]
      : tries[1]
        ? [{ words: tries[1], max: undefined }]
        : []),
  ];
  const answers: string[] = [];
  const askFor = (some: typeof rounds) =>
    Promise.all(
      some.map(async ({ words, max }) => {
        const part: LookupData = { productIds: [], candidates: [], sources: [] };
        const plan = planLookup(words, scope);
        await askStores(
          words,
          {
            ...plan,
            intent: { ...plan.intent, maxPaise: max },
            judge: (card) => {
              const product = cardProduct(card);
              return cardOffer(card, product.id, 'look') && kind(product.name) ? 'yes' : 'no';
            },
            fits: () => false,
          },
          part,
          found,
          { ...options, second: true },
        ).catch((error) => lost('nearest', error));
        answers.push(...part.productIds);
      }),
    );
  const collect = () => {
    const right = new Set(rightOnes(q, data, found));
    const rows = [...new Set([...data.productIds, ...(data.overIds || []), ...answers])]
      .filter((id) => !right.has(id))
      .flatMap((id) => {
        const one = found.get(id);
        if (!one || !kind(one.product.name) || goesWith(one.product, q)) return [];
        const offer = one.offers
          .filter((o) => scope === 'all' || o.store === scope)
          .sort((a, b) => Number(b.stock) - Number(a.stock) || a.itemPrice - b.itemPrice)[0];
        if (!offer) return [];
        const price = { paise: offer.itemPrice, stock: offer.stock };
        return [
          {
            row: { id, product: one.product, store: offer.store, price },
            far: farness(one.product, price, q),
            paise: offer.itemPrice,
          },
        ];
      });
    return nearestFirst(withoutTrifles(rows)).slice(0, 16);
  };
  await askFor(rounds);
  let best = collect();
  // Still nothing near: then the plain thing. Every shop has a drone.
  if (!best.length && !rounds.some((r) => normalizeQuery(r.words) === normalizeQuery(near.thing))) {
    const plain = { words: near.thing, max: undefined };
    rounds.push(plain);
    await askFor([plain]);
    best = collect();
  }
  data.near = best.length
    ? {
        note: nearNote(
          q,
          best.map((b) => ({ product: b.product, paise: b.price.paise, store: b.store })),
        ),
        words: rounds.map((r) => r.words),
        ids: best.map((b) => b.id),
        why: Object.fromEntries(best.map((b) => [b.id, difference(b.product, b.price, q)])),
      }
    : undefined;
}

/** A pasted product address: read that one page, with the paid way as a last resort. */
async function readLink(
  url: string,
  data: LookupData,
  options: { searchMore?: boolean; beforeNetwork?: () => Promise<void>; maxPaidCredits?: number },
) {
  const { store } = canonicalRetailUrl(url);
  data.asked = [store];
  data.candidates.push({ store, url, title: 'Submitted product link · live price unverified' });
  const note = (status: string) => data.sources.push({ store, method: 'product-page', status });
  try {
    const cached = await reusableListing(url);
    if (cached && !options.searchMore) data.productIds.push(cached.productId);
    else {
      await options.beforeNetwork?.();
      const configuredCap =
        options.maxPaidCredits !== undefined
          ? options.maxPaidCredits
          : Number(process.env.LOOKUP_MAX_CREDITS || 10);
      const maximum = Math.max(0, Math.min(MAX_PAID_CREDITS_PER_REQUEST, configuredCap));
      let credits = 0;
      const scraped = await fetchProductWithBudget(url, 30_000, (cost) => {
        if (credits + cost > maximum || !Number.isFinite(maximum)) return false;
        credits += cost;
        return true;
      });
      const imported = await importScraped(scraped, `lookup-${randomUUID()}`);
      // New Amazon products get their real past prices at once (no-op without a Keepa key).
      await backfillKeepaForUrl(url).catch(() => null);
      data.productIds.push(imported.productId);
    }
    note('complete');
  } catch (error) {
    data.message =
      error instanceof ScrapeError
        ? error.message
        : 'Product details could not be verified. Try the direct retailer product URL.';
    note(error instanceof ScrapeError ? error.code : 'unavailable');
  }
}

function closingWords(data: LookupData, plan: Plan | null) {
  const found = data.productIds.length;
  const stopped = (...codes: string[]) => data.sources.some((s) => codes.includes(s.status));
  if (plan?.nearestPlan)
    return found
      ? `Found ${found} closest option${found === 1 ? '' : 's'} for “${plan.nearestPlan.query}”. Specs or variants differ from your exact search.`
      : stopped('rate_limited', 'busy')
        ? 'The stores are busy. Please try again in a minute, or open a store link below.'
        : `No closest verified listings were returned for “${plan.nearestPlan.query}” right now. Try the store links below or paste a direct product URL.`;
  if (found || data.near?.ids.length || data.guess?.ids.length || data.message) return data.message;
  // Not one shop said a word: that is the connection, not the product.
  if (
    data.sources.length > 2 &&
    data.sources.every((x) => ['unavailable', 'timeout'].includes(x.status))
  )
    return 'No shop could be reached just now. Check the internet connection and search again.';
  return stopped('rate_limited', 'busy')
    ? 'The stores are busy. Please try again in a minute, or paste a direct product URL.'
    : 'No store showed this. Try the brand or the model name, or paste the address of a product page.';
}

export async function discoverProducts(
  value: string,
  scope: Store | 'all' = 'all',
  options: {
    searchMore?: boolean;
    nearest?: boolean;
    /** The visitor wants exactly the words that were typed. */
    exact?: boolean;
    maxPaidCredits?: number;
    beforeNetwork?: () => Promise<void>;
    pay?: Pay;
    signal?: AbortSignal;
  } = {},
) {
  const nearest = Boolean(options.nearest);
  const { q, url, key } = lookupIdentity(value, scope, nearest, options.exact);
  let plan = url ? null : planLookup(q, scope, nearest);
  const claimed = await tx(async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`search:${key}`]);
    const prior = (
      await c.query(
        'SELECT state,data FROM atlas.search_cache WHERE query_key=$1 AND expires_at>$2',
        [key, Date.now()],
      )
    ).rows[0];
    const emptyNearest =
      Boolean(plan?.nearestPlan) && prior?.state === 'complete' && !prior.data?.productIds?.length;
    if (prior && ((!options.searchMore && !emptyNearest) || prior.state === 'pending'))
      return false;
    await c.query(
      "INSERT INTO atlas.search_cache VALUES($1,'pending','{}'::jsonb,$2) ON CONFLICT(query_key) DO UPDATE SET state='pending',data='{}'::jsonb,expires_at=excluded.expires_at",
      [key, Date.now() + 90000],
    );
    return true;
  });
  if (!claimed) return lookupStatus(q, scope, { nearest, exact: options.exact });
  const data: LookupData = {
    productIds: [],
    candidates: [],
    sources: [],
    ...(plan?.nearestPlan ? { nearest: true, nearestQuery: plan.nearestPlan.query } : {}),
  };
  const found: Found = new Map();
  running.set(key, { data, found });
  try {
    // Enforce rate limiting BEFORE calling Gemini (meantWords) or any external store.
    if (options.beforeNetwork) {
      try {
        await options.beforeNetwork();
      } catch (error) {
        data.message = error instanceof ScrapeError ? error.message : 'Fresh discovery is busy.';
        await postgres()
          .query('DELETE FROM atlas.search_cache WHERE query_key=$1', [key])
          .catch(() => {});
        const busyStores = url
          ? [canonicalRetailUrl(url).store]
          : plan?.store && plan.store !== 'all'
            ? [plan.store]
            : storesToAsk(plan?.category || 'other', value);
        data.asked = busyStores;
        if (url)
          for (const s of busyStores)
            data.sources.push({ store: s, method: 'deferred', status: 'busy' });
        // Nobody stands before an empty page: what is saved is shown, no shop is asked.
        else await askStores(q, plan!, data, found, { refused: error });
        return {
          ...view('complete', data, found, scope === 'all' ? undefined : scope),
          cached: false,
        };
      }
    }
    const innerOptions = { ...options, beforeNetwork: undefined };
    if (url) await readLink(url, data, innerOptions);
    else {
      const words = nearest || options.exact ? q : await meantWords(q);
      if (words !== q) {
        plan = planLookup(words, scope);
        data.meant = words;
      }
      const round = askStores(words, plan!, data, found, innerOptions);
      if (nearest) await round;
      else {
        // Our own rules know at once that such a thing is not made; Gemini knows it a moment later.
        const hopeless = plan!.impossible;
        const verdict =
          hopeless || !geminiConfigured()
            ? Promise.resolve(hopeless)
            : assistQuery(q).then(
                (a) => a.near?.real === false,
                () => false,
              );
        const heard =
          geminiConfigured() && !options.exact
            ? within(assistQuery(q), 9000).then(
                // "half wheels" are two known words, so nobody corrected them before the shops
                // were asked. What Gemini makes of them is asked as well.
                (a) => a.guess || a.refined,
                () => undefined,
              )
            : Promise.resolve(undefined);
        const guessed = heard.then((guess) =>
          guess && !sameWords(guess, words)
            ? askGuess(guess, plan!.store, data, found, { signal: options.signal })
            : undefined,
        );
        const second = (async () => {
          const early = await Promise.race([verdict, round.then(() => false)]);
          if (!early) {
            await round;
            if (rightOnes(words, data, found).length >= enough(words)) return;
          }
          // Words that were only misheard have no nearest thing of their own, as long as what was
          // meant is on sale.
          await guessed.catch(() => {});
          if (data.guess?.ids.length) return;
          await askNearest(words, plan!.store, data, found, { signal: options.signal });
        })();
        await Promise.all([
          round,
          second.catch((error) => lost('nearest', error)),
          guessed.catch((error) => lost('guess', error)),
        ]);
        // What the shops really sell counts more than what Gemini believes. A handful of things
        // that only borrow the name of something that is not out yet stand beside the real ones.
        const right = rightOnes(words, data, found).length;
        if (data.near && right >= enough(words)) {
          if ((await verdict) && right < 6) data.near.note = 'These come close to it, too.';
          else delete data.near;
        }
      }
    }
    delete data.place;
    data.message = closingWords(data, plan);
    await postgres().query(
      "UPDATE atlas.search_cache SET state='complete',data=$2,expires_at=$3 WHERE query_key=$1",
      // An answer cut short by our own limits is not kept, so the next visitor gets a real one.
      [
        key,
        data,
        Date.now() +
          (data.productIds.length && !data.sources.some((s) => s.status === 'busy')
            ? 6 * 3600000
            : data.productIds.length
              ? 60000
              : 20000),
      ],
    );
  } catch (error) {
    await postgres()
      .query('DELETE FROM atlas.search_cache WHERE query_key=$1', [key])
      .catch(() => {});
    throw error;
  } finally {
    running.delete(key);
  }
  if (data.productIds.length) {
    await syncProductSearchIndex(data.productIds).catch(() => {});
    invalidateSearchCache(q);
  }
  return { ...(await lookupStatus(q, scope, { nearest, exact: options.exact })), cached: false };
}
