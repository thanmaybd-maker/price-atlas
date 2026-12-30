import { describe, expect, it } from 'vitest';
import type { Offer, Product } from '../packages/domain/index';
import { resolveSearchDecision } from '../packages/domain/relaxation';
import {
  anotherModel,
  goesWith,
  isBookAbout,
  isExtraFor,
  isKit,
} from '../packages/domain/discovery-guard';
import { parseQueryIntent, shopWords } from '../packages/domain/query-intent';
import { planLookup } from '../packages/jobs/discovery';
import type { ScrapedProduct } from '../packages/providers/scraper';

describe('a spare part never stands in for the thing itself', () => {
  it.each([
    ['2 Pack Filter Replacement for Dyson V12 Detect Slim', 'Dyson V12 Detect Slim'],
    ['Dyson V12 Filter', 'Dyson V12 Detect Slim'],
    ['Dyson Vacuum Filter for V12 and V15', 'Dyson V12'],
    ['Silicone Sealing Ring for Instant Pot Duo 6 Qt', 'Instant Pot Duo'],
    ['Office Chair Cushion', 'office chair'],
    ['Shockproof Back Cover for iPhone 16', 'iPhone 16'],
    ['Samsung Galaxy S25 Ultra Shockproof Back Cover', 'Samsung Galaxy S25 Ultra'],
    ['Fossil Watch Strap', 'Fossil watch for men'],
    ['Yoga Mat Bag', 'yoga mat 6mm'],
    ['Hook for Baby Stroller', 'baby stroller'],
    ['Paper Liners for Philips Air Fryer, 100 pcs', 'Philips air fryer'],
  ])('%s goes with "%s"', (title, question) => {
    expect(isExtraFor(title, question)).toBe(true);
  });
  it.each([
    ['Dyson V12 Detect Slim Cordless Vacuum Cleaner with HEPA Filter', 'Dyson V12 Detect Slim'],
    ['Dyson V12 Detect Slim Total Clean Vacuum Cleaner for Home', 'Dyson V12 Detect Slim'],
    ['Filter for Dyson V12 Detect Slim', 'filter for Dyson V12'],
    ['Nike Pegasus 41 Running Shoes for Men', 'running shoes for men'],
    ['Office Chair with Cushion and Headrest', 'office chair'],
    ['boAt Airdopes 141 Bluetooth Earbuds with Charging Case', 'boAt Airdopes 141'],
    ['Apple MacBook Air M4 13 inch Laptop with Charger', 'MacBook Air M4'],
    ['Cotton King Size Bedsheet with 2 Pillow Covers', 'king size cotton bed sheet'],
    ['Stroller for Baby 0-3 Years', 'baby stroller'],
    ['Skybags Trolley Bag 24 inch', 'trolley bag 24 inch'],
    ['Study Table with Drawers and Book Stand', 'study table with drawers'],
    ['Prestige Popular 5 L Outer Lid Pressure Cooker', 'Prestige pressure cooker 5 litre'],
    ['Fossil Men Leather Strap Watch', 'Fossil watch for men'],
    ['Ambrane 20000mAh Power Bank', 'power bank 20000mah'],
    ['TP-Link Archer AX55 WiFi 6 Router', 'TP-Link Archer AX55'],
    ['Yonex Astrox 88D Pro Badminton Racquet', 'Yonex Astrox 88D'],
  ])('%s is "%s"', (title, question) => {
    expect(isExtraFor(title, question)).toBe(false);
  });
});

