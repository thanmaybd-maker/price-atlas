// Cross-store entity resolution: merges genuine same-variant listings across retailers
// even when search-card imports omit secondary attributes (like RAM or Connectivity),
// while strictly refusing to merge different storage, color, condition, pack, or model numbers.
import type { Category, Product } from '../domain/index';
import { normalizeQuery } from '../domain/search';
import { sameBrand } from '../domain/query-intent';
import { compareVariants, variantSignature } from '../domain/variant-guard';
import { compareAttributes, normalizedAttributes } from './index';

export type MergeMatch = {
  matched: boolean;
  confidence: 'exact' | 'probable';
  unverifiedFields: string[];
  reason: string;
};

const COLOR_SYNONYMS: Record<string, string> = {
  'graphite black': 'graphite',
  'obsidian black': 'obsidian',
  'midnight black': 'midnight',
  'pitch black': 'black',
  'matte black': 'black',
  'space black': 'black',
  'jet black': 'black',
  'platinum silver': 'silver',
  'space grey': 'grey',
  'space gray': 'grey',
  'natural titanium': 'titanium',
  'navy blue': 'navy',
  'sky blue': 'sky blue',
  'ice blue': 'ice blue',
};

const TITLE_COLOR_RE =
  /\b(graphite black|graphite|midnight black|midnight|obsidian black|obsidian|natural titanium|titanium black|titanium gray|titanium grey|titanium silverblue|titanium blue|sky blue|ice blue|icyblue|navy blue|navy|cobalt violet|amber yellow|emerald green|olive green|fresh mint|quick silver|luna grey|luna gray|arctic grey|arctic gray|onyx black|marble gray|marble grey|platinum silver|silver shadow|space grey|space gray|ultramarine|silver|black|white|blue|green|mint|red|pink|gold|grey|gray|purple|titanium|charcoal|lavender|coral|teal|violet|yellow)\b/i;

export function normalizeColor(raw?: string, fallbackTitle = ''): string {
  let source =
    raw && !/^not supplied$/i.test(raw.trim())
      ? raw
      : fallbackTitle.match(TITLE_COLOR_RE)?.[1] || '';
  // Flipkart format "(Amber Yellow, 256 GB)" or "(Cobalt Violet, 256 GB)"
  if (!source) {
    const paren = fallbackTitle.match(/\(\s*([a-z][a-z\s]{2,24})\s*,\s*\d+\s*(?:gb|tb)/i);
    if (paren) source = paren[1];
  }
  if (!source) return '';
  const c = source.toLowerCase().replace(/\s+/g, ' ').trim();
  return COLOR_SYNONYMS[c] || c;
}

const KNOWN_BRAND_RE =
  /\b(apple|samsung|oneplus|xiaomi|redmi|motorola|sony|google|nothing|realme|vivo|oppo|iqoo|poco|nokia|lenovo|asus|acer|dell|hp|msi|jbl|boat|bose|sennheiser|lg|philips|canon|nikon|logitech|casio|kobo|kindle|hpe|nvidia|spigen|solimo|haniry|yatwin|philips)\b/i;

export function inferBrand(brand: string | undefined, title: string, category?: Category): string {
  const b = brand && !/^unknown\b/i.test(brand.trim()) ? brand.trim().toLowerCase() : '';
  const sub = title.match(/\b(redmi|poco)\b/i)?.[1].toLowerCase();
  if (sub && (!b || b === 'xiaomi')) return sub;
  if (b) return b === 'moto' ? 'motorola' : b;
  // For accessories ("Solimo Case for Apple iPhone 15 Plus"), never infer the target phone brand after "for"/"compatible"!
  const searchArea =
    category === 'accessories' ? title.split(/\b(?:for|compatible|works\s+with)\b/i)[0] : title;
  const m = searchArea.match(KNOWN_BRAND_RE);
  const inferred = m ? m[1].toLowerCase() : '';
  return inferred === 'moto' ? 'motorola' : inferred;
}

const MODEL_MODIFIER_TOKENS = new Set([
  'plus',
  'pro',
  'max',
  'ultra',
  'fe',
  'lite',
  'power',
  'fold',
  'flip',
  'neo',
  'prime',
  'mini',
  'air',
  'se',
  'xl',
  'turbo',
  'gt',
  'edge',
  'note',
  'play',
  'go',
  'classic',
  'studio',
  'ti',
  'super',
  'josh',
  'ace',
  'hero',
  'champ',
  'active',
  'sport',
  'edition',
  'racing',
]);

const EXPANDABLE_STORAGE_RE =
  /\b(?:expandable(?:\s+(?:memory|storage))?(?:\s+(?:up\s*to|upto))?|microsd(?:\s+card)?(?:\s+slot)?(?:\s+support)?(?:\s+(?:up\s*to|upto))?)\s+\d+(?:\.\d+)?\s*(?:gb|tb)\b/gi;

function normalizeModelText(title: string): string {
  // Preserve "+" in model variants ("S24+" -> "S24 plus", "Pro+" -> "Pro plus") before punctuation cleanup.
  return normalizeQuery(title.replace(/(?<=[a-z0-9])\+(?=\s|$|[^a-z0-9])/gi, ' plus '));
}

function modelModifierSet(title: string): string[] {
  // Strip parenthetical spec/color notes when checking primary model variant modifiers so
  // subtitle noise does not pollute model identity, while keeping primary tokens intact.
  const withoutParens = title.replace(/\([^)]*\)/g, ' ');
  const tokens = normalizeModelText(withoutParens).split(' ').filter(Boolean);
  const seen = new Set<string>();
  for (const t of tokens) {
    if (MODEL_MODIFIER_TOKENS.has(t)) seen.add(t);
  }
  return [...seen].sort();
}

