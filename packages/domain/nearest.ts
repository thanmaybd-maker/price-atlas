// Nearest-product matching and relaxed-query generation for searches with no exact match.
// Exact search stays strict ("same model, same storage, same size"); this module finds and
// labels the closest real alternatives in the catalog or builds a clean fallback query for
// live store lookup.
import type { Category, Offer, Product, Store } from './index';
import { bundleMismatch, CONVERSATIONAL_FILLER, editDistance, normalizeQuery } from './search';
import { knownPrice, parseQueryIntent, sameBrand, soldAt, type KnownPrice } from './query-intent';
import { retailers, storesForCategory } from './retailers';
import { categoryFor, hasPositiveCategoryEvidence } from '../matching/index';
import { extractPhysicalMemory, stripNonPhysicalMemoryText } from './specs';
import {
  compareDimensions,
  extractProductDimensions,
  stripDimensionTokens,
  type DimensionSpec,
  type DimUnit,
} from './dimensions';

export type SpecQuantity = {
  /** Normalized numeric value (TB -> GB * 1024, L -> ml * 1000, kg -> g * 1000). */
  value: number;
  unit: 'gb' | 'ml' | 'g' | 'inch' | 'mah' | 'w' | 'hz' | 'mp' | 'mcg' | 'mg' | '%';
  role?: 'ram' | 'storage';
  raw: string;
};

export type ImpossibleSpecWarning = {
  raw: string;
  role?: 'ram' | 'storage';
  reason: string;
  suggestedRewrites: { label: string; query: string }[];
};

export type NearestQuery = {
  /** Cleaned, relaxed search query suitable for live store search. */
  query: string;
  /** Typo-corrected version of the original query (keeping specs). */
  corrected: string;
  category?: Category;
  brand?: string;
  specs: SpecQuantity[];
  dimension?: DimensionSpec | null;
  impossibleSpec?: ImpossibleSpecWarning | null;
  /** Non-spec identity words (brand, product line, key traits). */
  coreTokens: string[];
  /** Feature traits like ssd, gaming, wireless, 5g, oled. */
  featureTokens: string[];
  maxPaise?: number;
  minPaise?: number;
  store?: Store;
  /** True when the relaxed query differs meaningfully from the original query. */
  relaxed: boolean;
};

export type NearestMatch = {
  p: Product;
  price: (KnownPrice & { inStock: boolean }) | null;
  score: number;
  sameBrand: boolean;
  sameCategory: boolean;
  reason: string;
};

const KNOWN_BRANDS = new Set([
  'lenovo',
  'asus',
  'acer',
  'dell',
  'hp',
  'apple',
  'msi',
  'samsung',
  'oneplus',
  'xiaomi',
  'redmi',
  'motorola',
  'sony',
  'jbl',
  'boat',
  'bose',
  'sennheiser',
  'lg',
  'philips',
  'canon',
  'nikon',
  'logitech',
  'nothing',
  'google',
  'realme',
  'vivo',
  'oppo',
  'iqoo',
  'poco',
  'infinix',
  'tecno',
  'honor',
  'gigabyte',
  'zotac',
  'nvidia',
  'foxtale',
  'cetaphil',
  'lakme',
  'maybelline',
  'nivea',
  'minimalist',
  'noise',
  'fireboltt',
  'casio',
  'milton',
  'prestige',
  'bajaj',
  'crompton',
  'pigeon',
  'bosch',
  'agaro',
  'kobo',
  'kindle',
  'mamaearth',
  'pilgrim',
  'bioderma',
  'cosrx',
  'laneige',
  'revlon',
  'titan',
  'fossil',
  'sugar',
]);

const BRAND_BY_LINE: [RegExp, string][] = [
  [/\b(?:macbook|iphone|ipad|airpods)\b/i, 'apple'],
  [/\b(?:ideapad|thinkpad|thinkbook|legion|yoga|loq)\b/i, 'lenovo'],
  [/\b(?:vivobook|zenbook|expertbook|rog|tuf)\b/i, 'asus'],
  [/\b(?:inspiron|xps|vostro|latitude|alienware)\b/i, 'dell'],
  [/\b(?:pavilion|victus|omen|elitebook|probook|omnibook|envy|spectre)\b/i, 'hp'],
  [/\b(?:aspire|swift|nitro|predator|extensa|travelmate)\b/i, 'acer'],
  [/\b(?:galaxy)\b/i, 'samsung'],
  [/\b(?:pixel)\b/i, 'google'],
  [/\b(?:motobook|moto)\b/i, 'motorola'],
  [/\b(?:airdopes|rockerz|nirvana)\b/i, 'boat'],
];

export const CATEGORY_NOUN: Partial<Record<Category, string>> = {
  laptops: 'laptop',
  phones: 'phone',
  tablets: 'tablet',
  wearables: 'smartwatch',
  audio: 'headphones',
  monitors: 'monitor',
  tvs: 'tv',
  computers: 'server',
  furniture: 'table',
  beauty: 'makeup',
  'personal-care': 'skincare',
  books: 'book',
  stationery: 'calculator',
  accessories: 'accessory',
};

