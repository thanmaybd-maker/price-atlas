// Runnable Release Gate Audit Script for Price Atlas 2.0.
// Queries live Postgres (when APP_MODE=live) and evaluates professor searches,
// catalog coverage targets, multi-store overlap, and payload/latency budgets.
import 'dotenv/config';
import { postgres, catalog, offers } from '../packages/database/postgres';
import { resolveSearchDecision } from '../packages/domain/relaxation';

const PROFESSOR_QUERIES = [
  'Sony mobiles under ₹2,000',
  'Rack server',
  'AI server',
  '128 GB RAM, 64 GB storage laptop',
  '128 GB RAM, 64 GB storage phone',
  '128 GB RAM, 120, 64 GB storage',
  '4 by 6',
  'Table 4 by 6',
  'Phones under ₹2,000',
  'Cheapest and best phone',
];

async function main() {
  if (process.env.APP_MODE !== 'live') {
    console.log(JSON.stringify({ event: 'audit_skipped', reason: 'APP_MODE is not live' }));
    return;
  }

  const db = postgres();
  try {
    const now = Date.now();
    const [offerStats, multiStore, phonesUnder2k, rackServers, tablesWithDims, retailCounts] =
      await Promise.all([
        db.query(
          `SELECT count(*)::int AS total_offers,
                  count(*) FILTER (WHERE (o.data->>'validUntil')::bigint > $1 AND (o.data->>'stock')::boolean AND (o.data->>'displayAllowed')::boolean)::int AS fresh_in_stock
           FROM atlas.current_offers c
           JOIN atlas.observations o ON o.id = c.observation_id`,
          [now],
        ),
        db.query(
          `SELECT count(*)::int AS multi_store_variants
           FROM (
             SELECT product_id
             FROM atlas.listings
             WHERE match_state = 'accepted'
             GROUP BY product_id
             HAVING count(DISTINCT store) >= 2
           ) t`,
        ),
        db.query(
          `SELECT count(DISTINCT p.id)::int AS phones_under_2k
           FROM atlas.products p
           JOIN atlas.observations o ON o.product_id = p.id
           JOIN atlas.current_offers c ON c.observation_id = o.id
           WHERE p.data->>'category' = 'phones'
             AND (o.data->>'stock')::boolean
             AND (o.data->>'itemPrice')::bigint > 0
             AND (o.data->>'itemPrice')::bigint <= 200000`,
        ),
        db.query(
          `SELECT count(*)::int AS rack_servers
           FROM atlas.products
           WHERE data->>'category' = 'computers'
             AND data->>'name' ~* '\\m(rack server|poweredge r|proliant dl|thinksystem sr)\\M'`,
        ),
        db.query(
          `SELECT count(*)::int AS furniture_with_dims
           FROM atlas.products
           WHERE data->>'category' = 'furniture'
             AND (
               data->>'name' ~* '\\d+(\\.\\d+)?\\s*(ft|feet|in|inch|cm|mm|x|×|by)'
               OR coalesce(data->'attributes'->>'Product Dimensions', data->'attributes'->>'Dimensions', data->'attributes'->>'Assembled Dimensions', '') <> ''
             )`,
        ),
        db.query(
          `SELECT count(DISTINCT store)::int AS active_retailers
           FROM atlas.listings
           WHERE match_state = 'accepted'`,
        ),
      ]);

    const [prods, offs] = await Promise.all([catalog(), offers()]);
    const timings: {
      query: string;
      ms: number;
      tier: string;
      primaryCount: number;
      topTitles: string[];
    }[] = [];

    for (const q of PROFESSOR_QUERIES) {
      const t0 = performance.now();
      const d = resolveSearchDecision({ products: prods, offers: offs, rawQuery: q, now });
      const ms = Math.round((performance.now() - t0) * 10) / 10;
      timings.push({
        query: q,
        ms,
        tier: d.tier,
        primaryCount: d.groups[0]?.items.length || 0,
        topTitles: (d.groups[0]?.items || [])
          .slice(0, 3)
          .map((i) => `[${i.p.category}] ${i.p.name.slice(0, 70)}`),
      });
    }

    const sortedMs = [...timings.map((t) => t.ms)].sort((a, b) => a - b);
    const p95Ms = sortedMs[Math.min(sortedMs.length - 1, Math.floor(sortedMs.length * 0.95))];

    console.log(
      JSON.stringify(
        {
          event: 'release_gate_audit',
          measuredAt: new Date(now).toISOString(),
          metrics: {
            catalogProducts: prods.length,
            offerRecords: offs.length,
            freshDisplayableInStockOffers: offerStats.rows[0]?.fresh_in_stock ?? 0,
            multiStoreVariants: multiStore.rows[0]?.multi_store_variants ?? 0,
            phonesUnder2k: phonesUnder2k.rows[0]?.phones_under_2k ?? 0,
            rackServers: rackServers.rows[0]?.rack_servers ?? 0,
            furnitureWithDims: tablesWithDims.rows[0]?.furniture_with_dims ?? 0,
            activeRetailers: retailCounts.rows[0]?.active_retailers ?? 0,
            localDecisionP95Ms: p95Ms,
          },
          professorQueries: timings,
        },
        null,
        2,
      ),
    );
  } finally {
    await db.end();
  }
}

void main();
