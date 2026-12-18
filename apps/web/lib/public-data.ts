import * as data from '@database/runtime';
import { createReadCache } from './public-cache';
import { getCategoryCounts, searchCatalogServer } from '../../../packages/database/hybrid-search';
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