const SPEC_FILLER = new Set([
  'ram',
  'rom',
  'hard',
  'disk',
  'drive',
  'hdd',
  'storage',
  'memory',
  'capacity',
  'internal',
  'gb',
  'tb',
  'mb',
  'ml',
  'gm',
  'gms',
  'kg',
  'mah',
  'inch',
  'inches',
  'size',
  'pack',
  'count',
  'with',
  'and',
  'for',
  'the',
  'of',
  'in',
  'on',
  'at',
  'by',
  'best',
  'cheap',
  'buy',
  'price',
  'online',
  'india',
  'new',
  'latest',
]);

export const COLOR_WORDS = new Set([
  'black',
  'white',
  'blue',
  'red',
  'pink',
  'green',
  'silver',
  'gold',
  'grey',
  'gray',
  'purple',
  'yellow',
  'orange',
  'brown',
  'beige',
  'titanium',
  'midnight',
  'starlight',
  'graphite',
  'obsidian',
  'coral',
  'lavender',
  'teal',
  'cream',
  'rose',
  'arctic',
  'luna',
  'abyss',
  'cosmic',
  'matte',
]);

const FEATURE_WORDS = new Set([
  'ssd',
  'nvme',
  'gaming',
  'oled',
  'amoled',
  'touchscreen',
  'wireless',
  'bluetooth',
  'anc',
  '5g',
  '4g',
  'wifi',
  'waterproof',
  'backlit',
  'mechanical',
  'rgb',
  'dewy',
  'matte',
  'spf',
  'paperback',
  'hardcover',
]);

const ACCESSORY_RE =
  /\b(?:case|cover|sleeve|bag|backpack|protector|tempered glass|replacement|earpads|adapter|adaptor|charger|power cord|laptop battery|cooling pad|stand|cable|skin|decal|keyboard cover|extended warranty|care pack|protection plan)\b/i;

const SPEC_TOKEN_RE = /^(\d+(?:\.\d+)?)(gb|tb|ml|l|g|gm|gms|kg|inch|mah|w|hz|mp|mcg|mg|%)$/i;

function unitFamily(rawUnit: string): { unit: SpecQuantity['unit']; factor: number } | null {
  const u = rawUnit.toLowerCase();
  if (u === 'gb') return { unit: 'gb', factor: 1 };
  if (u === 'tb') return { unit: 'gb', factor: 1024 };
  if (u === 'ml') return { unit: 'ml', factor: 1 };
  if (u === 'l') return { unit: 'ml', factor: 1000 };
  if (u === 'g' || u === 'gm' || u === 'gms') return { unit: 'g', factor: 1 };
  if (u === 'kg') return { unit: 'g', factor: 1000 };
  if (u === 'inch') return { unit: 'inch', factor: 1 };
  if (u === 'mah') return { unit: 'mah', factor: 1 };
  if (u === 'w') return { unit: 'w', factor: 1 };
  if (u === 'hz') return { unit: 'hz', factor: 1 };
  if (u === 'mp') return { unit: 'mp', factor: 1 };
  if (u === 'mcg') return { unit: 'mcg', factor: 1 };
  if (u === 'mg') return { unit: 'mg', factor: 1 };
  if (u === '%') return { unit: '%', factor: 1 };
  return null;
}

/** Extract numeric spec quantities (with RAM vs storage role hints) from free text. */
export function extractSpecQuantities(text: string): SpecQuantity[] {
  const cleaned = stripNonPhysicalMemoryText(text);
  const normalized = normalizeQuery(cleaned.replace(/%/g, ' %'));
  const tokens = normalized.split(' ').filter(Boolean);
  const out: SpecQuantity[] = [];
  for (let i = 0; i < tokens.length; i++) {
    let match = tokens[i].match(SPEC_TOKEN_RE);
    let consumedNext = false;
    if (!match && /^\d+(?:\.\d+)?$/.test(tokens[i]) && tokens[i + 1]) {
      const nextUnit = tokens[i + 1];
      if (/^(?:gb|tb|ml|l|g|gm|gms|kg|inch|mah|w|hz|mp|mcg|mg|%)$/i.test(nextUnit)) {
        match = [`${tokens[i]}${nextUnit}`, tokens[i], nextUnit];
        consumedNext = true;
      }
    }
    if (!match) continue;
    const num = Number(match[1]);
    const fam = unitFamily(match[2]);
    if (!Number.isFinite(num) || num <= 0 || !fam) continue;
    const nextStart = i + (consumedNext ? 2 : 1);
    const afterTokens: string[] = [];
    for (let k = nextStart; k < Math.min(tokens.length, nextStart + 3); k++) {
      if (SPEC_TOKEN_RE.test(tokens[k]) || /^\d+(?:\.\d+)?$/.test(tokens[k])) break;
      afterTokens.push(tokens[k]);
    }
    const beforeTokens: string[] = [];
    for (let k = i - 1; k >= Math.max(0, i - 2); k--) {
      if (SPEC_TOKEN_RE.test(tokens[k]) || /^\d+(?:\.\d+)?$/.test(tokens[k])) break;
      beforeTokens.unshift(tokens[k]);
    }
    const after = afterTokens.join(' ');
    const before = beforeTokens.join(' ');
    let role: 'ram' | 'storage' | undefined;
    if (fam.unit === 'gb') {
      if (
        /\bram\b/.test(after) ||
        (/\bram\b/.test(before) && !/\b(?:ssd|hdd|hard|disk|storage|rom|emmc|nvme)\b/.test(after))
      )
        role = 'ram';
      else if (
        /\b(?:ssd|hdd|hard|disk|storage|rom|emmc|nvme)\b/.test(after) ||
        /\b(?:ssd|hdd|hard|disk|storage|rom|emmc|nvme)\b/.test(before)
      )
        role = 'storage';
    }
    out.push({
      value: num * fam.factor,
      unit: fam.unit,
      role,
      raw: `${match[1]}${match[2].toLowerCase()}`,
    });
    if (consumedNext) i++;
  }
  // If we saw two untagged GB figures (e.g. "8GB/512GB" or "16GB 1TB"), the smaller <= 64GB is
  // RAM and the larger >= 64GB is storage.
  const gbSpecs = out.filter((s) => s.unit === 'gb');
  if (gbSpecs.length >= 2) {
    const sorted = [...gbSpecs].sort((a, b) => a.value - b.value);
    if (!sorted[0].role && sorted[0].value <= 64) sorted[0].role = 'ram';
    for (const s of sorted.slice(1)) if (!s.role && s.value >= 64) s.role = 'storage';
  }
  return out;
}

