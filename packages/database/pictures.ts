// Shop pictures live on the stores' servers, so a page without internet has none. For the
// recorded copy, scripts/cache-pictures.ts keeps small versions of the ones that are shown.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const pictureKey = (url: string) => createHash('sha1').update(url).digest('hex').slice(0, 16);
export const PICTURE_DIR = path.join('apps', 'web', 'public', 'pictures');

let kept: Record<string, string> | null = null;
function list() {
  if (kept) return kept;
  kept = {};
  for (const root of [process.cwd(), path.join(process.cwd(), '..', '..')]) {
    const file = path.join(/*turbopackIgnore: true*/ root, PICTURE_DIR, 'index.json');
    if (!existsSync(file)) continue;
    kept = JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>;
    break;
  }
  return kept;
}

/** The kept version of a shop picture, for places that cannot draw one from another site. */
export const keptPicture = (url: string | undefined) => {
  if (url?.startsWith('/')) return url;
  const file = url && list()[pictureKey(url)];
  return file ? `/pictures/${file}` : null;
};

/** The local version of a shop picture, or the address itself when none was kept. */
export function localPicture(url: string | undefined): string | undefined {
  if (!url || !process.env.ATLAS_RECORDED) return url;
  const file = list()[pictureKey(url)];
  return file ? `/pictures/${file}` : url;
}
