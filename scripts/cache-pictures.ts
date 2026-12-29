// Keeps small versions of the shop pictures that the recorded copy shows on a stage: the home
// page, the showcase questions and the first products of every category. With --all it goes
// through the whole copy, so that any question of a visitor has its pictures without internet.
// The folder is not in git; the pictures belong to the stores and serve this one laptop.
//
//   ATLAS_RECORDED=exhibition/recorded-copy.json.gz node --import tsx scripts/cache-pictures.ts [--all]
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { catalog } from '../packages/database/index';
import { searchCatalogServer } from '../packages/database/hybrid-search';
import { PICTURE_DIR, pictureKey } from '../packages/database/pictures';
import { familyMembers, homeStory } from '../packages/database/story';
import { sizedImage } from '../packages/domain/image-size';
import type { Category, Product } from '../packages/domain/index';

const QUESTIONS = [
  'Cheapest and best phone',
  'phone',
  'phone under 20000',
  '5g phone under 15000',
  'Sony mobiles under ₹2,000',
  'Phones under ₹2,000',
  'samsung galaxy s25 ultra',
  'samsung galaxy s25',
  'iphone 16',
  'iphone 17 pro',
  'pixel 9',
  'oneplus',
  'Rack server',
  '128 GB RAM, 64 GB storage laptop',
  'laptop under 1 lakh',
  'gaming laptop',
  '16gb ram laptop',
  '4 by 6',
  'table 4 by 6',
  'study table',
  'mattress',
  'sony wh-1000xm5',
  'wireless headphones under 15000',
  'headphones',
  'earbuds',
  'bose',
  'casio fx-991',
  'calculator',
  'smartwatch',
  'tablet',
  'ipad',
  'monitor',
  'tv',
  'air fryer',
  'iron',
  'face wash',
  'lip gloss',
  'pens',
  'books',
  'graphics card',
  'water bottle',
  'shoes',
  'mouse',
  'keyboard',
];
const PER_QUESTION = 48;
const PER_CATEGORY = 32;

async function main() {
  if (!process.env.ATLAS_RECORDED) throw new Error('Set ATLAS_RECORDED to the recorded copy.');
  const all = catalog() as Product[];
  const bySlug = new Map(all.map((p) => [p.slug, p]));
  const byId = new Map(all.map((p) => [p.id, p]));
  const wanted = new Map<string, Product>();
  const add = (p?: Product) => {
    if (p?.imageUrl?.startsWith('https://')) wanted.set(p.imageUrl, p);
  };
  const story = homeStory();
  if (!story) throw new Error('No recorded copy found.');
  for (const row of story.relief) add(bySlug.get(row.slug));
  for (const gap of story.gaps) for (const s of gap.stores) add(bySlug.get(s.slug));
  for (const t of story.thrown) add(bySlug.get(t.slug));
  for (const w of story.play) add(bySlug.get(w.product.slug));
  for (const query of QUESTIONS) {
    const found = await searchCatalogServer({ query, limit: PER_QUESTION });
    for (const p of found.products.slice(0, PER_QUESTION)) add(byId.get(p.id));
  }
  const perCategory = new Map<Category, number>();
  for (const p of all) {
    const n = perCategory.get(p.category) ?? 0;
    if (n >= PER_CATEGORY || !p.imageUrl) continue;
    perCategory.set(p.category, n + 1);
    add(p);
  }
  for (const p of [...wanted.values()]) for (const id of familyMembers(p)) add(byId.get(id));
  if (process.argv.includes('--all')) for (const p of all) add(p);

  const dir = path.resolve(PICTURE_DIR);
  await mkdir(dir, { recursive: true });
  const indexFile = path.join(dir, 'index.json');
  const index: Record<string, string> = existsSync(indexFile)
    ? JSON.parse(await readFile(indexFile, 'utf8'))
    : {};
  const jobs = [...wanted.keys()].filter((url) => !index[pictureKey(url)]);
  let bytes = 0;
  let failed = 0;
  const types: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/avif': 'avif',
    'image/gif': 'gif',
  };
  const work = async () => {
    for (let url = jobs.pop(); url; url = jobs.pop()) {
      try {
        const r = await fetch(sizedImage(url, wanted.size > 3000 ? 360 : 480)!, {
          signal: AbortSignal.timeout(15_000),
          headers: { Accept: 'image/webp,image/jpeg,image/png' },
        });
        const ending = types[(r.headers.get('content-type') ?? '').split(';')[0]];
        const data = Buffer.from(await r.arrayBuffer());
        if (!r.ok || !ending || data.length < 400 || data.length > 900_000) throw new Error('skip');
        const name = `${pictureKey(url)}.${ending}`;
        await writeFile(path.join(dir, name), data);
        index[pictureKey(url)] = name;
        bytes += data.length;
      } catch {
        failed++;
      }
    }
  };
  const total = jobs.length;
  await Promise.all(Array.from({ length: 12 }, work));
  await writeFile(indexFile, JSON.stringify(index));
  console.log(
    JSON.stringify({
      wanted: wanted.size,
      fetched: total - failed,
      failed,
      megabytes: Math.round(bytes / 104_857.6) / 10,
      kept: Object.keys(index).length,
    }),
  );
}
void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
