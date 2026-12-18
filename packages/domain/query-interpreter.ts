// One shared search interpretation engine for the website, API, autocomplete,
// and retailer discovery. Independently extracts product type, brand, model,
// physical RAM/storage, dimensions, budget, condition, colour, quantity,
// intended use, Hinglish/Indian shopping slang, and ambiguous numeric tokens.
import type { Category, Store } from './index';
import {
  compareDimensions,
  fromCm,
  parseDimensions,
  type DimensionSpec,
  type DimUnit,
} from './dimensions';
import { parseQueryIntent, type QueryIntent } from './query-intent';
import { normalizeQuery } from './search';

export type IntendedUse =
  | 'coding'
  | 'light-gaming'
  | 'gaming'
  | 'video-editing'
  | 'ai-ml'
  | 'student'
  | 'office'
  | 'photography'
  | 'travel';

export type AmbiguousNumberInterpretation = {
  raw: string;
  value: number;
  heading: string;
  choices: {
    label: string;
    query: string;
    meaning: string;
    category?: Category;
  }[];
};

export type QueryAssumption = {
  key: string;
  label: string;
  value: string;
  editable: boolean;
  alternatives: { label: string; query?: string; unitOverride?: DimUnit }[];
};

export type InterpretedQuery = {
  raw: string;
  normalized: string;
  corrected: string;
  intent: QueryIntent;
  productType?: Category;
  subType?:
    | 'rack-server'
    | 'tower-server'
    | 'gpu-server'
    | 'workstation'
    | 'mini-pc'
    | 'feature-phone'
    | 'smartphone';
  brand?: string;
  modelTokens: string[];
  ramGB: number | null;
  storageGB: number | null;
  dimension: DimensionSpec | null;
  bareDimension: boolean;
  minPaise?: number;
  maxPaise?: number;
  budgetBasis: 'item' | 'delivered';
  condition: 'new' | 'refurbished' | 'used' | 'open-box';
  color?: string;
  quantity?: string;
  intendedUse?: IntendedUse;
  intendedUseGuidance?: string;
  store?: Store;
  rankingMode: NonNullable<QueryIntent['rankingMode']>;
  ambiguousNumbers: AmbiguousNumberInterpretation[];
  assumptions: QueryAssumption[];
  residualTokens: string[];
};

const HINGLISH_REPLACEMENTS: [RegExp, string][] = [
  [/\b(?:sasta|sabse\s+sasta|kam\s+daam(?:\s+ka)?|kam\s+rate|budget\s+wala)\b/gi, 'cheapest'],
  [/\b(?:sabse\s+accha|sabse\s+badiya|badhiya|accha|achha|badiya)\b/gi, 'best'],
  [/\b(?:hazar|hazaar)\b/gi, 'thousand'],
  [/\b(?:lakhon|lakhs)\b/gi, 'lakh'],
  [/\b(?:ke\s+andar|ke\s+neeche|ke\s+niche|tak|se\s+kam)\b/gi, 'under'],
  [/\b(?:ke\s+upar|se\s+zyada|se\s+jyada)\b/gi, 'above'],
  [/\b(?:chahiye|chaahiye|dikhao|dikha|batao|bata|dijiye|wale|wala)\b/gi, ' '],
  [/\b(?:fones?|phn|mob|mbl)\b/gi, 'phone'],
  [/\b(?:lappy|lappi|lap)\b/gi, 'laptop'],
  [/\b(?:mez|mej)\b/gi, 'table'],
];

const CONDITION_MAP: [RegExp, InterpretedQuery['condition']][] = [
  [/\b(?:refurbished|renewed|reconditioned|second\s*hand|2nd\s*hand)\b/i, 'refurbished'],
  [/\b(?:open\s*box)\b/i, 'open-box'],
  [/\b(?:used|pre[- ]?owned)\b/i, 'used'],
];

