import { readProduct } from '../matching/index';
import { Pool, type PoolClient } from 'pg';
import { randomUUID } from 'node:crypto';
import {
  STORE_NAMES,
  evaluate,
  isPrice,
  rank,
  total,
  type Store,
  type Offer,
  type Product,
  type Rule,
  alertableOffers,
} from '../domain/index';
import { retailers } from '../domain/retailers';
import { isIsbn13 } from '../domain/isbn';
import { variantAttributes } from '../domain/variant-guard';
import {
  canonicalRetailUrl,
  listingKey,
  observationKey,
  type ScrapedProduct,
} from '../providers/scraper';
import { categoryFor, compareAttributes, normalizedAttributes } from '../matching/index';
import { matchCrossStoreProduct, matchKeys } from '../matching/entity-resolution';
import { livePolicy } from '../providers/live';
let pool: Pool;
export function useTestDatabase(value: Pool) {
  if (process.env.NODE_ENV !== 'test')
    throw new Error('Test database injection is restricted to tests.');
  pool = value;
}
export function postgres() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for live mode.');
  if (pool) return pool;
  pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: Number(process.env.DB_POOL_SIZE || 8),
    connectionTimeoutMillis: 10000,
    idleTimeoutMillis: 20000,
    statement_timeout: 20000,
    // The database gives up after 20 seconds. If not even that answer arrives, the line is dead.
    query_timeout: 25000,
    keepAlive: true,
    lock_timeout: 4000,
    idle_in_transaction_session_timeout: 15000,
  });
  // A connection may be cut by the network, at rest or in the middle of a step. The pool opens a
  // new one, and whoever was using it gets the error from the question itself.
  pool.on('connect', (client) =>
    client.on('error', (error) =>
      console.error(
        JSON.stringify({
          event: 'database_connection_lost',
          code: (error as { code?: string }).code || error.message?.slice(0, 80),
        }),
      ),
    ),
  );
  pool.on('error', () => {});
  return pool;
}
export async function tx<T>(fn: (c: PoolClient) => Promise<T>, userId?: string): Promise<T> {
  const c = await postgres().connect();
  let broken: Error | undefined;
  try {
    await c.query('BEGIN');
    await c.query("SET LOCAL lock_timeout = '4000ms'");
    await c.query("SET LOCAL idle_in_transaction_session_timeout = '15000ms'");
    if (userId) {
      if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new Error('Invalid account identity.');
      await c.query('SET LOCAL ROLE atlas_request');
      await c.query("SELECT set_config('atlas.user_id',$1,true)", [userId]);
    }
    const result = await fn(c);
    await c.query('COMMIT');
    return result;
  } catch (error) {
    // A connection that cannot even take a step back is thrown away, not handed to the next visitor.
    await c.query('ROLLBACK').catch((failed) => (broken = failed));
    throw error;
  } finally {
    c.release(broken);
  }
}
export type Account = {
  id: string;
  name: string;
  email?: string;
  notifications: number;
  email_enabled?: boolean;
};
export async function syncAccount(user: {
  id: string;
  email?: string;
  email_confirmed_at?: string;
  user_metadata?: Record<string, unknown>;
}) {
  if (!user.email || !user.email_confirmed_at)
    throw new Error('Verify your email before saving targets.');
  return tx(async (c) => {
    if ((await c.query('SELECT 1 FROM atlas.tombstones WHERE user_id=$1', [user.id])).rows.length)
      throw new Error('This account was deleted. Contact support to create a new account.');
    const name = String(user.user_metadata?.full_name || user.email!.split('@')[0]).slice(0, 60);
    return (
      await c.query(
        'INSERT INTO atlas.users(id,name,email,verified,created_at) VALUES($1,$2,$3,true,$4) ON CONFLICT(id) DO UPDATE SET email=excluded.email,verified=true RETURNING id,name,email,notifications,email_enabled',
        [user.id, name, user.email, Date.now()],
      )
    ).rows[0] as Account;
  });
}
function normalizeProduct(raw: Product): Product {
  const clean = readProduct(raw);
  const inferred = categoryFor(clean.name, clean.attributes || {});
  return inferred !== 'other' && inferred !== clean.category
    ? { ...clean, category: inferred }
    : clean;
}
export async function catalog(): Promise<Product[]> {
  return (
    await postgres().query(
      "SELECT data FROM atlas.products p WHERE EXISTS(SELECT 1 FROM atlas.listings l WHERE l.product_id=p.id AND l.match_state<>'rejected') ORDER BY created_at DESC,id",
    )
  ).rows.map((r) => normalizeProduct(r.data as Product));
}
/** Several products in one question, in the order of `ids`. */
export async function productsByIds(ids: string[]): Promise<Product[]> {
  if (!ids.length) return [];
  const rows = (
    await postgres().query('SELECT id,data FROM atlas.products WHERE id = ANY($1::text[])', [ids])
  ).rows;
  const byId = new Map(rows.map((r) => [r.id as string, normalizeProduct(r.data as Product)]));
  return ids.flatMap((id) => byId.get(id) || []);
}
export async function offers(productId?: string | string[]): Promise<Offer[]> {
  // Current offers, plus the latest recorded observation (14 days) for any accepted listing
  // that has no current-offer row, so a product never loses its last known, dated price.
  return (
    await postgres().query(
      `SELECT o.data FROM atlas.current_offers c JOIN atlas.observations o ON o.id=c.observation_id JOIN atlas.listings l ON l.id=c.listing_id JOIN atlas.provider_state s ON s.store=l.store WHERE l.match_state='accepted' AND s.paused=0 ${productId ? 'AND o.product_id = ANY($1::text[])' : ''}
       UNION ALL
       SELECT x.data FROM (SELECT DISTINCT ON (o.listing_id) o.data FROM atlas.observations o JOIN atlas.listings l ON l.id=o.listing_id JOIN atlas.provider_state s ON s.store=l.store WHERE l.match_state='accepted' AND s.paused=0 AND o.observed_at>$${productId ? 2 : 1} AND coalesce(o.data->>'source','') NOT IN ('wayback','keepa') AND o.observed_at>=coalesce(l.last_success,0) AND NOT EXISTS(SELECT 1 FROM atlas.current_offers c WHERE c.listing_id=o.listing_id) ${productId ? 'AND o.product_id = ANY($1::text[])' : ''} ORDER BY o.listing_id,o.observed_at DESC) x WHERE (x.data->>'stock')::boolean AND (x.data->>'itemPrice')::bigint>0`,
      productId
        ? [[productId].flat(), Date.now() - 14 * 86400000]
        : [Date.now() - 14 * 86400000],
    )
  ).rows
    .filter((r) => STORE_NAMES.includes(r.data?.store) && isPrice(r.data.itemPrice))
    .map((r) => {
      const offer = r.data as Offer;
      const policy = livePolicy(offer.store);
      return {
        ...offer,
        displayAllowed: offer.displayAllowed && policy.currentPrices,
        alertsAllowed:
          offer.alertsAllowed &&
          policy.alerts &&
          offer.observedAt + Math.min(3600, policy.displayTtlSeconds) * 1000 > Date.now(),
        historyAllowed: offer.historyAllowed && policy.history,
        validUntil: Math.min(offer.validUntil, offer.observedAt + policy.displayTtlSeconds * 1000),
      };
    });
}
export async function findProduct(id: string) {
  const data = (
    await postgres().query('SELECT data FROM atlas.products WHERE id=$1 OR slug=$1', [id])
  ).rows[0]?.data as Product | undefined;
  return data && normalizeProduct(data);
}
export async function reusableListing(url: string) {
  const identity = canonicalRetailUrl(url);
  const row = (
    await postgres().query(
      "SELECT product_id,last_success FROM atlas.listings WHERE store=$1 AND (external_id=$2 OR ($4 AND split_part(url,'?',1)=$3)) AND match_state='accepted' ORDER BY last_success DESC LIMIT 1",
      [
        identity.store,
        identity.externalId,
        identity.url.split('?')[0],
        identity.store === 'Flipkart' && identity.externalId.startsWith('ITM'),
      ],
    )
  ).rows[0];
  if (
    !row ||
    Number(row.last_success) <
      Date.now() - Math.min(3600, livePolicy(identity.store).displayTtlSeconds) * 1000
  )
    return null;
  return { productId: row.product_id as string, observations: 0, cached: true };
}
export async function history(id: string, days = 30): Promise<Offer[]> {
  return (
    await postgres().query(
      "SELECT data FROM atlas.observations WHERE product_id=$1 AND observed_at>=$2 AND expires_at>$3 AND (data->>'historyAllowed')::boolean ORDER BY observed_at",
      [id, Date.now() - days * 86400000, Date.now()],
    )
  ).rows
    .map((r) => r.data)
    .filter((o: Offer) => {
      if (!STORE_NAMES.includes(o.store)) return false;
      const p = livePolicy(o.store);
      return p.history && o.observedAt > Date.now() - p.historyRetentionDays * 86400000;
    });
}
export async function historyOverview(selected: string[], days = 30) {
  const now = Date.now();
  const start =
    Math.floor((now + 19800000) / 86400000) * 86400000 - 19800000 - (days - 1) * 86400000;
  const permitted = STORE_NAMES.filter(
    (store) => !retailers[store].international && livePolicy(store).history,
  );
  const ids = selected.length
    ? [...new Set(selected)].slice(0, 4)
    : (
        await postgres().query(
          `WITH recorded_days AS (
            SELECT o.product_id, floor((o.observed_at+19800000)/86400000)::bigint AS day, max(o.observed_at) AS latest
            FROM atlas.observations o JOIN atlas.products p ON p.id=o.product_id
            WHERE o.observed_at>=$1 AND o.observed_at<=$2 AND o.expires_at>$2
              AND (o.data->>'historyAllowed')::boolean AND (o.data->>'accepted')::boolean AND (o.data->>'stock')::boolean
              AND o.data->>'currency'='INR' AND o.data->>'condition'='new' AND o.data->>'store'=ANY($3::text[])
              AND coalesce(o.data->>'source','primary')='primary' AND coalesce(p.data->>'category','')<>'services'
            GROUP BY o.product_id, floor((o.observed_at+19800000)/86400000)::bigint
          ), streak_groups AS (
            SELECT *, day-row_number() OVER (PARTITION BY product_id ORDER BY day) AS streak_group FROM recorded_days
          ), streaks AS (
            SELECT product_id, streak_group, count(*) AS length, max(latest) AS latest FROM streak_groups GROUP BY product_id,streak_group
          )
          SELECT product_id FROM streaks
          GROUP BY product_id
          ORDER BY sum(length) DESC, max(length) DESC, max(latest) DESC, product_id ASC LIMIT 4`,
          [start, now, permitted],
        )
      ).rows.map((row) => row.product_id as string);
  if (!ids.length) return { products: [] as Product[], history: {} as Record<string, Offer[]> };
  const [products, observations] = await Promise.all([
    postgres().query('SELECT data FROM atlas.products WHERE id=ANY($1::text[])', [ids]),
    postgres().query(
      "SELECT data FROM atlas.observations WHERE product_id=ANY($1::text[]) AND observed_at>=$2 AND observed_at<=$3 AND expires_at>$3 AND (data->>'historyAllowed')::boolean AND ($4::boolean OR coalesce(data->>'source','primary')='primary') ORDER BY observed_at",
      [ids, start, now, selected.length > 0],
    ),
  ]);
  const result: Record<string, Offer[]> = Object.fromEntries(ids.map((id) => [id, []]));
  for (const { data: observation } of observations.rows) {
    if (!STORE_NAMES.includes(observation.store)) continue;
    const policy = livePolicy(observation.store);
    if (policy.history && observation.observedAt > now - policy.historyRetentionDays * 86400000)
      result[observation.productId]?.push(observation);
  }
  return {
    products: ids.flatMap((id) =>
      products.rows.filter((row) => row.data.id === id).map((row) => row.data as Product),
    ),
    history: result,
  };
}
export async function personal(userId: string) {
  return tx(
    async (c) => ({
      watches: (await c.query('SELECT * FROM atlas.watches ORDER BY created_at DESC')).rows,
      rules: (
        await c.query(
          "SELECT data FROM atlas.rules WHERE NOT coalesce((data->>'archived')::boolean,false)",
        )
      ).rows.map((r) => r.data as Rule),
      notifications: (
        await c.query(
          'SELECT id,rule_id,data,state,email_state,created_at FROM atlas.notifications ORDER BY created_at DESC LIMIT 100',
        )
      ).rows.map((r) => ({ ...r, ...r.data, created_at: Number(r.created_at) })),
    }),
    userId,
  );
}
export async function saveWatch(userId: string, productId: string, collection = 'My shortlist') {
  return tx(async (c) => {
    await c.query(
      'INSERT INTO atlas.watches VALUES($1,$2,$3,$4,$5) ON CONFLICT(user_id,product_id) DO UPDATE SET collection=excluded.collection',
      [randomUUID(), userId, productId, collection, Date.now()],
    );
  }, userId);
}
export async function removeWatch(userId: string, id: string) {
  return tx(async (c) => {
    await c.query('DELETE FROM atlas.watches WHERE product_id=$1', [id]);
  }, userId);
}
export type RuleInput = Pick<
  Rule,
  'productId' | 'target' | 'store' | 'basis' | 'operator' | 'enabled'
