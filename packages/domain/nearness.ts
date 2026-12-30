// Nobody leaves with empty hands. When a shop has nothing that is exactly what was typed, because
// no such thing is made, the budget is too small or the model does not exist yet, this says what
// kind of thing was meant, what to ask the shops for instead, and how far each answer is from the
// wish. The nearest comes first, and among equally near things the cheaper one.
import { isExtraFor, isImageOf } from './discovery-guard';
import { shortName } from './display-name';
import { money, type Product } from './index';
import {
  buildNearestQuery,
  CATEGORY_NOUN,
  COLOR_WORDS,
  detectBrand,
  displayBrand,
  productSpecs,
  specDistanceLog2,
  type SpecQuantity,
} from './nearest';
import { parseQueryIntent } from './query-intent';
import { normalizeQuery } from './search';
import { categoryFor } from '../matching/index';

export type Near = {
  /** The plain thing: "pen drive", "phone". */
  thing: string;
  /** What to ask the shops for instead, the nearest first. */
  tries: string[];
};

const MEASURE =
  /^\d+(?:\.\d+)?(?:gb|tb|mb|mah|wh|w|kg|g|gm|l|ml|cm|mm|m|in|inch|hz|v|mp|star|ton|x)?$/;
const EMPTY =
  /^(?:the|a|an|and|or|with|without|for|of|in|on|at|to|from|by|under|below|above|over|upto|within|less|than|best|good|cheap|cheapest|new|latest|top|buy|price|online|india|ram|rom|storage|memory|ssd|hdd|battery|size|inch|capacity|men|women|mens|womens|boys|girls|kids|rupees|rs)$/;
/** Other words the shops use for the same thing. */
const SAME: string[][] = [
  ['pen drive', 'pendrive', 'flash drive', 'usb drive', 'usb stick'],
  ['tv', 'television', 'smart tv', 'led tv'],
  ['refrigerator', 'fridge'],
  ['phone', 'smartphone', 'mobile', 'mobile phone'],
  ['laptop', 'notebook'],
  ['headphones', 'headphone', 'headset', 'earphones', 'earbuds'],
  ['air conditioner', 'ac', 'split ac', 'window ac'],
  ['shoes', 'shoe', 'sneakers', 'sneaker'],
];
const KINDS = new Set(['phones', 'laptops', 'tablets', 'wearables', 'monitors', 'tvs']);

/** Names a phone or a laptop and is only something for it. */
const PART = /\b(?:so-?dimm|sd-?ram|ddr\d\w*\s+(?:ram|\d+\s*gb)|mic|mics|microphones?|ram\s+-)\b/i;
/** Sizes of memory that are really built. Anything else was read wrong from a long title. */
const RAM = new Set([1, 2, 3, 4, 6, 8, 12, 16, 18, 24, 32, 36, 48, 64, 96, 128, 192, 256]);
type Thing = Pick<Product, 'name' | 'brand' | 'subtitle'> & Partial<Pick<Product, 'attributes'>>;
/** The figures of a product, also from "12+256GB" in a phone's name. */
export function figures(product: Thing): SpecQuantity[] {
  const pair = product.name.match(/\b(\d{1,2})\s*(?:gb)?\s*\+\s*(\d{2,4})\s*gb\b/i);
  const read = productSpecs(product as Product).filter(
    (s) => s.role !== 'ram' || (RAM.has(s.value) && !pair),
  );
  if (!pair) return read;
  return [
    ...read.filter((s) => s.unit !== 'gb'),
    { value: Number(pair[1]), unit: 'gb', role: 'ram', raw: `${pair[1]}gb` },
    { value: Number(pair[2]), unit: 'gb', role: 'storage', raw: `${pair[2]}gb` },
  ];
}

const contentWords = (question: string) => {
  const intent = parseQueryIntent(question);
  const brand = detectBrand(question);
  return [
    ...new Set(
      normalizeQuery(
        [intent.text, ...(intent.categoryWords || [])].filter(Boolean).join(' ') || question,
      )
        .split(' ')
        .filter((w) => w && !/\d/.test(w) && !EMPTY.test(w) && !COLOR_WORDS.has(w) && w !== brand),
    ),
  ];
};

export const inWords = (s: SpecQuantity) => {
  const cut = (n: number) => String(Number(n.toFixed(1)));
  switch (s.unit) {
    case 'gb':
      return s.value >= 1024 ? `${cut(s.value / 1024)} TB` : `${cut(s.value)} GB`;
    case 'ml':
      return s.value >= 1000
        ? `${cut(s.value / 1000)} ${s.value === 1000 ? 'litre' : 'litres'}`
        : `${cut(s.value)} ml`;
    case 'g':
      return s.value >= 1000 ? `${cut(s.value / 1000)} kg` : `${cut(s.value)} g`;
    case 'mah':
      return `${cut(s.value)} mAh`;
    case 'inch':
      return `${cut(s.value)} inches`;
    default:
      return `${cut(s.value)} ${s.unit}`;
  }
};

