// BCS501 Golden Acceptance Tests (Part B1 Fix 6, Part B2 Modular Adapters, Part B3 Metrics).
import { afterEach, describe, expect, it } from 'vitest';
import type { Offer, Product, Store } from '../packages/domain/index';
import { compareDimensions, parseDimensions } from '../packages/domain/dimensions';
import { buildNearestQuery, specDistanceLog2, totalSpecDistance } from '../packages/domain/nearest';
import { interpretQuery, parseQuery } from '../packages/domain/query-interpreter';
import { parseQueryIntent } from '../packages/domain/query-intent';
import { computeCompositeScore, hasPhraseMatch } from '../packages/domain/ranking';
import { resolveSearchDecision } from '../packages/domain/relaxation';
import { knownApiPath } from '../packages/domain/routes';
import { normalizeQuery } from '../packages/domain/search';
import { buildSafeOrTsquery } from '../packages/database/hybrid-search';
import {
  RETAILER_ADAPTERS,
  applyAffiliateTag,
  getAdapterMetricsSummary,
  googleShoppingSerpApiAdapter,
  resetAdapterMetrics,
  runDualQueryAdapters,
  runRetailerAdapters,
  type RetailerAdapter,
} from '../packages/providers/retailer-adapters';

const NOW = Date.now();
let seq = 0;

function mkProductOffer(
  name: string,
  brand: string,
  category: Product['category'],
  rupees: number,
  options: {
    store?: Store;
    attributes?: Record<string, string>;
    subtitle?: string;
    observedAgeMs?: number;
  } = {},
): { p: Product; o: Offer } {
  const id = `bcs-${++seq}`;
  const p: Product = {
    id,
    slug: id,
    name,
    brand,
    category,
    color: '',
    subtitle: options.subtitle || '',
    description: '',
    attributes: options.attributes || {},
    basePrice: rupees * 100,
    accent: '#2563eb',
  };
  const o: Offer = {
    id: `offer-${id}`,
    productId: id,
    store: options.store || 'Amazon',
    itemPrice: rupees * 100,
    shipping: 0,
    charges: 0,
    discount: 0,
    currency: 'INR',
    stock: true,
    accepted: true,
    condition: 'new',
    observedAt: NOW - (options.observedAgeMs ?? 60_000),
    validUntil: NOW + 7 * 86_400_000,
    historyAllowed: true,
    alertsAllowed: true,
    displayAllowed: true,
    seller: options.store || 'Amazon',
    context: '',
  };
  return { p, o };
}

