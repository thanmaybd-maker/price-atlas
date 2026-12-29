import { describe, expect, it } from 'vitest';
import { isExtraFor } from '../packages/domain/discovery-guard';
import { parseQueryIntent } from '../packages/domain/query-intent';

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

describe('the way people really type', () => {
  it('understands a budget in Hinglish', () => {
    const intent = parseQueryIntent('mujhe 500 ke andar earphones chahiye');
    expect(intent).toMatchObject({ maxPaise: 50_000, category: 'audio' });
    expect(intent.text).not.toMatch(/mujhe|chahiye|andar/);
    expect(parseQueryIntent('2000 rupaye se kam ka mixer').maxPaise).toBe(200_000);
  });
});
