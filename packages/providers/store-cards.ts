// A store's own search page goes in, finished products come out: name with brand, price in whole
// paise, picture, link, barcode where the store prints one. Most stores put all of this into the
// page as data for their own scripts, so one request answers the whole question. Every store has
// one short reader; the rules that must hold for all of them live in `card` below.
import { load, type CheerioAPI } from 'cheerio';
import type { Store } from '../domain/index';
import { retailers } from '../domain/retailers';
import { variantAttributes } from '../domain/variant-guard';
import { canonicalRetailUrl, parseINR, ScrapeError, type ScrapedProduct } from './scraper';
import { parseSearchHtml, type SearchCandidate } from './search';
import { amazonSearchCards, flipkartSearchCards } from './tinyfish';
import { agentRows } from './agent-catalog';

export type StorePage = { cards: ScrapedProduct[]; links: SearchCandidate[] };

/** What one store says about one product, before any of it is trusted. */
type Row = {
  name: unknown;
  brand?: unknown;
  link: unknown;
  /** Rupees as a number, or the printed text of the selling price. */
  price: unknown;
  image?: unknown;
  stock?: boolean;
  about?: Record<string, unknown>;
};

const MOST = 40;
const text = (value: unknown) =>
  (Array.isArray(value) ? value[0] : value) == null
    ? ''
    : String(Array.isArray(value) ? value[0] : value)
        .replace(/\s+/g, ' ')
        .trim();