/**
 * Extract a normalized model-family key from title/brand (e.g., "samsung galaxy s24 fe",
 * "apple iphone 16 pro max", "sony wh1000xm5"). Returns empty string if no clear model token exists.
 */
const GENERIC_SPEC_TOKENS =
  /^(?:i[3579]|ip\d{2}[a-z]?|m[1-5]|g\d|4g|5g|3d|4k|2k|1u|2u|4u|rtx\d+|gtx\d+|gddr\d+|ddr\d+|usb\d+|hdmi\d+|v\d+|bt\d+|wifi\d+|202\d|1080p|1440p|2160p|720p|fhd|uhd|qhd|oled|amoled|s\d{1,2}w|\d+w|13th|14th|12th)$/i;

export function modelFamilyKey(title: string, brand = ''): string {
  // Strip compatibility suffixes and parenthetical notes so secondary battery/target SKUs
  // ("+ Battery (NP-FZ100)", "Compatible with Sony Alpha") never hijack primary product identity.
  const primaryTitle = title
    .split(/\b(?:compatible\s+with|works\s+with)\b/i)[0]
    .replace(/\([^)]*\)/g, ' ');
  const norm = normalizeModelText(primaryTitle);
  const b = inferBrand(brand, title);
  const explicitModel =
    norm.match(/\b(?:galaxy\s+tab\s+[a-z]\d+(?:\s*(?:fe|ultra|plus|lite))*)\b/)?.[0] ||
    norm.match(
      /\b(?:galaxy\s+[a-z]\d{1,2}(?:\s*(?:fe|ultra|plus|pro|fold|flip|lite|neo|prime))*)\b/,
    )?.[0] ||
    norm.match(/\b(?:iphone\s*\d{1,2}(?:\s*(?:pro\s*max|pro|plus|mini|e))*)\b/)?.[0] ||
    norm.match(/\b(?:pixel\s*\d{1,2}(?:\s*(?:pro\s*fold|pro\s*xl|pro|fold|xl|a))*)\b/)?.[0] ||
    norm.match(
      /\b(?:oneplus\s*(?:nord\s*)?(?:ce\s*)?\d{1,2}[a-z]?(?:\s*(?:pro|plus|lite|r|t))*)\b/,
    )?.[0] ||
    norm.match(
      /\b(?:redmi\s*(?:note\s*)?\d{1,2}[a-z]?(?:\s*(?:pro\s*plus|pro|max|lite|ultra|a|c))*)\b/,
    )?.[0] ||
    norm.match(/\b(?:(?:motorola|moto)\s+pad|pad)\s+\d+(?:\s*(?:neo|pro|plus|lite))?\b/)?.[0] ||
    norm.match(/\b(?:wh|wf|wi|mdr|srs|ier)[-\s]*[a-z]{0,3}\d+[a-z0-9]*\b/)?.[0] ||
    norm.match(/\b(?:ult\s*field\s*\d+|1000x(?:\s+the\s+collexion)?)\b/)?.[0] ||
    norm.match(/\b(?:ilce\s*[a-z0-9]+|alpha\s*\d+[a-z0-9]*|cea\s*[a-z]?\d+[a-z0-9]*)\b/)?.[0] ||
    norm.match(/\b(?:fx\s*\d{2,3}[a-z]*|na\d{3}|hd\d{4})\b/)?.[0] ||
    norm.match(/\b(?:rtx|rx|gtx)\s*\d{4}(?:\s*(?:ti|super|xt|xtx))?\b/)?.[0] ||
    norm.match(
      /\b(?:macbook\s*(?:air|pro)\s*(?:13|14|15|16)?\s*(?:m[1-5](?:\s*(?:pro|max))?)?)\b/,
    )?.[0] ||
    norm.match(
      /\b(?:ipad\s*(?:air|pro|mini)?\s*(?:\d+(?:st|nd|rd|th)\s*gen\s*)?(?:m[1-5]|\d{1,2})?)\b/,
    )?.[0];
  if (explicitModel) {
    const base =
      b && !explicitModel.includes(b) ? `${b} ${explicitModel}`.trim() : explicitModel.trim();
    const mods = modelModifierSet(title).filter((m) => !base.split(' ').includes(m));
    return mods.length ? `${base} ${mods.join(' ')}`.trim() : base;
  }
  // Fallback: brand + specific alphanumeric model code on the main portion (skipping "+ bundle" & spec tokens)
  const mainNorm = normalizeModelText(primaryTitle.split(/\s*\+\s*/)[0]);
  const skus = (mainNorm.match(/\b[a-z]{1,6}\d+[a-z0-9]*\b/g) || []).filter(
    (s) => !GENERIC_SPEC_TOKENS.test(s) && s.length >= 4,
  );
  const sku = skus[0];
  if (b && sku) {
    const mods = modelModifierSet(title);
    return mods.length ? `${b} ${sku} ${mods.join(' ')}`.trim() : `${b} ${sku}`;
  }
  return '';
}

