// Shopper query understanding without AI: budgets ("under 1 lakh", "below 60k",
// "under ₹1,00,000"), category words ("laptop", "phones"), retailer names inside the
// query ("foxtale on nykaa") and common misspellings. Gemini may refine the words
// further, but this works with no key and no network.
import type { Category, Offer, Product } from './index';
import { STORE_NAMES, doubtfulOffers, rank, shownOffers } from './index';
import { landedCost } from './landed-cost';
import { matchesQuery } from './search';
import { hasPositiveCategoryEvidence } from '../matching/index';

export type QueryIntent = {
  /** Words left to match against product names, after budget/category/store removed. */
  text: string;
  category?: Category;
  /** Inclusive budget in paise. */
  maxPaise?: number;
  minPaise?: number;
  store?: (typeof STORE_NAMES)[number];
  /** Two or more stores named in the query, in the order they were named. */
  stores?: (typeof STORE_NAMES)[number][];
  /** Category words taken out of `text` ("tablet" in "b12 tablet"), singular. */
  categoryWords?: string[];
  /** Explicit ranking preference parsed from words like "best", "top", "cheapest". */
  rankingMode?: 'best' | 'cheapest' | 'cheapest-and-best' | 'default';
  /** Terms explicitly excluded by "excluding X", "not X", or "without X". */
  excludedTerms?: string[];
};