/** The JSON object that a page assigns to `name`, read without running any of its script. */
export function embeddedState(html: string, name: string): any {
  const at = html.indexOf(name);
  const start = at < 0 ? -1 : html.indexOf('{', at);
  if (start < 0) return null;
  let depth = 0;
  let quoted = false;
  for (let i = start; i < html.length; i++) {
    const c = html.charCodeAt(i);
    if (quoted) {
      if (c === 92) i++;
      else if (c === 34) quoted = false;
    } else if (c === 34) quoted = true;
    else if (c === 123) depth++;
    else if (c === 125 && --depth === 0) {
      const raw = html.slice(start, i + 1);
      try {
        return JSON.parse(raw);
      } catch {
        try {
          return JSON.parse(raw.replace(/([:[,]\s*)undefined(?=\s*[,}\]])/g, '$1null'));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}
const json = (body: string): any => {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
};
const list = (value: unknown): any[] => (Array.isArray(value) ? value : []);
/** Barcodes come as 12, 13 or 14 digits; one form makes them comparable. */
const barcode = (value: unknown) => {
  const digits = text(value).replace(/\D/g, '');
  return /^\d{12,14}$/.test(digits) && !/^0+$/.test(digits)
    ? digits.replace(/^0+/, '').padStart(13, '0')
    : '';
};
const dom = (body: string, each: ($: CheerioAPI, add: (row: Row) => void) => void) => {
  const rows: Row[] = [];
  each(load(body), (row) => rows.push(row));
  return rows;
};

/** Reliance Digital and Urban Ladder run on the same shop software. */
const fynd = (items: any[]): Row[] =>
  items.map((x) => ({
    name: x?.name,
    brand: x?.brand?.name,
    link: x?.slug && `/product/${x.slug}/`,
    price: x?.price?.effective?.min,
    image: x?.medias?.[0]?.url,
    stock: x?.sellable !== false,
    about: { GTIN: list(x?.attributes?.identifier?.ean).concat(list(x?.identifiers)).map(barcode).find(Boolean) },
  }));

const readers: Partial<Record<Store, (body: string) => Row[]>> = {
  Croma: (body) =>
    list(json(body)?.products).map((x) => ({
      name: x?.name,
      brand: x?.manufacturer,
      link: x?.url,
      price: x?.price?.value,
      image: x?.plpImage,
    })),
  'IKEA India': (body) =>
    list(json(body)?.searchResultPage?.products?.main?.items)
      .map((x) => x?.product)
      .filter(Boolean)
      .map((x) => ({
        name: [x.name, x.typeName, text(x.itemMeasureReferenceText).replace(/\s*\(.*$/, '')]
          .filter(Boolean)
          .join(' '),
        brand: 'IKEA',
        link: x.pipUrl,
        price: x.salesPrice?.numeral,
        image: x.mainImageUrl,
        stock: x.onlineSellable !== false,
        about: { Color: x.colors?.length === 1 ? x.colors[0]?.name : '' },
      })),
  Poorvika: (body) =>
    list(embeddedState(body, '__NEXT_DATA__')?.props?.pageProps?.data?.results?.[0]?.hits)
      .map((x) => x?.document)
      .filter((x) => x && !x.hideSellingPrice)
      .map((x) => ({
        name: x.name,
        brand: x.brand_name,
        link: x.slug && `/${x.slug}/p`,
        price: x.special_price || x.selling_price,
        image: x.image,
        stock: /in stock/i.test(text(x.stock_status || x.availability)),
        about: {
          GTIN: barcode(x.ean || x.gtin),
          Color: x.color,
          // Apple's own part number; for other brands this field is the shop's number.
          'Model Number': /^[A-Z0-9]{5}[A-Z]{2}\/A$/i.test(text(x.sku)) ? x.sku : '',
        },
      })),
  'Reliance Digital': (body) =>
    fynd(list(embeddedState(body, '__INITIAL_STATE__')?.productListingPage?.productlists?.items)),
  'Urban Ladder': (body) =>
    fynd(list(embeddedState(body, 'APP_DATA')?.reduxData?.catalog?.product_lists?.data?.items)),
  Myntra: (body) =>
    list(embeddedState(body, '__myx')?.searchData?.results?.products).map((x) => ({
      name: x?.productName || x?.product,
      brand: x?.brand,
      link: x?.landingPageUrl && `/${text(x.landingPageUrl).replace(/^\//, '')}`,
      price: x?.price,
      image: text(x?.searchImage).replace(/^http:/, 'https:'),
      stock: !Array.isArray(x?.inventoryInfo) || x.inventoryInfo.some((s: any) => s?.available),
      about: { Color: x?.primaryColour, Gender: x?.gender },
    })),
  AJIO: (body) =>
    Object.values<any>(embeddedState(body, '__PRELOADED_STATE__')?.grid?.entities || {}).map(
      (x) => ({
        name: x?.name,
        brand: x?.fnlColorVariantData?.brandName,
        link: x?.url,
        price: x?.price?.value,
        image: x?.images?.[0]?.url || x?.fnlColorVariantData?.outfitPictureURL,
      }),
    ),
  // The page also carries a shelf of bestsellers; only the list for the search counts.
  Nykaa: (body) =>
    list(
      embeddedState(body, '__PRELOADED_STATE__')?.searchListingPage?.listingData?.products,
    ).map((x) => ({
      name: x?.name || x?.title,
      brand: x?.brandName,
      link: x?.slug && `/${text(x.slug).replace(/^\//, '')}`,
      price: x?.price,
      image: x?.imageUrl,
      stock: x?.inStock !== false,
    })),
  Pepperfry: (body) =>
    dom(body, ($, add) =>
      $('article[data-clip-pid]').each((_, e) => {
        const box = $(e);
        const cover = box.find('a[href*="/product/"]').first();
        add({
          name: box.find('h3').first().text() || cover.attr('aria-label'),
          link: cover.attr('href')?.split('?')[0],
          price: box.find('[class$="__sell"]').first().text(),
          image: box.find('img[src*="/media/catalog/"]').first().attr('src'),
        });
      }),
    ),
  Bookswagon: (body) =>
    dom(body, ($, add) =>
      $('a.bk-link').each((_, e) => {
        const box = $(e);
        const link = box.attr('href') || '';
        const cover = decodeURIComponent(
          (box.find('img.bk-img').attr('src') || '').match(/[?&]url=([^&]+)/)?.[1] || '',
        );
        const isbn = link.match(/\/(\d{13})(?:\/|$)/)?.[1];
        add({
          name: box.find('.bk-title').text(),
          link,
          price: box.find('.bk-price').first().text(),
          image: cover.startsWith('/') ? `https://${retailers.Bookswagon.host}${cover}` : cover,
          about: { Author: box.find('.bk-author').text(), ISBN: isbn, GTIN: isbn },
        });
      }),
    ),
  PrimeABGB: (body) =>
    dom(body, ($, add) =>
      $('.product.type-product').each((_, e) => {
        const box = $(e);
        const title = box.find('.product-title a, a.woocommerce-LoopProduct-link').first();
        // A price range ("from") is not one price, so it stays a link.
        const amounts = box.find('.price ins .amount, .price > .amount');
        add({
          name: title.text() || box.find('img[alt]').first().attr('alt'),
          link: title.attr('href'),
          price: amounts.length === 1 ? amounts.text() : '',
          image: box.find('img[src^="https"]').first().attr('src'),
          stock: !box.hasClass('outofstock'),
        });
      }),
    ),
};

/** What only a result list of this store carries, an empty one too. */
const LIST: Partial<Record<Store, RegExp>> = {
  Amazon: /data-component-type="s-search-result"|s-no-results|no results/i,
  Flipkart: /data-id="|no results/i,
  Croma: /"products"\s*:\s*\[/,
  'IKEA India': /"searchResultPage"/,
  Poorvika: /"hits"\s*:\s*\[/,
  'Reliance Digital': /"productListingPage"/,
  'Urban Ladder': /"product_lists"/,
  Myntra: /"searchData"/,
  AJIO: /"grid"/,
  Nykaa: /"searchListingPage"/,
  Pepperfry: /data-clip-pid|no (?:results|products|matches)/i,
  Bookswagon: /bk-card|bk-link|no (?:results|products|books)/i,
  PrimeABGB: /type-product|no products were found/i,
};

/** Stores whose own public search page can be read; the others are found through web search. */
export const readsOwnPage = (store: Store) =>
  store === 'Amazon' ||
  store === 'Flipkart' ||
  Boolean(readers[store] || retailers[store].agent);

/** The rules every store must pass: its own link, a real name, one clear price. */
function card(store: Store, row: Row, now: number) {
  const brand = text(row.brand);
  const bare = text(row.name);
  const name = (
    brand && !bare.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ${bare}` : bare
  ).slice(0, 500);
  if (name.length < 4 || !text(row.link)) return null;
  let identity: ReturnType<typeof canonicalRetailUrl>;
  try {
    identity = canonicalRetailUrl(
      new URL(text(row.link), `https://${retailers[store].host}`).href.split('?')[0],
    );
  } catch {
    return null;
  }
  if (identity.store !== store) return null;
  // Whole rupees or rupees with paise. "₹2,900/month" or "from ₹999" is no price and stays a link.
  const price =
    typeof row.price === 'number'
      ? Number.isFinite(row.price) && row.price > 0 && row.price <= 1e8
        ? Math.round(row.price * 100)
        : null
      : parseINR(text(row.price));
  const picture = text(row.image);
  const about = Object.fromEntries(
    Object.entries(row.about || {})
      .map(([key, value]) => [key, text(value)])
      .filter(([, value]) => value),
  );
  const product: ScrapedProduct = {
    ...identity,
    title: name,
    imageUrl: /^https:\/\/[^\s"']+$/.test(picture) ? picture : null,
    itemPrice: price,
    shipping: null,
    charges: 0,
    stock: row.stock ?? true,
    condition: retailers[store].refurbished ? 'refurbished' : 'new',
    seller: '',
    attributes: variantAttributes(name, {
      ...(brand ? { Brand: brand } : {}),
      ...about,
      'Fetch method': retailers[store].agent ? `${store} catalog` : `${store} search results`,
    }),
    observedAt: now,
    parserVersion: 'store-cards-v1',
    status: 'VERIFIED',
  };
  return product;
}

/**
 * Everything a store's search page says about a question. No products in it means that the store
 * has nothing. A robot test throws `blocked`, a page without a result list throws `unreadable`.
 */
export function readStorePage(store: Store, body: string, now = Date.now()): StorePage {
  if (/<title>[^<]*(?:robot check|captcha|access denied|attention required)/i.test(body))
    throw new ScrapeError('blocked', 'The store asks for a robot test.');
  const page = readList(store, body, now);
  const list = retailers[store].agent ? /"products"\s*:/ : LIST[store];
  if (!page.cards.length && !page.links.length && list && !list.test(body))
    throw new ScrapeError('unreadable', 'The store sent a page without its result list.', true);
  return page;
}
function readList(store: Store, body: string, now: number): StorePage {
  if (store === 'Amazon' || store === 'Flipkart') {
    const links = parseSearchHtml(body, store, MOST);
    const cards = store === 'Amazon' ? amazonSearchCards(body, now) : flipkartSearchCards(body, now);
    const priced = new Set(cards.map((c) => c.externalId));
    return {
      cards: cards.slice(0, MOST),
      links: links.filter((l) => !priced.has(canonicalRetailUrl(l.url).externalId)),
    };
  }
  const reader = retailers[store].agent
    ? (answer: string): Row[] => agentRows(answer, retailers[store].ownBrand)
    : readers[store];
  if (!reader) return { cards: [], links: parseSearchHtml(body, store, MOST) };
  const cards: ScrapedProduct[] = [];
  const links: SearchCandidate[] = [];
  const seen = new Set<string>();
  for (const row of reader(body)) {
    const made = card(store, row, now);
    if (!made || seen.has(made.externalId)) continue;
    seen.add(made.externalId);
    if (made.itemPrice) cards.push(made);
    else links.push({ store, url: made.url, title: made.title });
    if (seen.size >= MOST) break;
  }
  return { cards, links };
}
