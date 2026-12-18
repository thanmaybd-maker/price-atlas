// Google Shopping (India, gl=in) via SerpApi adapter.
// Strictly disabled at ₹0 cost when SERPAPI_API_KEY is unset.
import { parseRetailUrl, type Store } from '../../domain/index';
import type { InterpretedQuery } from '../../domain/query-interpreter';
import type { RetailerCapabilities } from '../../domain/retailer-registry';
import type { SearchCandidate } from '../search';
import type { AdapterSearchOptions, AdapterSearchResult, RetailerAdapter } from './types';

const SERP_CAPABILITIES: RetailerCapabilities = {
  search: true,
  verifiedPrices: false,
  history: false,
  alerts: false,
  checkoutLinks: true,
  integrationTier: 'search_link',
};

function inferStoreFromSource(sourceName: string, productUrl: string): Store | null {
  try {
    return parseRetailUrl(productUrl).store;
  } catch {
    const s = sourceName.toLowerCase();
    if (s.includes('amazon')) return 'Amazon';
    if (s.includes('flipkart')) return 'Flipkart';
    if (s.includes('croma')) return 'Croma';
    if (s.includes('reliance')) return 'Reliance Digital';
    if (s.includes('vijay')) return 'Vijay Sales';
    if (s.includes('jiomart')) return 'JioMart';
    if (s.includes('tata cliq')) return 'Tata CLiQ';
    return null;
  }
}

export const googleShoppingSerpApiAdapter: RetailerAdapter = {
  id: 'google_shopping_serpapi',
  sourceLabel: 'Google Shopping India (SerpApi)',
  dedicatedFile: true,
  capabilities: SERP_CAPABILITIES,
  async search(q: InterpretedQuery, opts: AdapterSearchOptions = {}): Promise<AdapterSearchResult> {
    const apiKey = process.env.SERPAPI_API_KEY?.trim();
    if (!apiKey) {
      return { offers: [], candidates: [], disabled: true };
    }

    const queryText = (opts.queryOverride ?? q.corrected ?? q.raw).trim();
    const url = new URL('https://serpapi.com/search.json');
    url.searchParams.set('engine', 'google_shopping');
    url.searchParams.set('gl', 'in');
    url.searchParams.set('hl', 'en');
    url.searchParams.set('q', queryText);
    url.searchParams.set('api_key', apiKey);

    const fetcher = opts.fetcher ?? fetch;
    const res = await fetcher(url, {
      signal: AbortSignal.timeout(opts.timeoutMs ?? 4000),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`SerpApi HTTP ${res.status}`);
    }

    const payload = (await res.json()) as {
      shopping_results?: {
        title?: string;
        link?: string;
        product_link?: string;
        source?: string;
      }[];
    };
    const candidates: SearchCandidate[] = [];
    for (const item of (payload.shopping_results || []).slice(0, 12)) {
      const targetUrl = item.link || item.product_link || '';
      const title = (item.title || '').trim();
      if (!targetUrl || !title) continue;
      const store = inferStoreFromSource(item.source || '', targetUrl);
      if (!store) continue;
      candidates.push({ store, url: targetUrl, title: title.slice(0, 300) });
    }
    return { offers: [], candidates };
  },
};
