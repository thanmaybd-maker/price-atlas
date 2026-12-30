// Server-side indexed hybrid search & normalized result caching.
// Combines lexical retrieval (PostgreSQL FTS + pg_trgm), structured numeric/price/dimension
// filters, and lightweight local 128-dim semantic vectors (pgvector when available,
// deterministic JS cosine fallback otherwise). Never passes the full 9.5MB catalog to clients.
import type { Category, Offer, Product, Store } from '../domain/index';
import { modelKey, modelQuestion } from '../domain/variants';
import { retailers } from '../domain/retailer-registry';
import { compareDimensions, extractProductDimensions, type DimUnit } from '../domain/dimensions';
import type { PhoneType } from '../domain/ranking';
import { extractPhysicalMemory } from '../domain/specs';
import { interpretQuery, type InterpretedQuery } from '../domain/query-interpreter';
import {
  resolveSearchDecision,
  type ResultFacets,
  type SearchDecision,
} from '../domain/relaxation';
import { normalizeQuery, stripConversationalFillers } from '../domain/search';
import { embedText, cosineSimilarity, toPgVector } from '../domain/semantic-embedder';
import { categoryFor, hasPositiveCategoryEvidence } from '../matching/index';
import { readProduct } from '../matching/index';
import { postgres } from './postgres';
import * as demoDb from './index';
import { livePolicy } from '../providers/live';

type CacheEntry<T> = { value: T; expiresAt: number };
const searchCache = new Map<string, CacheEntry<ServerSearchResult>>();
const MAX_CACHE_ENTRIES = 256;
const CACHE_TTL_MS = 60_000;

let hasPgTrgm: boolean | null = null;
let hasPgVector: boolean | null = null;
let hasIndexPopulated: boolean | null = null;

type AutoSuggestion = {
  id: string;
  slug: string;
  name: string;
  brand: string;
  category: string;
  minPaise: number | null;
};
const autoCache = new Map<
  string,
  CacheEntry<{ suggestions: AutoSuggestion[]; interpreted: InterpretedQuery }>
>();

/**
 * The whole catalogue is thousands of products. It is needed only where the search index knows
 * nothing, and everybody who needs it within five minutes shares one copy: thirty visitors with
 * thirty unknown words must not load it thirty times.
 */
type Whole = { products: Product[]; offers: Offer[] };
let whole: { until: number; copy: Promise<Whole> } | null = null;
export function wholeCatalog(): Promise<Whole> {
  if (whole && Date.now() < whole.until) return whole.copy;
  const mine = {
    until: Infinity,
    copy: import('./postgres').then(async (pg) => {
      const [products, offers] = await Promise.all([pg.catalog(), pg.offers()]);
      return { products, offers };
    }),
  };
  whole = mine;
  mine.copy.then(
    () => (mine.until = process.env.NODE_ENV === 'test' ? 0 : Date.now() + 5 * 60_000),
    () => (whole = null),
  );
  return mine.copy;
}

export function invalidateSearchCache() {
  searchCache.clear();
  autoCache.clear();
  hasIndexPopulated = null;
}

async function detectPgCapabilities() {
  if (hasPgTrgm !== null && hasPgVector !== null) {
    return { trgm: hasPgTrgm, vector: hasPgVector };
  }
  try {
    const res = await postgres().query(
      "SELECT extname FROM pg_extension WHERE extname IN ('pg_trgm','vector')",
    );
    const names = new Set(res.rows.map((r) => r.extname as string));
    hasPgTrgm = names.has('pg_trgm');
    hasPgVector = names.has('vector');
  } catch {
    hasPgTrgm = false;
    hasPgVector = false;
  }
  return { trgm: hasPgTrgm, vector: hasPgVector };
}

function buildSearchText(p: Product): string {
  const attrs = p.attributes || {};
  const fields = [
    p.name,
    p.brand,
    p.category,
    attrs.Brand,
    attrs['Model Name'],
    attrs['Model Number'],
    attrs.RAM,
    attrs.Storage,
    attrs.Processor,
    attrs.Graphics,
    attrs.Color,
    attrs.Size,
    attrs['Product Dimensions'],
    attrs.GTIN,
    attrs.ISBN,
  ]
    .filter(Boolean)
    .join(' ');
  return fields.replace(/\s+/g, ' ').trim();
}

