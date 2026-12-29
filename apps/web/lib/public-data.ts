import * as data from '@database/runtime';
import { createReadCache } from './public-cache';
import { getCategoryCounts, searchCatalogServer } from '../../../packages/database/hybrid-search';
import { keptPicture } from '../../../packages/database/pictures';
import { shortName } from '../../../packages/domain/display-name';
import { categoryLabels } from '../../../packages/domain/categories';

const cache = createReadCache();

export const publicCatalog = () =>
  cache.read('catalog', async () => {
    const [products, offers] = await Promise.all([data.catalog(), data.offers()]);
    return { products, offers };
  });

export const publicHistory = (ids: string[], days: number) =>
  cache.read(`history:${days}:${ids.join(',')}`, () => data.historyOverview(ids, days));

export const publicHomeSnapshot = () =>
  cache.read('home-snapshot-v1', async () => {
    const [res, liveCounts] = await Promise.all([
      searchCatalogServer({ query: '', limit: 24, sort: 'recommended' }),
      getCategoryCounts(),
    ]);
    return {
      products: res.products,
      offers: res.offers,
      categoryCounts: Object.keys(categoryLabels).map((id) => ({
        id,
        count:
          liveCounts.find((c) => c.id === id)?.count ??
          res.facets.categories.find((c) => c.id === id)?.count ??
          0,
      })),
    };
  });

/** Two dozen real products for the turning circle: every kind of thing, from as many shops. */
export const heroTags = () =>
  cache.read('hero-tags-v1', async () => {
    const kinds = Object.keys(categoryLabels).filter((k) => !['services', 'other'].includes(k));
    const shelves = await Promise.all(
      kinds.map((category) =>
        searchCatalogServer({ query: '', category, limit: 24, sort: 'recommended' }),
      ),
    );
    const now = Date.now();
    const rows = shelves.map(({ products, offers }) =>
      products.flatMap((p) => {
        const offer = offers
          .filter((o) => o.productId === p.id && o.stock && o.currency === 'INR')
          .sort((a, b) => b.observedAt - a.observedAt)[0];
        const picture = keptPicture(p.imageUrl);
        return offer && offer.observedAt <= now
          ? [
              {
                slug: p.slug,
                name: shortName(p.name),
                store: offer.store as string,
                paise: offer.itemPrice,
                picture,
              },
            ]
          : [];
      }),
    );
    // The hosted site keeps no pictures of its own, so its tags may be without one.
    for (const row of rows) row.sort((a, b) => Number(!a.picture) - Number(!b.picture));
    // One from each shelf in turn, and each time from the shop seen least so far.
    const tags: (typeof rows)[number] = [];
    const seen = new Map<string, number>();
    while (tags.length < 24 && rows.some((r) => r.length))
      for (const row of rows) {
        if (!row.length || tags.length >= 24) continue;
        const at = row.reduce(
          (best, t, i) => ((seen.get(t.store) || 0) < (seen.get(row[best].store) || 0) ? i : best),
          0,
        );
        const [tag] = row.splice(at, 1);
        seen.set(tag.store, (seen.get(tag.store) || 0) + 1);
        tags.push(tag);
      }
    return tags;
  });
