// Safe priority offer refresh within existing free-first budgets.
// Prioritizes watched products, phones, laptops, computers, furniture, and multi-store listings.
import 'dotenv/config';
import { postgres } from '../packages/database/postgres';
import { runCollectionJob } from '../packages/jobs/index';
import { observationKey } from '../packages/providers/scraper';

async function main() {
  if (process.env.APP_MODE !== 'live') {
    console.log(JSON.stringify({ event: 'refresh_skipped', reason: 'APP_MODE is not live' }));
    return;
  }
  const limit = Math.min(80, Math.max(1, Number(process.argv[2] || 30)));
  const db = postgres();
  const runKey = `priority-${Math.floor(Date.now() / 60000)}`;
  const now = Date.now();
  try {
    await db.query(
      "INSERT INTO atlas.runs(id,started_at,status) VALUES($1,$2,'scheduled') ON CONFLICT DO NOTHING",
      [runKey, now],
    );
    const listings = (
      await db.query(
        `SELECT l.id, l.url, l.store
         FROM atlas.listings l
         JOIN atlas.products p ON p.id = l.product_id
         JOIN atlas.provider_state s ON s.store = l.store
         LEFT JOIN atlas.current_offers c ON c.listing_id = l.id
         LEFT JOIN atlas.observations o ON o.id = c.observation_id
         WHERE l.match_state = 'accepted'
           AND s.paused = 0
           AND l.failures < 3
           AND (o.id IS NULL OR (o.data->>'validUntil')::bigint <= $1)
           AND p.data->>'category' IN ('phones','laptops','computers','furniture','audio','monitors')
         ORDER BY
           EXISTS(SELECT 1 FROM atlas.rules r WHERE r.product_id = p.id AND (r.data->>'enabled')::boolean) DESC,
           (l.store IN ('Nykaa','Reliance Digital','Croma','Amazon','Flipkart')) DESC,
           l.failures ASC,
           l.next_check ASC
         LIMIT $2`,
        [now, limit],
      )
    ).rows as { id: string; url: string; store: string }[];

    let ok = 0;
    let failed = 0;
    for (const l of listings) {
      const jobId = observationKey(l.id, runKey);
      await db.query(
        "INSERT INTO atlas.jobs VALUES($1,'collect',$2,'pending',$3,NULL,0,NULL,$3) ON CONFLICT DO NOTHING",
        [jobId, { listingId: l.id, url: l.url, runKey }, now],
      );
      try {
        await runCollectionJob(jobId);
        const st = (await db.query('SELECT state FROM atlas.jobs WHERE id=$1', [jobId])).rows[0]
          ?.state;
        if (st === 'complete') ok++;
        else failed++;
      } catch {
        failed++;
      }
    }
    console.log(
      JSON.stringify({
        event: 'priority_refresh_complete',
        attempted: listings.length,
        ok,
        failed,
      }),
    );
  } finally {
    await db.end();
  }
}

void main();