/** Upsert indexed metadata, FTS vectors, and semantic embeddings for live Postgres products. */
export async function syncProductSearchIndex(productIds?: string[]): Promise<number> {
  const db = postgres();
  const caps = await detectPgCapabilities();
  const now = Date.now();
  const whereClause = productIds?.length ? 'WHERE p.id = ANY($1::text[])' : '';
  const params = productIds?.length ? [productIds] : [];

  const rows = (
    await db.query(
      `SELECT p.id, p.data,
              COALESCE(array_agg(DISTINCT l.store) FILTER (WHERE l.match_state='accepted'), '{}') AS stores,
              MIN((o.data->>'itemPrice')::bigint) FILTER (WHERE (o.data->>'itemPrice')::bigint > 0 AND (o.data->>'stock')::boolean) AS min_price,
              BOOL_OR((o.data->>'stock')::boolean AND (o.data->>'displayAllowed')::boolean AND (o.data->>'validUntil')::bigint > ${now}) AS fresh_stock
       FROM atlas.products p
       LEFT JOIN atlas.listings l ON l.product_id = p.id
       LEFT JOIN atlas.current_offers c ON c.listing_id = l.id
       LEFT JOIN atlas.observations o ON o.id = c.observation_id
       ${whereClause}
       GROUP BY p.id`,
      params,
    )
  ).rows as {
    id: string;
    data: Product;
    stores: string[];
    min_price: string | number | null;
    fresh_stock: boolean | null;
  }[];

  let synced = 0;
  const upsertRow = async (row: (typeof rows)[number]) => {
    const clean = readProduct(row.data);
    const inferred = categoryFor(clean.name, clean.attributes || {});
    const cat = inferred !== 'other' ? inferred : clean.category;
    const searchText = buildSearchText({ ...clean, category: cat });
    const mem = extractPhysicalMemory(clean);
    const dim = extractProductDimensions(clean);
    const vec = embedText(`${clean.name} ${clean.brand} ${cat}`);
    const stores = (row.stores || []).filter(Boolean);
    const international =
      Boolean(clean.attributes?.['Source currency']) ||
      (stores.length > 0 && stores.every((s) => Boolean(retailers[s as Store]?.international)));
    const quoteOnly =
      stores.length > 0 && stores.every((s) => Boolean(retailers[s as Store]?.quoteOnly));

    const sql = caps.vector
      ? `INSERT INTO atlas.product_search_index(
           product_id, category, brand_norm, search_text, search_tsv,
           ram_gb, storage_gb, dim_a_cm, dim_b_cm, min_price_paise,
           fresh_in_stock, store_count, stores, international, quote_only,
           embedding_json, embedding, updated_at
         ) VALUES (
           $1, $2, $3, $4, to_tsvector('english', $4),
           $5, $6, $7, $8, $9,
           $10, $11, $12, $13, $14,
           $15::jsonb, $16::vector, $17
         )
         ON CONFLICT (product_id) DO UPDATE SET
           category = excluded.category,
           brand_norm = excluded.brand_norm,
           search_text = excluded.search_text,
           search_tsv = excluded.search_tsv,
           ram_gb = excluded.ram_gb,
           storage_gb = excluded.storage_gb,
           dim_a_cm = excluded.dim_a_cm,
           dim_b_cm = excluded.dim_b_cm,
           min_price_paise = excluded.min_price_paise,
           fresh_in_stock = excluded.fresh_in_stock,
           store_count = excluded.store_count,
           stores = excluded.stores,
           international = excluded.international,
           quote_only = excluded.quote_only,
           embedding_json = excluded.embedding_json,
           embedding = excluded.embedding,
           updated_at = excluded.updated_at`
      : `INSERT INTO atlas.product_search_index(
           product_id, category, brand_norm, search_text, search_tsv,
           ram_gb, storage_gb, dim_a_cm, dim_b_cm, min_price_paise,
           fresh_in_stock, store_count, stores, international, quote_only,
           embedding_json, updated_at
         ) VALUES (
           $1, $2, $3, $4, to_tsvector('english', $4),
           $5, $6, $7, $8, $9,
           $10, $11, $12, $13, $14,
           $15::jsonb, $16
         )
         ON CONFLICT (product_id) DO UPDATE SET
           category = excluded.category,
           brand_norm = excluded.brand_norm,
           search_text = excluded.search_text,
           search_tsv = excluded.search_tsv,
           ram_gb = excluded.ram_gb,
           storage_gb = excluded.storage_gb,
           dim_a_cm = excluded.dim_a_cm,
           dim_b_cm = excluded.dim_b_cm,
           min_price_paise = excluded.min_price_paise,
           fresh_in_stock = excluded.fresh_in_stock,
           store_count = excluded.store_count,
           stores = excluded.stores,
           international = excluded.international,
           quote_only = excluded.quote_only,
           embedding_json = excluded.embedding_json,
           updated_at = excluded.updated_at`;

    const baseParams: unknown[] = [
      row.id,
      cat,
      (clean.brand || '').toLowerCase().trim(),
      searchText.slice(0, 2000),
      mem.ramGB,
      mem.storageGB,
      dim ? dim.aCm : null,
      dim ? dim.bCm : null,
      row.min_price != null ? Number(row.min_price) : null,
      Boolean(row.fresh_stock),
      stores.length,
      stores,
      international,
      quoteOnly,
      JSON.stringify(vec),
    ];

    if (caps.vector) baseParams.push(toPgVector(vec), now);
    else baseParams.push(now);

    await db.query(sql, baseParams);
  };

  const CONCURRENCY = 16;
  for (let i = 0; i < rows.length; i += CONCURRENCY) {
    const slice = rows.slice(i, i + CONCURRENCY);
    await Promise.all(slice.map(upsertRow));
    synced += slice.length;
  }
  return synced;
}

