import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { STORE_NAMES, type Store } from '../packages/domain/index';
import {
  retailers,
  retailerSearchUrl,
  storeSearchAddress,
  storesToAsk,
  switchedOff,
} from '../packages/domain/retailers';
import { canonicalRetailUrl } from '../packages/providers/scraper';
import { embeddedState, readsOwnPage, readStorePage } from '../packages/providers/store-cards';

// Small pieces cut from the real pages on 30 December 2026.
const page = (store: Store) =>
  readFileSync(`tests/fixtures/stores/${store.replace(/ /g, '_')}.txt`, 'utf8');

describe('one reader for every store page', () => {
  const expected: [Store, string, number, string][] = [
    ['Croma', 'AGARO Galaxy 4.5L 1400 Watt Digital Air Fryer', 359900, 'media.tatacroma.com'],
    ['IKEA India', 'IKEA TORALD Desk 65x40 cm', 249000, 'www.ikea.com'],
    ['Poorvika', 'Apple iPhone 16 ( Teal, 128GB )', 8790000, 'img-prd-pim.poorvika.com'],
    ['Reliance Digital', 'Pigeon Healthifry 1400 W 4.2 L', 289900, 'cdn.jiostore.online'],
    ['Urban Ladder', 'Urban Ladder Graham Engineered Wood', 799900, 'cdn.swadeshonline.com'],
    ['Myntra', 'HRX by Hrithik Roshan Unisex Mesh Running Shoes', 111100, 'assets.myntassets.com'],
    ['AJIO', 'RED TAPE Men Round-Toe Sports Shoes', 126400, 'assets.ajio.com'],
    ['Nykaa', 'Estee Lauder Double Wear', 250000, 'images-static.nykaa.com'],
    ['Bookswagon', 'Atomic Habits', 64900, 'www.bookswagon.com'],
    ['PrimeABGB', 'ASUS ROG NUC RTX 4060', 31400000, 'www.primeabgb.com'],
  ];
  it.each(expected)('%s: name, price in paise, picture and link', (store, name, paise, host) => {
    const [first, ...rest] = readStorePage(store, page(store), 1_800_000_000_000).cards;
    expect(first.title).toContain(name);
    expect(first.itemPrice).toBe(paise);
    expect(new URL(first.imageUrl!).hostname).toBe(host);
    expect(first.observedAt).toBe(1_800_000_000_000);
    for (const card of [first, ...rest]) {
      // The link leads to one product of this very store.
      expect(canonicalRetailUrl(card.url)).toMatchObject({ store, externalId: card.externalId });
      expect(Number.isSafeInteger(card.itemPrice)).toBe(true);
      expect(card.shipping).toBeNull();
    }
  });
  it('Pepperfry: takes the selling price and not the struck-out one', () => {
    const { cards } = readStorePage('Pepperfry', page('Pepperfry'));
    expect(cards.length).toBeGreaterThan(0);
    const html = page('Pepperfry');
    const struck = html.match(/MRP (?:<!-- -->)?₹([\d,]+)/)![1].replace(/,/g, '');
    expect(cards[0].itemPrice! / 100).toBeLessThan(Number(struck));
  });
  it('reads the list for the question, never the shelf of bestsellers', () => {
    const { cards } = readStorePage('Nykaa', page('Nykaa'));
    expect(cards.map((c) => c.title).join(' ')).not.toContain('nobody asked for');
  });
  it('keeps barcodes comparable and marks Apple part numbers only', () => {
    const [phone] = readStorePage('Poorvika', page('Poorvika')).cards;
    expect(phone.attributes).toMatchObject({ GTIN: '0195949822551', Brand: 'Apple' });
    const [book] = readStorePage('Bookswagon', page('Bookswagon')).cards;
    expect(book.attributes).toMatchObject({ ISBN: '9781847941831', Author: 'James Clear' });
  });
  const croma = (price: unknown, more = {}) =>
    readStorePage(
      'Croma',
      JSON.stringify({
        products: [
          { name: 'Test Phone 5', manufacturer: 'Test', url: '/test-phone-5/p/123456', price, ...more },
        ],
      }),
    );
  it.each([
    ['a monthly rate', { value: '₹2,900/month' }],
    ['a price that starts somewhere', { value: 'from ₹999' }],
    ['no price', {}],
    ['zero', { value: 0 }],
    ['a price nobody pays', { value: 1e12 }],
  ])('never takes %s for the price', (_, price) => {
    const { cards, links } = croma(price);
    expect(cards).toHaveLength(0);
    expect(links).toEqual([
      { store: 'Croma', url: 'https://www.croma.com/test-phone-5/p/123456', title: 'Test Phone 5' },
    ]);
  });
  it('refuses links to other places and pictures that are not https', () => {
    expect(croma({ value: 100 }, { url: 'https://evil.example/p/123456' }).cards).toHaveLength(0);
    expect(croma({ value: 100 }, { url: 'javascript:alert(1)' }).cards).toHaveLength(0);
    expect(croma({ value: 100 }, { plpImage: 'http://media.croma.com/a.png' }).cards[0].imageUrl).toBeNull();
    expect(croma({ value: 100 }, { plpImage: 'https://x.in/a.png" onerror="x' }).cards[0].imageUrl).toBeNull();
  });
  it('tells an empty list from a page that is no list at all', () => {
    const empty: Partial<Record<Store, string>> = {
      Amazon: '<span>No results for qzxv</span>',
      Flipkart: '<div>Sorry, no results found!</div>',
      Croma: '{"products":[]}',
      'IKEA India': '{"searchResultPage":{"products":{"main":{"items":[]}}}}',
      Myntra: '<script>window.__myx = {"searchData":{"results":{"products":[]}}}</script>',
      Nykaa:
        '<script>window.__PRELOADED_STATE__ = {"searchListingPage":{"listingData":{}}}</script>',
      PrimeABGB: '<p>No products were found matching your selection.</p>',
    };
    for (const [store, body] of Object.entries(empty) as [Store, string][])
      expect(readStorePage(store, body), store).toEqual({ cards: [], links: [] });
    // Amazon once sent an almost empty page under load. That is no answer, and never "nothing".
    for (const store of STORE_NAMES.filter(readsOwnPage))
      for (const body of ['', '<html></html>', '{', '[]', 'null'])
        expect(() => readStorePage(store, body), `${store} ${body}`).toThrow(/without its result/);
  });
  it('says so when a store shows a robot test', () => {
    expect(() => readStorePage('Myntra', '<title>Access Denied</title>')).toThrow(/robot/);
    expect(() => readStorePage('Amazon', '<title>Robot Check</title>')).toThrow();
  });
  it('reads the data of a page without running it', () => {
    expect(embeddedState('x = {"a":"} \\" {","b":undefined,"c":[1,2]}; y = {}', 'x =')).toEqual({
      a: '} " {',
      b: null,
      c: [1, 2],
    });
    expect(embeddedState('x = {"a":1', 'x =')).toBeNull();
    expect(embeddedState('nothing here', 'x =')).toBeNull();
  });
});

