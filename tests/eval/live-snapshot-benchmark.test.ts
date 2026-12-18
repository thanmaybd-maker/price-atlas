import { describe, expect, it } from 'vitest';
import { resolveSearchDecision } from '../../packages/domain/relaxation';
import type { Offer, Product } from '../../packages/domain/index';
import { categoryFor } from '../../packages/matching/index';

const NOW = Date.parse('2026-12-16T00:00:00Z');

function liveProd(
  id: string,
  name: string,
  brand: string,
  attrs: Record<string, string> = {},
): Product {
  return {
    id,
    slug: id,
    name,
    brand,
    category: categoryFor(name, attrs),
    color: attrs.Color || 'Black',
    subtitle: '',
    description: name,
    attributes: attrs,
    basePrice: 0,
    accent: '#23455c',
    sourceKind: 'live',
  };
}

function liveOffer(productId: string, store: Offer['store'], paise: number): Offer {
  return {
    id: `off-${productId}`,
    productId,
    store,
    itemPrice: paise,
    shipping: 0,
    charges: 0,
    discount: 0,
    currency: 'INR',
    stock: true,
    condition: 'new',
    accepted: true,
    displayAllowed: true,
    alertsAllowed: true,
    historyAllowed: true,
    source: 'retailer',
    observedAt: NOW - 60_000,
    validUntil: NOW + 3600_000,
    purchaseUrl: `https://example.com/${productId}`,
  };
}

