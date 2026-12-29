// "The same phone, whatever the colour or the listing." Stores list one model many times. This
// groups listings that name the same model and memory, so their prices can stand side by side
// and one far below all the others is noticed. It never claims two listings are one variant.
import { modelIds } from './compatibility';
import { knownPrice, type KnownPrice } from './query-intent';
import { extractPhysicalMemory } from './specs';
import type { Offer, Product } from './index';

const WITH_MEMORY = new Set(['phones', 'tablets']);
const WITH_CODE = new Set([
  'audio',
  'stationery',
  'wearables',
  'cameras',
  'appliances',
  'tvs',
  'monitors',
  'gaming',
]);
const CODE = /(?<![a-z0-9])[a-z]{1,6}(?:-[a-z]{1,4})?-?\d{2,6}[a-z0-9]{0,8}(?![a-z0-9])/g;
const NOT_A_CODE =
  /^(?:bt|ip|ipx|usb|hdmi|ddr|lpddr|gddr|rtx|gtx|rx|pack|set|size|gen|core|upto|up|with|over|type|class|hi|win|windows|android|mp|hr|hrs|rs|aa|aaa|v|x|no|of|a|to)-?\d/;

const keys = new WeakMap<Product, string | null>();
/** One id per model and storage, or null when the listing names neither clearly. */
export function familyKey(p: Product): string | null {
  const known = keys.get(p);
  if (known !== undefined) return known;
  const key = readKey(p);
  keys.set(p, key);
  return key;
}
function readKey(p: Product): string | null {
  const name = p.name.toLowerCase().replace(/\bsamsung\s+(?=[szamf]\d{2}\b)/, 'samsung galaxy ');
  if (WITH_MEMORY.has(p.category)) {
    const [model] = modelIds(name);
    const { storageGB } = extractPhysicalMemory(p);
    return model && storageGB ? `${model}|${storageGB}` : null;
  }
  if (!WITH_CODE.has(p.category)) return null;
  const codes = new Set(
    [...name.matchAll(CODE)]
      .map((m) => m[0])
      .filter((code) => !NOT_A_CODE.test(code))
      .map((code) => code.replace(/-/g, ''))
      .filter((code) => code.length >= 5),
  );
  // Two codes are a bundle ("FX-991ES and FX-100MS"), which has a price of its own.
  return codes.size === 1 ? `${p.brand.trim().toLowerCase()}|${[...codes][0]}` : null;
}

const ram = (p: Product) => {
  const { ramGB, storageGB } = extractPhysicalMemory(p);
  return ramGB && ramGB !== storageGB ? ramGB : null;
};
const sameRam = (a: Product, b: Product) => {
  const [x, y] = [ram(a), ram(b)];
  return x === null || y === null || x === y;
};
const middle = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const at = sorted.length >> 1;
  return sorted.length % 2 ? sorted[at] : (sorted[at - 1] + sorted[at]) / 2;
};

/** Below this share of what its siblings cost, a wrong match is likelier than a bargain. */
const ODD_SHARE = 0.65;

/**
 * Products priced far below at least two sibling listings that roughly agree. `seen` is the last
 * recorded price of a listing that is sold out now: no offer any more, but still evidence.
 */
export function oddPrices(
  rows: { p: Product; paise: number | null | undefined; seen?: number | null }[],
) {
  const families = new Map<string, { p: Product; paise: number; now: boolean }[]>();
  for (const { p, paise, seen } of rows) {
    const value = paise ?? seen;
    const key = value ? familyKey(p) : null;
    if (!key || !value) continue;
    const list = families.get(key);
    const row = { p, paise: value, now: Boolean(paise) };
    if (list) list.push(row);
    else families.set(key, [row]);
  }
  const odd = new Map<string, { usualPaise: number; listings: number }>();
  for (const family of families.values()) {
    if (family.length < 3) continue;
    for (const row of family) {
      if (!row.now) continue;
      const above = family
        .filter((o) => o.p.id !== row.p.id && o.paise > row.paise / ODD_SHARE && sameRam(o.p, row.p))
        .map((o) => o.paise);
      const others = family.filter((o) => o.p.id !== row.p.id && sameRam(o.p, row.p)).length;
      // Most of the others must sit clearly higher; one dear listing proves nothing.
      if (above.length < 2 || above.length < others / 2) continue;
      odd.set(row.p.id, { usualPaise: middle(above), listings: above.length });
    }
  }
  return odd;
}

export type FamilyListing = { product: Product; price: KnownPrice & { inStock: boolean } };

/** Every listing of the same model and memory with a price, the target's own included. */
export function familyListings(
  target: Product,
  products: Product[],
  offers: Offer[],
  now = Date.now(),
) {
  const key = familyKey(target);
  if (!key) return null;
  const byProduct = new Map<string, Offer[]>();
  for (const o of offers) {
    const list = byProduct.get(o.productId);
    if (list) list.push(o);
    else byProduct.set(o.productId, [o]);
  }
  const listings: FamilyListing[] = [];
  const evidence: Parameters<typeof oddPrices>[0] = [];
  for (const product of new Map(products.map((p) => [p.id, p])).values()) {
    if (product.category !== target.category && product.id !== target.id) continue;
    if (familyKey(product) !== key || !sameRam(product, target)) continue;
    const theirs = byProduct.get(product.id) ?? [];
    const price = knownPrice(product.id, theirs, undefined, now);
    if (price?.inStock) listings.push({ product, price });
    evidence.push({
      p: product,
      paise: price?.inStock ? price.paise : null,
      seen: knownPrice(product.id, theirs, undefined, now, true)?.paise,
    });
  }
  if (listings.length < 2) return null;
  const strange = oddPrices(evidence);
  const sound = listings
    .filter((l) => !strange.has(l.product.id))
    .sort((a, b) => a.price.paise - b.price.paise || b.price.observedAt - a.price.observedAt);
  const stores = new Map<string, FamilyListing>();
  for (const l of sound) if (!stores.has(l.price.store)) stores.set(l.price.store, l);
  return {
    best: sound[0] ?? null,
    /** The lowest believable listing at each store, cheapest store first. */
    stores: [...stores.values()],
    listings: sound,
    odd: listings.filter((l) => strange.has(l.product.id)),
  };
}