/** What our own rules make of a wish that nobody sells. Gemini may know it better. */
export function nearByRules(question: string): Near {
  const plan = buildNearestQuery(question);
  const brand = plan.brand ? displayBrand(plan.brand) : '';
  const words = contentWords(question);
  const noun = plan.category && KINDS.has(plan.category) ? CATEGORY_NOUN[plan.category] : '';
  const thing = noun || words.slice(-3).join(' ') || plan.query;
  const line = models(question).length
    ? normalizeQuery(question)
        .split(' ')
        // "iphone20" keeps its line, "s30" and "5090" are the number alone.
        .map((w) => w.replace(/^([a-z]{3,})\d{1,4}$/, '$1'))
        .filter((w) => !MEASURE.test(w) && !EMPTY.test(w) && !/^[a-z]?\d+$/.test(w))
        .join(' ')
    : '';
  const tries = [line, plan.query, [brand, thing].filter(Boolean).join(' '), thing]
    .map((t) => t.replace(/\s+/g, ' ').trim())
    .filter(
      (t, i, all) =>
        t.length > 1 && all.findIndex((o) => normalizeQuery(o) === normalizeQuery(t)) === i,
    );
  return { thing, tries: tries.slice(0, 3) };
}

/** Is this title the kind of thing that was asked for, whatever its size, brand or price? */
export function isKind(title: string, thing: string): boolean {
  const kind = categoryFor(thing, {});
  if (KINDS.has(kind))
    return categoryFor(title, {}) === kind && !PART.test(title) && !isExtraFor(title, thing);
  if (isExtraFor(title, thing) || isImageOf(title, thing)) return false;
  const plain = (text: string) => normalizeQuery(text).replace(/(?<=[a-z]{3})s\b/g, '');
  const name = ` ${plain(title)} `;
  const packed = name.replace(/ /g, '');
  const names = [thing, ...(SAME.find((row) => row.some((w) => plain(w) === plain(thing))) || [])];
  return names.some((n) => {
    const words = plain(n).split(' ').filter(Boolean);
    if (!words.length) return false;
    if (words.length > 1 && packed.includes(words.join(''))) return true;
    return words.every((w) => name.includes(` ${w} `));
  });
}

/** Numbers that name a model: "iphone20", "s30", "rtx5090". A size or a budget is none. */
function models(text: string) {
  const words = normalizeQuery(parseQueryIntent(text).text || text).split(' ');
  return words.flatMap((w, i) => {
    const m = w.match(/^([a-z]*)(\d{1,4})$/);
    if (
      !m ||
      (!m[1] &&
        MEASURE.test(`${w}${words[i + 1] || ''}`) &&
        /^(?:gb|tb|mb|mah|kg|g|l|litre|liter|ml|inch|cm|mm|w|hz)$/.test(words[i + 1] || ''))
    )
      return [];
    if (!m[1] && (!words[i - 1] || /\d/.test(words[i - 1]) || EMPTY.test(words[i - 1]))) return [];
    // "3 legs" and "9 doors" are counted, "7 by 13" is measured.
    if (!m[1] && /^(?:by|x|(?!plus$|series$|gens$)[a-z]{3,}s)$/.test(words[i + 1] || '')) return [];
    if (!m[1] && /^(?:by|x)$/.test(words[i - 1])) return [];
    return [{ letters: m[1], before: m[1] ? '' : words[i - 1], number: Number(m[2]) }];
  });
}

/** Is it the number of a model that nobody knows, such as "iPhone 20"? */
export const namesNumber = (question: string) => models(question).length > 0;

/** Does the question name one exact model? Then everything that fits it is the same thing. */
export const namesModel = (question: string) =>
  models(question).length > 0 ||
  (Boolean(detectBrand(question)) && contentWords(question).length >= 2);

/** How far is a thing from the wish? 0 is the thing itself. */
export function farness(
  product: Thing,
  offer: { paise: number; stock: boolean } | null,
  question: string,
): number {
  const plan = buildNearestQuery(question);
  const name = normalizeQuery(`${product.name} ${product.subtitle || ''}`);
  const words = name.split(' ');
  let far = 0;
  const own = plan.specs.length ? figures(product) : [];
  for (const asked of plan.specs) {
    const same = own.filter(
      (s) => s.unit === asked.unit && (!asked.role || !s.role || s.role === asked.role),
    );
    // Not capped: for a wish of 1 TB of RAM, 16 GB is still nearer than 4 GB.
    far += same.length ? Math.min(...same.map((s) => specDistanceLog2(asked.value, s.value))) : 8;
  }
  for (const m of models(question)) {
    const seen = words.flatMap((w, i) => {
      const hit = m.letters
        ? w.match(new RegExp(`^${m.letters}(\\d{1,4})$`))
        : words[i - 1] === m.before
          ? w.match(/^(\d{1,4})[a-z]?$/)
          : null;
      return hit ? [Number(hit[1])] : [];
    });
    far += seen.length
      ? Math.min(
          3,
          ...seen.map((n) =>
            n === m.number
              ? 0
              : 0.5 +
                (m.number > 100
                  ? Math.abs(Math.log2(n / m.number)) * 2
                  : Math.abs(n - m.number) * 0.25),
          ),
        )
      : 3;
  }
  const wanted = contentWords(question);
  if (wanted.length) {
    // A fridge is a refrigerator.
    const has = (w: string) =>
      [w, ...SAME.filter((row) => row.includes(w)).flat()].some((v) =>
        name.includes(v.replace(/(?<=[a-z]{3})s$/, '')),
      );
    far += (wanted.filter((w) => !has(w)).length / wanted.length) * 2;
  }
  if (plan.brand && detectBrand(`${product.brand} ${product.name}`) !== plan.brand) far += 1.5;
  if (!offer) return far + 3;
  if (plan.maxPaise != null && offer.paise > plan.maxPaise)
    far += Math.max(0.5, Math.log2(offer.paise / plan.maxPaise));
  return far + (offer.stock ? 0 : 2);
}

