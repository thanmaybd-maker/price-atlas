import { describe, expect, it } from 'vitest';
import { matchesQuery, measureConflict } from '../packages/domain/search';
import { isPrice } from '../packages/domain/index';
import { cardOffer } from '../packages/database/postgres';
import type { ScrapedProduct } from '../packages/providers/scraper';

const fits = (name: string, question: string) =>
  matchesQuery({ name, brand: '', subtitle: '' }, question);

describe('figures that a buyer means exactly', () => {
  it('a 3 star machine is no answer to a 5 star one, wherever the 5 stands in its name', () => {
    const five = 'LG 4 in 1 Convertible 1.5 Ton 5 Star Inverter Split AC';
    const three = 'LG 1.5 Ton 3 Star Split AC, Cools at 52 Degree, Fan Speed 5 Steps';
    const small = 'LG 1 Ton 5 Star 6 in 1 Convertible Inverter Split AC (1.5 m cable)';
    for (const question of ['LG 1.5 ton 5 star split AC', '1.5 ton 5 star ac', '1.5ton 5-star ac']) {
      expect(fits(five, question), question).toBe(true);
      expect(fits(three, question), question).toBe(false);
      expect(fits(small, question), question).toBe(false);
    }
  });
  it.each([
    ['Samsung 7 kg Fully Automatic Washing Machine, 8 programs', '8 kg washing machine'],
    ['Hawkins 3 Litre Pressure Cooker, 5 year warranty', '5 litre pressure cooker'],
    ['Philips 9W LED Bulb Pack of 12', '12w led bulb'],
    ['Mi 10,000 mAh Power Bank, 20000 cycles', '20000mah power bank'],
  ])('%s is not %s', (title, question) => expect(measureConflict(title, question)).toBe(true));
  it.each([
    ['Philips 9 W (60 W equivalent) LED Bulb', '60w led bulb'],
    ['Mi 20,000 mAh Power Bank', '20000mah power bank'],
    ['LG 8.0 kg Washing Machine', '8kg washing machine'],
    ['Godrej 1.5 Ton Split AC', '1.5 ton 5 star ac'],
    ['LG 9 kg Washing Machine', 'washing machine above 7 kg'],
    ['iPhone 16 128 GB', 'iphone 16'],
  ])('%s does not speak against %s', (title, question) =>
    expect(measureConflict(title, question)).toBe(false),
  );
});

it('one paisa is a placeholder, not a price', () => {
  expect([null, 1, 99, 100, 6990000].map(isPrice)).toEqual([false, false, false, true, true]);
  const card = { store: 'Croma', externalId: '1', itemPrice: 1, attributes: {} };
  expect(cardOffer(card as unknown as ScrapedProduct, 'p', 'run')).toBeNull();
});