export function detectBrand(text: string): string | undefined {
  const tokens = normalizeQuery(text).split(' ').filter(Boolean);
  for (const t of tokens) {
    if (KNOWN_BRANDS.has(t)) return t;
    if (t.length >= 5) {
      for (const b of KNOWN_BRANDS) {
        if (b[0] === t[0] && Math.abs(b.length - t.length) <= 1 && editDistance(t, b) <= 1)
          return b;
      }
    }
  }
  for (const [re, brand] of BRAND_BY_LINE) if (re.test(text)) return brand;
  return undefined;
}

export function displayBrand(brand: string) {
  if (brand.length <= 3) return brand.toUpperCase();
  if (brand === 'oneplus') return 'OnePlus';
  if (brand === 'iqoo') return 'iQOO';
  if (brand === 'fireboltt') return 'Fire-Boltt';
  return brand[0].toUpperCase() + brand.slice(1);
}

export function detectImpossibleSpecs(
  specs: SpecQuantity[],
  category?: Category,
  brand?: string,
): ImpossibleSpecWarning | null {
  const ram = specs.find((s) => s.unit === 'gb' && s.role === 'ram');
  const storage = specs.find((s) => s.unit === 'gb' && s.role === 'storage');
  const brandPrefix = brand ? `${displayBrand(brand)} ` : '';

  if (category === 'laptops' && ram && ram.value > 128) {
    return {
      raw: ram.raw,
      role: 'ram',
      reason: `No verified consumer laptop listings combine ${ram.raw.toUpperCase()} RAM (typical laptops ship with 8–64 GB RAM; 128 GB+ memory is primarily found in workstations and servers). Showing closest real laptops.`,
      suggestedRewrites: [
        {
          label: '16 GB RAM / 512 GB SSD',
          query: `${brandPrefix}laptop 16gb ram 512gb ssd`.trim(),
        },
        { label: '32 GB RAM / 1 TB SSD', query: `${brandPrefix}laptop 32gb ram 1tb ssd`.trim() },
        { label: '64 GB RAM / 2 TB SSD', query: `${brandPrefix}laptop 64gb ram 2tb ssd`.trim() },
        { label: 'Switch to Workstation', query: `workstation 128gb ram`.trim() },
      ],
    };
  }
  if ((category === 'phones' || category === 'tablets') && ram && ram.value > 24) {
    return {
      raw: ram.raw,
      role: 'ram',
      reason: `No verified ${category === 'phones' ? 'phone' : 'tablet'} listings ship with ${ram.raw.toUpperCase()} physical RAM (current models carry 4–24 GB RAM). Showing closest matches and workstation options.`,
      suggestedRewrites: [
        {
          label: '8 GB RAM / 128 GB',
          query: `${brandPrefix}${category === 'phones' ? 'phone' : 'tablet'} 8gb 128gb`.trim(),
        },
        {
          label: '12 GB RAM / 256 GB',
          query: `${brandPrefix}${category === 'phones' ? 'phone' : 'tablet'} 12gb 256gb`.trim(),
        },
        {
          label: '16 GB RAM / 512 GB',
          query: `${brandPrefix}${category === 'phones' ? 'phone' : 'tablet'} 16gb 512gb`.trim(),
        },
      ],
    };
  }
  if (ram && storage && ram.value > storage.value) {
    const fmtGb = (v: number) => (v >= 1024 && v % 1024 === 0 ? `${v / 1024}tb` : `${v}gb`);
    const storageUnitLabel = category === 'laptops' || !category ? 'SSD' : 'storage';
    const storageUnitQuery = category === 'laptops' || !category ? 'ssd' : 'storage';
    return {
      raw: `${ram.raw} RAM / ${storage.raw} storage`,
      role: 'ram',
      reason: `No verified retail ${category || 'device'} pairs ${ram.raw.toUpperCase()} RAM with only ${storage.raw.toUpperCase()} storage — did you mean ${storage.raw.toUpperCase()} RAM and ${ram.raw.toUpperCase()} storage, or a 1 TB+ ${category || 'system'}?`,
      suggestedRewrites: [
        {
          label: `${fmtGb(storage.value).toUpperCase()} RAM / ${fmtGb(ram.value).toUpperCase()} ${storageUnitLabel}`,
          query:
            `${brandPrefix}${CATEGORY_NOUN[category || 'laptops'] || 'laptop'} ${fmtGb(storage.value)} ram ${fmtGb(ram.value)} ${storageUnitQuery}`.trim(),
        },
        {
          label: `16 GB RAM / 512 GB ${storageUnitLabel}`,
          query:
            `${brandPrefix}${CATEGORY_NOUN[category || 'laptops'] || 'laptop'} 16gb ram 512gb ${storageUnitQuery}`.trim(),
        },
      ],
    };
  }
  return null;
}

