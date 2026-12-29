// Accessories for a product. "Confirmed" needs the listing's own words or measurements to name
// this exact model; everything else is only plausible and says what to check.
import type { Product } from './index';
import { compareDimensions, extractProductDimensions } from './dimensions';
import { normalizeQuery } from './search';

export type CompatibilityMatch = {
  product: Product;
  score: number;
  /** confirmed = the listing supports it in words or measurements; check = plausible only. */
  status: 'confirmed' | 'check';
  reason: string;
};

// "Pixel 9", "Pixel 9 Pro", "Pixel 9 Pro XL" and "Pixel 9a" are four different phones.
const SUFFIX = String.raw`(?:pro\s*max|pro\s*xl|pro\s*fold|pro\s*plus|pro\s*\+|pro|plus|max|mini|ultra|fe|xl|lite|neo|ce|[aetrs])`;
const MODEL_RE = new RegExp(
  String.raw`\b(iphone|pixel|galaxy\s+(?:tab\s+)?[a-z]|oneplus(?:\s+nord)?|redmi(?:\s+note)?|realme|moto\s+[a-z]|nothing\s+phone|macbook\s+(?:air|pro)|ipad(?:\s+(?:air|pro|mini))?)\s*(\d{1,3})\s*(${SUFFIX}(?:\s+${SUFFIX})?)?(?![a-z0-9])`,
  'g',
);
/** "iPhone 15 / 15 Pro / 15 Plus": later entries inherit the family. */
const SIBLING_RE = new RegExp(
  String.raw`^\s*(?:\/|,|&|\+|\||and|or)\s*(\d{1,3})\s*(${SUFFIX}(?:\s+${SUFFIX})?)?(?![a-z0-9])`,
);
const EXCLUDES_RE =
  /\b(?:not\s+(?:compatible\s+|suitable\s+|meant\s+)?(?:for|with)|does\s*n[o']?t\s+fit|doesnt\s+fit|won'?t\s+fit|except|excluding|incompatible\s+with)\b(.*)$/;
const squash = (s: string) => s.replace(/\s+/g, '').replace('+', 'plus');

/** Every phone, tablet or laptop model a text names, as comparable ids ("pixel9proxl"). */
export function modelIds(text: string): Set<string> {
  const out = new Set<string>();
  const hay = text.toLowerCase().replace(/[()[\]]/g, ' ');
  for (const m of hay.matchAll(MODEL_RE)) {
    const family = squash(m[1]);
    out.add(`${family}${m[2]}${squash(m[3] || '')}`);
    let rest = hay.slice(m.index! + m[0].length);
    for (let next = rest.match(SIBLING_RE); next; next = rest.match(SIBLING_RE)) {
      out.add(`${family}${next[1]}${squash(next[2] || '')}`);
      rest = rest.slice(next[0].length);
    }
  }
  return out;
}

function ownModel(p: Product): string | undefined {
  const attrs = p.attributes || {};
  for (const text of [p.name, attrs['Model Name'], attrs.Model]) {
    const id = text && [...modelIds(text)][0];
    if (id) return id;
  }
  return undefined;
}

export function findCompatibleAccessories(
  target: Product,
  catalog: Product[],
  limit = 8,
): CompatibilityMatch[] {
  const model = ownModel(target);
  const attrs = target.attributes || {};
  // A maker's code ("wh1000xm5") is as exact as a model name; a bare word is not.
  const code = [attrs['Model Number'], attrs.Model, attrs['Model Name']]
    .map((v) => normalizeQuery(v || ''))
    .find((v) => v.length >= 5 && /\d/.test(v) && /[a-z]/.test(v));
  const targetDim = target.category === 'furniture' ? extractProductDimensions(target) : null;
  const out: CompatibilityMatch[] = [];

  for (const p of catalog) {
    if (p.id === target.id) continue;
    if (p.category !== 'accessories' && p.category !== 'audio' && p.category !== 'services')
      continue;
    const title = p.name.toLowerCase();
    const excluded = title.match(EXCLUDES_RE)?.[1];
    if (excluded && model && modelIds(excluded).has(model)) continue;
    const named = modelIds(excluded ? title.replace(EXCLUDES_RE, ' ') : title);

    // 1. The listing names this model, or its maker's code. The code only counts when no phone
    // or laptop model is named: "Pixel 9 Pro" contains the letters of "Pixel 9".
    if (
      (model && named.has(model)) ||
      (!named.size && code && normalizeQuery(p.name).includes(code))
    ) {
      out.push({
        product: p,
        score: 100,
        status: 'confirmed',
        reason: 'The listing names this exact model',
      });
      continue;
    }
    // It names other devices only (a Pixel 9 Pro case for a Pixel 9): not an accessory here.
    if (named.size) continue;

    // 2. Furniture covers with the same measured footprint.
    if (
      targetDim &&
      /\b(?:table\s*cover|table\s*cloth|table\s*mat|table\s*runner)\b/i.test(p.name)
    ) {
      const accDim = extractProductDimensions(p);
      if (accDim && compareDimensions(targetDim, accDim).exact) {
        out.push({
          product: p,
          score: 85,
          status: 'confirmed',
          reason: `Same ${targetDim.displayA} × ${targetDim.displayB} ${targetDim.unit} footprint`,
        });
        continue;
      }
    }

    // 3. General accessories: plausible, never confirmed.
    if (target.category === 'laptops') {
      const kind = title.match(
        /\b(usb-?c|pd\s*\d{2,3}w|laptop\s*(?:stand|sleeve|bag)|cooling\s*pad|wireless\s*mouse)\b/,
      )?.[1];
      if (kind)
        out.push({
          product: p,
          score: 65,
          status: 'check',
          reason: /sleeve|bag|stand|cooling/.test(kind)
            ? 'Check the size against your laptop'
            : /mouse/.test(kind)
              ? 'Check the receiver or Bluetooth'
              : 'Check the connector and wattage',
        });
      continue;
    }
    if (
      ['phones', 'tablets'].includes(target.category) &&
      /\b(?:usb-?c\s*(?:cable|charger)|power\s*bank|tws|bluetooth\s*(?:earbuds|headphone))\b/.test(
        title,
      )
    )
      out.push({
        product: p,
        score: 55,
        status: 'check',
        reason: /cable|charger/.test(title)
          ? 'Check the connector and wattage'
          : 'General accessory; check the details',
      });
  }

  return out
    .sort((a, b) => b.score - a.score || a.product.name.localeCompare(b.product.name))
    .slice(0, limit);
}