const INTENDED_USE_MAP: {
  use: IntendedUse;
  re: RegExp;
  defaultCategory?: Category;
  guidance: string;
  minRamGB?: number;
  minStorageGB?: number;
}[] = [
  {
    use: 'light-gaming',
    re: /\b(?:light\s*gaming|casual\s*gaming|coding\s+and\s+light\s+gaming)\b/i,
    guidance:
      'Recommending >= 16 GB RAM, SSD storage, and capable integrated/entry discrete graphics.',
    minRamGB: 16,
    minStorageGB: 512,
  },
  {
    use: 'gaming',
    re: /\b(?:gaming|esports|aaa\s*games?)\b/i,
    guidance:
      'Prioritizing dedicated graphics (RTX/GTX) or high-refresh displays with >= 16 GB RAM.',
    minRamGB: 16,
  },
  {
    use: 'ai-ml',
    re: /\b(?:ai\/?ml|deep\s*learning|machine\s*learning|llm|training|cuda)\b/i,
    guidance: 'Prioritizing multi-GPU compute, high VRAM, or >= 32 GB system memory.',
    minRamGB: 32,
  },
  {
    use: 'video-editing',
    re: /\b(?:video\s*editing|4k\s*editing|premiere|davinci|creator|rendering)\b/i,
    guidance: 'Prioritizing color-accurate displays, >= 16 GB RAM, and fast NVMe SSD.',
    minRamGB: 16,
    minStorageGB: 512,
  },
  {
    use: 'coding',
    re: /\b(?:coding|programming|developer|software|engineering|dev|cs\s*student)\b/i,
    defaultCategory: 'laptops',
    guidance:
      'Prioritizing >= 16 GB RAM, >= 512 GB SSD, and reliable CPU/keyboard for development.',
    minRamGB: 16,
    minStorageGB: 512,
  },
  {
    use: 'student',
    re: /\b(?:student|college|school|study|studies)\b/i,
    guidance: 'Balancing battery life, durability, and price-to-performance.',
  },
  {
    use: 'office',
    re: /\b(?:office|work|business|excel|productivity)\b/i,
    guidance: 'Prioritizing reliability, display comfort, and multi-tasking memory.',
  },
  {
    use: 'photography',
    re: /\b(?:photography|camera|vlogging)\b/i,
    guidance: 'Prioritizing sensor quality, OIS, and color fidelity.',
  },
  {
    use: 'travel',
    re: /\b(?:travel|lightweight|portable|commute)\b/i,
    guidance: 'Prioritizing compact form factor and battery endurance.',
  },
];

const COLOR_RE =
  /\b(graphite\s*black|obsidian\s*black|midnight\s*black|space\s*grey|space\s*gray|sky\s*blue|ice\s*blue|navy\s*blue|natural\s*titanium|titanium|black|white|blue|red|green|silver|gold|grey|gray|purple|pink|yellow|orange|brown|beige|walnut|teak|graphite|midnight|starlight|lavender|mint|teal)\b/i;

const QUANTITY_RE =
  /\b(?:pack\s+of\s+\d+|\d+\s*(?:pack|pcs|pieces|tablets|capsules|sheets|ml|l|kg|g|gm))\b/i;

const BRAND_RE =
  /\b(apple|samsung|oneplus|xiaomi|redmi|motorola|moto|sony|google|nothing|realme|vivo|oppo|iqoo|poco|nokia|itel|lava|jio|lenovo|asus|acer|dell|hp|msi|hpe|nvidia|jbl|boat|bose|sennheiser|lg|philips|canon|nikon|logitech|casio|kobo|kindle|wakefit|pepperfry|ikea|foxtale|cetaphil|lakme|minimalist|noise|fireboltt)\b/i;

const SLASH_RAM_STORAGE_RE =
  /\b(2|3|4|6|8|12|16|24|32|48|64)\s*\/\s*(16|32|64|128|256|512|1024)(?!\s*(?:gb|tb|mb|kb|cm|mm|in|ft|m|l|ml|kg|g))\b/gi;

/** Preprocess Hinglish and colloquial Indian shopping phrases while preserving raw units/numbers. */
export function preprocessShoppingText(raw: string): string {
  let text = raw.normalize('NFKC').trim();
  for (const [re, replacement] of HINGLISH_REPLACEMENTS) {
    text = text.replace(re, replacement);
  }
  text = text.replace(SLASH_RAM_STORAGE_RE, '$1gb/$2gb');
  return text.replace(/\s+/g, ' ').trim();
}