/** Build a clean, relaxed store-search query from a user's exact query. */
export function buildNearestQuery(
  raw: string,
  options: { defaultDimUnit?: DimUnit } = {},
): NearestQuery {
  const { residual: dimResidual, dimension } = stripDimensionTokens(raw, {
    defaultUnit: options.defaultDimUnit,
  });
  const intent = parseQueryIntent(raw);
  const correctedBase =
    [intent.text, ...(intent.categoryWords || [])].filter(Boolean).join(' ').trim() || raw.trim();
  const normalizedCorrected = normalizeQuery(
    dimension ? parseQueryIntent(dimResidual).text || dimResidual : correctedBase,
  );
  const specs = extractSpecQuantities(correctedBase);
  const brand = detectBrand(correctedBase);

  let category: Category | undefined = intent.category;
  if (!category) {
    const inferred = categoryFor(correctedBase, {});
    if (inferred !== 'other') category = inferred;
    else if (
      /\b(?:ssd|hdd|hard\s*disk|ryzen|intel\s*core|celeron|windows\s*11)\b/i.test(correctedBase)
    )
      category = 'laptops';
  }
  const impossibleSpec = detectImpossibleSpecs(specs, category, brand);

  const tokens = normalizedCorrected.split(' ').filter(Boolean);
  const specRawSet = new Set(specs.map((s) => normalizeQuery(s.raw)));
  const categoryWordSet = new Set((intent.categoryWords || []).map((w) => normalizeQuery(w)));

  const coreTokens: string[] = [];
  const featureTokens: string[] = [];
  const hasSubstantiveToken = tokens.some(
    (t) =>
      !specRawSet.has(t) &&
      !SPEC_TOKEN_RE.test(t) &&
      !categoryWordSet.has(t) &&
      !SPEC_FILLER.has(t) &&
      !CONVERSATIONAL_FILLER.has(t),
  );
  let strippedFiller = false;
  for (const t of tokens) {
    if (specRawSet.has(t) || SPEC_TOKEN_RE.test(t)) continue;
    if (categoryWordSet.has(t)) continue;
    if (SPEC_FILLER.has(t)) {
      strippedFiller = true;
      continue;
    }
    if (hasSubstantiveToken && CONVERSATIONAL_FILLER.has(t)) {
      strippedFiller = true;
      continue;
    }
    if (FEATURE_WORDS.has(t)) {
      if (!featureTokens.includes(t)) featureTokens.push(t);
      continue;
    }
    if (!coreTokens.includes(t)) coreTokens.push(t);
  }

  // Build relaxed search terms: brand first, then core model words, then category noun, then
  // high-signal non-conflicting traits (like ssd/gaming/5g).
  const hasBrandAlready = brand && coreTokens.some((t) => t === brand);
  const queryParts: string[] = [];
  let strippedColor = false;
  if (brand && !hasBrandAlready) queryParts.push(brand);
  for (const t of coreTokens) {
    if (COLOR_WORDS.has(t) && (coreTokens.length > 1 || brand || category)) {
      strippedColor = true;
      continue;
    }
    if (!queryParts.includes(t)) queryParts.push(t);
  }

  const catNoun = category ? CATEGORY_NOUN[category] : undefined;
  const alreadyNamesDevice =
    catNoun &&
    (queryParts.includes(catNoun) ||
      queryParts.includes(`${catNoun}s`) ||
      (category === 'laptops' &&
        queryParts.some((t) =>
          /^(?:macbook|chromebook|ideapad|thinkpad|vivobook|zenbook|notebook)\d*$/.test(t),
        )) ||
      (category === 'phones' &&
        queryParts.some((t) => /^(?:iphone\d*|pixel\d*|smartphone|mobile)$/.test(t))) ||
      (category === 'tablets' && queryParts.some((t) => /^(?:ipad\d*)$/.test(t))) ||
      (category === 'audio' &&
        queryParts.some((t) =>
          /^(?:earbuds|earphone|airpods|airdopes|speaker|soundbar)$/.test(t),
        )));
  if (
    catNoun &&
    !alreadyNamesDevice &&
    !['beauty', 'personal-care', 'accessories'].includes(category!)
  ) {
    queryParts.push(catNoun);
  }

  for (const f of featureTokens) {
    // Only keep up to 1 strong feature trait (e.g. "ssd", "5g", "gaming") so store search stays broad.
    if (queryParts.length >= 4) break;
    if (!queryParts.includes(f)) queryParts.push(f);
  }

  // If nothing was relaxed yet (no unit specs, colors, budgets, or typos removed — e.g.
  // "sony wh-1000xm6"), broaden one step by dropping digit-bearing model codes while keeping
  // the brand/line + category noun.
  const origNorm = normalizeQuery(raw);
  const hadRelaxation =
    specs.length > 0 ||
    strippedColor ||
    strippedFiller ||
    intent.maxPaise != null ||
    intent.minPaise != null ||
    normalizedCorrected !== origNorm;
  const pretty = (text: string) =>
    text
      .replace(/\b(iphone|pixel|rtx|gtx)(?=\d)/gi, '$1 ')
      .replace(/\s+/g, ' ')
      .trim();
  let query = queryParts.join(' ').trim();
  if (!query || (!hadRelaxation && queryParts.length > 1)) {
    const withoutModelDigits = queryParts.filter((t) => !/\d/.test(t) || t === '5g' || t === '4g');
    const hasNonCategoryWord = withoutModelDigits.some((t) => t !== catNoun);
    if (hasNonCategoryWord && withoutModelDigits.length < queryParts.length) {
      const broadened = [...withoutModelDigits];
      if (catNoun && !broadened.includes(catNoun)) broadened.push(catNoun);
      query = broadened.join(' ').trim();
    } else if (queryParts.length > 2) {
      query = queryParts.slice(0, 2).join(' ').trim();
    } else if (brand && catNoun && !alreadyNamesDevice) {
      query = `${brand} ${catNoun}`;
    } else {
      query = queryParts.join(' ').trim() || correctedBase;
    }
  }
  query = pretty(query);

  return {
    query,
    corrected: correctedBase,
    category,
    brand,
    specs,
    dimension,
    impossibleSpec,
    coreTokens,
    featureTokens,
    maxPaise: intent.maxPaise,
    minPaise: intent.minPaise,
    store: intent.store,
    relaxed: normalizeQuery(query) !== origNorm,
  };
}