> & { id?: string };
export async function saveRule(userId: string, input: RuleInput, deferEvaluation = false) {
  const rule = await tx(async (c) => {
    const old = input.id
      ? ((await c.query('SELECT data FROM atlas.rules WHERE id=$1 FOR UPDATE', [input.id])).rows[0]
          ?.data as Rule | undefined)
      : undefined;
    if (input.id && !old) throw new Error('Rule not found.');
    const material =
      !old ||
      (['productId', 'target', 'store', 'basis', 'operator'] as const).some(
        (k) => old[k] !== input[k],
      );
    const rule: Rule =
      old && !material
        ? { ...old, enabled: input.enabled }
        : {
            ...input,
            id: old?.id || randomUUID(),
            version: (old?.version || 0) + 1,
            episode: 0,
            activeEpisode: false,
            aboveCount: 0,
            lastTriggeredAt: null,
            lastEvidence: null,
          };
    await c.query(
      'INSERT INTO atlas.rules VALUES($1,$2,$3,$4) ON CONFLICT(id) DO UPDATE SET product_id=excluded.product_id,data=excluded.data',
      [rule.id, userId, rule.productId, rule],
    );
    await c.query(
      "INSERT INTO atlas.watches VALUES($1,$2,$3,'My shortlist',$4) ON CONFLICT(user_id,product_id) DO NOTHING",
      [randomUUID(), userId, rule.productId, Date.now()],
    );
    return rule;
  }, userId);
  if (!deferEvaluation) await evaluateProduct(rule.productId);
  if (rule.enabled)
    await postgres().query(
      'UPDATE atlas.listings SET next_check=LEAST(next_check,$2) WHERE product_id=$1',
      [rule.productId, Date.now() + Number(process.env.COLLECTION_INTERVAL_MINUTES || 60) * 60000],
    );
  return rule;
}
export async function deleteRule(userId: string, id: string) {
  return tx(async (c) => {
    // A target that already alerted is archived, not deleted: deleting it would cascade
    // away its alert (history) and any Telegram/Discord copy still being sent.
    const alerted = await c.query('SELECT 1 FROM atlas.notifications WHERE rule_id=$1 LIMIT 1', [
      id,
    ]);
    if (alerted.rows.length)
      await c.query(`UPDATE atlas.rules SET data=data||'{"archived":true}'::jsonb WHERE id=$1`, [
        id,
      ]);
    else await c.query('DELETE FROM atlas.rules WHERE id=$1', [id]);
  }, userId);
}

