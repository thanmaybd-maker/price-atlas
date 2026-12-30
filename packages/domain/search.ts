import type { Product } from './index';
import { isIsbn13 } from './isbn';
import {
  compareDimensions,
  extractProductDimensions,
  stripDimensionTokens,
  type DimUnit,
} from './dimensions';
import { extractPhysicalMemory, stripNonPhysicalMemoryText } from './specs';
export const bundleMismatch = (title: string, query: string) =>
  /\b(?:bundle|combo|kit)\b/i.test(title) &&
  !/\b(?:developer|dev|starter|evaluation)\s+kit\b/i.test(title) &&
  !/\b(?:bundle|combo|kit|set|pack)\b/i.test(query);
const normalizeText = (value: string) =>
  value
    .replace(/[™®©]/g, '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\b(?:face\s*wash|facial\s+cleanser|cleansers)\b/g, 'cleanser')
    .replace(/\bgraphics?\s*cards?\b/g, 'graphics card')
    .replace(/\b97[89](?:[\s-]*\d){10}\b/g, (isbn) => {
      const digits = isbn.replace(/[\s-]/g, '');
      return isIsbn13(digits) ? digits : isbn;
    })
    .replace(
      /\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+edition\b/g,
      (_, word) =>
        `${['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'].indexOf(word) + 1} edition`,
    )
    .replace(/\b(\d+)(?:st|nd|rd|th)\s+edition\b/g, '$1 edition')
    .replace(/\bmillilit(?:er|re)s?\b/g, 'ml')
    .replace(/\bkilograms?\b/g, 'kg')
    .replace(/\blit(?:er|re)s?\b/g, 'l')
    .replace(/\bgrams?\b/g, 'g')
    .replace(
      /\b(cook\s+top|air\s+fryer|t[ -]shirt|smart\s+watch|smart\s+phone|bat\s+man|spider\s+man|iron\s+man|super\s+man|play\s+station|air\s+pods?|power\s+banks?|head\s+phones?|ear\s+phones?|ear\s+buds?|key\s+boards?|mouse\s+pads?)\b/g,
      (word) => word.replace(/[ -]/g, ''),
    )
    .replace(/\b(fx|wh|wf|sm|rtx|gtx|mx|dx|dhx|iphone|pixel)[\s-]+(?=\d)/g, '$1')
    .replace(/\b(fx\d+[a-z]+)\s+plus\b/g, '$1plus')
    .replace(/cancell?ing|cancellation/g, 'cancel')
    .replace(/\b(headphones|earphones|earbuds|calculators)\b/g, (word) => word.slice(0, -1))
    .replace(/(\d)\s+(gb|tb|ml|kg|g|oz|inch|cm|mah|w|l)\b/g, '$1$2')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
// The same product names pass through here for every question and every unit of "4 by 6".
const normalized = new Map<string, string>();
export function normalizeQuery(value: string) {
  const known = normalized.get(value);
  if (known !== undefined) return known;
  if (normalized.size >= 60_000) normalized.clear();
  const made = normalizeText(value);
  normalized.set(value, made);
  return made;
}
// Words that never identify a product.
const IGNORED_WORDS = new Set([
  'buy',
  'price',
  'best',
  'online',
  'india',
  'electric',
  'with',
  'and',
  'or',
  'for',
  'the',
  'of',
  'by',
  'into',
  'vs',
  'versus',
  'rs',
  'rupees',
  'inr',
  'pls',
  'please',
  'plz',
  'chahiye',
  'dikhao',
  'wala',
  'fast',
  'compare',
  'check',
  'latest',
  'deals',
  'specs',
  'genuine',
  'verified',
  'recommend',
  'suggest',
  'looking',
  'need',
  'want',
  'help',
  'show',
  'find',
  'get',
  'size',
  'dimension',
  'dimensions',
  'fit',
  'ke',
  'niche',
  'tak',
  'se',
  'kam',
  'i',
  'me',
  'my',
  'new',
  'a',
  'an',
  'in',
  'on',
  'at',
  'to',
]);

// Conversational shopping adjectives/fillers stripped during relaxed/OR-token retrieval
// when substantive product tokens remain (never stripped from strict exact matching so
// product names like "Xbox One" or "Daily Collection" keep exact precision).
export const CONVERSATIONAL_FILLER = new Set([
  'huge',
  'big',
  'large',
  'giant',
  'jumbo',
  'massive',
  'one',
  'ones',
  'good',
  'nice',
  'great',
  'awesome',
  'cool',
  'super',
  'very',
  'really',
  'please',
  'pls',
  'plz',
  'want',
  'need',
  'looking',
  'show',
  'find',
  'get',
  'some',
  'any',
  'thing',
  'things',
  'item',
  'items',
  'collection',
  'entire',
  'whole',
  'buy',
  'price',
  'online',
  'india',
  'best',
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
]);

export function stripConversationalFillers(tokens: string[]): string[] {
  const cleaned = tokens.filter((t) => !CONVERSATIONAL_FILLER.has(t.toLowerCase()));
  return cleaned.length > 0 ? cleaned : tokens;
}
// Short product-type nouns that must never fuzzy-match or stem-match into another noun
// (e.g. "table" != "tablet"/"portable", "pen" != "open", "ai" != "air"/"details", "rack" != "track"/"cracked").
const NO_FUZZY_NOUNS = new Set([
  'table',
  'tablet',
  'phone',
  'mobile',
  'pen',
  'watch',
  'case',
  'cover',
  'stand',
  'bed',
  'fan',
  'ai',
  'tv',
  'pc',
  'ram',
  'rom',
  'ssd',
  'hdd',
  'gpu',
  'cpu',
  'server',
  'bag',
  'box',
  'mat',
  'rug',
  'pot',
  'pan',
  'cup',
  'mug',
  'cap',
  'desk',
  'sofa',
  'chair',
  'rack',
  'book',
  'lamp',
  'bulb',
  'in',
  'on',
  'at',
]);
const BOILERPLATE_SUBTITLE_RE = /listing\s*·\s*variant details from source/i;
export function editDistance(a: string, b: string) {
  const m = a.length,
    n = b.length;
  const d: number[][] = Array.from({ length: m + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[m][n];
}
type SearchWords = { raw: string; words: string[]; tokens: Set<string>; adjacentJoins: Set<string> };
// One question looks at thousands of products, and "4 by 6" asks in several units. Their words do
// not change between two questions, so they are prepared once per product and text.
const wordCache = new WeakMap<object, SearchWords>();
function searchWords(product: Pick<Product, 'name'>, raw: string): SearchWords {
  const known = wordCache.get(product);
  if (known?.raw === raw) return known;
  const text = stripNonPhysicalMemoryText(raw);
  // Board listings often omit the generic noun while retaining GPU model and GDDR type.
  // Host computers must not acquire that standalone-card synonym.
  const graphicsBoard =
    /\b(?:rtx|gtx)[ -]?\d{3,4}\b/i.test(text) &&
    /\b(?:GDDR[3-9]|\d+\s*GB)\b/i.test(text) &&
    !/\b(?:laptop|notebook|desktop|computer|pc)\b/i.test(text);
  const haystack = normalizeQuery(`${text} ${graphicsBoard ? 'graphics card gpu' : ''}`);
  const words = haystack.split(' ').filter(Boolean);
  const tokens = new Set(words);
  // Safe compound splits without ever polluting "headphone"/"earphone" with "phone".
  if (tokens.has('smartwatch')) tokens.add('watch');
  if (tokens.has('smartphone')) tokens.add('phone');
  if (tokens.has('powerbank')) {
    tokens.add('power');
    tokens.add('bank');
  }
  // Recognize authentic phone models ("iQOO Z9s 5G", "Galaxy S24") as phones without ever polluting headphones.
  if (
    !tokens.has('phone') &&
    /\b(?:iqoo|xperia|iphone|galaxy\s+(?!tab|buds|watch|book)[asmzf]|oneplus\s+(?!pad|buds|watch)|redmi\s+(?!pad|buds|watch)|poco|realme|vivo|oppo|pixel\s*\d|nokia\s+\d{3,4}|itel\s+ace|lava\s+a\d+|jiobharat)\b/i.test(
      product.name,
    ) &&
    !/\b(?:headphone|earphone|earbud|headset|case|cover|charger|cable|stand|holder|pod|balm)\b/i.test(
      product.name,
    )
  ) {
    tokens.add('phone');
  }
  // Adjacent multi-word joins ("fire" + "boltt" -> "fireboltt") never split inside a single token.
  const adjacentJoins = new Set<string>();
  for (let i = 0; i < words.length - 1; i++) {
    adjacentJoins.add(`${words[i]}${words[i + 1]}`);
    if (i < words.length - 2) adjacentJoins.add(`${words[i]}${words[i + 1]}${words[i + 2]}`);
  }
  const made = { raw, words, tokens, adjacentJoins };
  wordCache.set(product, made);
  return made;
}
/** Figures a buyer means exactly, and how the shops write them. */
const MEASURED = [
  'tons?|tonnes?',
  'stars?',
  'kgs?|kilos?|kilograms?',
  'l|ltrs?|lit(?:re|er)s?',
  'w|watts?',
  'mah',
].map((unit) => new RegExp(`(?<![\\d.,])(\\d[\\d,]*(?:\\.\\d+)?)[\\s-]*(?:${unit})\\b`, 'gi'));
const ABOUT = /\b(?:above|under|below|over|up\s?to|than|least|most|within|minimum|maximum|max|min)\s*$/i;
const read = (text: string, unit: RegExp) =>
  [...text.matchAll(unit)].map((m) => ({
    value: Number(m[1].replace(/,/g, '')),
    about: ABOUT.test(text.slice(0, m.index)),
  }));
/**
 * "1.5 ton 5 star" is not "1.5 ton 3 star", although every one of its words and figures may stand
 * somewhere in the longer name. A name that says nothing about the figure is no conflict.
 */
export function measureConflict(title: string, question: string): boolean {
  return MEASURED.some((unit) => {
    const asked = read(question, unit);
    if (!asked.length || asked.some((a) => a.about)) return false;
    const own = read(title, unit);
    return own.length > 0 && !own.some((o) => asked.some((a) => a.value === o.value));
  });
}

/** The question without the figures this name confirms: "1.5ton" is met by "1.5 Ton". */
const withoutConfirmed = (title: string, question: string) => {
  const rest = MEASURED.reduce((text, unit) => {
    const own = read(title, unit);
    return text.replace(unit, (all, figure: string) =>
      own.some((o) => o.value === Number(figure.replace(/,/g, ''))) ? ' ' : all,
    );
  }, question);
  return rest.trim() ? rest.replace(/\s+/g, ' ').trim() : question;
};

export function matchesQuery(
  product: Pick<Product, 'name' | 'brand' | 'subtitle'> & Partial<Pick<Product, 'attributes'>>,
  typed: string,
  options: { defaultDimUnit?: DimUnit } = {},
) {
  if (bundleMismatch(product.name, typed) || measureConflict(product.name, typed)) return false;
  const query = withoutConfirmed(product.name, typed);
  const { residual, dimension } = stripDimensionTokens(query, {
    defaultUnit: options.defaultDimUnit,
  });
  if (dimension) {
    const candidateDim = extractProductDimensions(product);
    if (!candidateDim || !compareDimensions(dimension, candidateDim).exact) return false;
  }
  // Enforce structured physical RAM and storage requirements before lexical word matching,
  // preventing expandable SD cards or virtual RAM ("8GB+8GB virtual RAM") from matching physical RAM.
  const qSlash = query.match(/\b(\d+)\s*\/\s*(\d+)\s*(tb|gb)\b/i);
  const qRamMatch = qSlash
    ? [qSlash[0], qSlash[1], 'gb']
    : query.match(/\b(\d+(?:\.\d+)?)\s*(tb|gb)\s*(?:of\s*)?(?:ram|memory)\b/i);
  const qStorMatch = qSlash
    ? [qSlash[0], qSlash[2], qSlash[3]]
    : query.match(/\b(\d+(?:\.\d+)?)\s*(tb|gb)\s*(?:of\s*)?(?:storage|rom|ssd|hdd|internal)\b/i);
  if (qRamMatch || qStorMatch) {
    const phys = extractPhysicalMemory(product);
    if (qRamMatch) {
      const reqRamGB = Number(qRamMatch[1]) * (qRamMatch[2].toLowerCase() === 'tb' ? 1024 : 1);
      if (phys.ramGB == null || Math.abs(phys.ramGB - reqRamGB) > 0.5) return false;
    }
    if (qStorMatch) {
      const reqStorGB = Number(qStorMatch[1]) * (qStorMatch[2].toLowerCase() === 'tb' ? 1024 : 1);
      if (phys.storageGB == null || Math.abs(phys.storageGB - reqStorGB) > 1) return false;
    }
  }
  const details = Object.entries(product.attributes || {})
    .filter(([key]) =>
      [
        'Brand',
        'Model Number',
        'Model Name',
        'RAM',
        'Storage',
        'Color',
        'Shade',
        'Size',
        'Capacity',
        'Pack',
        'GTIN',
        'ISBN',
        'ISBN-13',
        'Edition',
        'Binding',
        'Language',
        'Author',
      ].includes(key),
    )
    .map(([key, value]) => `${key} ${value}`)
    .join(' ');
  const safeSubtitle = BOILERPLATE_SUBTITLE_RE.test(product.subtitle || '') ? '' : product.subtitle;
  const { words, tokens, adjacentJoins } = searchWords(
    product,
    `${product.name} ${product.brand} ${safeSubtitle} ${details}`,
  );
  const matchWord = (word: string) => {
    if (/\d/.test(word)) {
      if (tokens.has(word)) return true;
      // "fx-991" finds the FX-991ES, MS and CW: a maker's code may miss its last letters.
      if (!/^[a-z]{1,6}\d{3,}$|^\d{3,4}$/.test(word)) return false;
      const ending = /^[a-z]{1,4}(?:plus|pro|max)?\d?$/;
      const unit = /^(?:gb|tb|mb|ml|l|g|kg|w|wh|v|mm|cm|m|in|hz|mah|mp|p|k|x)$/;
      return words.some((t) => {
        if (!t.startsWith(word)) return false;
        const rest = t.slice(word.length);
        return ending.test(rest) && !unit.test(rest);
      });
    }
    if (tokens.has(word)) return true;
    if (word === 'wireless' && (tokens.has('bluetooth') || tokens.has('tws'))) return true;
    if (word === 'bluetooth' && (tokens.has('wireless') || tokens.has('tws'))) return true;
    // Singular / plural
    if (
      tokens.has(`${word}s`) ||
      tokens.has(`${word}es`) ||
      (word.endsWith('s') && word.length > 3 && tokens.has(word.slice(0, -1))) ||
      (word.endsWith('es') && word.length > 4 && tokens.has(word.slice(0, -2)))
    )
      return true;
    if (NO_FUZZY_NOUNS.has(word)) {
      // Allow safe joined brand/noun only when it matches an adjacent word pair.
      return word.length >= 5 && adjacentJoins.has(word);
    }
    // Safe verb/adjective inflection ("call" <-> "calling") for non-denylisted 4+ char words.
    if (
      word.length >= 4 &&
      words.some(
        (t) =>
          t === `${word}ing` ||
          t === `${word}ed` ||
          (word.endsWith('e') && t === `${word.slice(0, -1)}ing`) ||
          (t.endsWith('ing') && t.slice(0, -3) === word),
      )
    )
      return true;
    // Joined multi-word brand/term ("firebolt" -> "fire"+"boltt") and full-word typo tolerance (5+ chars).
    if (word.length >= 5) {
      if (adjacentJoins.has(word)) return true;
      for (const joined of adjacentJoins) {
        if (
          joined[0] === word[0] &&
          Math.abs(joined.length - word.length) <= 1 &&
          editDistance(word, joined) <= 1
        )
          return true;
      }
      if (
        words.some(
          (t) =>
            t[0] === word[0] && Math.abs(t.length - word.length) <= 1 && editDistance(word, t) <= 1,
        )
      )
        return true;
    }
    return false;
  };
  const queryWords = normalizeQuery(residual)
    .split(' ')
    .filter((word) => Boolean(word) && !IGNORED_WORDS.has(word));
  if (!queryWords.length && dimension) return true;
  return queryWords.every(matchWord);
}
