// One question to one store, one honest answer. The caller learns whether the store has the
// thing, and never how that was found out: from the store's own search page, from a web search
// and its product pages, or not at all. A store that shows a robot test or refuses is left alone.
import type { Store } from '../domain/index';
import { switchedOff } from '../domain/retailers';
import { ScrapeError, type ScrapedProduct } from '../providers/scraper';
import type { SearchCandidate } from '../providers/search';
import { readsOwnPage, readStorePage } from '../providers/store-cards';

export type StoreEnd = 'found' | 'nothing' | 'no_answer' | 'link_only' | 'busy' | 'off';
export type StoreAnswer = {
  store: Store;
  end: StoreEnd;
  /** 1 its own search page, 2 a web search and its product pages, 3 only a link to its search. */
  road: 1 | 2 | 3;
  cards: ScrapedProduct[];
  links: SearchCandidate[];
  ms: number;
  why?: string;
};
export type StoreHelp = {
  /** The store's own search page, as text. */
  page: (store: Store, question: string, ms: number) => Promise<string>;
  /** Links into this store that a web search knows. */
  web: (store: Store, question: string, ms: number) => Promise<SearchCandidate[]>;
  /** Product pages that somebody already found for this question. */
  leads?: (store: Store) => SearchCandidate[];
  /** One product page, read. */
  product: (url: string, ms: number) => Promise<ScrapedProduct>;
  /** Is a title worth opening? */
  fits?: (title: string) => boolean;
  /** When everything must be finished. */
  deadline: number;
  now?: () => number;
};

const PAGE_MS = 6000;
const WEB_MS = 6500;
/** Our own limits, not the store's doing. */
const OURS = new Set(['rate_limited', 'daily_budget', 'monthly_budget', 'paused', 'busy']);

export async function within<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, fail) => {
        timer = setTimeout(
          () => fail(new ScrapeError('timeout', 'No answer in time.', true)),
          Math.max(1, ms),
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
const codeOf = (error: unknown) => (error instanceof ScrapeError ? error.code : 'unreadable');

export async function askStore(
  store: Store,
  question: string,
  help: StoreHelp,
): Promise<StoreAnswer> {
  const now = help.now || Date.now;
  const started = now();
  const left = () => help.deadline - now();
  const own = readsOwnPage(store);
  const answer = (end: StoreEnd, road: 1 | 2 | 3, more: Partial<StoreAnswer> = {}) => ({
    store,
    end,
    road,
    cards: [],
    links: [],
    ...more,
    ms: now() - started,
  });
  /** Listings known only by name: open the first few pages that fit and read their price. */
  const open = async (found: SearchCandidate[], road: 1 | 2, why?: string) => {
    const links = found
      .filter((link) => link.store === store && (!help.fits || help.fits(link.title)))
      .slice(0, 8);
    if (!links.length) return answer(road === 1 ? 'nothing' : own ? 'no_answer' : 'link_only', road === 1 ? 1 : 3, { why });
    const opened = await Promise.allSettled(
      links.slice(0, 3).map((link) => within(help.product(link.url, left() - 300), left() - 300)),
    );
    const cards = opened.flatMap((r) =>
      r.status === 'fulfilled' && r.value.itemPrice ? [r.value] : [],
    );
    const priced = new Set(cards.map((c) => c.url));
    return answer(cards.length ? 'found' : 'link_only', road, {
      cards,
      links: links.filter((link) => !priced.has(link.url)),
      why,
    });
  };
  if (switchedOff(store)) return answer('off', 3);
  // Somebody already found the exact listing: open it and spare the store a search.
  const leads = help.leads?.(store) || [];
  if (leads.length) {
    const known = await open(leads, 2);
    if (known.cards.length) return known;
  }
  let why: string | undefined;
  if (own) {
    try {
      const ms = Math.min(PAGE_MS, left());
      const page = readStorePage(store, await within(help.page(store, question, ms), ms), now());
      if (!page.cards.length && page.links.length) return await open(page.links, 1);
      return answer(page.cards.length ? 'found' : 'nothing', 1, page);
    } catch (error) {
      why = codeOf(error);
      if (OURS.has(why)) return answer('busy', 3, { why });
    }
  }
  if (left() > 2500) {
    const ms = Math.min(WEB_MS, left() - 1500);
    return open(await within(help.web(store, question, ms), ms).catch(() => []), 2, why);
  }
  return answer(own ? 'no_answer' : 'link_only', 3, { why });
}
