// The home page is told from the newest recorded copy, in live mode too: reading 18,000 rows
// for every visitor would be slow, and each price on the page carries its own date anyway.
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { Offer, Product } from '../domain/index';
import { familyKey } from '../domain/model-family';
import { priceStory, type PriceStory } from '../domain/price-story';
import { localPicture } from './pictures';

export type StoryWatch = { product: Product; observations: Offer[] };
export type HomeStory = PriceStory & { play: StoryWatch[] };

let held: { key: string; story: HomeStory; families: Map<string, string[]> } | null = null;

/** Every listing of the same model and memory, also those a text search would miss. */
export function familyMembers(p: Product): string[] {
  const key = familyKey(p);
  if (!key || !homeStory()) return [];
  return (held?.families.get(`${p.category}:${key}`) ?? []).filter((id) => id !== p.id);
}

function file(): string | null {
  const name = process.env.ATLAS_RECORDED || path.join('exhibition', 'recorded-copy.json.gz');
  // `next dev apps/web` and `next start` differ in their working folder.
  for (const root of [process.cwd(), path.join(process.cwd(), '..', '..')]) {
    const full = path.isAbsolute(name) ? name : path.join(/*turbopackIgnore: true*/ root, name);
    if (existsSync(full)) return full;
  }
  return null;
}

/** Only what the replay needs; the rest of an observation is evidence for the product page. */
const slim = (o: Offer): Offer => ({
  id: o.id.slice(0, 12),
  productId: o.productId,
  store: o.store,
  itemPrice: o.itemPrice,
  shipping: o.shipping,
  charges: o.charges,
  discount: o.discount,
  currency: o.currency,
  stock: o.stock,
  accepted: o.accepted,
  condition: o.condition,
  observedAt: o.observedAt,
  validUntil: o.validUntil,
  historyAllowed: o.historyAllowed,
  alertsAllowed: o.alertsAllowed,
  displayAllowed: o.displayAllowed,
  seller: '',
  context: '',
});

export function homeStory(): HomeStory | null {
  const from = file();
  if (!from) return null;
  const key = `${from}:${statSync(from).mtimeMs}`;
  if (held?.key === key) return held.story;
  const copy = JSON.parse(gunzipSync(readFileSync(from)).toString('utf8')) as {
    kind: string;
    takenAt: number;
    products: Product[];
    offers: Offer[];
    history: Offer[];
  };
  if (copy.kind !== 'price-atlas-recorded-copy') return null;
  for (const p of copy.products) p.imageUrl = localPicture(p.imageUrl);
  const story = priceStory(copy);
  const bySlug = new Map(copy.products.map((p) => [p.slug, p]));
  const per = new Map<string, number>();
  const play: StoryWatch[] = [];
  for (const slug of story.watch) {
    const product = bySlug.get(slug);
    if (!product || (per.get(product.category) ?? 0) >= 2) continue;
    per.set(product.category, (per.get(product.category) ?? 0) + 1);
    const observations = [...copy.history, ...copy.offers]
      .filter((o) => o.productId === product.id)
      .sort((a, b) => a.observedAt - b.observedAt);
    play.push({
      product: {
        id: product.id,
        slug: product.slug,
        name: product.name,
        brand: product.brand,
        category: product.category,
        subtitle: '',
        description: '',
        color: product.color,
        accent: product.accent,
        imageUrl: product.imageUrl,
        attributes: {},
      } as Product,
      observations: [...new Map(observations.map((o) => [o.id, slim(o)])).values()],
    });
    if (play.length === 5) break;
  }
  const families = new Map<string, string[]>();
  for (const p of copy.products) {
    const model = familyKey(p);
    if (!model) continue;
    const id = `${p.category}:${model}`;
    const list = families.get(id);
    if (list) list.push(p.id);
    else families.set(id, [p.id]);
  }
  held = { key, story: { ...story, play }, families };
  return held.story;
}