export async function getCategoryCounts(): Promise<{ id: string; count: number }[]> {
  if (process.env.APP_MODE !== 'live') {
    const counts = new Map<string, number>();
    for (const p of await demoDb.catalog()) {
      const clean = normalizeProductRow(p);
      counts.set(clean.category, (counts.get(clean.category) || 0) + 1);
    }
    return [...counts.entries()]
      .map(([id, count]) => ({ id, count }))
      .sort((a, b) => b.count - a.count);
  }
  const db = postgres();
  const res = await db
    .query(
      'SELECT category AS id, COUNT(*)::int AS count FROM atlas.product_search_index GROUP BY category ORDER BY count DESC',
    )
    .catch(() => ({ rows: [] as { id: string; count: number }[] }));
  if (res.rows.length > 0) return res.rows as { id: string; count: number }[];
  const fallback = await db
    .query(
      "SELECT COALESCE(data->>'category', 'other') AS id, COUNT(*)::int AS count FROM atlas.products GROUP BY 1 ORDER BY count DESC",
    )
    .catch(() => ({ rows: [] as { id: string; count: number }[] }));
  return fallback.rows as { id: string; count: number }[];
}

function hydrateOfferPolicies(rawOffers: Offer[], now: number): Offer[] {
  return rawOffers.map((offer) => {
    const policy = livePolicy(offer.store);
    return {
      ...offer,
      displayAllowed: offer.displayAllowed && policy.currentPrices,
      alertsAllowed:
        offer.alertsAllowed &&
        policy.alerts &&
        offer.observedAt + Math.min(3600, policy.displayTtlSeconds) * 1000 > now,
      historyAllowed: offer.historyAllowed && policy.history,
      validUntil: Math.min(offer.validUntil, offer.observedAt + policy.displayTtlSeconds * 1000),
    };
  });
}

export function buildSafeOrTsquery(text: string): string | null {
  const rawTokens = normalizeQuery(text)
    .split(' ')
    .map((t) => t.replace(/[^a-z0-9]/gi, ''))
    .filter((t) => t.length >= 2 && !/^\d+$/.test(t));
  const cleaned = stripConversationalFillers(rawTokens);
  const unique = [...new Set(cleaned)].slice(0, 8);
  if (unique.length < 2) return null;
  return unique.join(' | ');
}

function normalizeProductRow(raw: Product): Product {
  const clean = readProduct(raw);
  const inferred = categoryFor(clean.name, clean.attributes || {});
  return inferred !== 'other' && inferred !== clean.category
    ? { ...clean, category: inferred }
    : clean;
}

/**
 * Retrieve top ~300 candidate products and ONLY their offers using Postgres indexed
 * FTS + trigram + structured filters + semantic vector similarity.
 */
