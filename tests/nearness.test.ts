import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isExtraFor, isWrongBook, namesItself } from '../packages/domain/discovery-guard';
import {
  difference,
  farness,
  isKind,
  namesModel,
  nearByRules,
  nearestFirst,
  nearNote,
  namesNumber,
  withoutTrifles,
} from '../packages/domain/nearness';
import { mayPay } from '../packages/jobs/allowance';
import { acceptNear, assistQuery, resetGeminiForTests } from '../packages/providers/gemini';

const thing = (name: string, brand = '') => ({ name, brand, subtitle: '', attributes: {} });
const order = (question: string, rows: [string, number][]) =>
  nearestFirst(
    rows.map(([name, rupees]) => ({
      row: name,
      far: farness(thing(name), { paise: rupees * 100, stock: true }, question),
      paise: rupees * 100,
    })),
  );

describe('a wish that nobody sells ends at the nearest real thing', () => {
  it('takes the biggest pen drive for 10 TB, and never a ball pen', () => {
    expect(
      order('pen drive 10 TB', [
        ['SanDisk Ultra 64 GB Pen Drive', 500],
        ['SanDisk Extreme Pro 1 TB Pen Drive', 9000],
        ['HP 256 GB Pen Drive', 1800],
      ])[0],
    ).toContain('1 TB');
    expect(isKind('Classmate Octane Ball Pen', 'pen drive')).toBe(false);
    expect(isKind('SanDisk Ultra Dual Pendrive 128 GB', 'pen drive')).toBe(true);
    expect(isKind('Samsung BAR Plus 256GB USB Flash Drive', 'pen drive')).toBe(true);
  });
  it('takes the newest of the line for a phone that does not exist yet', () => {
    expect(
      order('iPhone 20 Pro Max', [
        ['Apple iPhone 15 Pro Max 256 GB', 120000],
        ['Apple iPhone 17 Pro Max 256 GB', 149900],
        ['Apple iPhone 17 256 GB', 82900],
        ['Samsung Galaxy S25 Ultra', 99000],
      ])[0],
    ).toBe('Apple iPhone 17 Pro Max 256 GB');
    expect(
      order('samsung galaxy s30 ultra', [
        ['Samsung Galaxy S24 Ultra 5G', 79999],
        ['Samsung Galaxy S26 Ultra 5G', 129999],
        ['Samsung Galaxy S25 Ultra 5G', 99999],
      ])[0],
    ).toContain('S26');
  });
  it('takes the largest washing machine for 50 kg', () => {
    expect(
      order('washing machine 50 kg', [
        ['Godrej 7 Kg 5 Star Washing Machine', 14990],
        ['LG 12 Kg Front Load Washing Machine', 52990],
        ['Samsung 9 Kg Washing Machine', 31990],
      ])[0],
    ).toContain('12 Kg');
  });
  it('shows the phone itself first when the budget is far too small', () => {
    expect(
      order('iphone 15 under 5000', [
        ['JioBharat V4 4G Keypad Phone', 999],
        ['Apple iPhone 15 128 GB', 49900],
        ['Apple iPhone 16 128 GB', 66900],
      ])[0],
    ).toBe('Apple iPhone 15 128 GB');
  });
  it('puts the cheaper of two equally near things first', () => {
    expect(
      order('pen drive 10 TB', [
        ['Samsung 1 TB Pen Drive', 12000],
        ['SanDisk 1 TB Pen Drive', 9000],
      ]),
    ).toEqual(['SanDisk 1 TB Pen Drive', 'Samsung 1 TB Pen Drive']);
  });
  it('says what is different, in the units of the wish', () => {
    const one = { paise: 900000, stock: true };
    expect(difference(thing('SanDisk 1 TB Pen Drive'), one, 'pen drive 10 TB')).toBe(
      '1 TB instead of 10 TB',
    );
    expect(difference(thing('LG 12 Kg Washing Machine'), one, 'washing machine 50 kg')).toBe(
      '12 kg instead of 50 kg',
    );
    expect(difference(thing('Apple iPhone 15'), one, 'iphone 15 under 5000')).toBe(
      '₹4,000 above your budget',
    );
  });
  it('names the lowest real price when the budget is the problem', () => {
    const rows = [{ product: thing('Apple iPhone 15 128 GB'), paise: 4990000, store: 'Flipkart' }];
    expect(nearNote('iphone 15 under 5000', rows)).toContain(
      'The lowest price for iphone 15 right now is ₹49,900 at Flipkart',
    );
    // The price of its older sister is never given as its own.
    const sister = [{ product: thing('Apple iPhone 14 128 GB'), paise: 3990000, store: 'Croma' }];
    expect(nearNote('iphone 15 under 5000', [...sister, ...rows])).toContain('₹49,900 at Flipkart');
    expect(nearNote('iphone 15 under 5000', sister)).not.toContain('39,900');
  });
  it('names the nearest from what the shops show, never from what Gemini believes', () => {
    const phone = [
      {
        product: thing('Apple iPhone 18 Pro Max (256GB, Burgundy)'),
        paise: 17599000,
        store: 'Croma',
      },
    ];
    expect(nearNote('iPhone 20 Pro Max', phone)).toBe(
      'No shop shows “iPhone 20 Pro Max”. The nearest on sale is the Apple iPhone 18 Pro Max.',
    );
    const washer = [
      { product: thing('Thomson 12 kg Washing Machine'), paise: 1299900, store: 'Amazon' },
    ];
    expect(nearNote('washing machine 50 kg', washer)).toBe(
      'No shop shows one with 50 kg. The nearest on sale has 12 kg.',
    );
  });
  it('takes the most memory for a phone with 1 TB of RAM', () => {
    expect(
      order('phone with 1 TB RAM', [
        ['OPPO A6S 5G Smartphone 4+128GB Purple', 24999],
        ['OPPO Reno16 5G Smartphone 12+256GB White', 79999],
        ['Samsung M17e 5G 128 GB, 4 GB RAM', 17499],
      ])[0],
    ).toContain('12+256GB');
  });
  it('takes no part for the thing', () => {
    expect(isKind('Sk Hynix DDR3 DDR3 8 GB Laptop SDRAM', 'laptop')).toBe(false);
    expect(isKind('YAROH 31v_K8 Wireless Mic Set: Type-C & iPhone', 'phone')).toBe(false);
    expect(isKind('Pyle 19" 2U Server Rack Shelf, Vented Steel', 'rack server')).toBe(false);
  });
  it('works without Gemini: thing and words come from the question itself', () => {
    expect(nearByRules('pen drive 10 TB').thing).toBe('pen drive');
    expect(nearByRules('iPhone 20 Pro Max').tries[0]).toBe('iphone pro max');
    expect(nearByRules('refrigerator 1000 litre').thing).toContain('refrigerator');
    for (const q of ['flying car', 'gold plated cricket bat', '100 inch tv under 20000'])
      expect(nearByRules(q).tries.length).toBeGreaterThan(0);
  });
});