describe('a sister model comes after the model asked for', () => {
  it.each([
    ['Apple iPhone 16 Plus (Ultramarine, 128 GB)', 'iPhone 16'],
    ['Apple iPhone 16 Pro Max 256 GB', 'iPhone 16 Pro'],
    ['Nothing Phone (3a) Lite (White, 128 GB)', 'Nothing Phone 3a'],
    ['REDMI Note 14 Pro 5G', 'Redmi Note 14'],
    ['REDMI Note 14 5G Pro+', 'Redmi Note 14'],
    ['Samsung Galaxy S25+ 5G', 'Samsung Galaxy S25'],
    ['Samsung Galaxy S25 Ultra 5G', 'galaxy s25'],
    ['Nikon Z50 II Body', 'Nikon Z50'],
    ['Sony PS5 Pro Console', 'PS5'],
  ])('%s is not "%s"', (title, question) => {
    expect(anotherModel(title, question)).toBe(true);
  });
  it.each([
    ['Apple iPhone 16 (Teal, 128 GB)', 'iPhone 16'],
    ['Apple iPhone 16 128 GB: 5G Mobile Phone', 'iPhone 16'],
    ['Samsung Galaxy S25 Ultra 5G', 'Samsung Galaxy S25 Ultra'],
    ['Samsung Galaxy S25+ 5G', 'Samsung Galaxy S25+'],
    ['Samsung 55 inch 4K Ultra HD Smart TV', '55 inch 4k tv'],
    ['Prestige Popular 5 Litre Pro Cooker', 'Prestige pressure cooker 5 litre'],
    ['Nike Air Max 90', 'air max 90'],
    ['LG 7 Kg 5 Star Washing Machine Pro', 'washing machine 7kg'],
    ['Office Chair Pro', 'office chair'],
  ])('%s is "%s"', (title, question) => {
    expect(anotherModel(title, question)).toBe(false);
  });
});

describe('a book about a thing is not the thing', () => {
  it.each([
    ["David Busch's Nikon Z50 II Guide to Digital Photography", 'Nikon Z50 II', true],
    ['Kindle Paperwhite: Complete User Guide', 'Kindle Paperwhite', true],
    ['Nikon Z50 II - Das große Praxisbuch', 'Nikon Z50 II', true],
    ['DJI Mini 4 Pro Guía del Usuario para Principiantes', 'DJI Mini 4 Pro', true],
    ['DJI Mini 4 Pro Benutzerhandbuch', 'DJI Mini 4 Pro', true],
    ['Instant Pot Duo Crisp Cookbook', 'Instant Pot Duo', true],
    ['Instant Pot Duo Recetas: 100 platos', 'Instant Pot Duo', true],
    ['Instant Pot Duo Rezepte', 'Instant Pot Duo', true],
    ['Atomic Habits Workbook', 'Atomic Habits', true],
    ['Atomic Habits: Tiny Changes, Remarkable Results', 'Atomic Habits', false],
    ['The Psychology of Money', 'psychology of money', false],
    ["Harry Potter and the Philosopher's Stone", 'harry potter', false],
    ['1984', '1984', false],
    ['Nikon Z50 II For Dummies', 'nikon z50 ii guide', false],
    ['101 Panchatantra Stories', '101 Panchatantra', false],
  ])('%s for "%s": %s', (title, question, about) => {
    expect(isBookAbout(title, question)).toBe(about);
  });
});

describe('the way people really type', () => {
  it.each([
    ['best gaming laptop under 80000 on amazon', 'gaming laptop'],
    ['smart watch under 3000', 'smart watch'],
    ['mujhe 500 ke andar earphones chahiye', 'earphones'],
    ['noise cancelling headphones under ₹5,000', 'noise cancelling headphones'],
    ['Sony WH-1000XM5', 'sony wh-1000xm5'],
    ['books', 'books'],
  ])('asks a shop for "%s" with "%s"', (typed, asked) => {
    expect(shopWords(typed)).toBe(asked);
  });
  it('understands a budget in Hinglish', () => {
    const intent = parseQueryIntent('mujhe 500 ke andar earphones chahiye');
    expect(intent).toMatchObject({ maxPaise: 50_000, category: 'audio' });
    expect(intent.text).not.toMatch(/mujhe|chahiye|andar/);
    expect(parseQueryIntent('2000 rupaye se kam ka mixer').maxPaise).toBe(200_000);
  });
});

