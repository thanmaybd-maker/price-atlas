// Compatibility Checker (Feature #18): matches verified compatible accessories
// to a primary product using model names, form factors, ports, and dimensions.
import type { Product } from './index';
import { compareDimensions, extractProductDimensions } from './dimensions';
import { normalizeQuery } from './search';

export type CompatibilityMatch = {
  product: Product;
  score: number;
  reason: string;
};

function modelHints(p: Product): string[] {
  const hints: string[] = [];
  const attrs = p.attributes || {};
  if (attrs['Model Name']) hints.push(attrs['Model Name']);
  if (attrs.Model) hints.push(attrs.Model);
  const norm = normalizeQuery(p.name);
  const modelMatch =
    norm.match(/\b(?:iphone\s*\d{1,2}(?:\s*(?:pro\s*max|pro|plus|mini|e))?)\b/)?.[0] ||
    norm.match(/\b(?:galaxy\s+[a-z]\d{1,2}(?:\s*(?:fe|ultra|plus))?)\b/)?.[0] ||
    norm.match(/\b(?:pixel\s*\d{1,2}(?:\s*(?:pro|xl|a))?)\b/)?.[0] ||
    norm.match(/\b(?:oneplus\s*(?:nord\s*)?\d{1,2}[a-z]?)\b/)?.[0] ||
    norm.match(/\b(?:macbook\s*(?:air|pro)(?:\s*\d{2})?)\b/)?.[0] ||
    norm.match(/\b(?:ipad\s*(?:air|pro|mini)?(?:\s*\d{1,2})?)\b/)?.[0];
  if (modelMatch) hints.push(modelMatch);
  return [...new Set(hints.map((h) => normalizeQuery(h)).filter((h) => h.length >= 4))];
}

export function findCompatibleAccessories(
  target: Product,
  catalog: Product[],
  limit = 8,
): CompatibilityMatch[] {
  const hints = modelHints(target);
  const targetDim = target.category === 'furniture' ? extractProductDimensions(target) : null;
  const out: CompatibilityMatch[] = [];

  for (const p of catalog) {
    if (p.id === target.id) continue;
    if (p.category !== 'accessories' && p.category !== 'audio' && p.category !== 'services')
      continue;
    const normTitle = normalizeQuery(p.name);

    // 1. Exact model-name compatibility (e.g. "Spigen Case for Google Pixel 9")
    const matchedHint = hints.find((h) => normTitle.includes(h));
    if (matchedHint) {
      out.push({
        product: p,
        score: 100,
        reason: `Explicitly lists compatibility with ${matchedHint}`,
      });
      continue;
    }

    // 2. Furniture size-matched covers/mats
    if (
      targetDim &&
      /\b(?:table\s*cover|table\s*cloth|table\s*mat|table\s*runner)\b/i.test(p.name)
    ) {
      const accDim = extractProductDimensions(p);
      if (accDim && compareDimensions(targetDim, accDim).exact) {
        out.push({
          product: p,
          score: 85,
          reason: `Matches ${targetDim.displayA} × ${targetDim.displayB} ${targetDim.unit} footprint`,
        });
        continue;
      }
    }

    // 3. Universal USB-C / Bluetooth / Laptop sleeve compatibility
    if (
      target.category === 'laptops' &&
      /\b(?:usb-?c|pd\s*(?:65w|100w|140w)|laptop\s*(?:stand|sleeve|bag)|cooling\s*pad|wireless\s*mouse)\b/i.test(
        p.name,
      )
    ) {
      out.push({
        product: p,
        score: 65,
        reason: 'Standard laptop accessory compatibility',
      });
      continue;
    }

    if (
      target.category === 'phones' &&
      /\b(?:usb-?c\s*(?:cable|charger)|power\s*bank|tws|bluetooth\s*(?:earbuds|headphone))\b/i.test(
        p.name,
      ) &&
      !/\b(?:iphone\s*\d|galaxy\s*[asmz]|pixel\s*\d|oneplus|redmi)\b/i.test(p.name)
    ) {
      out.push({
        product: p,
        score: 55,
        reason: 'Universal smartphone accessory',
      });
    }
  }

  return out
    .sort((a, b) => b.score - a.score || a.product.name.localeCompare(b.product.name))
    .slice(0, limit);
}