/**
 * Guard for nearest-mode live discovery: allows spec/variant differences (e.g. 8GB/512GB
 * for a 10GB/60GB query), while still blocking accessories, bundles and wrong categories.
 */
export function nearestConflict(title: string, nearest: NearestQuery, rawQuery: string): boolean {
  if (bundleMismatch(title, rawQuery)) return true;
  const normTitle = normalizeQuery(title);
  const normQuery = normalizeQuery(rawQuery);
  if (ACCESSORY_RE.test(normTitle) && !ACCESSORY_RE.test(normQuery)) return true;
  if (nearest.category && nearest.category !== 'other') {
    const titleCat = categoryFor(title, {});
    if (titleCat !== 'other' && titleCat !== nearest.category) return true;
    // Reject warranty / service listings for non-service queries.
    if (titleCat === 'services' && nearest.category !== 'services') return true;
  }
  return false;
}

const NEAR_NO_FUZZY = new Set([
  'rack',
  'server',
  'ai',
  'ram',
  'rom',
  'ssd',
  'hdd',
  'gpu',
  'cpu',
  'table',
  'tablet',
  'phone',
  'mobile',
  'pen',
  'watch',
  'bed',
  'fan',
  'rug',
  'mat',
  'box',
]);

function tokenMatchesHaystack(token: string, _haystack: string, words: string[]): boolean {
  const tokenSet = new Set(words);
  if (tokenSet.has(token)) return true;
  if (
    tokenSet.has(`${token}s`) ||
    tokenSet.has(`${token}es`) ||
    (token.endsWith('s') && token.length > 3 && tokenSet.has(token.slice(0, -1)))
  ) {
    return true;
  }
  if (NEAR_NO_FUZZY.has(token)) return false;
  if (token.length >= 5 && !/\d/.test(token)) {
    return words.some(
      (w) =>
        w[0] === token[0] && Math.abs(w.length - token.length) <= 1 && editDistance(token, w) <= 1,
    );
  }
  // Model-series prefix overlap (e.g. "wh1000xm6" matches "wh1000xm5", "s25" matches "s24").
  if (token.length >= 4 && /\d/.test(token)) {
    const stem = token.replace(/\d+$/, '');
    if (stem.length >= 3) return words.some((w) => w.startsWith(stem) && /\d/.test(w));
  }
  return false;
}

export function productSpecs(
  product: Pick<Product, 'name' | 'subtitle'> & Partial<Pick<Product, 'attributes'>>,
) {
  const mem = extractPhysicalMemory(product);
  const out: SpecQuantity[] = [];
  if (mem.ramGB != null) {
    out.push({ value: mem.ramGB, unit: 'gb', role: 'ram', raw: `${mem.ramGB}gb` });
  }
  if (mem.storageGB != null) {
    out.push({ value: mem.storageGB, unit: 'gb', role: 'storage', raw: `${mem.storageGB}gb` });
  }
  const hasExplicitGb = mem.ramGB != null || mem.storageGB != null;
  const attrText = [product.attributes?.Size || '', product.attributes?.Capacity || '']
    .filter(Boolean)
    .join(' ');
  for (const s of extractSpecQuantities(`${product.name} ${product.subtitle} ${attrText}`)) {
    if (s.unit === 'gb' && hasExplicitGb) continue;
    out.push(s);
  }
  return out;
}

export function formatSpecSummary(specs: SpecQuantity[]): string {
  const ram = specs.find((s) => s.unit === 'gb' && s.role === 'ram');
  const storage = specs.find((s) => s.unit === 'gb' && s.role === 'storage');
  const fmtGb = (v: number) => (v >= 1024 && v % 1024 === 0 ? `${v / 1024} TB` : `${v} GB`);
  if (ram && storage) return `${fmtGb(ram.value)} RAM / ${fmtGb(storage.value)}`;
  if (ram) return `${fmtGb(ram.value)} RAM`;
  if (storage) return `${fmtGb(storage.value)} storage`;
  const first = specs[0];
  if (!first) return '';
  if (first.unit === 'gb') return fmtGb(first.value);
  if (first.unit === 'ml')
    return first.value >= 1000 ? `${first.value / 1000} L` : `${first.value} ml`;
  if (first.unit === 'g')
    return first.value >= 1000 ? `${first.value / 1000} kg` : `${first.value} g`;
  return first.raw.toUpperCase();
}