const GOLDEN_FIXTURE = [
  // Phones under ₹2,000 + Sony phone above ₹2,000 + misleading Sony accessories/audio
  mkProductOffer('itel Ace 2 Keypad Mobile Phone Dual SIM', 'itel', 'phones', 899, {
    store: 'Croma',
  }),
  mkProductOffer('Nokia 105 Classic Keypad Feature Phone', 'Nokia', 'phones', 1299, {
    store: 'JioMart',
  }),
  mkProductOffer('JioBharat V2 4G Keypad Phone', 'Jio', 'phones', 999, {
    store: 'Reliance Digital',
  }),
  mkProductOffer('Samsung Galaxy M14 5G Smartphone (8GB/128GB)', 'Samsung', 'phones', 13990, {
    store: 'Amazon',
    attributes: { RAM: '8 GB', Storage: '128 GB' },
  }),
  mkProductOffer('Samsung Galaxy F15 5G 8 GB RAM 128 GB Storage', 'Samsung', 'phones', 14499, {
    store: 'Flipkart',
    attributes: { RAM: '8 GB', Storage: '128 GB' },
  }),
  mkProductOffer('Apple iPhone 15 (128 GB) Smartphone', 'Apple', 'phones', 59900, {
    store: 'Flipkart',
    attributes: { Storage: '128 GB' },
  }),
  mkProductOffer('Sony Xperia 1 VI 5G 12GB RAM 256GB', 'Sony', 'phones', 119990, {
    store: 'Amazon',
    attributes: { RAM: '12 GB', Storage: '256 GB' },
  }),
  mkProductOffer('Sony WH-CH520 Wireless Bluetooth Headphones', 'Sony', 'audio', 2989),
  mkProductOffer('Sony Xperia Soft Back Case Cover', 'Sony', 'accessories', 499),
  mkProductOffer(
    'FLYNGO Plastic Astronaut Night Light Galaxy LED Projector Lamp',
    'FLYNGO',
    'phones',
    549,
  ),

  // Rack servers vs misleading rack/track/furniture items
  mkProductOffer('Dell PowerEdge R250 1U Rack Server Xeon 16GB', 'Dell India', 'computers', 148000),
  mkProductOffer('HPE ProLiant DL360 Gen11 1U Rack Server 32GB', 'HPE', 'computers', 289000),
  mkProductOffer('Sheesham Wood Kitchen Storage Stool Rack', 'Pepperfry', 'furniture', 3499),
  mkProductOffer('6-Tier Steel Shoe Rack Organizer Stand', 'Wakefit', 'furniture', 1899),
  mkProductOffer('Cracked Heel Foot Care Cream 50g', 'Generic', 'personal-care', 199),
  mkProductOffer('Kids Cotton Track Pants Pack of 2', 'Generic', 'fashion', 499),

  // Unusual / compute specs (128 GB RAM nearest ladder)
  mkProductOffer(
    'Lenovo ThinkStation P620 Workstation 64GB RAM 512GB SSD',
    'Lenovo',
    'computers',
    185000,
    {
      attributes: { RAM: '64 GB', Storage: '512 GB' },
    },
  ),
  mkProductOffer('HP Z6 G5 A Workstation 96GB RAM 1TB SSD', 'HP', 'computers', 245000, {
    attributes: { RAM: '96 GB', Storage: '1 TB' },
  }),
  mkProductOffer(
    'Dell Precision 7960 Tower Workstation 256GB RAM 1TB SSD',
    'Dell India',
    'computers',
    385000,
    {
      attributes: { RAM: '256 GB', Storage: '1 TB' },
    },
  ),
  mkProductOffer('HP Chromebook 4GB RAM 64GB eMMC Laptop', 'HP', 'laptops', 19990, {
    attributes: { RAM: '4 GB', Storage: '64 GB' },
  }),

  // 4 by 6 photo frames across imperial & metric notations
  mkProductOffer('Wooden Tabletop Photo Frame 4x6 Inch Set', 'Pepperfry', 'furniture', 499, {
    attributes: { Dimensions: '4 x 6 in' },
  }),
  mkProductOffer('Gallery Wall Picture Frame 10x15 cm Black', 'IKEA India', 'furniture', 399, {
    attributes: { Size: '10 x 15 cm' },
  }),
  mkProductOffer('Minimalist Portrait Frame 6x4 in Oak', 'Urban Ladder', 'furniture', 599),
  mkProductOffer('Herbal Face Wash 100ml Pack of 2', 'Generic', 'personal-care', 249),
];

const PRODUCTS = GOLDEN_FIXTURE.map((r) => r.p);
const OFFERS = GOLDEN_FIXTURE.map((r) => r.o);

