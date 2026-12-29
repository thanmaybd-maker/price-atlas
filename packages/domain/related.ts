// "People also look at": other models of the same kind, near the same price. Like the other
// dishes under the one you opened, it keeps a page from being the end of the road.
import type { Offer, Product } from './index';
import { shortName, variantFacts } from './display-name';
import { oddPrices } from './model-family';
import { knownPrice } from './query-intent';
import { normalizeQuery } from './search';
import { modelKey } from './variants';

export type Related = {
  id: string;
  slug: string;
  name: string;
  facts: string;
  /** Enough of the product to draw its picture. */
  art: Pick<Product, 'id' | 'name' | 'category' | 'imageUrl' | 'sourceKind' | 'accent' | 'color'>;
  paise: number;
  store: Offer['store'];
  observedAt: number;
  fresh: boolean;
};

/** These sections of the catalog hold one kind of thing each. */
const ONE_KIND = new Set(['phones', 'laptops', 'tablets', 'tvs', 'monitors', 'books']);
/** Names like "Airdopes 141" or "WH-1000XM5" do not say what the thing is; the long title does. */
const NOUNS: Partial<Record<Product['category'], [RegExp, string][]>> = {
  audio: [
    [/\bsound\s*bar/i, 'soundbar'],
    [/\bspeakers?\b/i, 'speaker'],
    [/\bneck\s*band/i, 'neckband'],
    [/\b(?:ear\s*(?:buds?|pods?|dopes)|air\s*(?:pods?|dopes)|buds|tws|true\s+wireless)/i, 'earbuds'],
    [/\bear\s*phones?\b/i, 'earphones'],
    [/./, 'headphones'],
  ],
  wearables: [
    [/\b(?:fitness|smart)\s*band\b/i, 'band'],
    [/\bring\b/i, 'ring'],
    [/./, 'watch'],
  ],
};
const NOT_A_NOUN =
  /^(?:for|with|men|mens|women|womens|unisex|kids|boys|girls|adults?|pro|plus|max|mini|ultra|new|set|combo|pack|black|white|blue|red|green|grey|gray|pink|silver|gold|brown|beige|w|watts?|ml|gm?|kg|l|ltr|cm|mm|inch|inches|and|the|of|in|on|by|to|free)$/;

/** "BAJAJ Majesty DX 11 1000 W Dry Iron" is a "dry iron": an English name ends with the thing. */
export function kindOf(p: Pick<Product, 'name' | 'category'>): string {
  if (ONE_KIND.has(p.category)) return '';
  const noun = NOUNS[p.category]?.find(([re]) => re.test(p.name))?.[1];
  if (noun) return noun;
  const words = normalizeQuery(shortName(p.name).replace(/\([^)]*\)/g, ' '))
    .split(/\s+/)
    .filter((w) => /^[a-z]{3,}$/.test(w) && !NOT_A_NOUN.test(w));
  return words.slice(-2).join(' ');
}

const card = (p: Product, price: NonNullable<ReturnType<typeof knownPrice>>): Related => ({
  id: p.id,
  slug: p.slug,
  name: shortName(p.name),
  facts: variantFacts(p).slice(0, 2).join(', '),
  art: {
    id: p.id,
    name: p.name,
    category: p.category,
    imageUrl: p.imageUrl,
    sourceKind: p.sourceKind,
    accent: p.accent,
    color: p.color,
  },
  paise: price.paise,
  store: price.store,
  observedAt: price.observedAt,
  fresh: price.fresh,
});

export function relatedTo(
  target: Product,
  paise: number | null,
  products: Product[],
  offers: Offer[],
  limit = 8,
  now = Date.now(),
): Related[] {
  const byProduct = new Map<string, Offer[]>();
  for (const o of offers) {
    const list = byProduct.get(o.productId);
    if (list) list.push(o);
    else byProduct.set(o.productId, [o]);
  }
  const own = modelKey(target) ?? shortName(target.name).toLowerCase();
  const kind = kindOf(target);
  const head = kind.split(' ').at(-1) ?? '';
  const sameKind = (p: Product) =>
    !head ||
    (NOUNS[p.category]
      ? kindOf(p) === kind
      : normalizeQuery(p.name)
          .split(/\s+/)
          .some((w) => w === head || w === `${head}s` || `${w}s` === head));
  const rows = products
    .filter((p) => p.id !== target.id && p.category === target.category)
    .map((p) => ({ p, price: knownPrice(p.id, byProduct.get(p.id) ?? [], undefined, now) }));
  const odd = oddPrices(rows.map((r) => ({ p: r.p, paise: r.price?.inStock ? r.price.paise : null })));
  const far = (value: number) => (paise ? Math.abs(Math.log2(value / paise)) : 0);
  const models = new Set([own]);
  const brands = new Map<string, number>();
  const out: Related[] = [];
  for (const { p, price } of rows
    .filter((r) => r.price?.inStock && !odd.has(r.p.id) && far(r.price.paise) <= 1)
    .sort(
      (a, b) =>
        Number(Boolean(b.p.imageUrl)) - Number(Boolean(a.p.imageUrl)) ||
        far(a.price!.paise) - far(b.price!.paise),
    )) {
    const key = modelKey(p) ?? shortName(p.name).toLowerCase();
    if (models.has(key)) continue;
    if (!sameKind(p)) continue;
    const brand = p.brand.trim().toLowerCase();
    if ((brands.get(brand) ?? 0) >= 3) continue;
    models.add(key);
    brands.set(brand, (brands.get(brand) ?? 0) + 1);
    out.push(card(p, price!));
    if (out.length === limit) break;
  }
  return out;
}