/**
 * Rubber feet for ₹111 are not the nearest thing to a glass table: what costs next to nothing
 * beside the others is something that goes with them.
 */
export function withoutTrifles<T extends { paise: number | null }>(rows: T[]): T[] {
  const prices = rows.flatMap((r) => (r.paise ? [r.paise] : [])).sort((a, b) => a - b);
  if (prices.length < 5) return rows;
  const middle = prices[Math.floor(prices.length / 2)];
  return rows.filter((r) => r.paise == null || r.paise >= middle * 0.08);
}

/** Nearest first. Things that are about equally near stand by price. */
export function nearestFirst<T>(rows: { row: T; far: number; paise: number | null }[]): T[] {
  return rows
    .map((r) => ({ ...r, band: Math.round(r.far * 2) }))
    .sort(
      (a, b) => a.band - b.band || (a.paise ?? Infinity) - (b.paise ?? Infinity) || a.far - b.far,
    )
    .map((r) => r.row);
}

/**
 * One sentence above the nearest things, made only of what the shops showed. Gemini does not write
 * it: it still believes in last year's newest phone.
 */
export function nearNote(
  question: string,
  first: { product: Thing; paise: number; store: string }[],
): string {
  const plan = buildNearestQuery(question);
  const one = first[0];
  if (plan.maxPaise != null && one) {
    // The thing itself, whatever it costs.
    const wish = question
      .replace(/\b(?:under|below|within|upto|up to|less than|max)\b.*$/i, '')
      .trim();
    const itself = first
      .filter((r) => farness(r.product, { paise: r.paise, stock: true }, wish || question) < 0.25)
      .sort((a, b) => a.paise - b.paise)[0];
    if (itself && itself.paise > plan.maxPaise)
      return `The lowest price for ${wish} right now is ${money(itself.paise)} at ${itself.store}. ${
        first.some((r) => r.paise <= plan.maxPaise!)
          ? `It is here, and so is the nearest inside ${money(plan.maxPaise)}.`
          : `Nothing inside ${money(plan.maxPaise)} comes near it.`
      }`;
    return `Nothing under ${money(plan.maxPaise)} is exactly that. These come closest.`;
  }
  if (one) {
    const own = figures(one.product);
    for (const asked of plan.specs) {
      const s = own
        .filter((o) => o.unit === asked.unit && (!asked.role || !o.role || o.role === asked.role))
        .sort(
          (a, b) => specDistanceLog2(asked.value, a.value) - specDistanceLog2(asked.value, b.value),
        )[0];
      if (s && s.value !== asked.value)
        return `No shop shows one with ${inWords(asked)}${asked.role === 'ram' ? ' of RAM' : ''}. The nearest on sale has ${inWords(s)}.`;
    }
    if (models(question).length)
      return `No shop shows “${question}”. The nearest on sale is the ${shortName(one.product.name)}.`;
  }
  return `No shop shows exactly “${question}” right now. These come closest.`;
}

/** What is different about it, in a few words for its card. */
export function difference(
  product: Thing,
  offer: { paise: number; stock: boolean } | null,
  question: string,
): string {
  const plan = buildNearestQuery(question);
  if (plan.maxPaise != null && offer && offer.paise > plan.maxPaise)
    return `${money(offer.paise - plan.maxPaise)} above your budget`;
  const own = plan.specs.length ? figures(product) : [];
  for (const asked of plan.specs) {
    const same = own
      .filter((s) => s.unit === asked.unit && (!asked.role || !s.role || s.role === asked.role))
      .sort(
        (a, b) => specDistanceLog2(asked.value, a.value) - specDistanceLog2(asked.value, b.value),
      )[0];
    if (same && same.value !== asked.value)
      return `${inWords(same)}${asked.role === 'ram' ? ' RAM' : ''} instead of ${inWords(asked)}`;
  }
  if (plan.brand && detectBrand(`${product.brand} ${product.name}`) !== plan.brand)
    return `Not ${displayBrand(plan.brand)}, but close`;
  return '';
}