describe('BCS501 B1 Query Parser & Metric Math', () => {
  it('parses between/above/dims/ram/storage/category cleanly via parseQuery()', () => {
    const q1 = parseQuery('samsung mobile between 10k and 20k');
    expect(q1.brand).toBe('samsung');
    expect(q1.category).toBe('phones');
    expect(q1.minPrice).toBe(10000);
    expect(q1.maxPrice).toBe(20000);

    const q2 = parseQuery('laptop above 50k 16gb ram 512gb ssd');
    expect(q2.category).toBe('laptops');
    expect(q2.minPrice).toBe(50000);
    expect(q2.ramGB).toBe(16);
    expect(q2.storageGB).toBe(512);

    const q3 = parseQuery('table 1.2 x 1.8 m');
    expect(q3.dims?.unit).toBe('m');
    expect(q3.dims?.a).toBe(1.2);
    expect(q3.dims?.b).toBe(1.8);
  });

  it('computes symmetric log2 spec distance where 64 GB and 256 GB are equidistant from 128 GB', () => {
    expect(specDistanceLog2(128, 128)).toBe(0);
    expect(specDistanceLog2(128, 64)).toBe(1);
    expect(specDistanceLog2(128, 256)).toBe(1);
    expect(specDistanceLog2(128, 4)).toBe(5);
    const total = totalSpecDistance(
      [{ value: 128, unit: 'gb', role: 'ram', raw: '128gb' }],
      [{ value: 64, unit: 'gb', role: 'ram', raw: '64gb' }],
    );
    expect(total).toBe(1);
  });

  it('computes the exact 4-component composite score (0.40/0.25/0.20/0.15) and phrase boost', () => {
    const exact = computeCompositeScore({
      textRelevance: 1,
      constraintFit: 1,
      categoryMatch: 1,
      priceScore: 1,
    });
    expect(exact.score).toBe(1);
    expect(exact.textComponent).toBeCloseTo(0.4, 4);
    expect(exact.constraintComponent).toBeCloseTo(0.25, 4);
    expect(exact.categoryComponent).toBeCloseTo(0.2, 4);
    expect(exact.priceComponent).toBeCloseTo(0.15, 4);

    expect(hasPhraseMatch('Dell PowerEdge R250 Rack Server 1U', 'rack server')).toBe(true);
    expect(hasPhraseMatch('6-Tier Shoe Rack for Closet', 'rack server')).toBe(false);
  });

  it('matches 4x6 inch and 10x15 cm dimensions equivalently', () => {
    const req = parseDimensions('4 by 6 photo frame');
    const cmFrame = parseDimensions('Gallery Wall Picture Frame 10x15 cm Black');
    const reversedIn = parseDimensions('Minimalist Portrait Frame 6x4 in Oak');
    expect(req).not.toBeNull();
    expect(cmFrame).not.toBeNull();
    expect(reversedIn).not.toBeNull();
    expect(compareDimensions(req!, cmFrame!).exact).toBe(true);
    expect(compareDimensions(req!, reversedIn!).exact).toBe(true);
  });
});

