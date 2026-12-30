import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { matchCrossStoreProduct, matchKeys } from '../packages/matching/entity-resolution';
import type { Product } from '../packages/domain/index';
import { otherRetailerListings } from '../packages/domain/retailer-comparison';
import { makeOffer, makeProduct } from './fixtures/india-catalog';

describe('P2.1 cross-store entity resolution', () => {
  const s24Amazon = makeProduct(
    'amazon-b0dhl7yt5s',
    'Samsung Galaxy S24 FE 5G AI Smartphone (Graphite, 8GB RAM, 128GB Storage)',
    'Samsung',
    'phones',
    44999,
    {
      color: 'Graphite',
      attributes: {
        Brand: 'Samsung',
        'Model Number': 'SM-S721B',
        RAM: '8GB',
        Storage: '128GB',
        Color: 'Graphite',
        Connectivity: '5G',
        Retailer: 'Amazon',
      },
    },
  );

  it('matches Amazon S24 FE 8/128 Graphite with Flipkart search card omitting RAM & Connectivity', () => {
    const res = matchCrossStoreProduct(s24Amazon, {
      title: 'SAMSUNG Galaxy S24 FE 5G (Graphite, 128 GB)',
      category: 'phones',
      attributes: {
        'Variant memory': '128GB',
        Retailer: 'Flipkart',
      },
      condition: 'new',
    });
    expect(res.matched).toBe(true);
    expect(res.confidence).toBe('probable');
    expect(res.unverifiedFields).toContain('RAM');
  });

  it('never merges different storage, color, condition, pack size, or headphone generation', () => {
    expect(
      matchCrossStoreProduct(s24Amazon, {
        title: 'SAMSUNG Galaxy S24 FE 5G (Graphite, 256 GB)',
        category: 'phones',
        attributes: { Storage: '256GB', Color: 'Graphite' },
      }).matched,
    ).toBe(false);

    expect(
      matchCrossStoreProduct(s24Amazon, {
        title: 'SAMSUNG Galaxy S24 FE 5G (Blue, 128 GB)',
        category: 'phones',
        attributes: { Storage: '128GB', Color: 'Blue' },
      }).matched,
    ).toBe(false);

    expect(
      matchCrossStoreProduct(s24Amazon, {
        title: 'SAMSUNG Galaxy S24 FE 5G (Graphite, 128 GB)',
        category: 'phones',
        attributes: { Storage: '128GB', Color: 'Graphite' },
        condition: 'refurbished',
      }).matched,
    ).toBe(false);

    const xm5 = makeProduct(
      'sony-xm5',
      'Sony WH-1000XM5 Headphones Black',
      'Sony',
      'audio',
      24990,
      {
        color: 'Black',
        attributes: {
          Brand: 'Sony',
          'Model Number': 'WH-1000XM5',
          Color: 'Black',
          Connectivity: 'Bluetooth',
        },
      },
    );
    expect(
      matchCrossStoreProduct(xm5, {
        title: 'Sony WH-1000XM4 Headphones Black',
        category: 'audio',
        attributes: {
          Brand: 'Sony',
          'Model Number': 'WH-1000XM4',
          Color: 'Black',
          Connectivity: 'Bluetooth',
        },
      }).matched,
    ).toBe(false);

    // Wired word must never match Sony "WI" earphone prefix
    expect(
      matchCrossStoreProduct(
        makeProduct('sony-zx110a', 'SONY ZX110A Wired without Mic', 'Sony', 'audio', 699),
        {
          title: 'Sony IER-EX15C USB-C Plug, Wired in-Ear Headphones',
          category: 'audio',
          attributes: {},
        },
      ).matched,
    ).toBe(false);

    // Distinct laptop CPUs / chassis must never merge
    expect(
      matchCrossStoreProduct(
        makeProduct(
          'loq-amd',
          'Lenovo LOQ 15ARP10E (AMD Ryzen 7 7735HS/16 GB/512 GB SSD), Luna Grey',
          'Lenovo',
          'laptops',
          74990,
        ),
        {
          title: 'Lenovo LOQ Intel Core i5 13th Gen 13450HX - (16 GB/512 GB SSD) Luna Grey',
          category: 'laptops',
          attributes: {},
        },
      ).matched,
    ).toBe(false);

    expect(
      matchCrossStoreProduct(
        makeProduct(
          'ideapad-3',
          'Lenovo IdeaPad Slim 3 (Intel Core i3-1315U/8 GB/512 GB SSD), Arctic Grey',
          'Lenovo',
          'laptops',
          38990,
        ),
        {
          title:
            'Lenovo ThinkBook 14 G6 Intel Core i3 13th Gen 1315U - (8 GB/512 GB SSD) Arctic Grey',
          category: 'laptops',
          attributes: {},
        },
      ).matched,
    ).toBe(false);

    // Bundled battery SKU must not merge distinct Sony Alpha cameras
    expect(
      matchCrossStoreProduct(
        makeProduct(
          'alpha-7m3m',
          'Sony Alpha ILCE-7M3M Mirrorless Camera + Battery (NP-FZ100) - Black',
          'Sony',
          'accessories',
          149990,
        ),
        {
          title: 'SONY Alpha 7SM3 Mirrorless Camera Body Only + Battery (NP-FZ100) - Black',
          category: 'accessories',
          attributes: {},
        },
      ).matched,
    ).toBe(false);

    // Soundbar must never merge with TWS earbuds
    expect(
      matchCrossStoreProduct(
        makeProduct(
          'boat-bar',
          'boAt Aavante Prime Beat 5.1 Channel Soundbar with Wired Subwoofer (Black)',
          'boAt',
          'audio',
          12999,
        ),
        {
          title: 'boAt 2026 Launch Airdopes Prime 702 ANC TWS Earbuds with mic (Black)',
          category: 'audio',
          attributes: {},
        },
      ).matched,
    ).toBe(false);
  });

  it('surfaces cross-store comparisons even when store titles differ slightly', () => {
    const s24Flipkart = makeProduct(
      'flipkart-mob123',
      'SAMSUNG Galaxy S24 FE 5G (Graphite, 128 GB)',
      'Samsung',
      'phones',
      43999,
      {
        color: 'Graphite',
        attributes: { Retailer: 'Flipkart', Storage: '128GB', Color: 'Graphite' },
      },
    );
    const matches = otherRetailerListings(
      s24Amazon,
      [s24Amazon, s24Flipkart],
      [
        makeOffer('amazon-b0dhl7yt5s', 'Amazon', 44999),
        makeOffer('flipkart-mob123', 'Flipkart', 43999),
      ],
    );
    expect(matches.map((m) => m.id)).toContain('flipkart-mob123');
  });

  it('matches genuine cross-store phones, speakers, tablets, calculators, and appliances', () => {
    expect(
      matchCrossStoreProduct(
        makeProduct(
          'ult-amz',
          'Sony ULT Field 3 Bluetooth Speaker, 48W - Black',
          'Sony',
          'audio',
          14990,
          { color: 'Black' },
        ),
        {
          title: 'SONY ULT FIELD 3 48 W Bluetooth Speaker (Black, 2.0 Channel)',
          category: 'audio',
          attributes: {},
        },
      ).matched,
    ).toBe(true);

    expect(
      matchCrossStoreProduct(
        {
          ...makeProduct(
            'casio-fk',
            'CASIO FX-991MS Scientific Calculator (12 Digit)',
            'Casio',
            'stationery',
            1150,
          ),
          color: '',
          category: 'stationery',
        },
        {
          title: 'Casio FX-991MS 2nd Gen Non-Programmable Scientific Calculator',
          category: 'stationery',
          attributes: {},
        },
      ).matched,
    ).toBe(true);

    expect(
      matchCrossStoreProduct(
        {
          ...makeProduct(
            'moto-pad',
            'Motorola Pad 60 Neo 6 GB RAM 128 GB ROM 11 inch Tablet (MABILBU Blue)',
            'Motorola',
            'tablets',
            19999,
            { color: 'Blue' },
          ),
          category: 'tablets',
        },
        {
          title: 'MOTOROLA Pad 60 Neo 6 GB RAM 128 GB ROM 11 inch Tablet (MABILBU BLUE)',
          category: 'tablets',
          attributes: {},
        },
      ).matched,
    ).toBe(true);
  });
});

