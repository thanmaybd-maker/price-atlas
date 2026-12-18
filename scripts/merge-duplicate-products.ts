// Safe cross-store duplicate merger for existing live Postgres products.
// Dry-run by default; pass `--apply` to reassign listings and remove orphaned empty products.
import 'dotenv/config';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { postgres, tx } from '../packages/database/postgres';
import { matchCrossStoreProduct } from '../packages/matching/entity-resolution';
import type { Product } from '../packages/domain/index';

function csvEscape(v: string): string {
  return `"${String(v).replace(/"/g, '""')}"`;
}

async function measureMultiStore(client: { query: (sql: string) => Promise<{ rows: any[] }> }) {
  const res = await client.query(`
    SELECT count(*)::int AS total_products,
           count(*) FILTER (WHERE stores >= 2)::int AS multi_store_products,
           round(100.0 * count(*) FILTER (WHERE stores >= 2) / GREATEST(1, count(*)), 1) AS pct_multi_store
    FROM (
      SELECT product_id, count(DISTINCT store) AS stores
      FROM atlas.listings
      WHERE match_state = 'accepted'
      GROUP BY product_id
    ) t
  `);
  return res.rows[0];
}

async function main() {
  if (process.env.APP_MODE !== 'live') {
    console.log(JSON.stringify({ event: 'merge_skipped', reason: 'APP_MODE is not live' }));
    return;
  }
  const apply = process.argv.includes('--apply');
  const backupVerified = process.argv.includes('--backup-verified');
  if (apply && !backupVerified) {
    console.error(
      JSON.stringify({
        event: 'merge_refused',
        reason:
          'Refusing --apply without --backup-verified. Run dry-run first, back up Postgres, then pass --apply --backup-verified.',
      }),
    );
    process.exitCode = 1;
    return;
  }

  const pool = postgres();
  try {
    const before = await measureMultiStore(pool);

    const rows = (
      await pool.query(`
        SELECT p.id, p.data, array_agg(DISTINCT l.store) AS stores
        FROM atlas.products p
        JOIN atlas.listings l ON l.product_id = p.id AND l.match_state = 'accepted'
        GROUP BY p.id
        ORDER BY p.created_at ASC
      `)
    ).rows as { id: string; data: Product; stores: string[] }[];

    const targets: { id: string; data: Product; stores: Set<string> }[] = [];
    const pairs: {
      status: 'MERGE' | 'SKIPPED_AMBIGUOUS';
      targetId: string;
      targetName: string;
      targetStores: string;
      duplicateId: string;
      duplicateName: string;
      duplicateStores: string;
      reason: string;
      confidence: string;
    }[] = [];

    for (const row of rows) {
      const candidate = {
        title: row.data.name,
        category: row.data.category,
        attributes: row.data.attributes || {},
      };
      const matches: {
        target: (typeof targets)[number];
        reason: string;
        confidence: string;
        unverifiedFields: string[];
      }[] = [];
      const probableOnly: {
        target: (typeof targets)[number];
        reason: string;
        unverifiedFields: string[];
      }[] = [];
      for (const t of targets) {
        if (row.stores.some((s) => t.stores.has(s))) continue;
        const m = matchCrossStoreProduct(t.data, candidate);
        if (m.matched) {
          if (m.confidence === 'exact') {
            matches.push({
              target: t,
              reason: m.reason,
              confidence: m.confidence,
              unverifiedFields: m.unverifiedFields,
            });
          } else {
            probableOnly.push({
              target: t,
              reason: m.reason,
              unverifiedFields: m.unverifiedFields,
            });
          }
        }
      }

      if (matches.length === 1) {
        const winner = matches[0];
        pairs.push({
          status: 'MERGE',
          targetId: winner.target.id,
          targetName: winner.target.data.name,
          targetStores: [...winner.target.stores].join('|'),
          duplicateId: row.id,
          duplicateName: row.data.name,
          duplicateStores: row.stores.join('|'),
          reason: winner.reason,
          confidence: winner.confidence,
        });
        for (const s of row.stores) winner.target.stores.add(s);
      } else {
        if (probableOnly.length === 1 && apply) {
          const prob = probableOnly[0];
          await pool
            .query(
              'INSERT INTO atlas.probable_matches(id, canonical_product_id, candidate_product_id, unverified_fields, reason, created_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(canonical_product_id, candidate_product_id) DO NOTHING',
              [
                `${prob.target.id}::${row.id}`,
                prob.target.id,
                row.id,
                JSON.stringify(prob.unverifiedFields),
                prob.reason,
                Date.now(),
              ],
            )
            .catch(() => 0);
        }
        if (matches.length > 1) {
          pairs.push({
            status: 'SKIPPED_AMBIGUOUS',
            targetId: matches.map((m) => m.target.id).join(';'),
            targetName: matches.map((m) => m.target.data.name).join('; '),
            targetStores: matches.map((m) => [...m.target.stores].join('+')).join(';'),
            duplicateId: row.id,
            duplicateName: row.data.name,
            duplicateStores: row.stores.join('|'),
            reason: `Ambiguous: matched ${matches.length} canonical targets`,
            confidence: 'none',
          });
        }
        targets.push({ id: row.id, data: row.data, stores: new Set(row.stores) });
      }
    }

    const mergePairs = pairs.filter((p) => p.status === 'MERGE');
    const csvDir = join(process.cwd(), 'data');
    await mkdir(csvDir, { recursive: true });
    const csvPath = join(csvDir, `merge-dry-run-${Date.now()}.csv`);
    const csvHeader =
      'status,target_id,target_name,target_stores,duplicate_id,duplicate_name,duplicate_stores,confidence,reason';
    const csvLines = pairs.map((p) =>
      [
        p.status,
        p.targetId,
        p.targetName,
        p.targetStores,
        p.duplicateId,
        p.duplicateName,
        p.duplicateStores,
        p.confidence,
        p.reason,
      ]
        .map(csvEscape)
        .join(','),
    );
    await writeFile(csvPath, [csvHeader, ...csvLines].join('\n'), 'utf8');

    if (apply && mergePairs.length) {
      await tx(async (c) => {
        for (const pair of mergePairs) {
          await c.query('UPDATE atlas.listings SET product_id=$1 WHERE product_id=$2', [
            pair.targetId,
            pair.duplicateId,
          ]);
          await c.query('UPDATE atlas.observations SET product_id=$1 WHERE product_id=$2', [
            pair.targetId,
            pair.duplicateId,
          ]);
          await c.query(
            'DELETE FROM atlas.watches w WHERE w.product_id=$2 AND EXISTS (SELECT 1 FROM atlas.watches w2 WHERE w2.user_id=w.user_id AND w2.product_id=$1)',
            [pair.targetId, pair.duplicateId],
          );
          await c.query('UPDATE atlas.watches SET product_id=$1 WHERE product_id=$2', [
            pair.targetId,
            pair.duplicateId,
          ]);
          await c.query('UPDATE atlas.rules SET product_id=$1 WHERE product_id=$2', [
            pair.targetId,
            pair.duplicateId,
          ]);
          await c.query('DELETE FROM atlas.products WHERE id=$1', [pair.duplicateId]);
        }
      });
    }

    const after = apply ? await measureMultiStore(pool) : before;
    console.log(
      JSON.stringify(
        {
          event: apply ? 'merge_applied' : 'merge_dry_run',
          candidateMerges: mergePairs.length,
          skippedAmbiguous: pairs.length - mergePairs.length,
          csvPath,
          sample: mergePairs.slice(0, 10),
          before,
          after,
        },
        null,
        2,
      ),
    );
  } finally {
    await pool.end();
  }
}

void main();