describe('Live Catalog Confounder & Professor Regression Benchmark', () => {
  // Exact real-world failure cases extracted from live 6,850-product investigation
  const confounderCatalog: Product[] = [
    liveProd('sony-zx110a', 'SONY ZX110A Wired without Mic', 'Sony'),
    liveProd('sony-speaker-acc', 'Sony SRS-XB100 Carrying Strap Case', 'Sony'),
    liveProd('lip-phone-pod', 'Rhode Peptide Lip Shape & Phone Pod Balm', 'Rhode'),
    liveProd('nokia-105', 'Nokia 105 Classic Dual SIM Feature Phone', 'Nokia'),
    liveProd('lava-a1', 'Lava A1 Josh Keypad Mobile Phone', 'Lava'),
    liveProd('sony-xperia', 'Sony Xperia 1 VI 5G 256 GB Smartphone', 'Sony'),
    liveProd('track-pants', 'Nivia Kids Sports Track Pants Black', 'Nivia'),
    liveProd('foot-care', 'Scholl Cracked Heel Foot Care Cream', 'Scholl'),
    liveProd('rack-cab-only', 'Valrack 9U Wall Mount Server Rack Enclosure Cabinet', 'Valrack'),
    liveProd('poweredge-rack', 'Dell PowerEdge R250 1U Rack Server Xeon E-2314 16GB', 'Dell'),
    liveProd('desktop-ram', 'Corsair Vengeance 16GB DDR5 Desktop RAM', 'Corsair'),
    liveProd('rocker-switch', 'Anchor Roma Modular Electrical Rocker Switch 6A', 'Anchor'),
    liveProd('gpu-server', 'Supermicro AI GPU Server 4U Dual Xeon 8x H100', 'Supermicro'),
    liveProd('chromebook-4gb', 'HP Chromebook 14a 4GB RAM 64GB eMMC Storage Laptop', 'HP'),
    liveProd('lenovo-64gb', 'Lenovo ThinkPad P16 Workstation 64GB RAM 1TB SSD', 'Lenovo'),
    liveProd('table-4x6', 'Wakefit Sheesham Dining Table 4 ft x 6 ft', 'Wakefit', {
      Size: '4 ft x 6 ft',
    }),
    liveProd('cardboard-box', 'Shipping Cardboard Box 4x6x4 inch Pack of 10', 'Solimo', {
      Size: '4 x 6 inch',
    }),
    liveProd('face-wash', 'Himalaya Face Wash 100ml', 'Himalaya'),
  ];

  const offers: Offer[] = [
    liveOffer('sony-zx110a', 'Flipkart', 79900),
    liveOffer('sony-speaker-acc', 'Amazon', 69900),
    liveOffer('lip-phone-pod', 'Nykaa', 149900),
    liveOffer('nokia-105', 'Croma', 129900),
    liveOffer('lava-a1', 'JioMart', 109900),
    liveOffer('sony-xperia', 'Amazon', 9999900),
    liveOffer('track-pants', 'Flipkart', 49900),
    liveOffer('foot-care', 'Amazon', 29900),
    liveOffer('rack-cab-only', 'Amazon', 750000),
    liveOffer('poweredge-rack', 'Dell India', 12500000),
    liveOffer('desktop-ram', 'MDComputers', 450000),
    liveOffer('rocker-switch', 'Amazon', 19900),
    liveOffer('gpu-server', 'Lenovo', 85000000),
    liveOffer('chromebook-4gb', 'Flipkart', 2199900),
    liveOffer('lenovo-64gb', 'Lenovo', 18500000),
    liveOffer('table-4x6', 'Wakefit', 2499900),
    liveOffer('cardboard-box', 'Amazon', 39900),
    liveOffer('face-wash', 'Nykaa', 24900),
  ];

  it('excludes Sony wired headphones, speaker straps, and Phone Pod balm from "Sony mobiles under ₹2,000"', () => {
    const res = resolveSearchDecision({
      products: confounderCatalog,
      offers,
      rawQuery: 'Sony mobiles under ₹2,000',
      now: NOW,
    });
    const ids = res.groups.flatMap((g) => g.items.map((i) => i.p.id));
    expect(ids).not.toContain('sony-zx110a');
    expect(ids).not.toContain('sony-speaker-acc');
    expect(ids).not.toContain('lip-phone-pod');
    expect(res.groups[0].items.map((i) => i.p.id)).toEqual(
      expect.arrayContaining(['nokia-105', 'lava-a1']),
    );
  });

  it('excludes track pants, foot care, and bare rack enclosures from "Rack server"', () => {
    const res = resolveSearchDecision({
      products: confounderCatalog,
      offers,
      rawQuery: 'Rack server',
      now: NOW,
    });
    const ids = res.groups.flatMap((g) => g.items.map((i) => i.p.id));
    expect(ids).toContain('poweredge-rack');
    expect(ids).not.toContain('track-pants');
    expect(ids).not.toContain('foot-care');
    expect(ids).not.toContain('rack-cab-only');
  });

  it('excludes desktop RAM and electrical switches from "AI server"', () => {
    const res = resolveSearchDecision({
      products: confounderCatalog,
      offers,
      rawQuery: 'AI server',
      now: NOW,
    });
    const ids = res.groups.flatMap((g) => g.items.map((i) => i.p.id));
    expect(ids).toContain('gpu-server');
    expect(ids).not.toContain('desktop-ram');
    expect(ids).not.toContain('rocker-switch');
  });

  it('never marks a 4GB Chromebook as exact match for "128 GB RAM, 64 GB storage laptop"', () => {
    const res = resolveSearchDecision({
      products: confounderCatalog,
      offers,
      rawQuery: '128 GB RAM, 64 GB storage laptop',
      now: NOW,
    });
    expect(res.tier).not.toBe('exact');
    expect(res.impossibleSpec).toBeTruthy();
    const topId = res.groups[0]?.items[0]?.p.id;
    expect(topId).toBe('lenovo-64gb');
    expect(topId).not.toBe('chromebook-4gb');
  });

  it('returns measured 4x6 table and excludes cardboard boxes & face wash on "Table 4 by 6"', () => {
    const res = resolveSearchDecision({
      products: confounderCatalog,
      offers,
      rawQuery: 'Table 4 by 6',
      now: NOW,
    });
    const ids = res.groups.flatMap((g) => g.items.map((i) => i.p.id));
    expect(ids).toContain('table-4x6');
    expect(ids).not.toContain('cardboard-box');
    expect(ids).not.toContain('face-wash');
  });
});