/**
 * Symmetric logarithmic spec distance: |log2(actual / asked)|.
 * 64 GB and 256 GB are equally distant (1.0) from an asked 128 GB.
 */
export function specDistanceLog2(asked: number, actual: number): number {
  if (!(asked > 0) || !(actual > 0)) return Infinity;
  return Math.abs(Math.log2(actual / asked));
}

/** Sum of minimum per-field log2 spec distances across matching requested specs. */
export function totalSpecDistance(requested: SpecQuantity[], candidate: SpecQuantity[]): number {
  if (!requested.length || !candidate.length) return Infinity;
  let totalDist = 0;
  let matched = 0;
  for (const req of requested) {
    // Strictly prevent confirmed storage specs from satisfying RAM (and vice versa).
    const pool = candidate.filter(
      (c) => c.unit === req.unit && (!req.role || !c.role || c.role === req.role),
    );
    if (!pool.length) continue;
    let minFieldDist = Infinity;
    for (const c of pool) {
      const dist = specDistanceLog2(req.value, c.value);
      if (dist < minFieldDist) minFieldDist = dist;
    }
    if (Number.isFinite(minFieldDist)) {
      totalDist += minFieldDist;
      matched++;
    }
  }
  return matched > 0 ? totalDist : Infinity;
}

function specClosenessScore(requested: SpecQuantity[], candidate: SpecQuantity[]): number {
  if (!requested.length || !candidate.length) return 0;
  let weightedTotal = 0;
  let weightSum = 0;
  let matched = 0;
  for (const req of requested) {
    const exactRolePool = candidate.filter(
      (c) => c.unit === req.unit && (!req.role || c.role === req.role),
    );
    const unlabelledPool = req.role ? candidate.filter((c) => c.unit === req.unit && !c.role) : [];
    const pool = exactRolePool.length ? exactRolePool : unlabelledPool;
    const roleConfidence = exactRolePool.length ? 1.0 : 0.65;
    if (!pool.length) continue;
    let best = 0;
    for (const c of pool) {
      const dist = specDistanceLog2(req.value, c.value);
      const proximity = (1 / (1 + dist)) * roleConfidence;
      if (proximity > best) best = proximity;
    }
    const weight = req.role === 'ram' ? 2.6 : req.role === 'storage' ? 0.65 : 1.0;
    weightedTotal += best * weight;
    weightSum += weight;
    matched++;
  }
  return matched && weightSum > 0 ? (weightedTotal / weightSum) * 24 : 0;
}