const CATEGORY_WORDS: [RegExp, Category][] = [
  [/\b(?:table|pedestal|ceiling|wall|exhaust|stand)\s+fans?\b/, 'appliances'],
  [
    /\b(?:(?:phone|mobile|laptop|tablet|car|desk)\s+(?:holders?|stands?)|(?:phone|mobile|laptop|tablet)\s+(?:cases?|covers?|bags?|backpacks?|sleeves?)|back\s+covers?|backpacks?|cases?|covers?|holders?|tempered\s+glass|screen\s+protectors?|wall\s+mounts?|monitor\s+stands?|watch\s+(?:straps?|bands?)|(?:tv |smart |ac |universal )?remotes?|(?:server|network|dvr|cctv)\s+(?:racks?|cabinets?|enclosures?)|table\s+(?:covers?|cloths?|mats?|runners?)|mouse ?pads?|mouse|mice|keyboards?|chargers?|cables?|adapt[eo]rs?|power\s*banks?)\b/,
    'accessories',
  ],
  [/\b(laptops?|notebooks?|ultrabooks?|macbooks?)\b/, 'laptops'],
  [/\b(servers?|workstations?|mini pcs?|desktop pcs?|computers?)\b/, 'computers'],
  [/\b(phones?|mobiles?|smartphones?|cell ?phones?|iphones?|xperia)\b/, 'phones'],
  [/\b(tablets?|ipads?)\b/, 'tablets'],
  [/\b(smart ?watch(?:es)?|watch(?:es)?|fitness bands?|smart ?bands?)\b/, 'wearables'],
  [/\b(headphones?|earphones?|earbuds?|headsets?|speakers?|tws)\b/, 'audio'],
  [/\b(monitors?)\b/, 'monitors'],
  [/\b(smart\s*tvs?|led\s*tvs?|oled\s*tvs?|qled\s*tvs?|televisions?|tvs?)\b/, 'tvs'],
  [
    /\b(tables?|desks?|dining tables?|study tables?|office tables?|conference tables?|coffee tables?|chairs?|sofas?|beds?|wardrobes?|furniture)\b/,
    'furniture',
  ],
  [/\b(lipsticks?|lip ?gloss|kajal|eyeliners?|mascara|foundations?|makeup|cosmetics?)\b/, 'beauty'],
  [
    /\b(serums?|sunscreens?|moisturi[sz]ers?|face ?wash|cleansers?|shampoos?|skincare|skin care)\b/,
    'personal-care',
  ],
  [/\b(books?|novels?|textbooks?)\b/, 'books'],
  [/\b(calculators?|pens?|notebook pack|stationery)\b/, 'stationery'],
];
// Words that only state the category and carry no product identity.
const PURE_CATEGORY = new Set([
  'laptop',
  'laptops',
  'notebook',
  'notebooks',
  'phone',
  'phones',
  'mobile',
  'mobiles',
  'smartphone',
  'smartphones',
  'tablet',
  'tablets',
  'smartwatch',
  'smartwatches',
  'watch',
  'watches',
  'headphone',
  'headphones',
  'earbuds',
  'monitor',
  'monitors',
  'tv',
  'tvs',
  'television',
  'televisions',
  'book',
  'books',
  'calculator',
  'calculators',
  'furniture',
  'computer',
  'computers',
]);
const SPELLING: [RegExp, string][] = [
  [/\bfoxtail\b/g, 'foxtale'],
  [/\bfox tale\b/g, 'foxtale'],
  [/\bmac ?book\b/g, 'macbook'],
  [/\bi ?phone\b/g, 'iphone'],
  [/\b(?:samsang|samsumg|samsng|samung)\b/g, 'samsung'],
  [/\b(?:lenevo|lenvo|lenov)\b/g, 'lenovo'],
  [/\b(?:latptop|lpatop|laptpo|lapotp|labtop|laptp|laptopp)(s?)\b/g, 'laptop$1'],
  [/\b(?:smartphne|samrtphone|smartpone)(s?)\b/g, 'smartphone$1'],
  [/\b(?:moblie|mobiel)(s?)\b/g, 'mobile$1'],
  [/\b(?:iphne|ihpone|ipohne)(s?)\b/g, 'iphone$1'],
  [/\b(?:headphne|headpone)(s?)\b/g, 'headphone$1'],
  [/\b(?:earphne|earpone)(s?)\b/g, 'earphone$1'],
  [/\b(?:earbdus|earbus)\b/g, 'earbuds'],
  [/\b(?:moniter|montior)(s?)\b/g, 'monitor$1'],
  [/\b(?:keybord|keybaord)(s?)\b/g, 'keyboard$1'],
  [/\b(?:sunscren|suncreen)(s?)\b/g, 'sunscreen$1'],
  [/\b(?:calculater|caluclator)(s?)\b/g, 'calculator$1'],
  [/\b(?:nykka|nyka|nayaka|naykaa|nayka)\b/g, 'nykaa'],
  [/\bflip ?kart\b/g, 'flipkart'],
  [/\b(?:hazar|hazaar)\b/g, 'thousand'],
  [/\b(?:sasta|sabse sasta)\b/g, 'cheapest'],
  [/\b(?:accha|badhiya|badiya)\b/g, 'best'],
];
const AT = String.raw`(?:(?:on|at|from|in|via)\s+)?`;
const named = (words: string) => new RegExp(String.raw`(?<![a-z0-9])${AT}(?:${words})(?![a-z0-9])`);
/** Also brands: "lenovo laptop" is a brand search, "laptop from lenovo india" names the store. */
const ownStore = (brand: string) =>
  new RegExp(
    String.raw`(?<![a-z0-9])(?:${AT}${brand}\s+(?:india|store|website)|(?:on|at)\s+${brand})(?![a-z0-9])`,
  );