export async function queryIndexedCandidates(
  interpreted: InterpretedQuery,
  options: { category?: string; brand?: string; store?: string; limit?: number } = {},
): Promise<{ products: Product[]; offers: Offer[]; indexed: boolean }> {
  const db = postgres();
  const caps = await detectPgCapabilities();
  const limit = Math.min(400, options.limit ?? 300);
  const effectiveCategory = options.category || interpreted.productType;
  const lexicalQuery = [
    ...interpreted.residualTokens,
    ...(interpreted.brand ? [interpreted.brand] : []),
    ...(effectiveCategory ? [effectiveCategory.replace(/-/g, ' ')] : []),
  ]
    .join(' ')
    .trim();

  const qVec = embedText(interpreted.corrected || interpreted.raw);

  if (hasIndexPopulated === false) {
    return { products: [], offers: [], indexed: false };
  }

  const conditions: string[] = [];
  const params: unknown[] = [];
  let pIdx = 1;

  if (options.category) {
    conditions.push(`i.category = $${pIdx++}`);
    params.push(options.category);
  } else if (effectiveCategory && effectiveCategory !== 'other') {
    conditions.push(`(i.category = $${pIdx++} OR i.category = 'other')`);
    params.push(effectiveCategory);
  }
  if (options.brand) {
    conditions.push(`i.brand_norm = $${pIdx++}`);
    params.push(options.brand.toLowerCase().trim());
  }
  if (options.store && options.store !== 'all') {
    conditions.push(`$${pIdx++} = ANY(i.stores)`);
    params.push(options.store);
  }

  const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const whereAnd = conditions.length ? `WHERE ${conditions.join(' AND ')} AND` : 'WHERE';
  const now = Date.now();
  const obsCutoff = now - 14 * 86400000;
  let pickedCteSql: string;

  if (!lexicalQuery && !interpreted.raw) {
    pickedCteSql = `
      WITH picked AS (
        SELECT i.product_id, 1.0::float8 AS hybrid_score
        FROM atlas.product_search_index i
        ${whereSql}
        ORDER BY i.fresh_in_stock DESC, i.store_count DESC, i.min_price_paise ASC NULLS LAST
        LIMIT ${limit}
      )
    `;
  } else {
    const lexParamIdx = pIdx++;
    params.push(lexicalQuery || interpreted.raw || '');
    const catParamIdx = pIdx++;
    params.push(effectiveCategory || '');

    // Fast GIN-indexed strict FTS prong + OR-token FTS prong (for conversational/long queries)
    // + composite-indexed category prong + bounded vector tail if needed
    const ftsProng = `
      SELECT i.product_id,
             (0.55 + (CASE WHEN i.category = $${catParamIdx} THEN 0.25 ELSE 0 END)
              + (CASE WHEN i.fresh_in_stock THEN 0.10 ELSE 0 END)
              + ts_rank_cd(i.search_tsv, plainto_tsquery('english', $${lexParamIdx})) * 0.45) AS hybrid_score
      FROM atlas.product_search_index i
      ${whereAnd} i.search_tsv @@ plainto_tsquery('english', $${lexParamIdx})
      ORDER BY hybrid_score DESC, i.store_count DESC, i.min_price_paise ASC NULLS LAST
      LIMIT ${Math.ceil(limit * 0.65)}
    `;
    const orTsquery = buildSafeOrTsquery(lexicalQuery || interpreted.corrected || interpreted.raw);
    const orFtsExpr = orTsquery
      ? (() => {
          const orParamIdx = pIdx++;
          params.push(orTsquery);
          return `
            UNION ALL
            (
              SELECT i.product_id,
                     (0.32 + (CASE WHEN i.category = $${catParamIdx} THEN 0.20 ELSE 0 END)
                      + (CASE WHEN i.fresh_in_stock THEN 0.08 ELSE 0 END)
                      + ts_rank_cd(i.search_tsv, to_tsquery('english', $${orParamIdx})) * 0.45)::float8 AS hybrid_score
              FROM atlas.product_search_index i
              ${whereAnd} i.search_tsv @@ to_tsquery('english', $${orParamIdx})
              ORDER BY hybrid_score DESC, i.store_count DESC, i.min_price_paise ASC NULLS LAST
              LIMIT ${Math.ceil(limit * 0.6)}
            )
          `;
        })()
      : '';
    const catProng = `
      SELECT i.product_id,
             ((CASE WHEN i.category = $${catParamIdx} THEN 0.25 ELSE 0 END)
              + (CASE WHEN i.fresh_in_stock THEN 0.10 ELSE 0 END))::float8 AS hybrid_score
      FROM atlas.product_search_index i
      ${effectiveCategory ? (conditions.length ? `${whereSql} AND i.category = $${catParamIdx}` : `WHERE i.category = $${catParamIdx}`) : whereSql}
      ORDER BY ${interpreted.maxPaise != null || interpreted.rankingMode === 'cheapest' ? 'i.min_price_paise ASC NULLS LAST,' : ''} i.store_count DESC, i.fresh_in_stock DESC
      LIMIT ${Math.ceil(limit * 0.5)}
    `;
    const vecExpr = caps.vector
      ? (() => {
          const vecParamIdx = pIdx++;
          params.push(toPgVector(qVec));
          return `
            UNION ALL
            (
              SELECT i.product_id,
                     ((1.0 - (i.embedding <=> $${vecParamIdx}::vector)) * 0.30)::float8 AS hybrid_score
              FROM atlas.product_search_index i
              ${whereSql}
              ORDER BY i.embedding <=> $${vecParamIdx}::vector ASC
              LIMIT 40
            )
          `;
        })()
      : '';

    pickedCteSql = `
      WITH combined AS (
        (${ftsProng})
        ${orFtsExpr}
        UNION ALL
        (${catProng})
        ${vecExpr}
      ),
      picked AS (
        SELECT DISTINCT ON (product_id) product_id, hybrid_score
        FROM combined
        ORDER BY product_id, hybrid_score DESC
        LIMIT ${limit}
      )
    `;
  }

  const cutoffIdx = pIdx++;
  params.push(obsCutoff);

  // Single PostgreSQL roundtrip returning BOTH candidate products AND ONLY their offers
  const unifiedSql = `
    ${pickedCteSql}
    SELECT 'p' AS row_kind, p.id AS row_id, p.data::jsonb AS data
    FROM picked
    JOIN atlas.products p ON p.id = picked.product_id
    UNION ALL
    SELECT 'o' AS row_kind, o.product_id AS row_id, o.data::jsonb AS data
    FROM atlas.current_offers c
    JOIN atlas.observations o ON o.id = c.observation_id
    JOIN atlas.listings l ON l.id = c.listing_id
    JOIN atlas.provider_state s ON s.store = l.store
    WHERE l.match_state = 'accepted' AND s.paused = 0
      AND o.product_id IN (SELECT product_id FROM picked)
    UNION ALL
    SELECT 'o' AS row_kind, x.product_id AS row_id, x.data::jsonb AS data
    FROM (
      SELECT DISTINCT ON (o.listing_id) o.product_id, o.data
      FROM atlas.observations o
      JOIN atlas.listings l ON l.id = o.listing_id
      JOIN atlas.provider_state s ON s.store = l.store
      WHERE l.match_state = 'accepted' AND s.paused = 0
        AND o.product_id IN (SELECT product_id FROM picked)
        AND o.observed_at > $${cutoffIdx}
        AND coalesce(o.data->>'source','') NOT IN ('wayback','keepa')
        AND o.observed_at >= coalesce(l.last_success, 0)
        AND NOT EXISTS(SELECT 1 FROM atlas.current_offers c WHERE c.listing_id = o.listing_id)
      ORDER BY o.listing_id, o.observed_at DESC
    ) x WHERE (x.data->>'stock')::boolean AND (x.data->>'itemPrice')::bigint > 0
  `;

  const unifiedRows = (await db.query(unifiedSql, params)).rows as {
    row_kind: 'p' | 'o';
    row_id: string;
    data: Product | Offer;
  }[];

  const products: Product[] = [];
  const rawOffers: Offer[] = [];
  for (const r of unifiedRows) {
    if (r.row_kind === 'p') products.push(normalizeProductRow(r.data as Product));
    else rawOffers.push(r.data as Offer);
  }

  if (products.length > 0) {
    hasIndexPopulated = true;
  } else if (hasIndexPopulated === null) {
    const idxCheck = await db
      .query('SELECT 1 FROM atlas.product_search_index LIMIT 1')
      .catch(() => ({
        rows: [],
      }));
    hasIndexPopulated = idxCheck.rows.length > 0;
    if (!hasIndexPopulated) return { products: [], offers: [], indexed: false };
  }

  return {
    products,
    offers: hydrateOfferPolicies(rawOffers, now),
    indexed: true,
  };
}