export type SavedSearch = {
  id: string;
  userId: string;
  query: string;
  constraints: Record<string, unknown>;
  maxPaise: number | null;
  enabled: boolean;
  lastMatchedAt: number | null;
  lastMatchIds: string[];
  createdAt: number;
};

export async function savedSearches(userId: string): Promise<SavedSearch[]> {
  return tx(async (c) => {
    const rows = (
      await c.query(
        'SELECT id, user_id, query, constraints, max_paise, enabled, last_matched_at, last_match_ids, created_at FROM atlas.saved_searches ORDER BY created_at DESC',
      )
    ).rows;
    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      query: r.query,
      constraints: r.constraints || {},
      maxPaise: r.max_paise != null ? Number(r.max_paise) : null,
      enabled: Boolean(r.enabled),
      lastMatchedAt: r.last_matched_at != null ? Number(r.last_matched_at) : null,
      lastMatchIds: Array.isArray(r.last_match_ids) ? r.last_match_ids : [],
      createdAt: Number(r.created_at),
    }));
  }, userId);
}

export async function saveSavedSearch(
  userId: string,
  input: { query: string; constraints?: Record<string, unknown>; maxPaise?: number | null },
): Promise<SavedSearch> {
  const id = randomUUID();
  const now = Date.now();
  return tx(async (c) => {
    await c.query(
      'INSERT INTO atlas.saved_searches(id, user_id, query, constraints, max_paise, enabled, created_at) VALUES($1,$2,$3,$4,$5,true,$6)',
      [id, userId, input.query.slice(0, 300), input.constraints || {}, input.maxPaise ?? null, now],
    );
    return {
      id,
      userId,
      query: input.query.slice(0, 300),
      constraints: input.constraints || {},
      maxPaise: input.maxPaise ?? null,
      enabled: true,
      lastMatchedAt: null,
      lastMatchIds: [],
      createdAt: now,
    };
  }, userId);
}

export async function deleteSavedSearch(userId: string, id: string) {
  return tx(async (c) => {
    await c.query('DELETE FROM atlas.saved_searches WHERE id=$1', [id]);
  }, userId);
}

export async function createShortlist(input: {
  title: string;
  query?: string;
  productIds: string[];
  userId?: string | null;
}) {
  const id = randomUUID().slice(0, 12);
  const now = Date.now();
  await postgres().query(
    'INSERT INTO atlas.shortlists(id, title, query, product_ids, created_by, created_at) VALUES($1,$2,$3,$4,$5,$6)',
    [
      id,
      input.title.slice(0, 120),
      (input.query || '').slice(0, 300),
      JSON.stringify(input.productIds.slice(0, 8)),
      input.userId || null,
      now,
    ],
  );
  return {
    id,
    title: input.title.slice(0, 120),
    query: (input.query || '').slice(0, 300),
    productIds: input.productIds.slice(0, 8),
    createdAt: now,
  };
}