describe('what is only near the words is not the thing', () => {
  it.each([
    ['Classmate Octane Ball Pen', 'pen drive', false],
    ['SanDisk Ultra Pen Drive', 'pen drive', true],
    ['Juarez Acoustic Guitar', 'acoustic guitar', true],
    ['Milton Water Bottle 1 L', 'water bottle', true],
    ['HOT WHEELS Tornado Track Set', 'hot wheel', true],
  ])('%s for "%s" is the thing itself: %s', (title, question, yes) => {
    expect(namesItself(title, question)).toBe(yes);
  });
  it('a remote and a cart go with a television, they are none', () => {
    expect(isExtraFor('Vedascon RML1370 Sony TV Remote', 'sony tv')).toBe(true);
    expect(isExtraFor('Vedascon RML1370 Compatible TV Remote Control Sony Bravia', 'sony tv')).toBe(
      true,
    );
    expect(isExtraFor('Mastering Sony Bravia 9 Smart TV User Guide: Tips', 'sony tv')).toBe(true);
    expect(isExtraFor('Remote Control Car for Kids', 'car')).toBe(false);
    expect(isExtraFor('BIG VUE Heavy Duty Mobile TV Cart', '100 inch tv')).toBe(true);
    expect(isExtraFor('Sony Bravia 43 inch 4K TV with Remote', 'sony tv')).toBe(false);
  });
  it('a book that carries only the name of a device is about it', () => {
    expect(isWrongBook('Dji Mini 4 Pro', 'DJI Mini 4 Pro')).toBe(true);
    expect(isWrongBook('Kindle Paperwhite Made Easy', 'Kindle Paperwhite')).toBe(true);
    expect(isWrongBook('Atomic Habits', 'Atomic Habits')).toBe(false);
    expect(isWrongBook('Fahrenheit 451', 'Fahrenheit 451')).toBe(false);
    expect(isWrongBook('Kindle Paperwhite User Guide', 'kindle paperwhite user guide')).toBe(false);
  });
  it('knows an exact model from a kind of thing', () => {
    expect(namesModel('iPhone 16')).toBe(true);
    expect(namesModel('RTX 5090 laptop')).toBe(true);
    expect(namesModel('guitar')).toBe(false);
    expect(namesModel('water bottle 1 litre')).toBe(false);
  });
});

