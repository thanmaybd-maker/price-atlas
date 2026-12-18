// Reindex all live Postgres products into atlas.product_search_index (FTS + trigram + specs + semantic vector).
import 'dotenv/config';
import { postgres } from '../packages/database/postgres';
import { syncProductSearchIndex } from '../packages/database/hybrid-search';

async function main() {
  if (process.env.APP_MODE !== 'live') {
    console.log(JSON.stringify({ event: 'reindex_skipped', reason: 'APP_MODE is not live' }));
    return;
  }
  const db = postgres();
  try {
    const t0 = Date.now();
    const ids = (await db.query('SELECT id FROM atlas.products ORDER BY created_at DESC')).rows.map(
      (r) => r.id as string,
    );
    let totalSynced = 0;
    const batchSize = 250;
    for (let i = 0; i < ids.length; i += batchSize) {
      const batch = ids.slice(i, i + batchSize);
      totalSynced += await syncProductSearchIndex(batch);
    }
    console.log(
      JSON.stringify({
        event: 'reindex_complete',
        products: ids.length,
        synced: totalSynced,
        durationMs: Date.now() - t0,
      }),
    );
  } finally {
    await db.end();
  }
}

void main();