export async function getShortlist(id: string) {
  const row = (
    await postgres().query(
      'SELECT id, title, query, product_ids, created_at FROM atlas.shortlists WHERE id=$1',
      [id],
    )
  ).rows[0];
  if (!row) return null;
  return {
    id: row.id as string,
    title: row.title as string,
    query: row.query as string,
    productIds: Array.isArray(row.product_ids) ? (row.product_ids as string[]) : [],
    createdAt: Number(row.created_at),
  };
}
export async function preferences(userId: string, enabled: boolean, emailEnabled?: boolean) {
  return tx(async (c) => {
    await c.query(
      'UPDATE atlas.users SET notifications=$1,email_enabled=COALESCE($2,email_enabled) WHERE id=$3',
      [enabled ? 1 : 0, emailEnabled ?? null, userId],
    );
  }, userId);
}
export async function deleteAccount(userId: string) {
  return tx(async (c) => {
    await c.query('INSERT INTO atlas.tombstones VALUES($1,$2) ON CONFLICT DO NOTHING', [
      userId,
      Date.now(),
    ]);
    await c.query('DELETE FROM atlas.users WHERE id=$1', [userId]);
  });
}
export async function report(userId: string | null, productId: string, reason: string) {
  const id = randomUUID();
  await tx(async (c) => {
    await c.query('INSERT INTO atlas.reports VALUES($1,$2,$3,$4,$5)', [
      id,
      userId,
      productId,
      reason,
      Date.now(),
    ]);
  }, userId || undefined);
  return id;
}
/** A listing as the product it would be on its own, before it is matched with other stores. */
export function cardProduct(scraped: ScrapedProduct): Product {
  const id = listingKey(scraped);
  const sourceAttributes = variantAttributes(scraped.title, scraped.attributes);
  if (isIsbn13(scraped.externalId)) {
    sourceAttributes.ISBN = scraped.externalId;
    sourceAttributes.GTIN ||= scraped.externalId;
  }
  return {
    id,
    slug: id,
    name: scraped.title,
    brand: scraped.attributes.Brand || scraped.attributes['Brand Name'] || 'Unknown brand',
    category: categoryFor(scraped.title, sourceAttributes),
    color: scraped.attributes.Colour || scraped.attributes.Color || 'Not supplied',
    subtitle: scraped.attributes['Model Name'] || '',
    description:
      'Imported retailer listing. Offers are comparable only after exact variant matching.',
    attributes: { ...normalizedAttributes(sourceAttributes), Condition: scraped.condition },
    basePrice: scraped.itemPrice || 0,
    accent: '#047857',
    imageUrl: scraped.imageUrl || undefined,
    sourceKind: 'live',
  };
}

/** The dated price of a listing. A listing without a price has no offer. */
export function cardOffer(
  scraped: ScrapedProduct,
  productId: string,
  runKey: string,
  accepted = true,
): Offer | null {
  if (!isPrice(scraped.itemPrice)) return null;
  const policy = livePolicy(scraped.store);
  const international = retailers[scraped.store].international;
  return {
    id: observationKey(listingKey(scraped), runKey),
    productId,
    store: scraped.store,
    itemPrice: scraped.itemPrice,
    shipping: scraped.shipping,
    charges: scraped.charges,
    discount: 0,
    currency: 'INR',
    stock: scraped.stock === true,
    accepted,
    condition: scraped.condition,
    observedAt: scraped.observedAt,
    validUntil: scraped.observedAt + policy.displayTtlSeconds * 1000,
    historyAllowed: policy.history && !international,
    alertsAllowed: policy.alerts && !international,
    displayAllowed: policy.currentPrices,
    seller: scraped.seller,
    context: retailers[scraped.store].deliveryNote,
    purchaseUrl: scraped.url,
    extractionMethod: scraped.attributes['Fetch method'],
    parserVersion: scraped.parserVersion,
  };
}

export type ImportResult = { productId: string; observations: number; quarantined?: boolean };

/**
 * Saves a whole page of listings in one step: the product (matched with the same one at other
 * stores), the listing, and its dated price. Twenty results cost as many database calls as one.
 * Results come back in the order of `cards`.
 */