describe('BCS501 B1 Fix 6 Golden Queries Acceptance Suite', () => {
  it('1. "Sony mobiles under 2000": budget phones from other brands first, over-budget Sony separately, no audio/cases', () => {
    const d = resolveSearchDecision({
      rawQuery: 'Sony mobiles under 2000',
      products: PRODUCTS,
      offers: OFFERS,
      now: NOW,
    });
    expect(d.groups.some((g) => g.id === 'budget_substitutes')).toBe(true);
    const subs = d.groups.find((g) => g.id === 'budget_substitutes')!;
    expect(subs.items.length).toBeGreaterThanOrEqual(2);
    expect(
      subs.items.every((i) => i.p.category === 'phones' && (i.price?.paise ?? Infinity) <= 200_000),
    ).toBe(true);
    const overBrand = d.groups.find((g) => g.id === 'over_budget_brand');
    expect(overBrand?.items.some((i) => i.p.name.includes('Sony Xperia'))).toBe(true);
    const allNames = d.groups.flatMap((g) => g.items.map((i) => i.p.name.toLowerCase()));
    expect(
      allNames.some(
        (n) => n.includes('headphone') || n.includes('case') || n.includes('projector'),
      ),
    ).toBe(false);
  });

  it('2. "rack server": servers only, excludes shoe racks, stools, track pants, and foot cream', () => {
    const d = resolveSearchDecision({
      rawQuery: 'rack server',
      products: PRODUCTS,
      offers: OFFERS,
      now: NOW,
    });
    const allNames = d.groups.flatMap((g) => g.items.map((i) => i.p.name.toLowerCase()));
    expect(allNames.some((n) => n.includes('poweredge') || n.includes('proliant'))).toBe(true);
    expect(
      allNames.some(
        (n) =>
          n.includes('shoe rack') ||
          n.includes('stool') ||
          n.includes('track pants') ||
          n.includes('foot care'),
      ),
    ).toBe(false);
  });

  it('3. "128 GB RAM 64 GB storage": closest high-RAM workstations ranked before 4 GB Chromebook with diff badges', () => {
    const d = resolveSearchDecision({
      rawQuery: '128 GB RAM 64 GB storage',
      products: PRODUCTS,
      offers: OFFERS,
      now: NOW,
    });
    const items = d.groups.flatMap((g) => g.items);
    expect(items.length).toBeGreaterThanOrEqual(2);
    expect(items[0].p.name).toMatch(/(?:64GB|96GB|256GB)/i);
    expect(items[0].badge || items[0].reasons.join(' ')).toMatch(/RAM|specs|alternative/i);
  });

  it('4. "4 by 6 photo frame": returns 4x6 in, 6x4 in, and 10x15 cm frames and excludes face wash', () => {
    const d = resolveSearchDecision({
      rawQuery: '4 by 6 photo frame',
      products: PRODUCTS,
      offers: OFFERS,
      now: NOW,
    });
    const names = d.groups.flatMap((g) => g.items.map((i) => i.p.name));
    expect(names.some((n) => n.includes('4x6'))).toBe(true);
    expect(names.some((n) => n.includes('10x15 cm'))).toBe(true);
    expect(names.some((n) => n.includes('6x4 in'))).toBe(true);
    expect(names.some((n) => n.includes('Face Wash'))).toBe(false);
  });

  it('5. "samsung 8/128 under 15k": returns Samsung phones with 8 GB RAM, 128 GB storage <= ₹15,000', () => {
    const parsed = parseQuery('samsung 8/128 under 15k');
    expect(parsed.brand).toBe('samsung');
    expect(parsed.ramGB).toBe(8);
    expect(parsed.storageGB).toBe(128);
    expect(parsed.maxPrice).toBe(15000);

    const d = resolveSearchDecision({
      rawQuery: 'samsung 8/128 under 15k',
      products: PRODUCTS,
      offers: OFFERS,
      now: NOW,
    });
    expect(d.tier).toBe('exact');
    const items = d.groups[0].items;
    expect(items.length).toBeGreaterThanOrEqual(1);
    expect(
      items.every((i) => i.p.brand === 'Samsung' && (i.price?.paise ?? Infinity) <= 1_500_000),
    ).toBe(true);
  });

  it('6. "iphne 15": typo tolerance resolves to Apple iPhone 15', () => {
    const d = resolveSearchDecision({
      rawQuery: 'iphne 15',
      products: PRODUCTS,
      offers: OFFERS,
      now: NOW,
    });
    const names = d.groups.flatMap((g) => g.items.map((i) => i.p.name));
    expect(names.some((n) => n.includes('iPhone 15'))).toBe(true);
  });
});