describe('the judge of one listing', () => {
  const listing = (title: string, rupees: number, attributes: Record<string, string> = {}) =>
    ({
      store: 'Croma',
      externalId: '100001',
      url: 'https://www.croma.com/x/p/100001',
      title,
      imageUrl: null,
      itemPrice: rupees * 100,
      shipping: null,
      charges: 0,
      stock: true,
      condition: 'new',
      seller: '',
      attributes,
      observedAt: Date.now(),
      parserVersion: 'test',
      status: 'VERIFIED',
    }) as ScrapedProduct;
  it.each([
    ['gaming laptop under 80000', 'HP Victus Ryzen 5 Gaming Laptop 15.6 inch', 74_990, 'yes'],
    ['gaming laptop under 80000', 'HP Victus Ryzen 7 Gaming Laptop 15.6 inch', 104_990, 'over'],
    ['gaming laptop under 80000', 'Dell Alienware Gaming Laptop 16 inch', 261_990, 'no'],
    ['Dyson V12 Detect Slim', 'Filter for Dyson V12 Detect Slim', 899, 'extra'],
    ['air fryer', 'Pigeon Healthifry 4.2 L Digital Air Fryer', 2_899, 'yes'],
    ['air fryer', 'Croma 1.5 Ton Split AC', 32_990, 'no'],
  ])('"%s": %s for %i is %s', (question, title, rupees, verdict) => {
    expect(planLookup(question).judge(listing(title, rupees))).toBe(verdict);
  });
  it('takes the book itself and leaves the book about it', () => {
    const book = { ISBN: '9781847941831' };
    expect(planLookup('Atomic Habits').judge(listing('Atomic Habits', 499, book))).toBe('yes');
    expect(
      planLookup('Nikon Z50 II').judge(listing('Nikon Z50 II Guide to Photography', 1999, book)),
    ).toBe('extra');
  });
  it('knows a kit from the thing alone', () => {
    expect(isKit('Raspberry Pi 5 8GB Starter Kit', 'raspberry pi 5')).toBe(true);
    expect(isKit('Raspberry Pi 5 8GB Board', 'raspberry pi 5')).toBe(false);
    expect(isKit('First Aid Kit', 'first aid kit')).toBe(false);
  });
});

describe('found with thirty people searching at once', () => {
  it('a dust bin is not the vacuum cleaner and a guide book is not the drone', async () => {
    const { isBookAbout, isExtraFor } = await import('../packages/domain/discovery-guard');
    expect(
      isExtraFor('V12 Dust Bin Compatible with Dyson V9 SV20 Detect Slim', 'Dyson V12 Detect Slim'),
    ).toBe(true);
    expect(
      isExtraFor(
        'Dyson V12 Detect Slim Total Clean Cordless Vacuum, 0.35 L Dust Bin',
        'Dyson V12 Detect Slim',
      ),
    ).toBe(false);
    expect(isExtraFor('Milton 10 L Dust Bin with Lid', 'dust bin')).toBe(false);
    expect(isBookAbout('Dji Mini 4 Pro Leitfaden', 'DJI Mini 4 Pro')).toBe(true);
    expect(isBookAbout('Atomic Habits: Tiny Changes', 'Atomic Habits')).toBe(false);
  });
});

describe('one plain word: the thing itself stands in front', () => {
  it.each([
    ['guitar', 'Juarez Acoustic Guitar, 38 Inch Cutaway, Rosewood', true],
    ['guitar', 'Yamaha F310, 6-Strings Acoustic Guitar, Tobacco Brown', true],
    ['guitar', 'Kadence Slowhand Premium Jumbo Semi Acoustic Guitar Black', true],
    ['guitar', 'Number Plates Big Wall Sign Rock Zone Guitar Music Theme', false],
    ['guitar', "The Roadster Lifestyle Co. Men's Black Guitar Leather Bracelet", false],
    ['rice', 'India Gate Basmati Rice Classic, 5kg', false],
    ['rice', 'Daawat Rozana Super Basmati Rice 5 kg', true],
    ['rice', 'Pigeon Rice Cooker 1.8 L', false],
    ['smart watch', 'boAt Wave Call 3 Smartwatch', true],
    ['phone', 'REDMI Note 14 5G (Mystique White, 256 GB)', true],
    ['office chair', 'Green Soul Seoul Office Chair, Mid Back', true],
    ['office chair', 'Office Chair Wheels Replacement', false],
    ['water bottle', 'Milton Thermosteel Flask Bottle 1 L, Water Bottle for Office', true],
    ['iPhone 16', 'Apple iPhone 16 (128GB, Black)', true],
  ])('%s: %s', async (question, title, itself) => {
    const { namesItself } = await import('../packages/domain/discovery-guard');
    expect(namesItself(title, question)).toBe(itself);
  });
});

