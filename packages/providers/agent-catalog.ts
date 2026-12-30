// Shops built on Shopify offer their catalog to assistants at a public address of their own
// (https://shopify.dev/docs/agents/catalog/storefront-catalog). It needs no key, answers in under
// a second, and states price in paise, stock and versions, so nothing has to be read from a page.
import type { Store } from '../domain/index';
import { retailers } from '../domain/retailers';
import { ScrapeError } from './scraper';

/** Every request names who is asking. Until our own address is online, Shopify's test card is used. */
const profile = () =>
  process.env.ATLAS_AGENT_PROFILE ||
  'https://shopify.dev/ucp/agent-profiles/examples/2026-08-25/valid-with-capabilities.json';
const MOST_BYTES = 3_000_000;

export async function agentCatalog(
  store: Store,
  query: string,
  timeoutMs: number,
  fetcher: typeof fetch = fetch,
  maxRupees?: number,
): Promise<string> {
  const host = retailers[store].agent;
  if (!host) throw new ScrapeError('invalid_query', 'This shop has no catalog for assistants.');
  let response: Response;
  try {
    response = await fetcher(`https://${host}/api/ucp/mcp`, {
      method: 'POST',
      redirect: 'error',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      signal: AbortSignal.timeout(Math.max(500, Math.min(timeoutMs, 8000))),
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'search_catalog',
          arguments: {
            meta: { 'ucp-agent': { profile: profile() } },
            catalog: {
              query: query.trim().slice(0, 160),
              context: { address_country: 'IN', currency: 'INR' },
              ...(maxRupees ? { filters: { price: { max: maxRupees * 100 } } } : {}),
              pagination: { limit: 20 },
            },
          },
        },
      }),
    });
  } catch {
    throw new ScrapeError('network', 'The shop could not be reached in time.', true);
  }
  if (response.status === 401 || response.status === 403)
    throw new ScrapeError('blocked', 'The shop does not answer assistants.');
  if (response.status === 429) throw new ScrapeError('rate_limited', 'The shop asks for a pause.', true);
  if (!response.ok) throw new ScrapeError('network', 'The shop did not answer.', true);
  const body = await response.text();
  if (body.length > MOST_BYTES) throw new ScrapeError('unreadable', 'The answer was too long.');
  return body;
}

type Variant = {
  title?: string;
  sku?: string;
  price?: { amount?: number; currency?: string };
  availability?: { available?: boolean };
  options?: { name?: string; label?: string }[];
  media?: { url?: string }[];
};
type Item = {
  title?: string;
  handle?: string;
  tags?: string[];
  price_range?: { min?: { amount?: number; currency?: string } };
  variants?: Variant[];
  media?: { type?: string; url?: string }[];
};

const NOUN =
  /\b(ear\s?buds|neckbands?|headphones?|headsets?|earphones?|iems?|speakers?|sound\s?bars?|smart\s?watch(?:es)?|power\s?banks?|chargers?|cables?|keyboards?|mouse|monitors?|trimmers?|mattress(?:es)?|pillows?|shirts?|t-?shirts?|jeans|trousers|sunscreen|serum|face\s?wash|shampoo|lipstick|mixer|vacuum|toys?|books?)\b/i;
const SIZE = /\d+(?:\.\d+)?\s*(?:ml|gm?|kg|l|gb|tb|inch|in|w|mah|pcs?|pack)\b/i;

/** A handle may come encoded or not; one that is neither ("50%-off") belongs to no page. */
const plain = (handle: string) => {
  try {
    return decodeURIComponent(handle);
  } catch {
    return '';
  }
};

/** One row per product: the cheapest version that is in stock, else the cheapest one, sold out. */
export function agentRows(body: string, brand = '') {
  let items: Item[] = [];
  try {
    const answer = JSON.parse(body);
    items = answer?.result?.structuredContent?.products ?? [];
  } catch {
    return [];
  }
  if (!Array.isArray(items)) return [];
  return items.flatMap((item) => {
    const title = String(item?.title ?? '').trim();
    const handle = plain(String(item?.handle ?? ''));
    if (!title || !/^[^\s/?#]{1,250}$/.test(handle)) return [];
    const versions = (Array.isArray(item.variants) ? item.variants : [])
      .filter((v) => v?.price?.currency === 'INR' && Number(v.price.amount) > 0)
      .sort((a, b) => a.price!.amount! - b.price!.amount!);
    const best = versions.find((v) => v.availability?.available) ?? versions[0];
    const price = best?.price ?? item.price_range?.min;
    if (price?.currency !== 'INR' || !Number.isInteger(price.amount) || price.amount! <= 0) return [];
    // "W20" says nothing; the shop's own label says "Earbuds".
    const label = NOUN.test(title) ? '' : (item.tags ?? []).find((t) => NOUN.test(t) && t.length < 40);
    const noun = label?.match(NOUN)?.[0] ?? '';
    const version = String(best?.title ?? '');
    const size = SIZE.test(version) && !SIZE.test(title) ? ` (${version.slice(0, 40)})` : '';
    const colour = best?.options?.find((o) => /colou?r|shade/i.test(o?.name ?? ''))?.label;
    // A bookshop's stock number is the ISBN.
    const isbn = String(best?.sku ?? '').match(/^97[89]\d{10}$/)?.[0] ?? '';
    return [
      {
        name: `${title}${noun ? ` ${noun}` : ''}${size}`,
        brand,
        link: `/products/${encodeURIComponent(handle)}`,
        price: price.amount! / 100,
        image: best?.media?.find((m) => m?.url)?.url ?? item.media?.find((m) => m?.url)?.url,
        stock: Boolean(best?.availability?.available),
        about: { Color: colour && colour.length < 24 ? colour : '', ISBN: isbn, GTIN: isbn },
      },
    ];
  });
}