describe('BCS501 B2 & B3 Modular Adapters, ₹0 Guard, Affiliate Hooks & Telemetry', () => {
  afterEach(() => {
    delete process.env.SERPAPI_API_KEY;
    resetAdapterMetrics();
  });

  it('registers all 7 dedicated single-file Indian store adapters plus SerpApi aggregator', () => {
    const ids = Object.keys(RETAILER_ADAPTERS);
    expect(ids).toEqual(
      expect.arrayContaining([
        'amazon_in',
        'flipkart',
        'croma',
        'reliance_digital',
        'vijay_sales',
        'tata_cliq',
        'jiomart',
        'google_shopping_serpapi',
      ]),
    );
    expect(Object.values(RETAILER_ADAPTERS).every((a) => a.dedicatedFile)).toBe(true);
  });

  it('keeps SerpApi strictly disabled at ₹0 cost when SERPAPI_API_KEY is unset', async () => {
    delete process.env.SERPAPI_API_KEY;
    const q = interpretQuery('Sony mobiles under 2000');
    const res = await runRetailerAdapters([googleShoppingSerpApiAdapter], q);
    expect(res.candidates).toEqual([]);
    expect(res.telemetry[0].status).toBe('disabled');
  });

  it('applies affiliate tags only when explicit env variables are present', () => {
    const base = 'https://www.amazon.in/dp/B0CHX1W1XY';
    expect(applyAffiliateTag('Amazon', base, {})).toBe(base);
    expect(applyAffiliateTag('Amazon', base, { AMAZON_AFFILIATE_TAG: 'priceatlas-21' })).toContain(
      'tag=priceatlas-21',
    );
    expect(
      applyAffiliateTag('Flipkart', 'https://www.flipkart.com/p/itm123', {
        FLIPKART_AFFILIATE_ID: 'patlas',
      }),
    ).toContain('affid=patlas');
  });

  it('isolates timeouts/errors with Promise.allSettled, runs dual queries, and records telemetry', async () => {
    resetAdapterMetrics();
    const fastOk: RetailerAdapter = {
      id: 'mock_fast',
      store: 'Croma',
      sourceLabel: 'Mock Fast Store',
      dedicatedFile: true,
      capabilities: RETAILER_ADAPTERS.croma.capabilities,
      async search(_q, opts) {
        return {
          offers: [],
          candidates: [
            {
              store: 'Croma',
              url: `https://www.croma.com/p/${opts?.sortByPrice ? '20001' : '10001'}`,
              title: opts?.sortByPrice ? 'itel Ace 2 Feature Phone' : 'Sony Xperia Mock',
            },
          ],
        };
      },
    };
    const slowHang: RetailerAdapter = {
      id: 'mock_slow',
      store: 'Flipkart',
      sourceLabel: 'Mock Hanging Store',
      dedicatedFile: true,
      capabilities: RETAILER_ADAPTERS.flipkart.capabilities,
      search: () => new Promise(() => {}),
    };
    const failing: RetailerAdapter = {
      id: 'mock_fail',
      store: 'Amazon',
      sourceLabel: 'Mock Error Store',
      dedicatedFile: true,
      capabilities: RETAILER_ADAPTERS.amazon_in.capabilities,
      async search() {
        throw new Error('upstream 503');
      },
    };

    const q = interpretQuery('Sony mobiles under 2000');
    const dual = await runDualQueryAdapters([fastOk, slowHang, failing], q, { timeoutMs: 30 });

    expect(dual.primary.length).toBe(1);
    expect(dual.categoryFallback.length).toBe(1);
    expect(dual.combined.length).toBe(2);

    const summary = getAdapterMetricsSummary();
    const fastStat = summary.find((s) => s.id === 'mock_fast');
    const slowStat = summary.find((s) => s.id === 'mock_slow');
    const failStat = summary.find((s) => s.id === 'mock_fail');
    expect(fastStat?.ok).toBe(2);
    expect(slowStat?.timeouts).toBe(2);
    expect(failStat?.errors).toBe(2);
  });
});

