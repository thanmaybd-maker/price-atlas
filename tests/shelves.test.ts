import { describe, expect, it } from 'vitest';
import { hasPositiveCategoryEvidence } from '../packages/matching/index';
import { retailerCapabilitySummary, STORE_NAMES } from '../packages/domain/retailers';

const onShelf = (name: string) => hasPositiveCategoryEvidence({ name, category: 'phones' }, 'phones');

describe('what stands on the phone shelf', () => {
  it.each([
    'YAROH 31v_K8 Wireless Mic Set',
    'Digitek Collar Microphone for Mobile',
    'DJI Osmo Mobile Gimbal',
    'Mi Power Bank 20000 mAh',
    'Tygot Tripod with Phone Mount',
  ])('%s does not', (name) => expect(onShelf(name)).toBe(false));
  it.each([
    'Nothing Phone (4a) Pro (Black, 8GB, 128GB)',
    'Apple iPhone 15 (Blue, 128 GB)',
    'Nokia 105 Single SIM',
    'realme P4 Lite (Sea Blue, 64 GB)',
  ])('%s does', (name) => expect(onShelf(name)).toBe(true));
});

describe('the shops we name', () => {
  it('are the ones the database knows', () => {
    expect(retailerCapabilitySummary(new Set(['Amazon', 'Toycra'])).map((s) => s.store)).toEqual([
      'Amazon',
      'Toycra',
    ]);
  });
  it('are the old ones where no database can be asked', () => {
    const names = retailerCapabilitySummary().map((s) => s.store);
    expect(names).toHaveLength(28);
    expect(names).not.toContain('Toycra');
    expect(STORE_NAMES).toContain('Toycra');
  });
});