describe('where every store is asked', () => {
  afterEach(() => {
    delete process.env.ATLAS_STORES_OFF;
  });
  it('uses the address the store itself uses today', () => {
    const at = (store: Store) => storeSearchAddress(store, 'air fryer 4l');
    expect(at('Amazon')).toBe('https://www.amazon.in/s?k=air+fryer+4l');
    expect(at('Flipkart')).toBe('https://www.flipkart.com/search?q=air+fryer+4l');
    expect(at('Croma')).toContain('https://api.croma.com/searchservices/v1/search?currentPage=0&query=air%20fryer%204l%3Arelevance');
    expect(at('IKEA India')).toContain('https://sik.search.blue.cdtapps.com/in/en/search-result-page?types=PRODUCT&q=air%20fryer%204l');
    expect(at('Reliance Digital')).toBe('https://www.reliancedigital.in/products?q=air+fryer+4l');
    expect(at('Poorvika')).toBe('https://www.poorvika.com/s?q=air%20fryer%204l');
    expect(at('Myntra')).toBe('https://www.myntra.com/air-fryer-4l?rawQuery=air%20fryer%204l');
    expect(at('AJIO')).toBe('https://www.ajio.com/search/?text=air+fryer+4l');
    expect(at('Nykaa')).toBe('https://www.nykaa.com/search/result/?q=air+fryer+4l');
    expect(at('Bookswagon')).toBe('https://www.bookswagon.com/search-books/air-fryer-4l');
    expect(at('Urban Ladder')).toBe('https://www.urbanladder.com/products/?q=air%20fryer%204l');
    expect(at('Pepperfry')).toBe('https://www.pepperfry.com/site_product/search?q=air+fryer+4l');
    expect(at('PrimeABGB')).toBe('https://www.primeabgb.com/?s=air%20fryer%204l&post_type=product');
  });
  it('hands the budget to the stores that can search inside it', () => {
    expect(storeSearchAddress('Amazon', 'laptop', 80000)).toBe(
      'https://www.amazon.in/s?k=laptop&high-price=80000',
    );
    expect(decodeURIComponent(storeSearchAddress('Flipkart', 'laptop', 80000))).toContain(
      'p[]=facets.price_range.to=80000',
    );
    expect(storeSearchAddress('Croma', 'laptop', 80000)).toBe(storeSearchAddress('Croma', 'laptop'));
    expect(storeSearchAddress('Amazon', 'laptop', 0.5)).toBe('https://www.amazon.in/s?k=laptop');
  });
  it('keeps every address on https and every visitor link on the store itself', () => {
    for (const store of STORE_NAMES)
      for (const q of ['a & b', '../../x', 'ß 日本 #?', '"quote"']) {
        expect(new URL(storeSearchAddress(store, q)).protocol).toBe('https:');
        expect(new URL(retailerSearchUrl(store, q)).hostname).toBe(retailers[store].host);
      }
  });
  it('asks the stores that sell the kind of thing', () => {
    expect(storesToAsk('phones')).toEqual(expect.arrayContaining(['Amazon', 'Flipkart', 'Croma', 'Poorvika']));
    expect(storesToAsk('phones')).not.toContain('Bookswagon');
    expect(storesToAsk('books')).toContain('Bookswagon');
    // Nobody knows the kind: every store with more than one shelf, and the book shop.
    expect(storesToAsk('other')).toEqual(expect.arrayContaining(['Amazon', 'Myntra', 'IKEA India', 'Bookswagon']));
    for (const kind of ['phones', 'other', 'beauty', 'computers'])
      expect(storesToAsk(kind).some((s) => retailers[s].international)).toBe(false);
  });
  it('leaves out a store that was switched off by hand', () => {
    process.env.ATLAS_STORES_OFF = 'croma, IKEA India';
    expect(switchedOff('Croma')).toBe(true);
    expect(switchedOff('IKEA India')).toBe(true);
    expect(switchedOff('Amazon')).toBe(false);
  });
});
