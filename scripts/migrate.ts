import 'dotenv/config';
import { readFile, readdir } from 'node:fs/promises';
import { postgres } from '../packages/database/postgres';
try {
  const db = postgres();
  const appliedRes = await db
    .query('SELECT version FROM atlas.migrations')
    .catch(() => ({ rows: [] as { version: string }[] }));
  const applied = new Set(appliedRes.rows.map((r) => r.version));
  const directory = new URL('../packages/database/migrations/', import.meta.url);
  for (const file of (await readdir(directory)).filter((name) => name.endsWith('.sql')).sort()) {
    const version = file.replace(/\.sql$/, '');
    if (applied.has(version)) {
      console.log(`Skipped already-applied migration ${file}.`);
      continue;
    }
    await db.query(await readFile(new URL(file, directory), 'utf8'));
    console.log(`Applied atlas migration ${file}.`);
  }
} catch (error) {
  console.error('Migration failed: ' + ((error as { code?: string }).code || 'database_error'));
  process.exitCode = 1;
} finally {
  await postgres().end();
}
