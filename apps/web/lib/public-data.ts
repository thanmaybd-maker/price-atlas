import * as data from '@database/runtime';
import { createReadCache } from './public-cache';
import { getCategoryCounts, searchCatalogServer } from '../../../packages/database/hybrid-search';
import { keptPicture } from '../../../packages/database/pictures';
import { shortName } from '../../../packages/domain/display-name';
import { categoryLabels } from '../../../packages/domain/categories';
import { retailerCapabilitySummary } from '../../../packages/domain/retailers';
import { postgres } from '../../../packages/database/postgres';
import { openShops } from '../../../packages/jobs/index';

const cache = createReadCache();

export const publicCatalog = () =>
  cache.read('catalog', async () => {
    const [products, offers] = await Promise.all([data.catalog(), data.offers()]);
    return { products, offers };
  });

/**
 * What the start page and the shelves count. It goes over the whole catalogue, so one count serves
 * everybody for five minutes, and an older one is shown while the next is being made.
 */
const slow = createReadCache(5 * 60_000, 64, 60 * 60_000);
export const publicCategoryCounts = () =>
  slow.read('category-counts', async () => {
    const { rows } = await postgres().query(
      "SELECT p.data->>'category' AS category,count(*)::integer AS count FROM atlas.products p WHERE EXISTS(SELECT 1 FROM atlas.listings l WHERE l.product_id=p.id AND l.match_state<>'rejected') GROUP BY p.data->>'category'",
    );
    return rows as { category: string; count: number }[];
  });

export const publicHistory = (ids: string[], days: number) =>
  slow.read(`history:${days}:${ids.join(',')}`, () => data.historyOverview(ids, days));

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
/** How many shops can be asked today. */
export const shopCount = () =>
  cache.read('shop-count-v1', async () => {
    const open = data.dataMode() === 'live' ? await openShops().catch(() => undefined) : undefined;
    return retailerCapabilitySummary(open).length;
  });

export const heroTags = () =>
  cache.read('hero-tags-v3', async () => {
    const kinds = Object.keys(categoryLabels).filter((k) => !['services', 'other'].includes(k));
    const shelves = await Promise.all(
      kinds.map((category) =>
        searchCatalogServer({ query: '', category, limit: 24, sort: 'recommended' }),
      ),
    );
    const now = Date.now();
    const rows = shelves.map(({ products, offers }, shelf) =>
      products.flatMap((p) => {
        const offer = offers
          .filter((o) => o.productId === p.id && o.stock && o.currency === 'INR')
          .sort((a, b) => b.observedAt - a.observedAt)[0];
        // This shop shows a drawn "No image" for many books; our own book looks better.
        const picture = offer?.store === 'Bookswagon' ? null : keptPicture(p.imageUrl);
        return offer && offer.observedAt <= now
          ? [
              {
                slug: p.slug,
                name: shortName(p.name),
                store: offer.store as string,
                paise: offer.itemPrice,
                // Without a kept picture the tag shows our own 3D object of that shelf.
                picture: picture ?? `/objects/${kinds[shelf]}.webp`,
                own: !!picture,
              },
            ]
          : [];
      }),
    );
    // Products with a picture of their own first.
    for (const row of rows) row.sort((a, b) => Number(b.own) - Number(a.own));
    // One from each shelf in turn, and each time from the shop seen least so far.
    const tags: (typeof rows)[number] = [];
    const seen = new Map<string, number>();
    while (tags.length < 24 && rows.some((r) => r.length))
      for (const row of rows) {
        if (!row.length || tags.length >= 24) continue;
        const at = row.reduce(
          (best, t, i) =>
            t.own === row[0].own && (seen.get(t.store) || 0) < (seen.get(row[best].store) || 0)
              ? i
              : best,
          0,
        );
        const [tag] = row.splice(at, 1);
        seen.set(tag.store, (seen.get(tag.store) || 0) + 1);
        tags.push(tag);
      }
    return tags;
  });