describe('keys two listings must share', () => {
  const all: Product[] = JSON.parse(
    gunzipSync(readFileSync(new URL('../exhibition/recorded-copy.json.gz', import.meta.url))).toString(),
  ).products;
  it('every pair that is the same thing shares a key, so nothing is lost by comparing only those', () => {
    let same = 0;
    for (const category of new Set(all.map((p) => p.category))) {
      const shelf = all.filter((p) => p.category === category).slice(0, 90);
      const keys = shelf.map((p) => matchKeys(p.name, p.brand, p.category, p.attributes || {}));
      const others = shelf.map((p) =>
        // As a shop's own listing is read: the maker comes from its attributes, not from us.
        matchKeys(p.name, p.attributes?.Brand, p.category, p.attributes || {}),
      );
      for (const [i, a] of shelf.entries())
        for (const [j, b] of shelf.entries()) {
          const met = matchCrossStoreProduct(a, {
            title: b.name,
            category: b.category,
            attributes: b.attributes || {},
            condition: 'new',
          }).matched;
          if (!met) continue;
          same++;
          if (!keys[i].some((key) => others[j].includes(key)))
            expect.fail(`${a.name} = ${b.name}, but they share no key`);
        }
    }
    expect(same).toBeGreaterThan(50);
  }, 60000);
  it('a curtain has nothing to be recognised by', () => {
    expect(matchKeys('Door curtain 7 feet blue', 'Story@home', 'home-kitchen', {})).toEqual([]);
    expect(matchKeys('Sony WH-1000XM5 Wireless Headphones', 'Sony', 'audio', {})).toHaveLength(1);
  });
});