function extractCpuFamily(title: string): string {
  const n = title.toLowerCase();
  const intelCore = n.match(
    /\b(?:intel\s+)?core\s+(?:ultra\s+)?([3579]|i[3579])(?:\s+\d{3,5}[a-z]{0,2})?\b/,
  );
  if (intelCore) {
    const tier = intelCore[1].startsWith('i') ? intelCore[1] : `ultra-${intelCore[1]}`;
    return `intel-${tier}`;
  }
  const ryzen = n.match(/\b(?:amd\s+)?ryzen\s+(?:ai\s+)?([3579])\b/);
  if (ryzen) return `amd-ryzen-${ryzen[1]}`;
  const appleM = n.match(/\b(m[1-5](?:\s*(?:pro|max))?)\b/);
  if (appleM) return appleM[1].replace(/\s+/g, '');
  if (/\bsnapdragon\s+x\b/.test(n)) return 'snapdragon-x';
  return '';
}

function extractLaptopSeries(title: string): string {
  const n = title
    .toLowerCase()
    .replace(/\bidea\s+pad\b/g, 'ideapad')
    .replace(/\bthink\s+pad\b/g, 'thinkpad')
    .replace(/\bthink\s+book\b/g, 'thinkbook')
    .replace(/\bv\s+(1[45])\b/g, 'v$1');
  const m = n.match(
    /\b(ideapad(?:\s+slim)?(?:\s+[135])?|thinkpad(?:\s+[a-z0-9]+)?|thinkbook(?:\s+\d+)?|loq|legion|yoga|v1[45]|pavilion|victus|omen|envy|elitebook|probook|255r|15-[a-z]{2}\d+|inspiron|latitude|xps|vostro|vivobook|zenbook|tuf|rog|aspire|nitro|swift|macbook\s*(?:air|pro)?)\b/,
  );
  return m ? m[1].replace(/\s+/g, ' ').trim() : '';
}

function extractStorageToken(title: string, attrs: Record<string, string>): string {
  if (attrs.Storage) return attrs.Storage.toLowerCase().replace(/\s+/g, '');
  const cleaned = title.replace(EXPANDABLE_STORAGE_RE, ' ');
  const matches = cleaned.match(/\b\d+\s*(?:gb|tb)\b/gi) || [];
  if (!matches.length) return '';
  // Largest remaining memory token is built-in storage when both RAM + Storage appear in title
  const normalized = matches
    .map((m) => {
      const p = m.toLowerCase().replace(/\s+/g, '');
      const num = parseFloat(p);
      const val = p.endsWith('tb') ? num * 1024 : num;
      return { p, val };
    })
    .sort((a, b) => b.val - a.val);
  return normalized[0]?.p || '';
}

function extractRamToken(title: string, attrs: Record<string, string>): string {
  if (attrs.RAM) return attrs.RAM.toLowerCase().replace(/\s+/g, '');
  const m = title.match(/\b(\d+\s*gb)\s*ram\b/i);
  return m ? m[1].toLowerCase().replace(/\s+/g, '') : '';
}

/**
 * What two listings must have in common before `matchCrossStoreProduct` can say yes: a barcode, a
 * model number or a model name. A curtain has none of them, so it needs no comparison at all.
 */
