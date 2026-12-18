// 2D/3D physical dimension parsing, unit conversion, and comparison for furniture,
// frames, mats, and size-constrained searches ("table 4 by 6", "table 4 into 6", "48 x 72 in").

export type DimUnit = 'ft' | 'in' | 'cm' | 'mm' | 'm';

export type DimensionSpec = {
  /** Shorter footprint side in centimetres (orientation-invariant). */
  aCm: number;
  /** Longer footprint side in centimetres (orientation-invariant). */
  bCm: number;
  /** Optional third dimension (e.g., height/depth) in centimetres. */
  cCm?: number;
  displayA: number;
  displayB: number;
  unit: DimUnit;
  unitExplicit: boolean;
  unitAmbiguous: boolean;
  rawTokens: string[];
  rawMatch: string;
};

const PACKAGE_DIM_RE =
  /\b(?:package|packaging|shipping|box|carton|parcel)\s*(?:dimensions?|size|wt\.?)?\s*[:\-]?\s*[^,;|\n)]*\)?/gi;

const UNIT_PATTERN = String.raw`(?:feet|foot|ft|inches|inch|in|centimet(?:er|re)s?|cms?|mm|met(?:er|re)s?|m|["″'′])`;
const AXIS_LABEL = String.raw`(?:long|wide|high|deep|length|width|height|depth|l|w|h)`;
const SEP_PATTERN = String.raw`(?:\s*(?:x|×|\*|by|into)\s*)`;
const DIM_RE = new RegExp(
  String.raw`(?:^|[\s(,;:/-])(\d+(?:\.\d+)?)\s*(?:${AXIS_LABEL})?\s*(${UNIT_PATTERN})?(?:\s*${AXIS_LABEL})?${SEP_PATTERN}(\d+(?:\.\d+)?)\s*(?:${AXIS_LABEL})?\s*(${UNIT_PATTERN})?(?:\s*${AXIS_LABEL})?(?:${SEP_PATTERN}(\d+(?:\.\d+)?)\s*(?:${AXIS_LABEL})?\s*(${UNIT_PATTERN})?(?:\s*${AXIS_LABEL})?)?(?=$|[\s),;:/-])`,
  'i',
);

const FURNITURE_NOUN_RE =
  /\b(?:table|desk|dining|study|office|coffee|center|conference|bed|mattress|rug|carpet|curtain|sofa|wardrobe|almirah|bookshelf|plywood|sheet|tarp|tent|banner|whiteboard|blackboard)\b/i;
const INCH_NOUN_RE =
  /\b(?:photo|frame|paper|card|sticker|label|diary|notebook|poster|canvas|envelope|sleeve|album|sticker)\b/i;

function normalizeUnitToken(raw?: string): DimUnit | null {
  if (!raw) return null;
  const u = raw.toLowerCase().trim();
  if (u === 'ft' || u === 'feet' || u === 'foot' || u === "'" || u === '′') return 'ft';
  if (u === 'in' || u === 'inch' || u === 'inches' || u === '"' || u === '″') return 'in';
  if (u === 'cm' || u === 'cms' || /^centimet/.test(u)) return 'cm';
  if (u === 'mm') return 'mm';
  if (u === 'm' || /^met(?:er|re)s?$/.test(u)) return 'm';
  return null;
}

function toCm(value: number, unit: DimUnit): number {
  if (unit === 'ft') return value * 30.48;
  if (unit === 'in') return value * 2.54;
  if (unit === 'mm') return value * 0.1;
  if (unit === 'm') return value * 100;
  return value;
}

export function fromCm(cm: number, unit: DimUnit): number {
  if (unit === 'ft') return cm / 30.48;
  if (unit === 'in') return cm / 2.54;
  if (unit === 'mm') return cm * 10;
  if (unit === 'm') return cm / 100;
  return cm;
}

function inferUnit(
  raw: string,
  a: number,
  b: number,
  defaultUnit?: DimUnit,
): { unit: DimUnit; ambiguous: boolean } {
  if (defaultUnit) return { unit: defaultUnit, ambiguous: false };
  if (INCH_NOUN_RE.test(raw)) return { unit: 'in', ambiguous: false };
  if (FURNITURE_NOUN_RE.test(raw)) {
    if (a <= 15 && b <= 15) return { unit: 'ft', ambiguous: false };
    if (a <= 120 && b <= 120) return { unit: 'in', ambiguous: false };
    return { unit: 'cm', ambiguous: false };
  }
  return { unit: a <= 12 && b <= 12 ? 'in' : 'cm', ambiguous: true };
}

/**
 * Parse 2D/3D physical dimensions from raw text before punctuation stripping.
 * Ignores package/shipping dimensions and non-dimension tokens like "4 in 1".
 */
