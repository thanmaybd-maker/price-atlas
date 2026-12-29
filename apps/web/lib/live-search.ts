// One question to all shops, told as it happens. The request that asks the shops stays open until
// the last one has answered; meanwhile this looks a few times a second at what is there already.
import { money, type Offer, type Product, type Store } from '../../../packages/domain/index';
import type { LookupSource } from '../../../packages/domain/retailer-outcomes';
import type { SearchCandidate } from '../../../packages/providers/search';

export type LiveAnswer = {
  state?: string;
  products: Product[];
  /** Right, but above the budget. */
  over: Product[];
  offers: Offer[];
  sources: LookupSource[];
  /** Every shop that is asked, known before the first one answers. */
  asked: Store[];
  /** Place in the line while the site is full. */
  place?: number;
  extras: { title: string; url: string; store: Store; itemPrice: number }[];
  candidates: SearchCandidate[];
  searchLinks: { store: Store; url: string }[];
  message?: string;
  /** The nearest real things, when (almost) nobody sells exactly what was typed. */
  near?: {
    busy?: boolean;
    note: string;
    words: string[];
    ids: string[];
    why: Record<string, string>;
  };
  nearProducts: Product[];
  /** How the question was understood, when it was typed another way. */
  meant?: string;
  /** "Did you mean Hot Wheels?" and what the shops have for it. */
  guess?: { words: string; ids: string[]; busy?: boolean };
  guessProducts: Product[];
};
type Question = { query: string; store?: string; searchMore?: boolean; exact?: boolean };

const complete = (raw: Partial<LiveAnswer> | null): LiveAnswer => ({
  ...raw,
  products: raw?.products || [],
  over: raw?.over || [],
  nearProducts: raw?.nearProducts || [],
  guessProducts: raw?.guessProducts || [],
  offers: raw?.offers || [],
  sources: raw?.sources || [],
  asked: raw?.asked || [],
  extras: raw?.extras || [],
  candidates: raw?.candidates || [],
  searchLinks: raw?.searchLinks || [],
});
const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((done) => {
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', () => (clearTimeout(timer), done()), { once: true });
  });

const FIRST_LOOK = 250;
const LOOK_AGAIN = 700;
const GIVE_UP = 60_000;

export async function liveSearch(
  question: Question,
  signal: AbortSignal,
  onNews: (answer: LiveAnswer) => void = () => {},
): Promise<LiveAnswer> {
  const store = question.store || 'all';
  const address = `/api/v1/discovery?q=${encodeURIComponent(question.query)}&store=${encodeURIComponent(store)}${question.exact ? '&exact=1' : ''}`;
  let last = '';
  /** Looks once. Only something new is told; a failed look is no reason to stop. */
  const look = async () => {
    try {
      const response = await fetch(address, { signal });
      if (!response.ok) return null;
      const answer = complete(await response.json());
      const news = `${answer.asked.length}:${answer.products.length}:${answer.over.length}:${answer.sources.length}:${answer.place || 0}:${answer.near ? answer.near.ids.length + 1 : 0}:${answer.guess ? answer.guess.ids.length + 1 : 0}:${answer.meant || ''}`;
      if (answer.state === 'pending' && news !== last && !signal.aborted) {
        last = news;
        onNews(answer);
      }
      return answer;
    } catch {
      return null;
    }
  };
  let open = true;
  const looking = (async () => {
    await wait(FIRST_LOOK, signal);
    while (open && !signal.aborted) {
      await look();
      if (open) await wait(LOOK_AGAIN, signal);
    }
  })();
  let answer: LiveAnswer;
  try {
    const response = await fetch('/api/v1/discovery', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...question, store }),
      signal,
    });
    const raw = await response.json();
    if (!response.ok)
      throw new Error(raw?.error || 'The shops cannot be asked right now. Please try again.');
    answer = complete(raw);
  } finally {
    open = false;
  }
  void looking;
  // Somebody else asked the same a moment ago: wait for that answer.
  for (const until = Date.now() + GIVE_UP; answer.state === 'pending' && !signal.aborted; ) {
    if (Date.now() > until) break;
    await wait(LOOK_AGAIN, signal);
    answer = (await look()) || answer;
  }
  if (answer.state === 'pending' || answer.state === 'missing')
    throw new Error('The shops are taking longer than usual. What is known already stays here.');
  return answer;
}

export type Said = {
  tone: 'wait' | 'found' | 'over' | 'none' | 'link' | 'quiet';
  /** The price or the one word on the tag. */
  big: string;
  small: string;
};
/** What a shop said, in words a visitor understands. */
export function shopSaid(source: LookupSource | undefined): Said {
  if (!source || source.status === 'deferred') return { tone: 'wait', big: 'asking', small: '' };
  if (source.over && !source.best)
    return { tone: 'over', big: money(source.over), small: 'above your budget' };
  switch (source.status) {
    case 'complete':
      return source.best
        ? { tone: 'found', big: money(source.best), small: source.loose ? 'only similar things' : source.count === 1 ? '1 match' : `${source.count} matches` }
        : { tone: 'none', big: 'sold out', small: 'listed, not in stock' };
    case 'no_results':
      return { tone: 'none', big: 'no match', small: 'does not sell it' };
    case 'candidates_only':
      return { tone: 'link', big: 'link only', small: 'price not readable' };
    case 'blocked':
      return { tone: 'quiet', big: 'no answer', small: 'lets no program in' };
    case 'disabled':
      return { tone: 'quiet', big: 'off', small: 'switched off here' };
    case 'busy':
    case 'rate_limited':
    case 'daily_budget':
    case 'monthly_budget':
    case 'paused':
      return { tone: 'quiet', big: 'skipped', small: 'our own limit' };
    default:
      return { tone: 'quiet', big: 'no answer', small: 'not in time' };
  }
}
/** The lowest price that fits, and where. */
export const lowestSaid = (sources: LookupSource[]) =>
  sources
    .filter((s) => s.best)
    .sort((a, b) => Number(!!a.loose) - Number(!!b.loose) || a.best! - b.best!)[0] as (LookupSource & { best: number }) | undefined;
