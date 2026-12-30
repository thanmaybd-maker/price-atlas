// Writes one dated copy of the real catalogue: products, latest offers and 90 days of history.
// It only reads the live database. The file holds no key, no account and no personal data, so
// it can run on a stage without internet and on a public address without secrets.
//
//   node --env-file=<path to .env> --import tsx scripts/export-exhibition.ts
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { catalog, offers, postgres } from '../packages/database/postgres';
import { categoryFor } from '../packages/matching/index';
import { livePolicy } from '../packages/providers/live';
import { eligible, STORE_NAMES, type Offer } from '../packages/domain/index';

const DAY = 86_400_000;
const HISTORY_DAYS = 90;
/** A price that is current when the copy is taken stays current inside the copy. */
const HOLD_DAYS = 10;

const indiaDay = (at: number) => Math.floor((at + 19_800_000) / DAY);

/** The makers' notes on a packet name people and phones. The copy that travels needs none of it. */
const withoutContacts = (attributes: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(attributes || {}).map(([key, value]) => [
      key,
      /^(?:Brand|Packer|Importer|Manufacturer|Seller)$/.test(key)
        ? String(value)
            .replace(/[\w.+-]+@[\w-]+(?:\.[a-z]{2,})+/gi, '')
            .replace(/(?<!\d)(?:\+?91[-\s]?)?[6-9]\d{4}[-\s]?\d{5}(?!\d)/g, '')
            .replace(/\s{2,}/g, ' ')
            .trim()
        : value,
    ]),
  );

async function main() {
  if (process.env.APP_MODE !== 'live') throw new Error('The copy is taken from live mode only.');
  const takenAt = Date.now();
  const [allProducts, latest, seen] = await Promise.all([
    catalog(),
    offers(),
    postgres().query(
      `SELECT data FROM atlas.observations
       WHERE observed_at >= $1 AND expires_at > $2 AND (data->>'historyAllowed')::boolean
       ORDER BY observed_at`,
      [takenAt - HISTORY_DAYS * DAY, takenAt],
    ),
  ]);

  // One row per product and store: the newest check wins, in stock before out of stock.
  const current = new Map<string, Offer>();
  for (const offer of latest) {
    if (!offer.displayAllowed) continue;
    const key = `${offer.productId}|${offer.store}`;
    const held = current.get(key);
    const wins =
      !held ||
      Number(offer.stock) - Number(held.stock) > 0 ||
      (offer.stock === held.stock && offer.observedAt > held.observedAt);
    if (wins) current.set(key, offer);
  }
  const currentOffers = [...current.values()].map((offer) => {
    if (!eligible(offer, takenAt)) return offer;
    return {
      ...offer,
      validUntil: takenAt + HOLD_DAYS * DAY,
      alertsAllowed: livePolicy(offer.store).alerts,
    };
  });

  const priced = new Set(currentOffers.map((o) => o.productId));
  const products = allProducts
    .filter((p) => priced.has(p.id) && !/^Saved product\b.*expired$/i.test(p.name))
    // Filed under "other" before the rules knew its name ("Samsung S25 Ultra").
    .map((p) =>
      p.category === 'other' ? { ...p, category: categoryFor(p.name, p.attributes) } : p,
    )
    .map((p) => ({ ...p, attributes: withoutContacts(p.attributes) }));
  const kept = new Set(products.map((p) => p.id));

  // The lowest check per product, store and day is all the history charts use.
  const daily = new Map<string, Offer>();
  for (const { data } of seen.rows as { data: Offer }[]) {
    if (!kept.has(data.productId) || !STORE_NAMES.includes(data.store)) continue;
    if (!livePolicy(data.store).history || !data.accepted) continue;
    const key = `${data.productId}|${data.store}|${indiaDay(data.observedAt)}`;
    const held = daily.get(key);
    if (!held || (data.stock && (!held.stock || data.itemPrice < held.itemPrice)))
      daily.set(key, data);
  }

  const copy = {
    kind: 'price-atlas-recorded-copy',
    version: 1,
    takenAt,
    products,
    offers: currentOffers.filter((o) => kept.has(o.productId)),
    history: [...daily.values()],
  };
  const file = path.resolve('exhibition', 'recorded-copy.json.gz');
  await mkdir(path.dirname(file), { recursive: true });
  const packed = gzipSync(JSON.stringify(copy), { level: 9 });
  await writeFile(file, packed);
  const perProduct = new Map<string, Set<string>>();
  for (const o of copy.offers)
    perProduct.set(o.productId, (perProduct.get(o.productId) ?? new Set()).add(o.store));
  console.log(
    JSON.stringify({
      file,
      megabytes: Math.round(packed.length / 10_485.76) / 100,
      takenAt: new Date(takenAt).toISOString(),
      products: copy.products.length,
      offers: copy.offers.length,
      currentNow: copy.offers.filter((o) => eligible(o, takenAt)).length,
      history: copy.history.length,
      atTwoStoresOrMore: [...perProduct.values()].filter((s) => s.size > 1).length,
    }),
  );
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : 'The copy could not be taken.');
    process.exitCode = 1;
  })
  .finally(() => postgres().end());