describe('what Gemini may add', () => {
  beforeEach(() => {
    process.env.GEMINI_API_KEY = 'test';
    resetGeminiForTests();
  });
  afterEach(() => {
    delete process.env.GEMINI_API_KEY;
  });
  it('takes plain words and refuses links, prices and markup', () => {
    expect(
      acceptNear({
        thing: 'Pen Drive',
        real: false,
        tries: ['2TB pen drive under 5000', 'http://x.y', '<b>'],
      }),
    ).toEqual({ thing: 'pen drive', real: false, tries: ['2TB pen drive'] });
    expect(acceptNear({ thing: '', real: false, tries: ['x y'] })).toBeUndefined();
    // A product that is real can still be missing at every shop: then the plain thing is asked for.
    expect(acceptNear({ thing: 'Drone', real: true, tries: [] })?.tries).toEqual(['drone']);
    expect(acceptNear({ thing: 'tv', real: 'no', tries: ['tv 43 inch'] })).toBeUndefined();
  });
  it('asks once when the page and the search ask the same at the same moment', async () => {
    const f = vi.fn(async () =>
      Response.json({
        candidates: [
          {
            content: {
              parts: [{ text: JSON.stringify({ query: 'pen drive', category: 'other' }) }],
            },
          },
        ],
      }),
    ) as unknown as typeof fetch;
    await Promise.all([assistQuery('Pen drive', f), assistQuery('pen  drive', f)]);
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe('words that only sound right', () => {
  const answer = (parts: object) =>
    (async () =>
      Response.json({
        candidates: [
          { content: { parts: [{ text: JSON.stringify({ category: 'other', ...parts }) }] } },
        ],
      })) as unknown as typeof fetch;
  beforeEach(() => {
    process.env.GEMINI_API_KEY = 'test';
    resetGeminiForTests();
  });
  afterEach(() => {
    delete process.env.GEMINI_API_KEY;
  });
  it('offers what was meant and leaves the typed words alone', async () => {
    const a = await assistQuery(
      'half wheels',
      answer({ query: 'half wheels', guess: 'Hot Wheels', also: ['toy car track', 'http://x.y'] }),
    );
    expect(a.refined).toBeUndefined();
    expect(a.guess).toBe('Hot Wheels');
    expect(a.also).toEqual(['toy car track']);
  });
  it('may guess a number that a correction may never add', async () => {
    const a = await assistQuery(
      'natties jacket',
      answer({ query: '90s jacket', guess: '90s jacket' }),
    );
    expect(a.refined).toBeUndefined();
    expect(a.guess).toBe('90s jacket');
  });
  it('does not guess what was typed already', async () => {
    const a = await assistQuery('hot wheels', answer({ query: 'Hot Wheels', guess: 'Hot-Wheels' }));
    expect(a.guess).toBeUndefined();
  });
});

describe('what a visitor may cost', () => {
  const counter = (limits: Record<string, number> = {}) => {
    const seen: Record<string, number> = {};
    return vi.fn(async (subject: string, limit = 60, _span = 0, by = 1) => {
      seen[subject] = (seen[subject] || 0) + by;
      return seen[subject] > (limits[subject] ?? limit);
    });
  };
  it('stops one visitor after 30 credits a day', async () => {
    const count = counter();
    let paid = 0;
    for (let i = 0; i < 40; i++) if (await mayPay('1.2.3.4', 2, count)) paid += 2;
    expect(paid).toBe(30);
    expect(await mayPay('5.6.7.8', 2, count)).toBe(true);
  });
  it('stops all visitors together after 300, however many addresses they use', async () => {
    const count = counter();
    let paid = 0;
    for (let i = 0; i < 400; i++)
      if (await mayPay(`10.0.${i >> 8}.${i & 255}`, 2, count)) paid += 2;
    expect(paid).toBe(300);
  });
  it('pays nothing when nobody can count', async () => {
    expect(await mayPay('1.2.3.4', 2, async () => Promise.reject(new Error('no redis')))).toBe(
      false,
    );
  });
});

describe('counts and sizes are no model numbers', () => {
  it.each([
    ['chair 3 legs purple', false],
    ['table 7 by 13 feet glass', false],
    ['iphone 25 pro', true],
    ['gopro hero 25', true],
    ['oneplus 15', true],
  ])('%s', (question, is) => expect(namesNumber(question)).toBe(is));
  it('keeps trifles out, but never a cheap thing among cheap things', () => {
    const rows = (prices: number[]) => prices.map((paise) => ({ paise }));
    expect(withoutTrifles(rows([11100, 543200, 640000, 700000, 750000, 800000]))).toHaveLength(5);
    expect(withoutTrifles(rows([139600, 149400, 160000, 170000, 3599900]))).toHaveLength(5);
  });
  it('says nothing is inside the budget when nothing is', () => {
    const one = (name: string, paise: number) => ({
      product: { name, brand: '' },
      paise,
      store: 'Flipkart',
    });
    const note = nearNote('laptop under 500', [
      one('HP Laptop', 1999400),
      one('Acer Laptop', 3723000),
    ]);
    expect(note).toContain('Nothing inside ₹500');
  });
  it('a refrigerator is a fridge', () => {
    const far = (name: string) =>
      farness({ name, brand: '' }, { paise: 3000000, stock: true }, 'fridge with 9 doors');
    expect(far('Haier 520 L 4 Door Refrigerator')).toBeLessThan(
      far('Samsung 520 L Washing Machine'),
    );
  });
});