export async function autocompleteCatalogServer(
  query: string,
  limit = 8,
): Promise<{
  query: string;
  interpreted: InterpretedQuery;
  suggestions: AutoSuggestion[];
  timingMs: number;
  cached: boolean;
  mode: 'live' | 'demo';
}> {
  const t0 = performance.now();
  const isLive = process.env.APP_MODE === 'live';
  const interpreted = interpretQuery(query);
  const key = `${isLive ? 'live' : 'demo'}:${interpreted.normalized}:${limit}`;
  const hit = autoCache.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    return {
      query,
      interpreted: hit.value.interpreted,
      suggestions: hit.value.suggestions,
      timingMs: Math.round((performance.now() - t0) * 10) / 10,
      cached: true,
      mode: isLive ? 'live' : 'demo',
    };
  }

  let suggestions: AutoSuggestion[] = [];
  if (!isLive) {
    const res = await searchCatalogServer({ query, limit });
    const minMap = new Map<string, number>();
    for (const o of res.offers) {
      if (!o.stock || !o.displayAllowed) continue;
      const prev = minMap.get(o.productId);
      if (prev === undefined || o.itemPrice < prev) minMap.set(o.productId, o.itemPrice);
    }
    suggestions = res.products.slice(0, limit).map((p) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      brand: p.brand,
      category: p.category,
      minPaise: minMap.get(p.id) ?? null,
    }));
  } else {
    const db = postgres();
    const lex =
      [
        ...interpreted.residualTokens,
        ...(interpreted.brand ? [interpreted.brand] : []),
        ...(interpreted.productType ? [interpreted.productType.replace(/-/g, ' ')] : []),
      ]
        .join(' ')
        .trim() ||
      interpreted.corrected ||
      interpreted.raw;

    const orLex = buildSafeOrTsquery(lex);
    const sql = lex
      ? orLex
        ? `SELECT p.id, p.data->>'slug' AS slug, p.data->>'name' AS name, p.data->>'brand' AS brand,
                  i.category, i.min_price_paise AS min_paise
           FROM atlas.product_search_index i
           JOIN atlas.products p ON p.id = i.product_id
           WHERE i.search_tsv @@ plainto_tsquery('english', $1)
              OR i.search_tsv @@ to_tsquery('english', $4)
              OR ($2 <> '' AND i.category = $2)
           ORDER BY (CASE WHEN i.search_tsv @@ plainto_tsquery('english', $1) THEN 2
                          WHEN i.search_tsv @@ to_tsquery('english', $4) THEN 1 ELSE 0 END) DESC,
                    ts_rank_cd(i.search_tsv, to_tsquery('english', $4)) DESC,
                    i.fresh_in_stock DESC, i.store_count DESC, i.min_price_paise ASC NULLS LAST
           LIMIT $3`
        : `SELECT p.id, p.data->>'slug' AS slug, p.data->>'name' AS name, p.data->>'brand' AS brand,
                  i.category, i.min_price_paise AS min_paise
           FROM atlas.product_search_index i
           JOIN atlas.products p ON p.id = i.product_id
           WHERE i.search_tsv @@ plainto_tsquery('english', $1)
              OR ($2 <> '' AND i.category = $2)
           ORDER BY (CASE WHEN i.search_tsv @@ plainto_tsquery('english', $1) THEN 1 ELSE 0 END) DESC,
                    i.fresh_in_stock DESC, i.store_count DESC, i.min_price_paise ASC NULLS LAST
           LIMIT $3`
      : `SELECT p.id, p.data->>'slug' AS slug, p.data->>'name' AS name, p.data->>'brand' AS brand,
                i.category, i.min_price_paise AS min_paise
         FROM atlas.product_search_index i
         JOIN atlas.products p ON p.id = i.product_id
         ORDER BY i.fresh_in_stock DESC, i.store_count DESC
         LIMIT $1`;
    const rows = (
      await db.query(
        sql,
        lex
          ? orLex
            ? [lex, interpreted.productType || '', limit, orLex]
            : [lex, interpreted.productType || '', limit]
          : [limit],
      )
    ).rows as {
      id: string;
      slug: string;
      name: string;
      brand: string;
      category: string;
      min_paise: string | number | null;
    }[];
    suggestions = rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name,
      brand: r.brand,
      category: r.category,
      minPaise: r.min_paise != null ? Number(r.min_paise) : null,
    }));
  }

  if (autoCache.size >= 512) {
    const oldest = autoCache.keys().next().value;
    if (oldest) autoCache.delete(oldest);
  }
  autoCache.set(key, { value: { suggestions, interpreted }, expiresAt: Date.now() + CACHE_TTL_MS });

  return {
    query,
    interpreted,
    suggestions,
    timingMs: Math.round((performance.now() - t0) * 10) / 10,
    cached: false,
    mode: isLive ? 'live' : 'demo',
  };
}