export async function importCards(
  cards: ScrapedProduct[],
  runKey: string,
  options: { catalogIntervalMinutes?: number } = {},
): Promise<ImportResult[]> {
  type Row = {
    id: string;
    scraped: ScrapedProduct;
    product: Product;
    evidence: Record<string, string>;
    productId: string;
    prior?: any;
    matchConfidence: 'exact' | 'probable';
    unverifiedFields: string[];
  };
  const latest = new Map<string, ScrapedProduct>();
  for (const card of cards)
    latest.set(
      listingKey(card),
      isPrice(card.itemPrice) ? card : { ...card, itemPrice: null },
    );
  const rows: Row[] = [...latest]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([id, scraped]) => {
      const evidence = variantAttributes(scraped.title, scraped.attributes);
      if (isIsbn13(scraped.externalId)) {
        evidence.ISBN = scraped.externalId;
        evidence.GTIN ||= scraped.externalId;
      }
      return {
        id,
        scraped,
        evidence,
        product: cardProduct(scraped),
        productId: id,
        matchConfidence: 'exact',
        unverifiedFields: [],
      };
    });
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const done = await tx(async (c) => {
    // The same listing submitted twice at the same moment is saved once. Sorted keys: no deadlock.
    await c.query(
      'SELECT pg_advisory_xact_lock(hashtext(k)) FROM unnest($1::text[]) WITH ORDINALITY AS t(k,n) ORDER BY n',
      [ids],
    );
    const known = new Map<string, any>(
      (await c.query('SELECT * FROM atlas.listings WHERE id = ANY($1::text[])', [ids])).rows.map(
        (r) => [r.id, r],
      ),
    );
    for (const row of rows) {
      row.prior = known.get(row.id);
      if (row.prior) row.productId = row.prior.product_id;
    }
    const keys = new Map<Row, string[]>();
    const matchable = rows.filter((r) => {
      if (
        r.prior ||
        !livePolicy(r.scraped.store).matching ||
        r.scraped.condition !== 'new' ||
        retailers[r.scraped.store].international
      )
        return false;
      const { category, attributes } = r.product;
      const own = matchKeys(
        r.scraped.title,
        normalizedAttributes(attributes).Brand,
        category,
        attributes,
      );
      keys.set(r, own);
      return own.length > 0;
    });
    if (matchable.length) {
      const categories = [...new Set(matchable.map((r) => r.product.category))].sort();
      // Two stores saving one new variant at the same moment must not split it.
      await c.query(
        'SELECT pg_advisory_xact_lock(hashtext(k)) FROM unnest($1::text[]) WITH ORDINALITY AS t(k,n) ORDER BY n',
        [categories.map((category) => `match:${category}`)],
      );
      // Only products that share a leading word or the barcode can be the same thing.
      const words = new Set<string>();
      for (const { product } of matchable) {
        for (const word of `${product.brand === 'Unknown brand' ? '' : product.brand} ${product.name}`
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .filter((w) => w.length > 2)
          .slice(0, 4))
          words.add(`%${word}%`);
      }
      const barcodes = matchable.map((r) => r.product.attributes.GTIN || '').filter(Boolean);
      const candidates = (
        await c.query(
          `SELECT p.id,p.data,array_agg(DISTINCT l.store) AS stores FROM atlas.products p
           JOIN atlas.listings l ON l.product_id=p.id AND l.match_state='accepted'
           WHERE p.data->>'category' = ANY($1::text[])
             AND (lower(p.data->>'name') LIKE ANY($2::text[]) OR p.data->'attributes'->>'GTIN' = ANY($3::text[]))
           GROUP BY p.id`,
          [categories, [...words], barcodes],
        )
      ).rows as { id: string; data: Product; stores: Store[] }[];
      const usable = (store: Store) =>
        livePolicy(store).matching && !retailers[store].international;
      // Each saved product is read once and found by its keys, not compared with every new one.
      type Candidate = (typeof candidates)[number];
      const byKey = new Map<string, Set<Candidate>>();
      const remember = (candidate: Candidate, own: string[]) => {
        for (const key of own) byKey.set(key, (byKey.get(key) || new Set()).add(candidate));
      };
      for (const candidate of candidates) {
        const { name, brand, category, attributes } = candidate.data;
        remember(candidate, matchKeys(name, brand, category, attributes || {}));
      }
      for (const row of matchable) {
        const alike = new Set(keys.get(row)!.flatMap((key) => [...(byKey.get(key) || [])]));
        const matches = [...alike]
          .filter((p) => {
            const others = p.stores.filter((store) => store !== row.scraped.store);
            return (
              p.data.category === row.product.category &&
              others.length > 0 &&
              others.every(usable) &&
              p.data.attributes?.Condition === 'new'
            );
          })
          .map((p) => ({
            p,
            res: matchCrossStoreProduct(p.data, {
              title: row.scraped.title,
              category: row.product.category,
              attributes: row.product.attributes,
              condition: row.scraped.condition,
            }),
          }))
          .filter((m) => m.res.matched);
        if (matches.length === 1) {
          row.productId = matches[0].p.id;
          row.matchConfidence = matches[0].res.confidence;
          row.unverifiedFields = matches[0].res.unverifiedFields;
          matches[0].p.stores.push(row.scraped.store);
        } else
          remember(
            { id: row.id, data: row.product, stores: [row.scraped.store] },
            matchKeys(
              row.product.name,
              row.product.brand,
              row.product.category,
              row.product.attributes,
            ),
          );
      }
    }
    const fresh = rows.filter(
      (r) =>
        r.productId === r.id &&
        (!r.prior || r.scraped.observedAt >= Number(r.prior.last_success)),
    );
    if (fresh.length)
      await c.query(
        `INSERT INTO atlas.products(id,slug,data,created_at)
         SELECT t.id,t.id,t.data,$2 FROM jsonb_to_recordset($1::jsonb) AS t(id text,data jsonb)
         ON CONFLICT(id) DO UPDATE SET data=excluded.data`,
        [JSON.stringify(fresh.map((r) => ({ id: r.id, data: r.product }))), Date.now()],
      );
    const watched = new Set(
      (
        await c.query(
          "SELECT DISTINCT product_id FROM atlas.rules WHERE product_id = ANY($1::text[]) AND (data->>'enabled')::boolean AND NOT coalesce((data->>'archived')::boolean,false)",
          [[...new Set(rows.map((r) => r.productId))]],
        )
      ).rows.map((r) => r.product_id as string),
    );
    const listings = rows.map((r) => {
      const interval = Number(
        r.prior?.catalog_interval_minutes ||
          options.catalogIntervalMinutes ||
          process.env.CATALOG_INTERVAL_MINUTES ||
          1440,
      );
      if (!Number.isSafeInteger(interval) || interval < 60)
        throw new Error('Invalid catalog interval');
      return {
        id: r.id,
        product_id: r.productId,
        store: r.scraped.store,
        external_id: r.scraped.externalId,
        url: r.scraped.url,
        evidence: {
          attributes: r.evidence,
          title: r.scraped.title,
          parserVersion: r.scraped.parserVersion,
          condition: r.scraped.condition,
          imageUrl: r.scraped.imageUrl,
          matchConfidence: r.matchConfidence,
          unverifiedFields: r.unverifiedFields,
        },
        next_check:
          Date.now() +
          // An unavailable tracked listing is rechecked every 6 h, not hourly, so a
          // discontinued product cannot drain the paid fallback allowance.
          Number(
            watched.has(r.productId)
              ? r.scraped.itemPrice === null
                ? 360
                : process.env.COLLECTION_INTERVAL_MINUTES || 60
              : interval,
          ) *
            60000,
        last_success: r.scraped.observedAt,
        catalog_interval_minutes: interval,
      };
    });
    await c.query(
      `INSERT INTO atlas.listings(id,product_id,store,external_id,url,evidence,next_check,last_success,catalog_interval_minutes)
       SELECT t.id,t.product_id,t.store,t.external_id,t.url,t.evidence,t.next_check,t.last_success,t.catalog_interval_minutes
       FROM jsonb_to_recordset($1::jsonb) AS t(id text,product_id text,store text,external_id text,url text,evidence jsonb,next_check bigint,last_success bigint,catalog_interval_minutes integer)
       ON CONFLICT(id) DO UPDATE SET evidence=excluded.evidence,last_success=excluded.last_success,failures=0,next_check=excluded.next_check
       WHERE excluded.last_success >= atlas.listings.last_success`,
      [JSON.stringify(listings)],
    );
    const results = new Map<string, ImportResult>(
      rows.map((r) => [r.id, { productId: r.productId, observations: 0 }]),
    );
    for (const row of rows.filter((r) => r.scraped.itemPrice === null))
      await c.query('DELETE FROM atlas.current_offers WHERE listing_id=$1 AND observed_at<=$2', [
        row.id,
        row.scraped.observedAt,
      ]);
    const priced = rows.filter((r) => r.scraped.itemPrice !== null);
    if (!priced.length) return results;
    const current = new Map<string, Offer>(
      (
        await c.query(
          'SELECT p.listing_id,o.data FROM atlas.current_offers p JOIN atlas.observations o ON o.id=p.observation_id WHERE p.listing_id = ANY($1::text[])',
          [priced.map((r) => r.id)],
        )
      ).rows.map((r) => [r.listing_id, r.data as Offer]),
    );
    const observations: Record<string, unknown>[] = [];
    for (const row of priced) {
      const policy = livePolicy(row.scraped.store);
      const offer = cardOffer(
        row.scraped,
        row.productId,
        runKey,
        row.prior?.match_state !== 'rejected' && row.prior?.match_state !== 'review',
      )!;
      const before = current.get(row.id);
      if (
        before &&
        offer.stock &&
        Math.abs(offer.itemPrice - before.itemPrice) / before.itemPrice > 0.5
      ) {
        await c.query(
          "INSERT INTO atlas.quarantine VALUES($1,$2,$3,$4,'review',$5) ON CONFLICT DO NOTHING",
          [
            offer.id,
            row.id,
            offer,
            'Price changed by more than 50%; operator verification required',
            Date.now(),
          ],
        );
        results.set(row.id, { productId: row.productId, observations: 0, quarantined: true });
        continue;
      }
      observations.push({
        id: offer.id,
        product_id: row.productId,
        listing_id: row.id,
        run_key: runKey,
        data: offer,
        observed_at: offer.observedAt,
        expires_at:
          offer.observedAt +
          (policy.history
            ? policy.historyRetentionDays * 86400000
            : policy.displayTtlSeconds * 1000),
      });
    }
    if (!observations.length) return results;
    const saved = (
      await c.query(
        `INSERT INTO atlas.observations(id,product_id,listing_id,run_key,data,observed_at,expires_at)
         SELECT t.id,t.product_id,t.listing_id,t.run_key,t.data,t.observed_at,t.expires_at
         FROM jsonb_to_recordset($1::jsonb) AS t(id text,product_id text,listing_id text,run_key text,data jsonb,observed_at bigint,expires_at bigint)
         ON CONFLICT DO NOTHING RETURNING id,listing_id,observed_at`,
        [JSON.stringify(observations)],
      )
    ).rows;
    if (saved.length)
      await c.query(
        `INSERT INTO atlas.current_offers(listing_id,observation_id,observed_at)
         SELECT t.listing_id,t.id,t.observed_at
         FROM jsonb_to_recordset($1::jsonb) AS t(id text,listing_id text,observed_at bigint)
         ON CONFLICT(listing_id) DO UPDATE SET observation_id=excluded.observation_id,observed_at=excluded.observed_at
         WHERE excluded.observed_at>atlas.current_offers.observed_at`,
        [JSON.stringify(saved)],
      );
    for (const { listing_id } of saved)
      results.set(listing_id, { ...results.get(listing_id)!, observations: 1 });
    return results;
  });
  const products = [...new Set([...done.values()].map((r) => r.productId))];
  // Somebody may be waiting for a price of one of these.
  const waiting = await postgres().query(
    'SELECT DISTINCT product_id FROM atlas.rules WHERE product_id = ANY($1::text[])',
    [products],
  );
  for (const { product_id } of waiting.rows) await evaluateProduct(product_id);
  return cards.map((card) => done.get(listingKey(card))!);
}