const MIXED_CATEGORY_SET = new Set([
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

export function scoreNearestCandidate(
  product: Pick<Product, 'name' | 'brand' | 'subtitle' | 'category'> &
    Partial<Pick<Product, 'attributes'>>,
  nearest: NearestQuery,
  rawQuery: string,
): { score: number; sameBrand: boolean; sameCategory: boolean; reason: string } | null {
  if (nearestConflict(product.name, nearest, rawQuery)) return null;
  if (product.category === 'accessories' && nearest.category && nearest.category !== 'accessories')
    return null;
  if (nearest.category === 'accessories' && product.category !== 'accessories') return null;
  if (product.category === 'services' && nearest.category && nearest.category !== 'services')
    return null;

  const text = `${product.name} ${product.brand} ${product.subtitle} ${product.attributes?.['Model Name'] || ''} ${product.attributes?.['Model Number'] || ''} ${product.attributes?.RAM || ''} ${product.attributes?.Storage || ''}`;
  const haystack = normalizeQuery(text);
  const words = haystack.split(' ').filter(Boolean);

  const prodBrand =
    product.brand && !/^unknown\b/i.test(product.brand)
      ? normalizeQuery(product.brand)
      : detectBrand(product.name) || '';
  const hasBrandMatch = Boolean(
    nearest.brand &&
    (sameBrand(prodBrand, nearest.brand) ||
      words.includes(nearest.brand) ||
      detectBrand(product.name) === nearest.brand),
  );

  const effectiveCat =
    product.category && product.category !== 'other'
      ? product.category
      : categoryFor(product.name, product.attributes || {});
  const hasCategoryMatch = Boolean(
    nearest.category &&
    (effectiveCat === nearest.category || hasPositiveCategoryEvidence(product, nearest.category)),
  );

  // Never let 'other' or mismatched categories slip into a typed product search without
  // explicit positive evidence for the requested product type.
  if (nearest.category && nearest.category !== 'other') {
    if (!hasPositiveCategoryEvidence(product, nearest.category)) return null;
  }

  const identityTokens = nearest.coreTokens.filter(
    (t) => t !== nearest.brand && !COLOR_WORDS.has(t),
  );
  const matchedIdentity = identityTokens.filter((t) => tokenMatchesHaystack(t, haystack, words));
  const matchedFeatures = nearest.featureTokens.filter((t) =>
    tokenMatchesHaystack(t, haystack, words),
  );

  // Never mix unrelated subtypes inside broad categories (e.g. denim shirts for "running shoes").
  if (
    nearest.category &&
    MIXED_CATEGORY_SET.has(nearest.category) &&
    identityTokens.length > 0 &&
    matchedIdentity.length === 0
  ) {
    return null;
  }

  // Relevance floor: avoid showing unrelated items (like Biotin tablets for "128 GB RAM, 120, 64 GB storage").
  // Require at least one compute/electronics category or spec match when the query specifies memory/storage specs.
  if (nearest.specs.some((s) => s.unit === 'gb') && !hasCategoryMatch) {
    if (!['phones', 'laptops', 'tablets', 'computers', 'accessories'].includes(effectiveCat)) {
      return null;
    }
  }
  // Compute spec fit early so spec-only searches ("128 GB RAM 64 GB storage") without an
  // explicit category noun still match genuine compute hardware with nearby RAM/storage specs.
  const pSpecs = productSpecs(product);
  const specScore = specClosenessScore(nearest.specs, pSpecs);

  const hasAnySignal =
    hasBrandMatch ||
    matchedIdentity.length > 0 ||
    specScore > 0 ||
    (hasCategoryMatch &&
      (nearest.brand ||
        nearest.specs.length > 0 ||
        nearest.maxPaise != null ||
        nearest.minPaise != null ||
        nearest.featureTokens.length > 0 ||
        !identityTokens.length));
  if (!hasAnySignal) return null;

  // If the query had specific non-brand identity words and no category match, require strong
  // token overlap (at least 2 tokens or >= 50% of substantive tokens) so unrelated items never leak.
  if (!hasCategoryMatch && !hasBrandMatch) {
    if (identityTokens.length === 0) {
      if (!(specScore > 0)) return null;
    } else if (identityTokens.length >= 3) {
      if (matchedIdentity.length < 2 && matchedIdentity.length / identityTokens.length < 0.5) {
        return null;
      }
    } else if (identityTokens.length === 2) {
      if (matchedIdentity.length === 0) return null;
      if (
        matchedIdentity.length === 1 &&
        (matchedIdentity[0].length < 5 ||
          /^(?:small|short|heavy|light|cheap|budget|black|white|green|brown|extra|super|ultra|prime|basic|smart|other|model)$/i.test(
            matchedIdentity[0],
          ))
      ) {
        return null;
      }
    } else if (matchedIdentity.length < 1) {
      return null;
    }
  }

  let score = 0;
  if (hasCategoryMatch) score += 30;
  if (hasBrandMatch) score += 45;
  if (identityTokens.length) {
    score += (matchedIdentity.length / identityTokens.length) * 35;
  }
  if (nearest.featureTokens.length) {
    score += (matchedFeatures.length / nearest.featureTokens.length) * 10;
  }
  if (
    /\b(?:collection|huge|big|giant|jumbo|massive|set|pack|combo|bundle|lot)\b/i.test(rawQuery) &&
    /\b(?:\d+[- ]?pack|pack\s+of\s+\d+|set\s+of\s+\d+|collection|playset|box\s+set|multipack)\b/i.test(
      product.name,
    )
  ) {
    score += 8;
  }

  score += specScore;

  let dimDeltaLabel = '';
  if (nearest.dimension) {
    const candDim = extractProductDimensions(product);
    if (!candDim) return null;
    const cmp = compareDimensions(nearest.dimension, candDim);
    score += 35 / (1 + cmp.maxAxisDeltaRatio * 3);
    dimDeltaLabel = cmp.deltaLabel;
  }

  // Build an honest, concise reason badge.
  const specLabel = formatSpecSummary(pSpecs);
  let reason = 'Closest match';
  if (nearest.dimension && dimDeltaLabel) {
    reason = dimDeltaLabel;
  } else if (nearest.specs.length > 0 && specLabel) {
    reason = hasBrandMatch
      ? `Different specs · ${specLabel}`
      : nearest.brand
        ? `Closest alternative · ${specLabel}`
        : `Closest specs · ${specLabel}`;
  } else if (hasBrandMatch && hasCategoryMatch) {
    reason = `Closest ${displayBrand(nearest.brand!)} option`;
  } else if (hasCategoryMatch && nearest.brand && !hasBrandMatch) {
    reason = `Similar in category (not ${displayBrand(nearest.brand)})`;
  } else if (matchedIdentity.length > 0) {
    reason = 'Closest variant';
  }

  return { score, sameBrand: hasBrandMatch, sameCategory: hasCategoryMatch, reason };
}

/**
 * Find the closest honest alternatives in the catalog when exact search returns 0 products.
 * Never mixes unrelated categories or accessories; ranks same-brand & closest-spec items first.
 */
export function findNearestProducts(
  products: Product[],
  offers: Offer[],
  rawQuery: string,
  options: {
    store?: string;
    category?: string;
    brand?: string;
    now?: number;
    limit?: number;
    defaultDimUnit?: DimUnit;
    mustFit?: boolean;
  } = {},
): { items: NearestMatch[]; nearest: NearestQuery; brandFallback: boolean } {
  const nearest = buildNearestQuery(rawQuery, { defaultDimUnit: options.defaultDimUnit });
  const limit = options.limit ?? 12;
  if (normalizeQuery(rawQuery).length < 2 || /^https?:\/\//i.test(rawQuery.trim())) {
    return { items: [], nearest, brandFallback: false };
  }
  const effectiveCategory = options.category || nearest.category;
  const scopedNearest: NearestQuery = {
    ...nearest,
    category: (effectiveCategory as Category | undefined) || nearest.category,
  };
  const store = options.store && options.store !== 'all' ? options.store : nearest.store;

  const byProduct = new Map<string, Offer[]>();
  for (const o of offers) {
    const list = byProduct.get(o.productId);
    if (list) list.push(o);
    else byProduct.set(o.productId, [o]);
  }

  const scored: NearestMatch[] = [];
  for (const p of products) {
    if (options.brand && !sameBrand(p.brand, options.brand)) continue;
    if (options.category && p.category !== options.category) continue;
    if (options.mustFit && scopedNearest.dimension) {
      const candDim = extractProductDimensions(p);
      if (!candDim || !compareDimensions(scopedNearest.dimension, candDim, { mustFit: true }).fits)
        continue;
    }
    const po = byProduct.get(p.id) || [];
    if (store && store !== 'all' && !soldAt(p, po, store)) continue;
    const match = scoreNearestCandidate(p, scopedNearest, rawQuery);
    if (!match) continue;
    const price = knownPrice(p.id, po, store, options.now, true);
    const inBudget = Boolean(
      price &&
      price.inStock &&
      (nearest.maxPaise == null || price.paise <= nearest.maxPaise) &&
      (nearest.minPaise == null || price.paise >= nearest.minPaise),
    );
    const priceBonus = price ? (price.inStock ? 6 : 2) : nearest.maxPaise != null ? -25 : -5;
    const budgetPenalty =
      nearest.maxPaise != null && price && price.paise > nearest.maxPaise
        ? -Math.min(18, ((price.paise - nearest.maxPaise) / Math.max(1, nearest.maxPaise)) * 10)
        : 0;
    scored.push({
      p,
      price,
      score:
        match.score + priceBonus + budgetPenalty + (nearest.maxPaise != null && inBudget ? 100 : 0),
      sameBrand: match.sameBrand,
      sameCategory: match.sameCategory,
      reason:
        nearest.maxPaise != null && !match.sameBrand && inBudget
          ? `Under ${Math.round(nearest.maxPaise / 100).toLocaleString('en-IN')} · other brand`
          : match.reason,
    });
  }

  const fitsBudget = (s: NearestMatch) =>
    Boolean(
      s.price &&
      s.price.inStock &&
      (nearest.maxPaise == null || s.price.paise <= nearest.maxPaise) &&
      (nearest.minPaise == null || s.price.paise >= nearest.minPaise),
    );
  const hasSameBrand = Boolean(nearest.brand && scored.some((s) => s.sameBrand));
  const hasInBudgetSameBrand = Boolean(
    nearest.brand && scored.some((s) => s.sameBrand && fitsBudget(s)),
  );
  const hasInBudgetAny = Boolean(nearest.maxPaise != null && scored.some(fitsBudget));
  const keepBrandOnly = hasSameBrand && (!hasInBudgetAny || hasInBudgetSameBrand);
  const pool = keepBrandOnly ? scored.filter((s) => s.sameBrand) : scored;
  if (nearest.maxPaise != null) {
    pool.sort((a, b) => {
      const aPriced = a.price ? 0 : 1;
      const bPriced = b.price ? 0 : 1;
      if (aPriced !== bPriced) return aPriced - bPriced;
      const aDiff = a.price ? Math.abs(a.price.paise - nearest.maxPaise!) : Infinity;
      const bDiff = b.price ? Math.abs(b.price.paise - nearest.maxPaise!) : Infinity;
      if (b.score !== a.score && Math.abs(b.score - a.score) > 15) return b.score - a.score;
      return aDiff - bDiff || (a.price?.paise ?? Infinity) - (b.price?.paise ?? Infinity);
    });
  } else {
    pool.sort(
      (a, b) =>
        b.score - a.score ||
        (a.price?.paise ?? Infinity) - (b.price?.paise ?? Infinity) ||
        a.p.name.localeCompare(b.p.name),
    );
  }

  return {
    items: pool.slice(0, limit),
    nearest: scopedNearest,
    brandFallback: Boolean(nearest.brand && (!keepBrandOnly || !hasSameBrand) && pool.length > 0),
  };
}

/** Category-appropriate domestic stores for external search links (max 4). */
export function nearestStoresFor(category?: Category): Store[] {
  const candidates = storesForCategory(category || 'other').filter(
    (s) => !retailers[s].international,
  );
  // Prefer major electronics stores over Meesho for laptops/phones/monitors/tablets.
  const preferredOrder: Store[] =
    category && ['beauty', 'personal-care'].includes(category)
      ? ['Nykaa', 'Amazon', 'Flipkart', 'Myntra']
      : category && ['fashion'].includes(category)
        ? ['Myntra', 'AJIO', 'Amazon', 'Flipkart']
        : category === 'furniture'
          ? ['Amazon', 'Flipkart', 'Meesho', 'AJIO']
          : ['Amazon', 'Flipkart', 'Croma', 'Reliance Digital', 'Meesho'];
  const ordered = [
    ...preferredOrder.filter((s) => candidates.includes(s)),
    ...candidates.filter((s) => !preferredOrder.includes(s)),
  ];
  return ordered.slice(0, 4);
}