it('a toy or a wall sign of the thing comes later, unless it was asked for', async () => {
  const { isImageOf } = await import('../packages/domain/discovery-guard');
  expect(isImageOf('Bottle Caps Wall Decor Sign Premier League Football', 'football')).toBe(true);
  expect(isImageOf('Kidoyz 8 Keys Battery Operated Guitar', 'guitar')).toBe(true);
  expect(isImageOf('Yamaha F310 Acoustic Guitar', 'guitar')).toBe(false);
  expect(isImageOf('Ajanta Wall Clock', 'wall clock')).toBe(false);
});

describe('a book about the thing is not the thing', () => {
  it.each([
    [
      'The UK Instant Pot Duo Electric Pressure Cooker Cookbook For Beginners',
      'home-kitchen',
      'Instant Pot Duo',
      true,
    ],
    ['Dji Mini 4 Pro', 'books', 'DJI Mini 4 Pro', true],
    ['DJI Mini 4 Pro Fly More Combo', 'cameras', 'DJI Mini 4 Pro', false],
    [
      'Instant Pot Duo 6QT(5.7L) 7-in-1 Electric Pressure Cooker',
      'home-kitchen',
      'Instant Pot Duo',
      false,
    ],
    ['Air Fryer Cookbook', 'books', 'air fryer cookbook', false],
    ['The Complete Air Fryer Cookbook', 'appliances', 'air fryer recipes', false],
    ['Atomic Habits: Tiny Changes, Remarkable Results', 'books', 'Atomic Habits', false],
    [
      'GetZget Universal Props Holder Belt Compatible DJI Mini 4 Pro Drone',
      'cameras',
      'DJI Mini 4 Pro',
      true,
    ],
    ['GoPro Media Mod for Hero 12 Black/Hero 11 Black', 'cameras', 'gopro hero 25', true],
    ['GoPro Hero 12 Waterproof Action Camera', 'cameras', 'gopro hero 25', false],
    [
      'Dyazo 6 Angles Ergonomic Foldable Tabletop Laptop/Desktop Riser Stand Holder Compatible for MacBook',
      'laptops',
      'laptop under 500',
      true,
    ],
    [
      'GIZGA Club-laptop Neoprene Reversible for 15.6-inches Laptop Sleeve - Black-Red',
      'laptops',
      'laptop under 500',
      true,
    ],
    ['24Pcs Glass Table Top Anti Slip Pads, 20mm', 'furniture', 'glass table', true],
    ['HomeWiz Washing Machine Vibration Pads | Pack of 4', 'appliances', 'washing machine 100 kg', true],
    ['HP 15 (2026) Laptop for Home or Work, 16GB RAM', 'laptops', 'laptop under 500', false],
    ['Epson 003 Ink Bottle Compatible Black', 'computers', 'epson 003 ink bottle', false],
    ['DJI Mini 4 Pro User Guide', 'books', '', false],
  ])('%s, asked for "%s %s"', (name, category, question, aside) => {
    expect(goesWith({ name, category }, question)).toBe(aside);
  });

  it('stands behind the thing and wins no medal', () => {
    const now = Date.now();
    const thing = (id: string, name: string, category: string) =>
      ({
        id,
        slug: id,
        name,
        brand: 'Instant Pot',
        category,
        attributes: {},
      }) as unknown as Product;
    const price = (productId: string, itemPrice: number) =>
      ({
        id: `o-${productId}`,
        productId,
        store: 'Amazon',
        itemPrice,
        stock: true,
        shipping: 0,
        charges: 0,
        discount: 0,
        currency: 'INR',
        accepted: true,
        condition: 'new',
        observedAt: now - 1000,
        validUntil: now + 3600000,
        displayAllowed: true,
      }) as unknown as Offer;
    const decision = resolveSearchDecision({
      products: [
        thing('b', 'Instant Pot Duo Crisp Cookbook', 'home-kitchen'),
        thing('p', 'Instant Pot Duo 6QT Electric Pressure Cooker', 'home-kitchen'),
        thing('q', 'Instant Pot Duo 3QT Electric Pressure Cooker', 'home-kitchen'),
      ],
      offers: [price('b', 23900), price('p', 1198900), price('q', 1199000)],
      rawQuery: 'Instant Pot Duo',
      now,
    });
    expect(decision.groups[0].items.at(-1)?.p.id).toBe('b');
    expect(decision.topPicks.map((t) => t.product.id)).not.toContain('b');
    expect(decision.topPicks.length).toBeGreaterThan(0);
  });
});
