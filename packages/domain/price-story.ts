// What the home page shows is computed from recorded prices, never written by hand: the relief
// map of price histories, real gaps between stores, and prices that were thrown out.
import { median } from './price-insight';
import { shortName, variantFacts } from './display-name';
import { familyKey, familyListings } from './model-family';
import type { Category, Offer, Product } from './index';

const DAY = 86_400_000;
const IST = 19_800_000;
export const dayOf = (at: number) => Math.floor((at + IST) / DAY);

export type ReliefRow = {
  slug: string;
  name: string;
  category: Category;
  low: number;
  lowDay: number;
  high: number;
  now: number;
  nowDay: number;
  /** Pairs of day index and lowest recorded price in paise. */
  days: [number, number][];
};
export type StoreGap = {
  slug: string;
  name: string;
  facts: string[];
  image: string | null;
  stores: { store: string; paise: number; at: number; slug: string }[];
  gapPaise: number;
};
export type ThrownPrice = {
  slug: string;
  name: string;
  facts: string[];
  store: string;
  paise: number;
  at: number;
  usualPaise: number;
  listings: number;
};
export type PriceStory = {
  takenAt: number;
  /** Epoch day (IST) of day index 0. */
  firstDay: number;
  dayCount: number;
  relief: ReliefRow[];
  gaps: StoreGap[];
  thrown: ThrownPrice[];
  /** Products whose history is worth playing with, best first. */
  watch: string[];
  totals: { products: number; prices: number; days: number; moved: number; stores: number };
};

const RELIEF_CATEGORIES = new Set<Category>([
  'phones',
  'laptops',
  'tablets',
  'audio',
  'appliances',
  'stationery',
  'accessories',
  'books',
  'home-kitchen',
  'beauty',
  'personal-care',
  'fashion',
]);

export function priceStory(input: {
  products: Product[];
  offers: Offer[];
  history: Offer[];
  takenAt: number;
  rows?: number;
}): PriceStory {
  const { products, offers, history, takenAt, rows = 56 } = input;
  const today = dayOf(takenAt);
  const byId = new Map(products.map((p) => [p.id, p]));
  const days = new Map<string, Map<number, number>>();
  const recordedDays = new Set<number>();
  let first = today;
  for (const o of history) {
    if (o.currency !== 'INR' || !o.accepted || !o.stock || o.condition !== 'new') continue;
    const d = dayOf(o.observedAt);
    if (d > today || today - d > 90 || !byId.has(o.productId)) continue;
    first = Math.min(first, d);
    recordedDays.add(d);
    let mine = days.get(o.productId);
    if (!mine) days.set(o.productId, (mine = new Map()));
    mine.set(d, Math.min(mine.get(d) ?? Infinity, o.itemPrice));
  }

  const all: (ReliefRow & { score: number })[] = [];
  let moved = 0;
  for (const [id, perDay] of days) {
    const p = byId.get(id)!;
    const entries = [...perDay].sort((a, b) => a[0] - b[0]);
    const values = entries.map((e) => e[1]);
    const low = Math.min(...values);
    const high = Math.max(...values);
    if (high > low) moved++;
    const swing = (high - low) / (median(values) || 1);
    // Fewer than eight days is a guess; a swing above 60% is usually two different listings.
    if (entries.length < 8 || swing < 0.04 || swing > 0.6 || !RELIEF_CATEGORIES.has(p.category))
      continue;
    const last = entries[entries.length - 1];
    all.push({
      slug: p.slug,
      name: shortName(p.name),
      category: p.category,
      low,
      lowDay: entries.find((e) => e[1] === low)![0] - first,
      high,
      now: last[1],
      nowDay: last[0] - first,
      days: entries.map(([d, paise]) => [d - first, paise]),
      score: Math.min(entries.length, 30) * Math.min(swing, 0.35),
    });
  }
  all.sort((a, b) => b.score - a.score);
  const perCategory = new Map<Category, number>();
  const names = new Set<string>();
  const relief: ReliefRow[] = [];
  for (const { score: _score, ...row } of all) {
    const taken = perCategory.get(row.category) ?? 0;
    if (taken >= Math.ceil(rows / 6) || names.has(row.name.toLowerCase())) continue;
    perCategory.set(row.category, taken + 1);
    names.add(row.name.toLowerCase());
    relief.push(row);
    if (relief.length >= rows) break;
  }
  // Ordered by the day each was cheapest, the valleys join into one river across the map.
  relief.sort((a, b) => a.lowDay - b.lowDay || a.name.localeCompare(b.name));

  const families = new Map<string, Product[]>();
  for (const p of products) {
    const key = familyKey(p);
    if (!key) continue;
    const id = `${p.category}:${key}`;
    const list = families.get(id);
    if (list) list.push(p);
    else families.set(id, [p]);
  }
  const offersById = new Map<string, Offer[]>();
  for (const o of offers) {
    const list = offersById.get(o.productId);
    if (list) list.push(o);
    else offersById.set(o.productId, [o]);
  }
  const gaps: StoreGap[] = [];
  const thrown: ThrownPrice[] = [];
  for (const family of families.values()) {
    if (family.length < 2) continue;
    const found = familyListings(
      family[0],
      family,
      family.flatMap((p) => offersById.get(p.id) ?? []),
      takenAt,
    );
    if (!found) continue;
    if (found.stores.length >= 2) {
      const cheapest = found.stores[0].price.paise;
      const dearest = found.stores[found.stores.length - 1].price.paise;
      const p = found.stores[0].product;
      if (dearest - cheapest >= 50_000)
        gaps.push({
          slug: p.slug,
          name: shortName(p.name),
          facts: variantFacts(p).slice(0, 1),
          image: p.imageUrl ?? null,
          stores: found.stores.map((s) => ({
            store: s.price.store,
            paise: s.price.paise,
            at: s.price.observedAt,
            slug: s.product.slug,
          })),
          gapPaise: dearest - cheapest,
        });
    }
    const usual = median(found.listings.map((l) => l.price.paise));
    for (const l of found.odd)
      thrown.push({
        slug: l.product.slug,
        name: shortName(l.product.name),
        facts: variantFacts(l.product).slice(0, 1),
        store: l.price.store,
        paise: l.price.paise,
        at: l.price.observedAt,
        usualPaise: usual ?? l.price.paise,
        listings: found.listings.length,
      });
  }
  gaps.sort((a, b) => b.gapPaise - a.gapPaise);
  thrown.sort((a, b) => b.usualPaise - b.paise - (a.usualPaise - a.paise));

  const known = new Set(['phones', 'audio', 'laptops', 'stationery', 'tablets', 'appliances']);
  const watch = all
    .filter((r) => known.has(r.category) && today - first - r.nowDay <= 14)
    .map((r) => ({ ...r, play: r.days.length * ((r.high - r.low) / r.high) }))
    .sort((a, b) => b.play - a.play)
    .slice(0, 12)
    .map((r) => r.slug);

  return {
    takenAt,
    firstDay: first,
    dayCount: today - first + 1,
    relief,
    gaps: gaps.slice(0, 8),
    thrown: thrown.slice(0, 6),
    watch,
    totals: {
      products: products.length,
      prices: history.length,
      days: recordedDays.size,
      moved,
      stores: new Set(offers.map((o) => o.store)).size,
    },
  };
}
