// Shared base helper for single-file page-reading and search-link retailer adapters.
import type { Store } from '../../domain/index';
import { retailers, retailerSearchUrl } from '../../domain/retailer-registry';
import { parseSearchHtml } from '../search';
import { scrapeSearchHtml } from '../scraper';
import { applyAffiliateTag } from './affiliate';
import type { AdapterSearchOptions, AdapterSearchResult, RetailerAdapter } from './types';
import type { InterpretedQuery } from '../../domain/query-interpreter';

export type PageAdapterConfig = {
  dedicatedFile?: boolean;
  sourceLabel?: string;
  sortParam?: { key: string; priceAscValue: string };
};

/** Build a RetailerAdapter backed by retailer-registry metadata, 4s timeout, and affiliate tags. */
export function createPageReadingAdapter(
  store: Store,
  config: PageAdapterConfig = {},
): RetailerAdapter {
  const reg = retailers[store];
  return {
    id: reg.id,
    store,
    sourceLabel: config.sourceLabel || store,
    dedicatedFile: Boolean(config.dedicatedFile),
    capabilities: reg.capabilities,
    async search(
      q: InterpretedQuery,
      opts: AdapterSearchOptions = {},
    ): Promise<AdapterSearchResult> {
      const text = (opts.queryOverride ?? q.corrected ?? q.raw).trim();
      const baseSearchUrl = retailerSearchUrl(store, text);

      if (!reg.capabilities.verifiedPrices && reg.capabilities.integrationTier === 'search_link') {
        return {
          offers: [],
          candidates: [
            {
              store,
              url: applyAffiliateTag(store, baseSearchUrl),
              title: `Search ${store} for "${text}"`,
            },
          ],
        };
      }

      const timeoutMs = opts.timeoutMs ?? 4000;
      const html = await scrapeSearchHtml(text, store, {
        transport: 'direct',
        timeoutMs,
      });
      const parsed = parseSearchHtml(html, store, 12).map((c) => ({
        ...c,
        url: applyAffiliateTag(store, c.url),
      }));
      return { offers: [], candidates: parsed };
    },
  };
}