export async function importScraped(
  scraped: ScrapedProduct,
  runKey: string,
  options: { catalogIntervalMinutes?: number } = {},
) {
  const [result] = await importCards([scraped], runKey, options);
  const { invalidateSearchCache, syncProductSearchIndex } = await import('./hybrid-search');
  invalidateSearchCache();
  await syncProductSearchIndex([result.productId]).catch(() => 0);
  return { ...result, product: await findProduct(result.productId) };
}
export async function evaluateProduct(productId: string) {
  const current = await offers(productId);
  const product = await findProduct(productId);
  await tx(async (c) => {
    const rules = await c.query(
      'SELECT * FROM atlas.rules WHERE product_id=$1 ORDER BY id FOR UPDATE',
      [productId],
    );
    for (const row of rules.rows) {
      const rule = row.data as Rule;
      if ((rule as Rule & { archived?: boolean }).archived) continue;
      // An episode whose alert never reached the user (suppressed before delivery) must not
      // block the next alert: reopen it so the next fresh qualifying check alerts again.
      if (rule.activeEpisode) {
        // Reopen only when that episode's alert was explicitly suppressed; a pending one is
        // still on its way (reopening it would send a duplicate).
        const lost = await c.query(
          "SELECT 1 FROM atlas.notifications WHERE event_key=$1 AND state='suppressed' LIMIT 1",
          [`${rule.id}:${rule.version}:${rule.episode}`],
        );
        if (lost.rows.length) {
          rule.activeEpisode = false;
          rule.lastEvidence = null;
        }
      }
      const result = evaluate(rule, current);
      await c.query('UPDATE atlas.rules SET data=$1 WHERE id=$2', [result.state, rule.id]);
      if (result.trigger)
        await c.query(
          'INSERT INTO atlas.notifications(id,user_id,rule_id,event_key,data,next_attempt,created_at) VALUES($1,$2,$3,$4,$5,$6,$6) ON CONFLICT(event_key) DO NOTHING',
          [
            randomUUID(),
            row.user_id,
            rule.id,
            `${rule.id}:${rule.version}:${result.state.episode}`,
            {
              productId,
              price: total(result.trigger, rule.basis),
              target: rule.target,
              store: result.trigger.store,
              observedAt: result.trigger.observedAt,
              ruleVersion: rule.version,
              title: product?.name || 'Your target price is here',
              channel: 'in-app',
              demo: false,
            },
            Date.now(),
          ],
        );
    }
  });
}
export async function dispatch() {
  const pending = (
    await postgres().query("SELECT * FROM atlas.notifications WHERE state='pending'")
  ).rows;
  for (const n of pending) {
    const user = (
      await postgres().query('SELECT notifications FROM atlas.users WHERE id=$1', [n.user_id])
    ).rows[0];
    const rule = (await postgres().query('SELECT data FROM atlas.rules WHERE id=$1', [n.rule_id]))
      .rows[0]?.data as Rule | undefined;
    const price = rule
      ? rank(alertableOffers(await offers(rule.productId), rule.store), Date.now(), rule.basis)
          .lowest
      : null;
    const allowed =
      user?.notifications === 1 &&
      rule?.enabled &&
      rule.version === n.data.ruleVersion &&
      price !== null &&
      (rule.operator === 'lte' ? price <= rule.target : price < rule.target);
    await postgres().query('UPDATE atlas.notifications SET state=$2 WHERE id=$1', [
      n.id,
      allowed ? 'delivered' : 'suppressed',
    ]);
  }
}
export async function admin() {
  const [providers, runs, counts, listings, quarantine, jobs, telegram, discord] =
    await Promise.all([
      postgres().query('SELECT store,paused,last_error FROM atlas.provider_state ORDER BY store'),
      postgres().query('SELECT * FROM atlas.runs ORDER BY started_at DESC LIMIT 20'),
      postgres().query(
        'SELECT (SELECT count(*) FROM atlas.products)::int products,(SELECT count(*) FROM atlas.observations)::int observations,(SELECT count(*) FROM atlas.rules)::int rules',
      ),
      postgres().query(
        'SELECT id,product_id,store,external_id,url,evidence,match_state,failures,last_success FROM atlas.listings ORDER BY next_check LIMIT 100',
      ),
      postgres().query(
        "SELECT id,listing_id,data,reason FROM atlas.quarantine WHERE state='review' ORDER BY created_at LIMIT 50",
      ),
      postgres().query(
        "SELECT id,kind,state,last_error,attempts FROM atlas.jobs WHERE state='failed' ORDER BY created_at DESC LIMIT 50",
      ),
      postgres().query(
        "SELECT notification_id,state,last_error,attempts FROM atlas.telegram_deliveries WHERE state IN ('failed','review') ORDER BY next_attempt LIMIT 50",
      ),
      postgres()
        .query(
          "SELECT d.notification_id,d.state,d.last_error,d.sent_at,n.data FROM atlas.discord_deliveries d JOIN atlas.notifications n ON n.id=d.notification_id WHERE d.state IN ('failed','sending') ORDER BY d.sent_at DESC LIMIT 50",
        )
        .catch(() => ({ rows: [] as any[] })),
    ]);
  return {
    providers: providers.rows,
    runs: runs.rows.map((r) => ({ ...r, started_at: Number(r.started_at) })),
    counts: counts.rows[0],
    mode: 'live',
    listings: listings.rows,
    quarantine: quarantine.rows,
    jobs: jobs.rows,
    telegram: telegram.rows,
    discord: discord.rows.map((r: any) => ({
      notification_id: r.notification_id,
      state: r.state,
      last_error: r.last_error,
      sent_at: Number(r.sent_at),
      title: r.data?.title,
      store: r.data?.store,
    })),
    capabilities: STORE_NAMES.map((store) => livePolicy(store)),
  };
}
export async function reviewAnomaly(id: string, accept: boolean, actor: string, reason: string) {
  const productId = await tx(async (c) => {
    const n = (
      await c.query("SELECT * FROM atlas.quarantine WHERE id=$1 AND state='review' FOR UPDATE", [
        id,
      ])
    ).rows[0];
    if (!n) throw new Error('Review item not found.');
    const o = n.data as Offer;
    const policy = livePolicy(o.store);
    if (accept) {
      if (o.validUntil <= Date.now() || !policy.currentPrices)
        throw new Error('This observation expired. Refresh the listing before approval.');
      const listing = (
        await c.query("SELECT * FROM atlas.listings WHERE id=$1 AND match_state='accepted'", [
          n.listing_id,
        ])
      ).rows[0];
      if (!listing || listing.product_id !== o.productId)
        throw new Error('Listing identity changed. Collect a new observation.');
      await c.query(
        'INSERT INTO atlas.observations VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING',
        [
          o.id,
          o.productId,
          n.listing_id,
          `review-${id}`,
          o,
          o.observedAt,
          o.observedAt +
            (policy.history
              ? policy.historyRetentionDays * 86400000
              : policy.displayTtlSeconds * 1000),
        ],
      );
      await c.query(
        'INSERT INTO atlas.current_offers VALUES($1,$2,$3) ON CONFLICT(listing_id) DO UPDATE SET observation_id=excluded.observation_id,observed_at=excluded.observed_at WHERE excluded.observed_at>atlas.current_offers.observed_at',
        [n.listing_id, o.id, o.observedAt],
      );
    }
    await c.query('UPDATE atlas.quarantine SET state=$2 WHERE id=$1', [
      id,
      accept ? 'accepted' : 'rejected',
    ]);
    await c.query('INSERT INTO atlas.audit VALUES($1,$2,$3,$4,$5)', [
      randomUUID(),
      actor,
      `anomaly:${id}:${accept ? 'accept' : 'reject'}`,
      reason,
      Date.now(),
    ]);
    return o.productId;
  });
  if (accept) await evaluateProduct(productId);
}
export async function retryJob(id: string, actor: string, reason: string) {
  await tx(async (c) => {
    await c.query(
      "UPDATE atlas.jobs SET state='pending',available_at=$2,attempts=0 WHERE id=$1 AND state='failed'",
      [id, Date.now()],
    );
    await c.query('INSERT INTO atlas.audit VALUES($1,$2,$3,$4,$5)', [
      randomUUID(),
      actor,
      `retry:${id}`,
      reason,
      Date.now(),
    ]);
  });
}
export async function pauseProvider(store: string, paused: boolean, actor: string, reason: string) {
  return tx(async (c) => {
    await c.query('UPDATE atlas.provider_state SET paused=$1 WHERE store=$2', [
      paused ? 1 : 0,
      store,
    ]);
    await c.query('INSERT INTO atlas.audit VALUES($1,$2,$3,$4,$5)', [
      randomUUID(),
      actor,
      `${paused ? 'pause' : 'resume'}:${store}`,
      reason,
      Date.now(),
    ]);
  });
}
export async function collect(runKey = `live-${Math.floor(Date.now() / 60000)}`) {
  const now = Date.now();
  return tx(async (c) => {
    await c.query(
      "INSERT INTO atlas.runs(id,started_at,status) VALUES($1,$2,'scheduled') ON CONFLICT DO NOTHING",
      [runKey, now],
    );
    const due = await c.query(
      // 4-tier priority scheduler:
      // 1) Watched / target-pinned listings (hourly)
      // 2) Top priority categories (phones, laptops, computers, furniture, multi-store, daily cohort)
      // 3) Standard healthy listings (catalog interval)
      // 4) Repeatedly failing/blocked listings (deprioritized so healthy stores are never starved)
      `SELECT l.id, l.url, l.catalog_interval_minutes,
              EXISTS(SELECT 1 FROM atlas.rules r WHERE r.product_id=l.product_id AND (r.data->>'enabled')::boolean AND NOT coalesce((r.data->>'archived')::boolean,false)) AS tracked,
              (EXISTS(SELECT 1 FROM atlas.watches w WHERE w.product_id=l.product_id) OR EXISTS(SELECT 1 FROM atlas.rules r WHERE r.product_id=l.product_id) OR EXISTS(SELECT 1 FROM atlas.products p WHERE p.id=l.product_id AND (p.data->>'name' ~* $3 OR p.data->>'category' IN ('phones','laptops','computers','furniture')))) AS daily
       FROM atlas.listings l
       JOIN atlas.provider_state s ON s.store=l.store
       WHERE s.paused=0 AND l.match_state='accepted'
         AND (
           l.next_check <= $1
           OR (
             (EXISTS(SELECT 1 FROM atlas.watches w WHERE w.product_id=l.product_id) OR EXISTS(SELECT 1 FROM atlas.rules r WHERE r.product_id=l.product_id) OR EXISTS(SELECT 1 FROM atlas.products p WHERE p.id=l.product_id AND p.data->>'name' ~* $3))
             AND coalesce(l.last_success, 0) < $2
             AND l.next_check > $1
           )
         )
         AND NOT EXISTS(SELECT 1 FROM atlas.jobs j WHERE j.payload->>'listingId'=l.id AND j.state IN ('pending','running'))
       ORDER BY tracked DESC, (l.failures >= 3) ASC, coalesce(l.priority_tier, 3) ASC, daily DESC, l.next_check ASC
       LIMIT 100 FOR UPDATE OF l SKIP LOCKED`,
      [now, now - 22 * 3600000, process.env.DAILY_COHORT_PATTERN || '^foxtale'],
    );
    for (const l of due.rows) {
      await c.query(
        "INSERT INTO atlas.jobs VALUES($1,'collect',$2,'pending',$3,NULL,0,NULL,$3) ON CONFLICT DO NOTHING",
        [observationKey(l.id, runKey), { listingId: l.id, url: l.url, runKey }, now],
      );
      await c.query('UPDATE atlas.listings SET next_check=$1 WHERE id=$2', [
        now +
          Number(
            l.tracked
              ? process.env.COLLECTION_INTERVAL_MINUTES || 60
              : l.daily
                ? Math.min(1440, Number(l.catalog_interval_minutes) || 1440)
                : l.catalog_interval_minutes || process.env.CATALOG_INTERVAL_MINUTES || 1440,
          ) *
            60000,
        l.id,
      ]);
    }
    await c.query(
      "UPDATE atlas.runs SET status='complete',completed_at=$2 WHERE id=$1 AND status='scheduled' AND NOT EXISTS(SELECT 1 FROM atlas.jobs WHERE payload->>'runKey'=$1)",
      [runKey, now],
    );
    return {
      id: runKey,
      status: due.rows.length ? 'scheduled' : 'complete',
      observations: 0,
      jobs: due.rows.length,
    };
  });
}
export async function reviewMatch(
  listingId: string,
  productId: string,
  actor: string,
  reason: string,
) {
  return tx(async (c) => {
    const listing = (
      await c.query('SELECT * FROM atlas.listings WHERE id=$1 FOR UPDATE', [listingId])
    ).rows[0];
    const product = (await c.query('SELECT data FROM atlas.products WHERE id=$1', [productId]))
      .rows[0]?.data as Product | undefined;
    if (!listing || !product) throw new Error('Listing or product not found.');
    if (
      !livePolicy(listing.store).matching ||
      product.attributes.Condition !== 'new' ||
      listing.evidence.condition !== 'new'
    )
      throw new Error(
        'Matching requires enabled source capabilities and confirmed new condition on both listings.',
      );
    const evidence = compareAttributes(
      product.category,
      product.attributes,
      listing.evidence.attributes || {},
    );
    if (evidence.decision !== 'accepted')
      throw new Error(
        `Match cannot be approved: ${[...evidence.conflicts, ...evidence.unknown].join(', ')}`,
      );
    await c.query(
      "UPDATE atlas.listings SET product_id=$1,match_state='accepted',next_check=$2 WHERE id=$3",
      [productId, Date.now(), listingId],
    );
    // Remove the old projection; historical observations retain original identity.
    await c.query('DELETE FROM atlas.current_offers WHERE listing_id=$1', [listingId]);
    await c.query('INSERT INTO atlas.audit VALUES($1,$2,$3,$4,$5)', [
      randomUUID(),
      actor,
      `match:${listingId}:${productId}`,
      reason,
      Date.now(),
    ]);
  });
}
export async function maintenance() {
  return tx(async (c) => {
    await c.query('DELETE FROM atlas.search_cache WHERE expires_at<$1', [Date.now() - 86400000]);
    for (const store of STORE_NAMES) {
      const policy = livePolicy(store);
      const cutoff =
        Date.now() -
        (policy.history ? policy.historyRetentionDays * 86400000 : policy.displayTtlSeconds * 1000);
      await c.query(
        'DELETE FROM atlas.observations WHERE listing_id IN (SELECT id FROM atlas.listings WHERE store=$1) AND observed_at<$2',
        [store, cutoff],
      );
      await c.query(
        "UPDATE atlas.listings SET evidence='{}'::jsonb WHERE store=$1 AND last_success<$2",
        [store, cutoff],
      );
    }
    await c.query('DELETE FROM atlas.observations WHERE expires_at<$1', [Date.now()]);
    await c.query(
      "UPDATE atlas.products SET data=(data-'imageUrl'-'attributes'-'description') || jsonb_build_object('name','Saved product · source data expired','attributes','{}'::jsonb,'description','Source metadata expired. Awaiting a successful refresh.','subtitle','Source data expired') WHERE NOT EXISTS(SELECT 1 FROM atlas.listings l WHERE l.product_id=atlas.products.id AND l.evidence<>'{}'::jsonb)",
    );
    await c.query(
      "UPDATE atlas.jobs SET state='pending',lease_until=NULL WHERE state='running' AND lease_until<$1",
      [Date.now()],
    );
    await c.query(
      "UPDATE atlas.notifications SET email_state='pending' WHERE email_state='sending' AND next_attempt<$1",
      [Date.now()],
    );
    await c.query("DELETE FROM atlas.jobs WHERE state='complete' AND created_at<$1", [
      Date.now() - 7 * 86400000,
    ]);
  });
}