export type ServerSearchResult = {
  products: Product[];
  total: number;
  /** Length of the first list, the one the pages count through. */
  exactTotal: number;
  offers: Offer[];
  nextCursor: number | null;
  intent: SearchDecision['intent'];
  decision: {
    tier: SearchDecision['tier'];
    interpreted: InterpretedQuery;
    groups: {
      id: SearchDecision['groups'][number]['id'];
      label: string;
      description: string;
      query?: string;
      productIds: string[];
      badges: Record<string, string>;
      subGroups: Record<string, string>;
      reasons: Record<string, string[]>;
    }[];
    topPicks: {
      slot: string;
      label: string;
      productId: string;
      reason: string;
      paise: number;
      store: string;
    }[];
    budgetExplorer: SearchDecision['budgetExplorer'];
    cheaperEquivalents: {
      product: Product;
      paise: number;
      store: string;
      savingsPaise: number;
      note: string;
    }[];
    disambiguation: SearchDecision['disambiguation'];
    impossibleSpec: SearchDecision['impossibleSpec'];
    dimension: SearchDecision['dimension'];
    canWatchSearch: boolean;
    watchQuery: string;
    relaxedDiscoveryQuery: string;
  };
  /** Each count is the number of results that choosing this filter would show. */
  facets: { categories: { id: string; count: number }[] } & ResultFacets;
  freshnessSummary: {
    freshCount: number;
    datedCount: number;
    totalOffers: number;
  };
  timingMs: number;
  cached: boolean;
  mode: 'live' | 'demo';
};

export type SearchServerParams = {
  query: string;
  category?: string;
  brand?: string;
  store?: string;
  sort?: string;
  maxPaiseOverride?: number | null;
  unitOverride?: DimUnit;
  mustFit?: boolean;
  budgetBasis?: 'item' | 'delivered';
  cursor?: number;
  limit?: number;
  includeInternational?: boolean;
  phoneType?: PhoneType;
};

/**
 * "4 by 6" alone can be a table in feet or a photo frame in inches. Instead of an empty page,
 * show the best measured few of each kind, under a heading that says which kind it is.
 */
async function choiceGroups(
  decision: SearchDecision,
  catalog: { products: Product[]; offers: Offer[] } | null,
) {
  const answers = await Promise.all(
    (decision.disambiguation?.chips ?? []).map(async (chip) => {
      const from =
        catalog ?? (await queryIndexedCandidates(interpretQuery(chip.query), { limit: 80 }));
      const answer = resolveSearchDecision({
        products: from.products,
        offers: from.offers,
        rawQuery: chip.query,
      });
      const items = answer.groups
        .filter((g) => g.id === 'exact' || g.id === 'near_spec')
        .flatMap((g) => g.items)
        .filter(({ p }) => {
          const own = extractProductDimensions(p);
          return Boolean(
            answer.dimension &&
            own &&
            compareDimensions(answer.dimension, own).maxAxisDeltaRatio <= 0.35,
          );
        })
        .slice(0, 4);
      return { chip, items, offers: from.offers };
    }),
  );
  const found = answers.filter((a) => a.items.length);
  return {
    groups: found.map(({ chip, items }): SearchDecision['groups'][number] => ({
      id: 'alternative_types',
      label: chip.label,
      description: chip.reason,
      query: chip.query,
      items,
    })),
    offers: catalog ? [] : found.flatMap((a) => a.offers),
  };
}