const STORE_WORDS: [RegExp, (typeof STORE_NAMES)[number]][] = [
  [named('nykaa'), 'Nykaa'],
  [named(String.raw`amazon(?:\.in|\s+india)?(?!\s*basics)`), 'Amazon'],
  [named('flipkart'), 'Flipkart'],
  [named('myntra'), 'Myntra'],
  [named('croma'), 'Croma'],
  [named(String.raw`reliance(?:\s+digital)?`), 'Reliance Digital'],
  [named('meesho'), 'Meesho'],
  [named('ajio'), 'AJIO'],
  [named(String.raw`jio\s*mart`), 'JioMart'],
  [named(String.raw`vijay\s*sales`), 'Vijay Sales'],
  [named('poorvika'), 'Poorvika'],
  [named(String.raw`md\s*computers?`), 'MDComputers'],
  [named(String.raw`prime\s*abgb`), 'PrimeABGB'],
  [named(String.raw`vedant\s*computers?`), 'Vedant Computers'],
  [named(String.raw`pepper\s*fry`), 'Pepperfry'],
  [named(String.raw`urban\s*ladder`), 'Urban Ladder'],
  [named(String.raw`(?:tata\s*)?cliq`), 'Tata CLiQ'],
  [named('purplle'), 'Purplle'],
  [named('bookswagon'), 'Bookswagon'],
  [named(String.raw`ubuy(?:\s+india)?`), 'Ubuy India'],
  [named(String.raw`i\s?herb`), 'iHerb'],
  [named('cashify'), 'Cashify'],
  [named(String.raw`b\s?&\s?h(?:\s+photo)?`), 'B&H'],
  [ownStore('dell'), 'Dell India'],
  [ownStore('hpe'), 'HPE'],
  [ownStore('lenovo'), 'Lenovo'],
  // These two sell only their own goods, so "from ikea" can only mean the store.
  [new RegExp(`${named('ikea').source}`), 'IKEA India'],
  [new RegExp(String.raw`${ownStore('wakefit').source}|(?<![a-z0-9])from\s+wakefit(?![a-z0-9])`), 'Wakefit'],
];

/** "1 lakh" -> 10000000 paise, "60k" -> 6000000, "1,00,000" -> 10000000. */
export function parseAmount(value: string, unit = ''): number | null {
  const n = Number(value.replace(/,/g, ''));
  if (!Number.isFinite(n) || n <= 0) return null;
  const u = unit.toLowerCase();
  const rupees = /^(l|lac|lacs|lakh|lakhs)$/.test(u)
    ? n * 100000
    : /^(cr|crore|crores)$/.test(u)
      ? n * 10000000
      : /^(k|thousand)$/.test(u)
        ? n * 1000
        : n;
  return rupees >= 1 && rupees <= 1e8 ? Math.round(rupees * 100) : null;
}

