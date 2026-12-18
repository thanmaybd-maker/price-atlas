import { describe, expect, it } from 'vitest';
import type { Offer, Product } from '../packages/domain/index';
import { optimizeBasket } from '../packages/domain/basket-optimizer';
import { findCompatibleAccessories } from '../packages/domain/compatibility';
import { cosineSimilarity, embedText, toPgVector } from '../packages/domain/semantic-embedder';

const NOW = Date.now();

const p = (
  id: string,
  name: string,
  category: Product['category'],
  attributes: Record<string, string> = {},
): Product => ({
  id,
  slug: id,
  name,
  brand: 'Demo',
  category,
  color: '',
  subtitle: '',
  description: '',
  attributes,
  basePrice: 100000,
  accent: '#000',
});

const o = (
  productId: string,
  store: Offer['store'],
  rupees: number,
  shipping: number | null = 0,
): Offer => ({
  id: `${productId}-${store}`,
  productId,
  store,
  itemPrice: rupees * 100,
  shipping,
  charges: 0,
  discount: 0,
  currency: 'INR',
  stock: true,
  accepted: true,
  condition: 'new',
  observedAt: NOW - 60_000,
  validUntil: NOW + 3_600_000,
  historyAllowed: true,
  alertsAllowed: true,
  displayAllowed: true,
  seller: 'Seller',
  context: '',
});

describe('Price Atlas 2.0 feature modules (basket optimizer, compatibility, semantic embedder)', () => {
  it('optimizes single-store vs split-store basket including delivery rules', () => {
    const products = [
      p('phone-a', 'Budget Phone A', 'phones'),
      p('mouse-b', 'Wireless Mouse B', 'accessories'),
    ];
    const offers = [
      o('phone-a', 'Amazon', 1500, 0),
      o('phone-a', 'Flipkart', 1800, 0),
      o('mouse-b', 'Amazon', 400, 0),
      o('mouse-b', 'Flipkart', 250, 4000),
    ];
    const res = optimizeBasket(
      [
        { productId: 'phone-a', qty: 1 },
        { productId: 'mouse-b', qty: 1 },
      ],
      products,
      offers,
      NOW,
    );
    expect(res.bestSingleStore?.store).toBe('Amazon');
    expect(res.bestSingleStore?.totalKnownPaise).toBe(190000);
    expect(res.optimalSplit?.totalKnownPaise).toBe(179000);
    expect(res.recommended).toBe('split-stores');
    expect(res.savingsPaise).toBe(11000);
  });

  it('finds verified model-matched & dimension-matched compatible accessories', () => {
    const pixel = p('pixel-9', 'Google Pixel 9', 'phones', { Model: 'Pixel 9' });
    const table = p('tbl', 'Dining Table 4x6 ft', 'furniture', {
      'Product Dimensions': '4 x 6 ft',
    });
    const catalog = [
      pixel,
      table,
      p('case-px', 'Spigen Case for Google Pixel 9', 'accessories'),
      p('case-ip', 'Spigen Case for iPhone 16', 'accessories'),
      p('cover-4x6', 'Waterproof Table Cover 4x6 ft', 'accessories'),
      p('cover-2x3', 'Waterproof Table Cover 2x3 ft', 'accessories'),
    ];
    const pxMatches = findCompatibleAccessories(pixel, catalog);
    expect(pxMatches.map((m) => m.product.id)).toContain('case-px');
    expect(pxMatches.map((m) => m.product.id)).not.toContain('case-ip');

    const tblMatches = findCompatibleAccessories(table, catalog);
    expect(tblMatches.map((m) => m.product.id)).toContain('cover-4x6');
    expect(tblMatches.map((m) => m.product.id)).not.toContain('cover-2x3');
  });

  it('produces normalized 128-dim semantic embeddings with domain concept alignment', () => {
    const q = embedText('laptop for coding and light gaming');
    const good = embedText('Lenovo LOQ Gaming Laptop 16GB RAM RTX 4050');
    const bad = embedText('Cotton Floral Kurti Set');
    expect(q).toHaveLength(128);
    expect(cosineSimilarity(q, good)).toBeGreaterThan(cosineSimilarity(q, bad));
    expect(toPgVector(q)).toMatch(/^\[[-\d.,e]+\]$/);
  });
});
