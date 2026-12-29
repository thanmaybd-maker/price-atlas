// "Why is this store missing?" One short, true reason per store for the product or search on
// screen. An earlier price and today's failed check are two facts and both are kept. A cause
// is only named when this request produced evidence for it.
import { doubtfulOffers, eligible, money, shownOffers, type Offer, type Store } from './index';
import { retailers } from './retailer-registry';
import type { LookupSource } from './retailer-outcomes';

export type StoreStatusCode =
  | 'current'
  | 'dated'
  | 'dated_and_failed'
  | 'doubtful'
  | 'out_of_stock'
  | 'no_match'
  | 'failed'
  | 'deferred'
  | 'unverified'
  | 'link_only'
  | 'quote_only'
  | 'not_checked'
  | 'checking';

export type StoreStatus = {
  store: Store;
  code: StoreStatusCode;
  message: string;
  /** What the shopper can usefully do next. */
  action: 'visit' | 'retry' | 'search_store' | 'none';
  paise: number | null;
  observedAt: number | null;
};

const FAILED = new Set(['blocked', 'timeout', 'error', 'failed', 'http_error', 'unavailable']);
const DEFERRED = new Set(['daily_budget', 'monthly_budget', 'rate_limited', 'paused', 'busy']);
const day = (at: number) =>
  new Date(at).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  });

function failureWords(status: string) {
  if (status === 'blocked') return 'the store refused today’s check';
  if (status === 'timeout') return 'today’s check timed out';
  return 'today’s check failed';
}

export function storeStatuses(input: {
  stores: readonly Store[];
  offers: Offer[];
  sources: LookupSource[];
  pending?: boolean;
  now?: number;
}): StoreStatus[] {
  const now = input.now ?? Date.now();
  const doubtful = doubtfulOffers(input.offers);
  return input.stores.map((store): StoreStatus => {
    const mine = shownOffers(input.offers)
      .filter((o) => o.store === store && o.observedAt <= now)
      .sort((a, b) => b.observedAt - a.observedAt);
    const current = mine
      .filter((o) => eligible(o, now))
      .sort((a, b) => a.itemPrice - b.itemPrice)[0];
    const latest = mine[0];
    const status = input.sources.find((s) => s.store === store)?.status;
    const capability = retailers[store];
    const base = { store, paise: null, observedAt: null } as const;
    const best = current ?? latest;
    if (best && doubtful.has(best.id))
      return {
        store,
        code: 'doubtful',
        message: `Listed at ${money(best.itemPrice)}, less than half of every other store. We do not trust it until it is checked.`,
        action: 'visit',
        paise: best.itemPrice,
        observedAt: best.observedAt,
      };
    if (current)
      return {
        store,
        code: 'current',
        message: `${money(current.itemPrice)} now`,
        action: 'visit',
        paise: current.itemPrice,
        observedAt: current.observedAt,
      };
    if (latest) {
      const seen = { paise: latest.itemPrice, observedAt: latest.observedAt };
      if (!latest.stock)
        return {
          store,
          code: 'out_of_stock',
          message: `Out of stock at the last check (${day(latest.observedAt)}). It was ${money(latest.itemPrice)}.`,
          action: 'visit',
          ...seen,
        };
      if (status && FAILED.has(status))
        return {
          store,
          code: 'dated_and_failed',
          message: `Last seen at ${money(latest.itemPrice)} on ${day(latest.observedAt)}; ${failureWords(status)}.`,
          action: 'retry',
          ...seen,
        };
      return {
        store,
        code: 'dated',
        message: `Last seen at ${money(latest.itemPrice)} on ${day(latest.observedAt)}. Needs a fresh check.`,
        action: 'retry',
        ...seen,
      };
    }
    if (capability.quoteOnly || capability.capabilities.integrationTier === 'quote')
      return {
        ...base,
        code: 'quote_only',
        message: 'This store quotes per configuration, so there is no price to compare.',
        action: 'search_store',
      };
    if (capability.capabilities.integrationTier === 'search_link')
      return {
        ...base,
        code: 'link_only',
        message: 'You can search this store. Price Atlas cannot verify its price here.',
        action: 'search_store',
      };
    if (!status)
      return input.pending
        ? { ...base, code: 'checking', message: 'Checking now…', action: 'none' }
        : {
            ...base,
            code: 'not_checked',
            message: 'Not checked for this search.',
            action: 'search_store',
          };
    if (status === 'no_results')
      return {
        ...base,
        code: 'no_match',
        message: 'This check found no matching listing.',
        action: 'search_store',
      };
    if (DEFERRED.has(status))
      return {
        ...base,
        code: 'deferred',
        message: 'Check postponed to stay inside today’s limit.',
        action: 'search_store',
      };
    if (status === 'disabled')
      return {
        ...base,
        code: 'not_checked',
        message: 'Switched off here at the moment.',
        action: 'search_store',
      };
    if (status === 'not_saved')
      return {
        ...base,
        code: 'failed',
        message: 'The store answered, but its answer could not be kept. Try again.',
        action: 'retry',
      };
    if (status === 'candidates_only' || status === 'complete')
      return {
        ...base,
        code: 'unverified',
        message: 'Listings found, but no price we could verify.',
        action: 'search_store',
      };
    if (status === 'not_checked')
      return {
        ...base,
        code: 'not_checked',
        message: 'Not checked for this search.',
        action: 'search_store',
      };
    return {
      ...base,
      code: 'failed',
      message: `We could not check this store: ${failureWords(status)}.`,
      action: 'retry',
    };
  });
}