const AMOUNT = String.raw`(rs\.?|inr|₹)?\s*([\d][\d,]*(?:\.\d+)?)\s*(lakhs?|lacs?|k|thousand|crores?|cr|l)?\b`;
const NON_MONEY_UNIT_RE =
  /^\s*(?:gb|tb|mb|kb|inch(?:es)?|in|["″'′]|hours?|hrs?|h|mins?|minutes?|kg|kgs?|gm?s?|grams?|mah|wh|w|watts?|hz|ghz|mhz|mp|cm|mm|m|ft|feet|l|ltrs?|lit(?:er|re)s?|ml|oz|seater|pcs?|pieces?|pack|gen|th|nd|rd|st|port|ports|blade|blades|star|stars|u|rpm|dpi|db|nm|v|volts?|amp|a)\b/i;
const MODEL_BEFORE_OP_RE =
  /\b(?:pro|air|ultra|note|mini|plus|prime|super|mega|turbo|power|speed|pixel|galaxy|iphone|redmi|poco|vivo|oppo|realme|oneplus|moto|nokia|xiaomi|dell|hp|lenovo|asus|nike|adidas)\s+$/i;

function isValidBudgetMatch(
  fullText: string,
  match: RegExpMatchArray,
  op: string,
  currency: string | undefined,
  unit: string | undefined,
  endIndex: number,
): boolean {
  const u = (unit || '').toLowerCase();
  const hasCurrency = Boolean(currency);
  const hasScale =
    /^(?:lakhs?|lacs?|k|thousand|crores?|cr)$/i.test(u) || (u === 'l' && hasCurrency);
  // Single-letter "l" without explicit currency is liters ("1.5 l"), never lakhs.
  if (u === 'l' && !hasCurrency) return false;
  const trailing = fullText.slice(endIndex);
  if (!hasScale && NON_MONEY_UNIT_RE.test(trailing)) return false;
  const prefix = fullText.slice(0, match.index ?? 0);
  const ambiguousOp = /^(?:max|min|sub)$/i.test(op.trim());
  if (ambiguousOp && MODEL_BEFORE_OP_RE.test(prefix)) return false;
  if (ambiguousOp && !hasCurrency && !hasScale) {
    if (/^(?:budget|price)/i.test(trailing.trim())) return true;
    if (op.trim().toLowerCase() === 'max') {
      const rawNum = (match[3] || '').replace(/,/g, '');
      const n = Number(rawNum);
      const isBinaryStorage = /^(?:128|256|512|1024|2048)$/.test(rawNum);
      const isModelYear = Number.isInteger(n) && n >= 2020 && n <= 2030;
      return Number.isFinite(n) && n >= 500 && !isBinaryStorage && !isModelYear;
    }
    return false;
  }
  return true;
}

/** Words that ask, but name nothing. */
const FILLER =
  /^(for|the|a|an|and|or|with|of|in|on|at|to|i|me|my|new|which|vs|versus|best|top|good|cheapest|cheap|lowest|budget|affordable|value|recommended|recommend|suggest|looking|need|want|show|find|get|help|buy|price|online|india|latest|deals|specs|genuine|verified|compare|check|fast|pls|please|plz|chahiye|chaiye|dikhao|dikha|mujhe|mujhko|hume|hame|ek|koi|accha|acha|achha|achi|acchi|sasta|sasti|saste|wala|wali|wale|liye|hai|hain|ko|ka|ki|ke|andar|niche|neeche|tak|se|kam|rs|inr|₹)$/;

function readQuery(raw: string): { intent: QueryIntent; words: string[] } {
  let q = ` ${raw.toLowerCase().normalize('NFKC')} `.replace(/\s+/g, ' ');
  for (const [re, to] of SPELLING) q = q.replace(re, to);
  const intent: QueryIntent = { text: '' };
  // Parse negative clauses ("excluding cases", "not headphones", "without covers") before category detection
  const excluded: string[] = [];
  q = q.replace(/\b(?:excluding|without|except|not)\s+([a-z0-9-]{3,24})\b/g, (_, term: string) => {
    const clean = term.replace(/s$/, '');
    if (clean.length >= 2) excluded.push(clean);
    return ' ';
  });
  if (excluded.length) intent.excludedTerms = [...new Set(excluded)];
  const between = q.match(
    new RegExp(String.raw`\b(between|from)\s+${AMOUNT}\s*(?:and|to|-)\s*${AMOUNT}`),
  );
  if (between) {
    const end = (between.index ?? 0) + between[0].length;
    const validFirst = isValidBudgetMatch(
      q,
      between,
      between[1],
      between[2],
      between[4] || between[7],
      end,
    );
    if (validFirst) {
      const u1 = between[4]?.toLowerCase() === 'l' && !between[2] ? '' : between[4] || between[7];
      const u2 = between[7]?.toLowerCase() === 'l' && !between[5] ? '' : between[7];
      intent.minPaise = parseAmount(between[3], u1) ?? undefined;
      intent.maxPaise = parseAmount(between[6], u2) ?? undefined;
      q = q.replace(between[0], ' ');
    }
  }
  const under = q.match(
    new RegExp(
      String.raw`\b(under|below|less than|upto|up to|within|max(?:\s+(?:budget|price)(?:\s+of)?)?|budget(?:\s+of|:)?|sub|<=?)\s*${AMOUNT}`,
    ),
  );
  if (under) {
    const end = (under.index ?? 0) + under[0].length;
    if (isValidBudgetMatch(q, under, under[1], under[2], under[4], end)) {
      intent.maxPaise = parseAmount(under[3], under[4]) ?? undefined;
      q = q.replace(under[0], ' ');
    }
  } else {
    // Hinglish & postposition budgets: "2k ke niche", "50k tak", "2k under", "50k under", "2000 se kam"
    const hinglishUnder = q.match(
      new RegExp(
        String.raw`\b${AMOUNT}\s*(?:(?:rs|rupees?|rupaye|rupay)\s*)?(?:ke\s*(?:niche|neeche|andar|under)|se\s*(?:kam|niche|neeche)|tak|under|below|less\s*than)\b`,
      ),
    );
    if (hinglishUnder) {
      const end = (hinglishUnder.index ?? 0) + hinglishUnder[0].length;
      if (isValidBudgetMatch(q, hinglishUnder, 'under', hinglishUnder[1], hinglishUnder[3], end)) {
        intent.maxPaise = parseAmount(hinglishUnder[2], hinglishUnder[3]) ?? undefined;
        q = q.replace(hinglishUnder[0], ' ');
      }
    } else if (intent.minPaise == null) {
      // Bare currency price ("sony mobile phone rs 1500", "phone ₹2000")
      const bareCurrency = q.match(
        /\b(rs\.?|inr|₹)\s*([\d][\d,]*(?:\.\d+)?)\s*(lakhs?|lacs?|k|thousand|crores?|cr)?\b/,
      );
      if (bareCurrency) {
        intent.maxPaise = parseAmount(bareCurrency[2], bareCurrency[3]) ?? undefined;
        q = q.replace(bareCurrency[0], ' ');
      }
    }
  }
  const over = q.match(
    new RegExp(
      String.raw`\b(above|over|more than|min(?:\s+(?:budget|price)(?:\s+of)?)?|>=?)\s*${AMOUNT}`,
    ),
  );
  if (over) {
    const end = (over.index ?? 0) + over[0].length;
    if (isValidBudgetMatch(q, over, over[1], over[2], over[4], end)) {
      intent.minPaise = parseAmount(over[3], over[4]) ?? undefined;
      q = q.replace(over[0], ' ');
    }
  }
  const hasCheapest = /\b(?:cheapest|cheap|lowest(?:\s+price)?|affordable)\b/.test(q);
  const hasBest = /\b(?:best|top(?:\s+rated)?|recommended|value)\b/.test(q);
  if (hasCheapest && hasBest) {
    intent.rankingMode = 'cheapest-and-best';
  } else if (hasCheapest) {
    intent.rankingMode = 'cheapest';
  } else if (hasBest) {
    intent.rankingMode = 'best';
  }
  q = q.replace(/\b(?:lowest|best|cheapest)\s+price\b/g, ' ');
  const namedStores: { store: (typeof STORE_NAMES)[number]; at: number }[] = [];
  const beforeStores = q;
  for (const [re, store] of STORE_WORDS)
    if (re.test(q)) {
      namedStores.push({ store, at: beforeStores.search(re) });
      q = q.replace(re, ' ');
    }
  if (namedStores.length === 1) intent.store = namedStores[0].store;
  else if (namedStores.length > 1)
    intent.stores = namedStores.sort((a, b) => a.at - b.at).map((s) => s.store);
  for (const [re, category] of CATEGORY_WORDS)
    if (re.test(q)) {
      intent.category = category;
      break;
    }
  const words = q.split(' ').filter(Boolean);
  // Keep qualifying device words in `intent.text` for accessories ("laptop stand", "phone holder",
  // "tv wall mount") so they do not match accessories for another device.
  const stripPureCategory = Boolean(intent.category && intent.category !== 'accessories');
  if (stripPureCategory) {
    const removed = words.filter((w) => PURE_CATEGORY.has(w)).map((w) => w.replace(/s$/, ''));
    if (removed.length) intent.categoryWords = [...new Set(removed)];
  }
  intent.text = words
    .filter(
      (w) =>
        (!stripPureCategory || !PURE_CATEGORY.has(w)) &&
        !FILLER.test(w),
    )
    .join(' ')
    .trim();
  return { intent, words };
}
export const parseQueryIntent = (raw: string): QueryIntent => readQuery(raw).intent;

/**
 * What a shop is asked: the visitor's own words without the budget, the shop's name and the
 * asking around it. "best gaming laptop under 80000 on amazon" becomes "gaming laptop".
 */
export function shopWords(raw: string): string {
  const { words } = readQuery(raw);
  return words
    .filter((w) => !FILLER.test(w))
    .join(' ')
    .trim();
}

export type KnownPrice = {
  paise: number;
  store: Offer['store'];
  observedAt: number;
  /** True when the offer is still inside its display window (a current price). */
  fresh: boolean;
};

/**
 * The price shown and used for budget filters and sorting: the lowest current eligible
 * item price, otherwise the most recent recorded domestic item price within 14 days
 * (always shown with its date, never as current). Optionally limited to one store.
 */
export function knownPrice(
  productId: string,
  offers: Offer[],
  store?: string,
  now = Date.now(),
  includeOutOfStock = false,
): (KnownPrice & { inStock: boolean }) | null {
  const known = shownOffers(offers).filter((o) => o.productId === productId && o.observedAt <= now);
  const doubtful = doubtfulOffers(known);
  const mine = known.filter(
    (o) => !doubtful.has(o.id) && (!store || store === 'all' || o.store === store),
  );
  const current = rank(mine, now, 'item');
  if (current.lowest != null && current.offers[0])
    return {
      paise: current.lowest,
      store: current.offers[0].store,
      observedAt: current.offers[0].observedAt,
      fresh: true,
      inStock: true,
    };
  const eligibleRecent = mine.filter(
    (o) => (o.stock || includeOutOfStock) && o.observedAt > now - 14 * 86400000 && o.itemPrice > 0,
  );
  if (eligibleRecent.length) {
    eligibleRecent.sort((a, b) => b.observedAt - a.observedAt || a.itemPrice - b.itemPrice);
    const best = eligibleRecent[0];
    return {
      paise: best.itemPrice,
      store: best.store,
      observedAt: best.observedAt,
      fresh: false,
      inStock: best.stock,
    };
  }
  return null;
}

/**
 * When a budget query has no in-stock match, the nearest honest alternatives: the same
 * category/words, including out-of-stock and over-budget items, cheapest first. Callers
 * must label these as not matching the budget or not in stock.
 */
export function nearMisses(
  products: Product[],
  offers: Offer[],
  intent: QueryIntent,
  textMatches: (p: Product, text: string) => boolean,
  options: { store?: string; now?: number } = {},
) {
  if (intent.maxPaise == null && intent.minPaise == null) return [];
  const store = options.store && options.store !== 'all' ? options.store : intent.store;
  const strict = products
    .filter(
      (p) =>
        (!intent.category || p.category === intent.category) &&
        (!intent.text || textMatches(p, intent.text)) &&
        soldAt(
          p,
          offers.filter((o) => o.productId === p.id),
          store || 'all',
        ),
    )
    .map((p) => ({ p, price: knownPrice(p.id, offers, store, options.now, true) }));
  // Keep category + budget ahead of brand when all brand matches blow past the budget
  // (e.g. "Sony phones under 2000" -> show in-budget phones from other brands first).
  const strictFitsCap = strict.some(
    ({ price }) =>
      price &&
      price.inStock &&
      (intent.maxPaise == null || price.paise <= intent.maxPaise) &&
      (intent.minPaise == null || price.paise >= intent.minPaise),
  );
  let pool = strict;
  if (!strictFitsCap && intent.category && intent.text && intent.maxPaise != null) {
    const budgetSubstitutes = products
      .filter(
        (p) =>
          p.category === intent.category &&
          soldAt(
            p,
            offers.filter((o) => o.productId === p.id),
            store || 'all',
          ),
      )
      .map((p) => ({ p, price: knownPrice(p.id, offers, store, options.now, false) }))
      .filter(
        ({ price }) =>
          price &&
          price.inStock &&
          price.paise <= intent.maxPaise! &&
          (intent.minPaise == null || price.paise >= intent.minPaise),
      );
    if (budgetSubstitutes.length) {
      const seen = new Set(budgetSubstitutes.map((r) => r.p.id));
      pool = [...budgetSubstitutes, ...strict.filter((r) => !seen.has(r.p.id))];
    }
  }
  return pool
    .sort((a, b) => {
      const aInCap =
        a.price &&
        a.price.inStock &&
        (intent.maxPaise == null || a.price.paise <= intent.maxPaise) &&
        (intent.minPaise == null || a.price.paise >= intent.minPaise)
          ? 0
          : 1;
      const bInCap =
        b.price &&
        b.price.inStock &&
        (intent.maxPaise == null || b.price.paise <= intent.maxPaise) &&
        (intent.minPaise == null || b.price.paise >= intent.minPaise)
          ? 0
          : 1;
      if (aInCap !== bInCap) return aInCap - bInCap;
      return (a.price?.paise ?? Infinity) - (b.price?.paise ?? Infinity);
    })
    .slice(0, 12);
}

/** One rule for "is this product sold at this store?", used by every filter and count. */
export function soldAt(p: Product, productOffers: Offer[], store: string) {
  if (!store || store === 'all') return true;
  // Stores that price in dollars (iHerb, B&H) keep no INR offer; their listing is the product.
  return (
    p.attributes?.Retailer === store ||
    productOffers.some((o) => o.productId === p.id && o.store === store && o.displayAllowed)
  );
}
/** One rule for brand equality: retailers write "SONY", "Sony" and "sony". */
export const sameBrand = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/** The words of a query against a product, the same on the server and on every page. */
export const matchesQueryText = (p: Product, text: string) => matchesQuery(p, text);

/**
 * What choosing each store would show: `within` the stated budget and `listed` at any price.
 * It runs the same filter as the results, so a number on a chip is the number of rows.
 */
export function storeCounts(
  products: Product[],
  offers: Offer[],
  intent: QueryIntent,
  textMatches: (p: Product, text: string) => boolean,
  options: { now?: number; budgetBasis?: 'item' | 'delivered' } = {},
) {
  const budgeted: QueryIntent = { ...intent, store: undefined, stores: undefined };
  const open: QueryIntent = { ...budgeted, maxPaise: undefined, minPaise: undefined };
  const matching = applyIntent(products, offers, open, textMatches, { now: options.now }).map(
    (r) => r.p,
  );
  const ids = new Set(matching.map((p) => p.id));
  const mine = offers.filter((o) => ids.has(o.productId));
  const present = new Set<string>(mine.filter((o) => o.displayAllowed).map((o) => o.store));
  for (const p of matching) if (p.attributes?.Retailer) present.add(p.attributes.Retailer);
  const counts = new Map<string, { within: number; listed: number }>();
  for (const store of STORE_NAMES) {
    if (!present.has(store)) continue;
    const at = { ...options, store };
    counts.set(store, {
      within: applyIntent(matching, mine, budgeted, textMatches, at).length,
      listed: applyIntent(matching, mine, open, textMatches, at).length,
    });
  }
  return counts;
}

/** Products matching an intent, with the price used for budget and sort. */
export function applyIntent(
  products: Product[],
  offers: Offer[],
  intent: QueryIntent,
  textMatches: (p: Product, text: string) => boolean,
  options: { store?: string; sort?: string; now?: number; budgetBasis?: 'item' | 'delivered' } = {},
) {
  const store = options.store && options.store !== 'all' ? options.store : intent.store;
  // "amazon and flipkart" keeps both; a store chosen on the page still wins over typed words.
  const among = !store && intent.stores?.length ? new Set<string>(intent.stores) : null;
  const budgetBasis = options.budgetBasis || 'item';
  // One pass to group offers by product keeps this linear: the results page runs it several
  // times per render (once per filter) to count what each filter option would show.
  const byProduct = new Map<string, Offer[]>();
  for (const o of offers) {
    if (among && !among.has(o.store)) continue;
    const list = byProduct.get(o.productId);
    if (list) list.push(o);
    else byProduct.set(o.productId, [o]);
  }
  const rows = products
    .map((p) => {
      const pOffers = byProduct.get(p.id) || [];
      const price = knownPrice(p.id, pOffers, store, options.now);
      let deliveredPaise: number | null = null;
      if (budgetBasis === 'delivered' && price) {
        const doubtful = doubtfulOffers(pOffers);
        const currentDeliverable = shownOffers(pOffers)
          .filter(
            (o) =>
              o.stock &&
              !doubtful.has(o.id) &&
              o.validUntil > (options.now ?? Date.now()) &&
              (!store || store === 'all' || o.store === store),
          )
          .map((o) => landedCost(o, p.category).totalPaise)
          .filter((v): v is number => v !== null)
          .sort((a, b) => a - b);
        deliveredPaise = currentDeliverable[0] ?? null;
      }
      return { p, price, deliveredPaise };
    })
    .filter(({ p, price, deliveredPaise }) => {
      if (intent.category) {
        const matchesSpecificCategoryWord = Boolean(
          p.category === 'other' &&
          intent.text &&
          intent.categoryWords?.length &&
          matchesQuery(p, intent.categoryWords.join(' ')),
        );
        if (!hasPositiveCategoryEvidence(p, intent.category) && !matchesSpecificCategoryWord) {
          if (p.category !== intent.category) {
            if (
              [
                'accessories',
                'audio',
                'services',
                'appliances',
                'beauty',
                'personal-care',
              ].includes(p.category) &&
              [
                'phones',
                'laptops',
                'tablets',
                'monitors',
                'tvs',
                'wearables',
                'computers',
                'furniture',
              ].includes(intent.category) &&
              !/\b(?:bag|backpack|case|cover|charger|adapter|cable|stand|holder|remote|protector|glass|mouse|keyboard|warranty|care|rack|cabinet|headphone|earphone|earbud|speaker|fan|pod)\b/i.test(
                intent.text,
              )
            )
              return false;
            if (!intent.text || !textMatches(p, intent.text)) return false;
            if (intent.categoryWords?.length && !matchesQuery(p, intent.categoryWords.join(' ')))
              return false;
          }
          if (!hasPositiveCategoryEvidence(p, intent.category)) return false;
        }
      }
      if (intent.text && !textMatches(p, intent.text)) return false;
      if (among && ![...among].some((s) => soldAt(p, byProduct.get(p.id) || [], s))) return false;
      if (store && store !== 'all') {
        if (!soldAt(p, byProduct.get(p.id) || [], store)) return false;
        if (price && price.store !== store && p.attributes?.Retailer !== store) return false;
      }
      const checkedPaise = budgetBasis === 'delivered' ? deliveredPaise : (price?.paise ?? null);
      if (intent.maxPaise != null && (checkedPaise == null || checkedPaise > intent.maxPaise))
        return false;
      if (intent.minPaise != null && (checkedPaise == null || checkedPaise < intent.minPaise))
        return false;
      return true;
    })
    .map(({ p, price, deliveredPaise }) => ({ p, price, deliveredPaise }));
  const sort = options.sort || 'recommended';
  if (sort === 'price-asc') {
    rows.sort((a, b) => {
      const aVal =
        a.price?.paise ?? (a.p.basePrice && a.p.basePrice > 0 ? a.p.basePrice : Infinity);
      const bVal =
        b.price?.paise ?? (b.p.basePrice && b.p.basePrice > 0 ? b.p.basePrice : Infinity);
      if (aVal === bVal) return 0;
      return aVal - bVal;
    });
  } else if (sort === 'price-desc') {
    rows.sort((a, b) => {
      const aVal =
        a.price?.paise ?? (a.p.basePrice && a.p.basePrice > 0 ? a.p.basePrice : -Infinity);
      const bVal =
        b.price?.paise ?? (b.p.basePrice && b.p.basePrice > 0 ? b.p.basePrice : -Infinity);
      if (aVal === bVal) return 0;
      return bVal - aVal;
    });
  } else if (intent.maxPaise != null) {
    rows.sort((a, b) => {
      const aVal =
        a.price?.paise ?? (a.p.basePrice && a.p.basePrice > 0 ? a.p.basePrice : Infinity);
      const bVal =
        b.price?.paise ?? (b.p.basePrice && b.p.basePrice > 0 ? b.p.basePrice : Infinity);
      return aVal - bVal;
    });
  }
  return rows;
}