export function parseDimensions(
  raw: string,
  options: { defaultUnit?: DimUnit } = {},
): DimensionSpec | null {
  if (!raw || raw.trim().length < 3) return null;
  const cleaned = raw.replace(PACKAGE_DIM_RE, ' ');
  const m = cleaned.match(DIM_RE);
  if (!m) return null;

  const n1 = Number(m[1]);
  const n2 = Number(m[3]);
  const n3 = m[5] ? Number(m[5]) : undefined;
  if (!Number.isFinite(n1) || !Number.isFinite(n2) || n1 <= 0 || n2 <= 0) return null;
  if (n3 !== undefined && (!Number.isFinite(n3) || n3 <= 0)) return null;

  // Reject tiny aspect/quantity pairs that belong to liquid/weight packs ("2 x 200ml")
  const afterMatch = cleaned.slice((m.index ?? 0) + m[0].length);
  if (/^\s*(?:ml|l|g|gm|gms|kg|oz|gb|tb|mah|hz|w)\b/i.test(afterMatch)) return null;

  const u1 = normalizeUnitToken(m[2]);
  const u2 = normalizeUnitToken(m[4]);
  const u3 = normalizeUnitToken(m[6]);
  const explicitUnit = u2 || u1 || u3;
  // Do not interpret bare numbers on non-furniture consumer electronics ("iphone 15 4 by 6") as inches/ft.
  if (
    !explicitUnit &&
    !options.defaultUnit &&
    !FURNITURE_NOUN_RE.test(cleaned) &&
    !INCH_NOUN_RE.test(cleaned) &&
    /\b(?:iphone|smartphone|mobile|phone|laptop|macbook|tablet|ipad|earbuds|headphones|smartwatch|watch|pixel|galaxy|oneplus|redmi|xiaomi|xperia)\b/i.test(
      cleaned,
    )
  ) {
    return null;
  }
  const inferred = explicitUnit
    ? { unit: explicitUnit, ambiguous: false }
    : inferUnit(cleaned, n1, n2, options.defaultUnit);

  const cm1 = toCm(n1, u1 || inferred.unit);
  const cm2 = toCm(n2, u2 || inferred.unit);
  const cm3 = n3 !== undefined ? toCm(n3, u3 || inferred.unit) : undefined;

  // For 3D furniture dimensions (L x W x H), the two largest dimensions form the tabletop/footprint,
  // unless it is clearly a 2D entry. Keep orientation-invariant [minSide, maxSide].
  const footprint =
    cm3 !== undefined ? [cm1, cm2, cm3].sort((x, y) => y - x).slice(0, 2) : [cm1, cm2];
  footprint.sort((x, y) => x - y);

  const [displayA, displayB] = [n1, n2].sort((x, y) => x - y);
  const rawMatch = m[0].trim();
  const rawTokens = rawMatch
    .toLowerCase()
    .replace(/[^\p{L}\p{N}.]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  return {
    aCm: Math.round(footprint[0] * 100) / 100,
    bCm: Math.round(footprint[1] * 100) / 100,
    ...(cm3 !== undefined ? { cCm: Math.round(cm3 * 100) / 100 } : {}),
    displayA,
    displayB,
    unit: inferred.unit,
    unitExplicit: Boolean(explicitUnit),
    unitAmbiguous: inferred.ambiguous,
    rawTokens,
    rawMatch,
  };
}

/** Extract assembled product dimensions from structured attributes first, then title. */
export function extractProductDimensions(product: {
  name: string;
  subtitle?: string;
  attributes?: Record<string, string>;
}): DimensionSpec | null {
  const attrs = product.attributes || {};
  const attrCandidates = [
    attrs['Assembled Dimensions'],
    attrs['Product Dimensions'],
    attrs['Item Dimensions'],
    attrs.Dimensions,
    attrs.Size,
  ].filter((v): v is string => typeof v === 'string' && v.trim().length > 0);

  for (const val of attrCandidates) {
    const parsed = parseDimensions(`${product.name} ${val}`);
    if (parsed) return parsed;
  }
  return parseDimensions(product.name);
}

function formatNum(v: number): string {
  const rounded = Math.round(v * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function formatDimension(spec: DimensionSpec, unit = spec.unit): string {
  const a = formatNum(fromCm(spec.aCm, unit));
  const b = formatNum(fromCm(spec.bCm, unit));
  return `${a} × ${b} ${unit}`;
}

export function compareDimensions(
  requested: DimensionSpec,
  candidate: DimensionSpec,
  options: { mustFit?: boolean } = {},
): {
  exact: boolean;
  fits: boolean;
  maxAxisDeltaRatio: number;
  totalDeltaRatio: number;
  deltaLabel: string;
} {
  const dA = Math.abs(candidate.aCm - requested.aCm) / Math.max(1, requested.aCm);
  const dB = Math.abs(candidate.bCm - requested.bCm) / Math.max(1, requested.bCm);
  const maxAxisDeltaRatio = Math.max(dA, dB);
  const totalDeltaRatio = dA + dB;
  const exact = maxAxisDeltaRatio <= 0.05;
  const fits =
    !options.mustFit ||
    (candidate.aCm <= requested.aCm * 1.02 && candidate.bCm <= requested.bCm * 1.02);

  const labelSize = formatDimension(candidate, requested.unit);
  if (exact) {
    return { exact, fits, maxAxisDeltaRatio, totalDeltaRatio, deltaLabel: `Exact ${labelSize}` };
  }

  const diffUnit: DimUnit = requested.unit === 'ft' ? 'in' : requested.unit;
  const diffA = Math.round(fromCm(candidate.aCm - requested.aCm, diffUnit));
  const diffB = Math.round(fromCm(candidate.bCm - requested.bCm, diffUnit));
  const diffs = [diffA, diffB].filter((d) => d !== 0);
  const absMaxDiff = diffs.length ? Math.max(...diffs.map((d) => Math.abs(d))) : 0;
  const dir = diffA + diffB >= 0 ? 'larger' : 'shorter';
  const deltaLabel =
    absMaxDiff > 0 ? `${labelSize} · ~${absMaxDiff} ${diffUnit} ${dir}` : labelSize;

  return { exact, fits, maxAxisDeltaRatio, totalDeltaRatio, deltaLabel };
}

/** Remove the matched dimension phrase so lexical matching only sees non-size tokens. */
export function stripDimensionTokens(
  raw: string,
  options: { defaultUnit?: DimUnit } = {},
): { residual: string; dimension: DimensionSpec | null } {
  const dimension = parseDimensions(raw, options);
  if (!dimension) return { residual: raw, dimension: null };
  const escaped = dimension.rawMatch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const residual = raw.replace(new RegExp(escaped, 'i'), ' ').replace(/\s+/g, ' ').trim();
  return { residual, dimension };
}