/** Counts for alternatives (nothing matched exactly): plain products per store and brand. */
function alternativeFacets(
  shown: Product[],
  items: SearchDecision['groups'][number]['items'],
  offers: Offer[],
): ResultFacets {
  const count = (names: (string | undefined)[][]) => {
    const held = new Map<string, { name: string; count: number }>();
    for (const list of names)
      for (const name of new Set(list)) {
        if (!name) continue;
        const entry = held.get(name.toLowerCase());
        if (entry) entry.count++;
        else held.set(name.toLowerCase(), { name, count: 1 });
      }
    return [...held.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  };
  const at = new Map<string, string[]>();
  for (const o of offers)
    if (o.displayAllowed) at.set(o.productId, [...(at.get(o.productId) ?? []), o.store]);
  const priced = new Map(items.map((i) => [i.p.id, i.price?.paise]));
  return {
    allStores: shown.length,
    stores: count(shown.map((p) => [...(at.get(p.id) ?? []), p.attributes?.Retailer])),
    allBrands: shown.length,
    brands: count(shown.map((p) => [p.brand?.trim()])),
    prices: [...priced.values()]
      .filter((v): v is number => v != null)
      .sort((a, b) => a - b),
  };
}

/** Every listing of the same model, also those a ranked search would leave out. */
export async function versionsOf(product: Product): Promise<{ products: Product[]; offers: Offer[] }> {
  const key = modelKey(product);
  if (!key) return { products: [], offers: [] };
  const from =
    process.env.APP_MODE === 'live'
      ? await queryIndexedCandidates(interpretQuery(modelQuestion(product)), {
          category: product.category,
          limit: 320,
        })
      : { products: await demoDb.catalog(), offers: await demoDb.offers() };
  const products = from.products.filter((p) => p.category === product.category && modelKey(p) === key);
  const ids = new Set(products.map((p) => p.id));
  return { products, offers: from.offers.filter((o) => ids.has(o.productId)) };
}

export async function searchCatalogServer(params: SearchServerParams): Promise<ServerSearchResult> {
  const t0 = performance.now();
  const isLive = process.env.APP_MODE === 'live';
  const cursor = Math.max(0, params.cursor ?? 0);
  const limit = Math.min(48, Math.max(1, params.limit ?? 24));
  const interpreted = interpretQuery(params.query, {
    unitOverride: params.unitOverride,
    budgetBasis: params.budgetBasis,
  });

  const cacheKey = JSON.stringify({
    q: interpreted.normalized,
    c: params.category || '',
    b: params.brand || '',
    s: params.store || 'all',
    so: params.sort || 'recommended',
    mp: params.maxPaiseOverride === undefined ? 'u' : params.maxPaiseOverride,
    uo: params.unitOverride || '',
    mf: Boolean(params.mustFit),
    bb: params.budgetBasis || 'item',
    cur: cursor,
    lim: limit,
    intl: Boolean(params.includeInternational),
    pt: params.phoneType || '',
    live: isLive,
  });

  const hit = searchCache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) {
    return { ...hit.value, cached: true, timingMs: Math.round((performance.now() - t0) * 10) / 10 };
  }

  let candidateProducts: Product[] = [];
  let candidateOffers: Offer[] = [];

  if (isLive) {
    const narrowed = Boolean(params.brand || (params.store && params.store !== 'all'));
    const [indexed, wide] = await Promise.all([
      queryIndexedCandidates(interpreted, {
        category: params.category,
        brand: params.brand,
        store: params.store,
        limit: 320,
      }),
      // With a store or brand chosen, the other chips still need everything they would show.
      narrowed
        ? queryIndexedCandidates(interpreted, { category: params.category, limit: 320 })
        : null,
    ]);
    if (indexed.indexed && indexed.products.length > 0) {
      const once = <T extends { id: string }>(rows: T[]) => [
        ...new Map(rows.map((row) => [row.id, row])).values(),
      ];
      candidateProducts = once([...indexed.products, ...(wide?.products ?? [])]);
      candidateOffers = once([...indexed.offers, ...(wide?.offers ?? [])]);
    } else {
      // Fallback to bounded catalog scan only when search index is empty or returned 0 candidates
      const all = await wholeCatalog();
      candidateProducts = all.products;
      candidateOffers = all.offers;
    }
  } else {
    const [prods, offs] = await Promise.all([demoDb.catalog(), demoDb.offers()]);
    candidateProducts = prods;
    candidateOffers = offs;
  }

  // On a shelf only what belongs there: a microphone once saved under "phones" is no phone.
  if (params.category && params.category !== 'other') {
    const shelf = params.category as Category;
    candidateProducts = candidateProducts.filter((p) => hasPositiveCategoryEvidence(p, shelf));
  }

  if (!params.includeInternational) {
    candidateProducts = candidateProducts.filter(
      (p) =>
        !p.attributes?.['Source currency'] &&
        !retailers[p.attributes?.Retailer as Store]?.international,
    );
  }

  const decision = resolveSearchDecision({
    products: candidateProducts,
    offers: candidateOffers,
    rawQuery: params.query,
    category: params.category,
    brand: params.brand,
    store: params.store,
    sort: params.sort,
    maxPaiseOverride: params.maxPaiseOverride,
    unitOverride: params.unitOverride,
    mustFit: params.mustFit,
    budgetBasis: params.budgetBasis,
    withFacets: true,
    phoneType: params.phoneType,
  });
  if (!decision.groups.length && decision.disambiguation?.blockExactOnAmbiguity) {
    const choices = await choiceGroups(
      decision,
      isLive ? null : { products: candidateProducts, offers: candidateOffers },
    );
    decision.groups = choices.groups;
    const known = new Set(candidateOffers.map((o) => o.id));
    candidateOffers = [...candidateOffers, ...choices.offers.filter((o) => !known.has(o.id))];
  }

  const allItems = decision.groups.flatMap((g) => g.items);

  const uniqueOrdered: Product[] = [];
  const seenP = new Set<string>();
  for (const item of allItems) {
    if (!seenP.has(item.p.id)) {
      seenP.add(item.p.id);
      uniqueOrdered.push(item.p);
    }
  }

  const basePage = uniqueOrdered.slice(cursor, cursor + limit);
  const baseIds = new Set(basePage.map((p) => p.id));
  const extraGroupProducts =
    cursor === 0 && decision.groups.length > 1
      ? decision.groups
          .slice(1)
          .flatMap((g) => g.items.slice(0, 4).map((i) => i.p))
          .filter((p) => !baseIds.has(p.id))
      : [];
  const pageProducts = [...basePage, ...extraGroupProducts];
  const pageIds = new Set(pageProducts.map((p) => p.id));
  // A pick can sit on a later page; its card needs the product and its offers here.
  for (const { product } of cursor === 0 ? decision.topPicks : [])
    if (!pageIds.has(product.id)) {
      pageIds.add(product.id);
      pageProducts.push(product);
    }
  const scopedOffers = candidateOffers.filter((o) => pageIds.has(o.productId));

  const catCounts = new Map<string, number>();
  let freshCount = 0;
  let datedCount = 0;
  for (const item of allItems) {
    catCounts.set(item.p.category, (catCounts.get(item.p.category) || 0) + 1);
    if (item.price?.fresh) freshCount++;
    else if (item.price) datedCount++;
  }

  const result: ServerSearchResult = {
    products: pageProducts,
    total: uniqueOrdered.length,
    exactTotal: decision.tier === 'exact' ? (decision.groups[0]?.items.length ?? 0) : 0,
    offers: scopedOffers,
    nextCursor: uniqueOrdered.length > cursor + limit ? cursor + limit : null,
    intent: decision.intent,
    decision: {
      tier: decision.tier,
      interpreted: decision.interpreted,
      groups: decision.groups.map((g) => ({
        id: g.id,
        label: g.label,
        description: g.description,
        ...(g.query ? { query: g.query } : {}),
        productIds: g.items.map((r) => r.p.id),
        badges: Object.fromEntries(g.items.filter((r) => r.badge).map((r) => [r.p.id, r.badge!])),
        subGroups: Object.fromEntries(
          g.items.filter((r) => r.subGroup).map((r) => [r.p.id, r.subGroup!]),
        ),
        reasons: Object.fromEntries(g.items.map((r) => [r.p.id, r.reasons])),
      })),
      topPicks: decision.topPicks.map((t) => ({
        slot: t.slot,
        label: t.label,
        productId: t.product.id,
        reason: t.reason,
        paise: t.price.paise,
        store: t.price.store,
      })),
      budgetExplorer: decision.budgetExplorer,
      cheaperEquivalents: decision.cheaperEquivalents,
      disambiguation: decision.disambiguation
        ? {
            heading: decision.disambiguation.heading,
            note: decision.disambiguation.note,
            chips: decision.disambiguation.chips,
            excludePatterns: [],
            blockExactOnAmbiguity: decision.disambiguation.blockExactOnAmbiguity,
          }
        : null,
      impossibleSpec: decision.impossibleSpec,
      dimension: decision.dimension,
      canWatchSearch: decision.canWatchSearch,
      watchQuery: decision.watchQuery,
      relaxedDiscoveryQuery: decision.relaxedDiscoveryQuery,
    },
    facets: {
      categories: [...catCounts.entries()]
        .map(([id, count]) => ({ id, count }))
        .sort((a, b) => b.count - a.count),
      ...(decision.facets ?? alternativeFacets(uniqueOrdered, allItems, candidateOffers)),
    },
    freshnessSummary: {
      freshCount,
      datedCount,
      totalOffers: scopedOffers.length,
    },
    timingMs: Math.round((performance.now() - t0) * 10) / 10,
    cached: false,
    mode: isLive ? 'live' : 'demo',
  };

  if (searchCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = searchCache.keys().next().value;
    if (oldest) searchCache.delete(oldest);
  }
  // The recorded copy cannot change while it is open, so its answers may stay.
  const keep = process.env.ATLAS_RECORDED && !isLive ? 12 * 3600_000 : CACHE_TTL_MS;
  searchCache.set(cacheKey, { value: result, expiresAt: Date.now() + keep });
  return result;
}