export function interpretQuery(
  raw: string,
  options: { unitOverride?: DimUnit; budgetBasis?: 'item' | 'delivered' } = {},
): InterpretedQuery {
  const preprocessed = preprocessShoppingText(raw);
  const dimension = parseDimensions(preprocessed, { defaultUnit: options.unitOverride });
  const intent = parseQueryIntent(preprocessed);
  const normalized = normalizeQuery(preprocessed);

  let condition: InterpretedQuery['condition'] = 'new';
  for (const [re, cond] of CONDITION_MAP) {
    if (re.test(preprocessed)) {
      condition = cond;
      break;
    }
  }

  let intendedUse: IntendedUse | undefined;
  let intendedUseGuidance: string | undefined;
  for (const entry of INTENDED_USE_MAP) {
    if (entry.re.test(preprocessed)) {
      intendedUse = entry.use;
      intendedUseGuidance = entry.guidance;
      if (!intent.category && entry.defaultCategory) intent.category = entry.defaultCategory;
      break;
    }
  }

  const brandMatch = preprocessed.match(BRAND_RE);
  const brand = brandMatch
    ? brandMatch[1].toLowerCase() === 'moto'
      ? 'motorola'
      : brandMatch[1].toLowerCase()
    : undefined;

  const color = preprocessed.match(COLOR_RE)?.[1]?.toLowerCase();
  const quantity = preprocessed.match(QUANTITY_RE)?.[0]?.toLowerCase();

  // Extract RAM & Storage cleanly from query
  let ramGB: number | null = null;
  let storageGB: number | null = null;
  const slashMem = preprocessed.match(/\b(\d+)\s*(?:gb)?\s*\/\s*(\d+)\s*(tb|gb)\b/i);
  if (slashMem) {
    ramGB = Number(slashMem[1]);
    storageGB = Number(slashMem[2]) * (slashMem[3].toLowerCase() === 'tb' ? 1024 : 1);
  } else {
    const ramM = preprocessed.match(/\b(\d+(?:\.\d+)?)\s*(tb|gb)\s*(?:of\s*)?(?:ram|memory)\b/i);
    if (ramM) ramGB = Number(ramM[1]) * (ramM[2].toLowerCase() === 'tb' ? 1024 : 1);
    const storM = preprocessed.match(
      /\b(\d+(?:\.\d+)?)\s*(tb|gb)\s*(?:of\s*)?(?:storage|rom|ssd|hdd|internal)\b/i,
    );
    if (storM) storageGB = Number(storM[1]) * (storM[2].toLowerCase() === 'tb' ? 1024 : 1);
  }

  let subType: InterpretedQuery['subType'];
  if (/\b(?:rack\s*server|rackmount\s*server)\b/i.test(preprocessed)) subType = 'rack-server';
  else if (/\b(?:tower\s*server)\b/i.test(preprocessed)) subType = 'tower-server';
  else if (/\b(?:ai|gpu|ml)\s+servers?\b/i.test(preprocessed)) subType = 'gpu-server';
  else if (/\bworkstations?\b/i.test(preprocessed)) subType = 'workstation';
  else if (/\bmini\s*pcs?\b/i.test(preprocessed)) subType = 'mini-pc';
  else if (/\b(?:feature\s*phone|keypad\s*(?:phone|mobile))\b/i.test(preprocessed))
    subType = 'feature-phone';
  else if (/\bsmartphones?\b/i.test(preprocessed)) subType = 'smartphone';

  // Detect bare dimension query (e.g. "4 by 6", "4x6", "4 into 6") with no product type or noun
  const residualText = intent.text
    .replace(/\b(?:by|into|x|×|\*)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const nonDimWords = dimension
    ? residualText
        .split(' ')
        .filter(
          (w) =>
            w &&
            !dimension.rawTokens.includes(w.toLowerCase()) &&
            !/^(?:size|sizes|dimension|dimensions|measure|measurements)$/i.test(w),
        )
    : residualText.split(' ').filter(Boolean);
  const bareDimension = Boolean(
    dimension && !intent.category && !brand && nonDimWords.length === 0,
  );

  // Detect untagged ambiguous numbers alongside spec clauses (e.g. "128 GB RAM, 120, 64 GB storage")
  const ambiguousNumbers: AmbiguousNumberInterpretation[] = [];
  const strippedSpecs = preprocessed
    .replace(
      /\b\d+(?:\.\d+)?\s*(?:tb|gb|mb|hz|mah|inch|in|ft|cm|mm|w|mp|kg|g|ml|l|k|lakh|crore)\b/gi,
      ' ',
    )
    .replace(/(?:₹|rs\.?|inr)\s*[\d,]+/gi, ' ');
  const bareNumberMatches = [...strippedSpecs.matchAll(/(?:^|[,\s])(\d{2,4})(?=$|[,\s])/g)];
  if ((ramGB != null || storageGB != null) && bareNumberMatches.length > 0 && !intent.category) {
    for (const m of bareNumberMatches) {
      const val = Number(m[1]);
      if (!Number.isFinite(val) || val < 10) continue;
      const specSummary = [
        ramGB ? `${ramGB >= 1024 ? `${ramGB / 1024} TB` : `${ramGB} GB`} RAM` : '',
        storageGB
          ? `${storageGB >= 1024 ? `${storageGB / 1024} TB` : `${storageGB} GB`} storage`
          : '',
      ]
        .filter(Boolean)
        .join(', ');
      ambiguousNumbers.push({
        raw: m[1],
        value: val,
        heading: `Unlabelled number "${m[1]}" detected alongside ${specSummary}`,
        choices: [
          {
            label: `Phone (${val}Hz display · 8–16 GB RAM, 128 GB storage)`,
            query: `phone 120hz 128gb`,
            meaning: `Interpret "${m[1]}" as ${val}Hz refresh rate on a smartphone`,
            category: 'phones',
          },
          {
            label: `Laptop (${val}Hz / ₹${val}k · 16–32 GB RAM, 512 GB–1 TB SSD)`,
            query: `laptop 16gb ram 512gb ssd under ${val}k`,
            meaning: `Interpret "${m[1]}" as ₹${val},000 budget or ${val}Hz laptop`,
            category: 'laptops',
          },
          {
            label: `Workstation / Server (128 GB RAM · Compute hardware)`,
            query: `workstation 128gb ram`,
            meaning: '128 GB RAM points to a desktop workstation or rack/tower server',
            category: 'computers',
          },
        ],
      });
    }
  }

  const assumptions: QueryAssumption[] = [];
  if (dimension && !dimension.unitExplicit) {
    const altUnit: DimUnit = dimension.unit === 'ft' ? 'in' : 'ft';
    assumptions.push({
      key: 'dimUnit',
      label: 'Dimension unit',
      value: `${dimension.displayA} × ${dimension.displayB} ${dimension.unit}`,
      editable: true,
      alternatives: [
        {
          label: `Switch to ${dimension.displayA} × ${dimension.displayB} ${altUnit}`,
          unitOverride: altUnit,
        },
        { label: `Switch to ${dimension.displayA} × ${dimension.displayB} cm`, unitOverride: 'cm' },
      ],
    });
  }
  if (intent.maxPaise != null) {
    const basis = options.budgetBasis ?? 'item';
    assumptions.push({
      key: 'budgetBasis',
      label: 'Budget basis',
      value: basis === 'delivered' ? 'Strict delivered total' : 'Listed item price',
      editable: true,
      alternatives: [],
    });
  }

  const residualTokens = normalizeQuery(intent.text).split(' ').filter(Boolean);
  const modelTokens = residualTokens.filter(
    (t) => (t !== brand && t !== color && /\d/.test(t)) || t.length >= 3,
  );

  return {
    raw,
    normalized,
    corrected: preprocessed,
    intent,
    productType: intent.category,
    subType,
    brand,
    modelTokens,
    ramGB,
    storageGB,
    dimension,
    bareDimension,
    minPaise: intent.minPaise,
    maxPaise: intent.maxPaise,
    budgetBasis: options.budgetBasis ?? 'item',
    condition,
    color,
    quantity,
    intendedUse,
    intendedUseGuidance,
    store: intent.store,
    rankingMode: intent.rankingMode || 'default',
    ambiguousNumbers,
    assumptions,
    residualTokens,
  };
}

export { compareDimensions };

export type ParsedQuery = {
  raw: string;
  keywords: string[];
  brand?: string;
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  ramGB?: number;
  storageGB?: number;
  dims?: { a: number; b: number; c?: number; unit?: DimUnit };
};

/** Simplified structured facade over interpretQuery() for viva & adapter consumption. */
export function parseQuery(raw: string): ParsedQuery {
  const q = interpretQuery(raw);
  const dim = q.dimension;
  const thirdAxis =
    dim && dim.cCm !== undefined ? Math.round(fromCm(dim.cCm, dim.unit) * 100) / 100 : undefined;
  return {
    raw: q.raw,
    keywords: q.residualTokens,
    brand: q.brand,
    category: q.productType,
    minPrice: q.minPaise != null ? Math.round(q.minPaise / 100) : undefined,
    maxPrice: q.maxPaise != null ? Math.round(q.maxPaise / 100) : undefined,
    ramGB: q.ramGB ?? undefined,
    storageGB: q.storageGB ?? undefined,
    dims: dim
      ? {
          a: dim.displayA,
          b: dim.displayB,
          ...(thirdAxis !== undefined ? { c: thirdAxis } : {}),
          unit: dim.unit,
        }
      : undefined,
  };
}