export function matchKeys(
  title: string,
  brand: string | undefined,
  category: Category,
  attributes: Record<string, string>,
): string[] {
  const own = normalizedAttributes(attributes);
  const plain = (value: string) => value.toLowerCase().replace(/[\s-]/g, '');
  const maker = inferBrand(brand, title, category);
  const family = maker && modelFamilyKey(title, maker);
  return [
    ...new Set([
      ...[own.GTIN, own.ISBN].filter(Boolean).map((code) => `code:${plain(code)}`),
      ...(own['Model Number'] ? [`number:${plain(own['Model Number'])}`] : []),
      ...(family ? [`family:${family}`] : []),
    ]),
  ];
}

export function matchCrossStoreProduct(
  existing: Pick<Product, 'name' | 'brand' | 'category' | 'color' | 'attributes'>,
  candidate: {
    title: string;
    category: Category;
    attributes: Record<string, string>;
    condition?: string;
  },
  options: { allowMissingColor?: boolean } = {},
): MergeMatch {
  const no = (reason: string): MergeMatch => ({
    matched: false,
    confidence: 'exact',
    unverifiedFields: [],
    reason,
  });

  if (existing.category !== candidate.category) return no('Category mismatch');
  const condA = (existing.attributes?.Condition || 'new').toLowerCase();
  const condB = (candidate.condition || candidate.attributes?.Condition || 'new').toLowerCase();
  if (condA !== 'new' || condB !== 'new') return no('Condition must be new');

  const attrsA = normalizedAttributes(existing.attributes || {});
  const attrsB = normalizedAttributes(candidate.attributes || {});

  const sigA = variantSignature(existing.name, attrsA);
  const sigB = variantSignature(candidate.title, attrsB);
  if (compareVariants(sigA, sigB).decision === 'rejected') {
    return no('Variant signature conflict');
  }

  // Exact attribute check first
  const exactRes = compareAttributes(existing.category, attrsA, attrsB);
  if (exactRes.decision === 'rejected') return no('Attribute conflict');
  if (exactRes.decision === 'accepted') {
    return {
      matched: true,
      confidence: 'exact',
      unverifiedFields: [],
      reason: 'Verified exact attribute match',
    };
  }

  // GTIN / ISBN-13 fast path
  const gtinA = (attrsA.GTIN || attrsA.ISBN || '').replace(/[\s-]/g, '');
  const gtinB = (attrsB.GTIN || attrsB.ISBN || '').replace(/[\s-]/g, '');
  if (gtinA && gtinB) {
    if (gtinA !== gtinB) return no('GTIN mismatch');
    return {
      matched: true,
      confidence: 'exact',
      unverifiedFields: [],
      reason: 'GTIN/ISBN match',
    };
  }

  // Protection plan / AppleCare / ADP bundle mismatch check
  const careA = /(?:with\s*apple\s*care|applecare|\badp\b|\bextended\s*warranty)/i.test(
    existing.name,
  );
  const careB = /(?:with\s*apple\s*care|applecare|\badp\b|\bextended\s*warranty)/i.test(
    candidate.title,
  );
  if (careA !== careB) return no('Protection/AppleCare plan mismatch');

  // Probable same-variant path when brand + model family + storage + color align
  const brandA = inferBrand(existing.brand, existing.name, existing.category);
  const brandB = inferBrand(attrsB.Brand, candidate.title, candidate.category);
  if (!brandA || !brandB || !sameBrand(brandA, brandB)) return no('Brand mismatch or unknown');

  const modelA = modelFamilyKey(existing.name, brandA);
  const modelB = modelFamilyKey(candidate.title, brandB);
  if (!modelA || !modelB || modelA !== modelB) return no('Model family mismatch');

  // For tablets/laptops/computers (and miscategorized iPads/tablets), guard processor, chassis series, and display size
  const isComputeOrTablet =
    existing.category === 'tablets' ||
    existing.category === 'laptops' ||
    existing.category === 'computers' ||
    /\b(?:ipad|tablet)\b/i.test(existing.name);
  if (isComputeOrTablet) {
    const chipA =
      existing.name.match(/\b(m[1-5](?:\s*(?:pro|max))?|1[2-5]th\s*gen)\b/i)?.[1]?.toLowerCase() ||
      '';
    const chipB =
      candidate.title
        .match(/\b(m[1-5](?:\s*(?:pro|max))?|1[2-5]th\s*gen)\b/i)?.[1]
        ?.toLowerCase() || '';
    if (chipA && chipB && chipA !== chipB) return no('Processor generation mismatch');
    const cpuA = extractCpuFamily(existing.name);
    const cpuB = extractCpuFamily(candidate.title);
    if (cpuA && cpuB && cpuA !== cpuB) return no('CPU family mismatch');
    const seriesA = extractLaptopSeries(existing.name);
    const seriesB = extractLaptopSeries(candidate.title);
    if ((seriesA || seriesB) && seriesA !== seriesB) return no('Laptop series mismatch');
    const dispA = existing.name.match(/\b(1[0-7](?:\.\d+)?)[-\s]*(?:inch|inches|")\b/i)?.[1];
    const dispB = candidate.title.match(/\b(1[0-7](?:\.\d+)?)[-\s]*(?:inch|inches|")\b/i)?.[1];
    if (dispA && dispB && Math.abs(parseFloat(dispA) - parseFloat(dispB)) >= 0.8) {
      return no('Display size mismatch');
    }
    if (existing.category === 'tablets' || /\b(?:ipad|tablet)\b/i.test(existing.name)) {
      const cellA = /\b(?:wi-?fi\s*\+\s*(?:5g|4g|cellular)|cellular|\b5g\b)\b/i.test(existing.name);
      const cellB = /\b(?:wi-?fi\s*\+\s*(?:5g|4g|cellular)|cellular|\b5g\b)\b/i.test(
        candidate.title,
      );
      const wifiA = /\bwi-?fi\b/i.test(existing.name) && !cellA;
      const wifiB = /\bwi-?fi\b/i.test(candidate.title) && !cellB;
      if ((cellA && wifiB) || (cellB && wifiA)) return no('Tablet cellular vs Wi-Fi mismatch');
    }
  }

  // Audio form-factor guard: soundbar/speaker vs earbuds/headphones must never merge
  if (existing.category === 'audio') {
    const form = (t: string) =>
      /\bsoundbar\b/i.test(t)
        ? 'soundbar'
        : /\b(?:earbuds|tws|airdopes|buds)\b/i.test(t)
          ? 'earbuds'
          : /\b(?:speaker|bluetooth speaker)\b/i.test(t)
            ? 'speaker'
            : /\b(?:headphone|headset|earphone)\b/i.test(t)
              ? 'headphone'
              : '';
    const formA = form(existing.name);
    const formB = form(candidate.title);
    if (formA && formB && formA !== formB) return no('Audio form-factor mismatch');
  }

  const modsA = modelModifierSet(existing.name).join('|');
  const modsB = modelModifierSet(candidate.title).join('|');
  if (modsA !== modsB) return no('Model variant suffix mismatch');

  const has4gA = /\b4g\b/i.test(existing.name);
  const has4gB = /\b4g\b/i.test(candidate.title);
  const has5gA = /\b5g\b/i.test(existing.name);
  const has5gB = /\b5g\b/i.test(candidate.title);
  if ((has4gA && has5gB) || (has5gA && has4gB)) return no('Cellular generation mismatch');

  const colorA = normalizeColor(attrsA.Color || existing.color, existing.name);
  const colorB = normalizeColor(attrsB.Color || attrsB.Colour, candidate.title);
  const unverifiedFields: string[] = [];
  if (colorA && colorB && colorA !== colorB) return no('Color mismatch');
  if ((colorA && !colorB) || (!colorA && colorB)) {
    if (!options.allowMissingColor) return no('Color unverified on one listing');
    unverifiedFields.push('Color');
  }

  if (['phones', 'tablets', 'laptops'].includes(existing.category)) {
    const storA = extractStorageToken(existing.name, attrsA);
    const storB = extractStorageToken(candidate.title, attrsB);
    if (!storA || !storB || storA !== storB) return no('Storage mismatch or missing');
    const ramA = extractRamToken(existing.name, attrsA);
    const ramB = extractRamToken(candidate.title, attrsB);
    if (ramA && ramB && ramA !== ramB) return no('RAM mismatch');
    if ((ramA && !ramB) || (!ramA && ramB)) unverifiedFields.push('RAM');
  }

  if (attrsA.Connectivity && attrsB.Connectivity) {
    if (attrsA.Connectivity.toLowerCase() !== attrsB.Connectivity.toLowerCase()) {
      return no('Connectivity mismatch');
    }
  } else if (attrsA.Connectivity || attrsB.Connectivity) {
    unverifiedFields.push('Connectivity');
  }

  return {
    matched: true,
    confidence: unverifiedFields.length ? 'probable' : 'exact',
    unverifiedFields,
    reason: unverifiedFields.length
      ? `Likely same variant (${unverifiedFields.join(', ')} not listed on one store)`
      : 'Model, storage, and color match',
  };
}