describe('A-to-Z Everyday Search, Ranking, and Route Regressions', () => {
  it('keeps sunscreen and serum in intent.text so sunscreen matches sunscreens instead of face wash', () => {
    const sunIntent = parseQueryIntent('sunscreen');
    expect(sunIntent.category).toBe('personal-care');
    expect(sunIntent.text).toContain('sunscreen');

    const serumIntent = parseQueryIntent('vitamin c serum');
    expect(serumIntent.category).toBe('personal-care');
    expect(serumIntent.text).toContain('serum');

    const fixture = [
      mkProductOffer('Cetaphil Brightening Face Wash 100ml', 'Cetaphil', 'personal-care', 499),
      mkProductOffer('Minimalist SPF 50 Sunscreen 50g', 'Minimalist', 'personal-care', 399),
    ];
    const dec = resolveSearchDecision({
      rawQuery: 'sunscreen',
      products: fixture.map((f) => f.p),
      offers: fixture.map((f) => f.o),
      now: NOW,
    });
    expect(dec.tier).toBe('exact');
    expect(dec.groups[0].items.map((i) => i.p.name)).toEqual(['Minimalist SPF 50 Sunscreen 50g']);
  });

  it('never leaks denim shirts or unrelated fashion items for "running shoes under 3000" when no shoes exist', () => {
    const fixture = [
      mkProductOffer("Men's Regular Fit Cotton Denim Shirt", 'Linaria', 'fashion', 999),
      mkProductOffer('Classic Indigo Denim Shirt', 'Noble Monk', 'fashion', 1299),
    ];
    const dec = resolveSearchDecision({
      rawQuery: 'running shoes under 3000',
      products: fixture.map((f) => f.p),
      offers: fixture.map((f) => f.o),
      now: NOW,
    });
    expect(dec.groups.flatMap((g) => g.items)).toEqual([]);
  });

  it('ranks 16 GB Ryzen/Core coding laptops ahead of ultra-cheap Celeron eBooks on intended-use searches', () => {
    const fixture = [
      mkProductOffer(
        'Neopticon Ebook Intel Celeron Dual Core 4GB RAM',
        'Neopticon',
        'laptops',
        12990,
        {
          attributes: { RAM: '4 GB', Storage: '128 GB' },
        },
      ),
      mkProductOffer(
        'Lenovo LOQ Essential AMD Ryzen 5 16GB RAM 512GB SSD RTX 2050 Gaming Laptop',
        'Lenovo',
        'laptops',
        47990,
        { attributes: { RAM: '16 GB', Storage: '512 GB' } },
      ),
    ];
    const dec = resolveSearchDecision({
      rawQuery: 'laptop for coding and light gaming under 50k',
      products: fixture.map((f) => f.p),
      offers: fixture.map((f) => f.o),
      now: NOW,
    });
    expect(dec.groups[0].items[0].p.name).toContain('Lenovo LOQ');
  });

  it('recognizes batch GET /api/v1/products in knownApiPath', () => {
    expect(knownApiPath(['products'])).toBe(true);
    expect(knownApiPath(['products', 'prod-123'])).toBe(true);
  });

  it('handles conversational queries like "hot wheels bat man collection huge one" without empty results or unrelated leakage', () => {
    expect(normalizeQuery('hot wheels bat man collection huge one')).toContain('batman');
    expect(normalizeQuery('Hot Wheels Toy Cars, Batman™-Themed 10-Pack')).toContain('batman ');
    const nearPlan = buildNearestQuery('hot wheels bat man collection huge one');
    expect(nearPlan.query).toBe('hot wheels batman');
    expect(buildSafeOrTsquery('hot wheels bat man collection huge one!')).toBe(
      'hot | wheels | batman',
    );

    const fixture = [
      mkProductOffer('Milton Insulated Hot Water Bottle 1000ml', 'Milton', 'home-kitchen', 699),
      mkProductOffer('Hot Wheels Ferrari 365 GTB4 Die-Cast Toy Car', 'Hot Wheels', 'other', 299),
      mkProductOffer(
        'Hot Wheels 2026 Racing 5-Pack Toy Cars Collection Set',
        'Hot Wheels',
        'other',
        899,
      ),
      mkProductOffer(
        'Hot Wheels Batman Batmobile 5-Pack Die-Cast Vehicles Set',
        'Hot Wheels',
        'other',
        999,
      ),
    ];
    const dec = resolveSearchDecision({
      rawQuery: 'hot wheels bat man collection huge one',
      products: fixture.map((f) => f.p),
      offers: fixture.map((f) => f.o),
      now: NOW,
    });
    const names = dec.groups.flatMap((g) => g.items.map((i) => i.p.name));
    expect(names.length).toBe(3);
    expect(names[0]).toContain('Batman');
    expect(names.some((n) => n.includes('Water Bottle'))).toBe(false);
  });
});
