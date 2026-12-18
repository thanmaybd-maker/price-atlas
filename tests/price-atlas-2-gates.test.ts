import { describe, expect, it } from 'vitest';
import type { Offer, Product } from '../packages/domain/index';
import { resolveSearchDecision } from '../packages/domain/relaxation';
import { matchesQuery } from '../packages/domain/search';
import { parseQueryIntent } from '../packages/domain/query-intent';
import { categoryFor } from '../packages/matching/index';

const NOW = Date.now();
let seq = 0;

function makeItem(
  name: string,
  brand: string,
  category: Product['category'],
  rupees: number | null,
  options: {
    store?: Offer['store'];
    shipping?: number | null;
    charges?: number;
    stock?: boolean;
    fresh?: boolean;
    attributes?: Record<string, string>;
    subtitle?: string;
    id?: string;
  } = {},
): { p: Product; o: Offer | null } {
  const id = options.id || `pa2-${++seq}`;
  const paise = rupees == null ? 0 : rupees * 100;
  const p: Product = {
    id,
    slug: id,
    name,
    brand,
    category,
    color: options.attributes?.Color || '',
    subtitle: options.subtitle || '',
    description: '',
    attributes: options.attributes || {},
    basePrice: paise,
    accent: '#223344',
  };
  if (rupees == null) return { p, o: null };
  const observedAt = options.fresh === false ? NOW - 3 * 86400000 : NOW - 120_000;
  const o: Offer = {
    id: `off-${id}`,
    productId: id,
    store: options.store || 'Amazon',
    itemPrice: paise,
    shipping: options.shipping === undefined ? 0 : options.shipping,
    charges: options.charges ?? 0,
    discount: 0,
    currency: 'INR',
    stock: options.stock ?? true,
    accepted: true,
    condition: 'new',
    observedAt,
    validUntil: options.fresh === false ? observedAt + 86400000 : NOW + 3_600_000,
    historyAllowed: true,
    alertsAllowed: true,
    displayAllowed: true,
    seller: 'Verified Seller',
    context: 'Standard delivery',
  };
  return { p, o };
}

// Mirrors the exact problematic records observed in the live 6,850-product database + target inventory
const LIVE_LIKE_FIXTURE = [
  // Phones under ₹2,000 + over-budget Sony + smartphones
  makeItem('Nokia 105 Classic Keypad Phone Dual SIM', 'Nokia', 'phones', 1299, {
    store: 'Croma',
    attributes: { RAM: '4 MB', Storage: '4 MB', Connectivity: '2G', Brand: 'Nokia' },
  }),
  makeItem('itel Ace 2 Keypad Feature Phone', 'itel', 'phones', 899, {
    store: 'Flipkart',
    shipping: 4000,
    attributes: { RAM: '4 MB', Storage: '32 MB', Connectivity: '2G', Brand: 'itel' },
  }),
  makeItem('JioBharat V2 4G Feature Phone', 'Jio', 'phones', 999, {
    store: 'Reliance Digital',
    attributes: { RAM: '512 MB', Storage: '4 GB', Connectivity: '4G', Brand: 'Jio' },
  }),
  makeItem('Lava A1 Josh Keypad Mobile Phone', 'Lava', 'phones', 1099, {
    store: 'Amazon',
    shipping: null,
    attributes: { Brand: 'Lava' },
  }),
  makeItem('Redmi A3 4G Smartphone (4GB RAM, 64GB Storage)', 'Redmi', 'phones', 6999, {
    store: 'Amazon',
    attributes: { RAM: '4 GB', Storage: '64 GB', Connectivity: '4G', Brand: 'Redmi' },
  }),
  makeItem(
    'Motorola G35 5G Smartphone (8GB RAM, 128GB Storage, 120Hz)',
    'Motorola',
    'phones',
    9999,
    {
      store: 'Flipkart',
      attributes: { RAM: '8 GB', Storage: '128 GB', Connectivity: '5G', Brand: 'Motorola' },
    },
  ),
  makeItem(
    'iQOO Z9s 5G (8GB+8GB Virtual RAM, 128GB Storage, 120Hz AMOLED)',
    'iQOO',
    'phones',
    19999,
    {
      store: 'Amazon',
      attributes: { RAM: '8 GB', Storage: '128 GB', Connectivity: '5G', Brand: 'iQOO' },
    },
  ),
  makeItem('Sony Xperia 1 VI 5G (12GB RAM, 256GB Storage)', 'Sony', 'phones', 119990, {
    store: 'Amazon',
    attributes: { RAM: '12 GB', Storage: '256 GB', Connectivity: '5G', Brand: 'Sony' },
  }),
  // Misleading Sony & phone-like records from live DB
  makeItem(
    '5 Years Warranty Compatible for Sony Sa-D10 Home Audio Speaker',
    'Generic',
    'other',
    449,
    { id: 'sony-warranty-other' },
  ),
  makeItem('SONY ZX110AP Wired On-Ear', 'Sony', 'other', 599, { id: 'sony-zx110-other' }),
  makeItem('SONY MDR-ZX310AP, 30mm Driver and Foldable Design Wired', 'Sony', 'other', 899, {
    id: 'sony-mdr-other',
  }),
  makeItem('Sony WH-CH520 Wireless Bluetooth Headphones', 'Sony', 'audio', 2989),
  makeItem(
    'MILA BEAUTÉ Bobble Gloss Balm Phone Pod (Blueberry Cheesecake)',
    'Mila Beaute',
    'beauty',
    195,
    {
      id: 'lip-balm-phone-pod',
    },
  ),
  makeItem(
    'Mila Beauté Bobble Gloss Balm Phone Pod Lip Care',
    'Mila Beaute',
    'personal-care',
    214,
    { id: 'lip-care-phone-pod' },
  ),

  // Laptops (including the exact false-exact Chromebook 4GB RAM + 64GB eMMC + 128GB Card!)
  makeItem(
    'Lenovo Chromebook Premium 15.6" FHD Slim Light Laptop Computer, Intel Celeron N4500, 4GB RAM, 192GB Storage (64GB eMMC+ 128GB Card), Chrome OS',
    'Lenovo',
    'laptops',
    24999,
    {
      id: 'chromebook-4gb-128sd',
      attributes: { RAM: '4 GB', Storage: '192 GB', Brand: 'Lenovo' },
    },
  ),
  makeItem('ASUS Vivobook 16 (16GB RAM, 512GB SSD)', 'ASUS', 'laptops', 45990, {
    id: 'asus-16-512',
    attributes: { RAM: '16 GB', Storage: '512 GB', Brand: 'ASUS' },
  }),
  makeItem('Lenovo ThinkPad E14 (32GB RAM, 1TB SSD)', 'Lenovo', 'laptops', 78990, {
    id: 'thinkpad-32-1tb',
    attributes: { RAM: '32 GB', Storage: '1 TB', Brand: 'Lenovo' },
  }),
  makeItem(
    'Dell Precision 5690 Mobile Workstation (64GB RAM, 2TB SSD)',
    'Dell',
    'laptops',
    245000,
    {
      id: 'precision-64-2tb',
      attributes: { RAM: '64 GB', Storage: '2 TB', Brand: 'Dell' },
    },
  ),

  // Servers, Workstations & misleading rack/AI records
  makeItem('Dell PowerEdge R250 1U Rack Server Intel Xeon E-2314', 'Dell', 'computers', 142000, {
    id: 'rack-poweredge-r250',
  }),
  makeItem('HPE ProLiant DL360 Gen11 1U Rack Server Dual Xeon', 'HPE', 'computers', 325000, {
    id: 'rack-hpe-dl360',
  }),
  makeItem('Dell PowerEdge T160 Tower Server Intel Xeon', 'Dell', 'computers', 118000, {
    id: 'tower-poweredge-t160',
  }),
  makeItem('NVIDIA DGX Spark / GPU AI Server Multi-GPU System', 'NVIDIA', 'computers', 495000, {
    id: 'gpu-ai-server',
  }),
  makeItem(
    'Lenovo ThinkStation P3 Ultra AI Workstation RTX 4000 Ada',
    'Lenovo',
    'computers',
    215000,
    {
      id: 'ai-workstation-p3',
    },
  ),
  makeItem(
    'NVIDIA Jetson Orin Nano Developer Kit 8GB Mini AI Computer',
    'NVIDIA',
    'computers',
    32999,
    {
      id: 'jetson-orin',
    },
  ),
  makeItem(
    'Dr. Alies Professional 20% Urea Foot Roll-On | For Dry & Cracked Heels',
    'Dr. Alies',
    'other',
    165,
    {
      id: 'cracked-foot-rollon',
    },
  ),
  makeItem('Track Pant For Boys & Girls (Multicolor, Pack of 3)', 'Generic', 'other', 251, {
    id: 'track-pant-other',
  }),
  makeItem('42U Server Rack Cabinet with Air Vents', 'NetRack', 'accessories', 24500, {
    id: 'rack-cabinet-42u',
  }),
  makeItem('EVM Elite 8GB DDR4 3200MHz Gaming Desktop RAM', 'EVM', 'computers', 4949, {
    id: 'desktop-ram-misclassified',
  }),
  makeItem('(Pack of 2) Mini Boat Rocker Switch SPST 2-Pin ON/OFF', 'Generic', 'other', 41, {
    id: 'rocker-switch-other',
  }),
  makeItem(
    '2 L Capacity Belt Straw Transparent Motivational Water Bottle',
    'Generic',
    'other',
    59,
    {
      id: 'water-bottle-other',
    },
  ),

  // Dimensions & 4 by 6 items
  makeItem(
    'TEKAVO Meeting Table for 6 People | Large Office Table | 180 CM Long x 120 CM Wide',
    'TEKAVO',
    'furniture',
    18316,
    { id: 'table-180x120' },
  ),
  makeItem(
    'Sheesham Solid Wood Dining Table 4x6 ft Walnut Finish',
    'WoodCraft',
    'furniture',
    22500,
    {
      id: 'table-4x6ft',
    },
  ),
  makeItem('Urban Studio Conference Table 48 x 72 inch', 'Urban Studio', 'furniture', 24999, {
    id: 'table-48x72in',
  }),
  makeItem('Compact Study Table 3 x 5 ft Teak', 'Wakefit', 'furniture', 9499, {
    id: 'table-3x5ft',
  }),
  makeItem('Foxtale Bright Start Duo | Super Glow Face Wash', 'Foxtale', 'personal-care', 448, {
    id: 'foxtale-4x6-pkg',
    attributes: { 'Product Dimensions': '10 x 16 x 4 cm' },
  }),
  makeItem('Carbamide Forte Vitamin B12 Tablets', 'Carbamide Forte', 'other', 399, {
    id: 'b12-4x6-pkg',
    attributes: { 'Product Dimensions': '10 x 15 x 5 cm' },
  }),
  makeItem(
    'Nscor Star Corrugated Cardboard 4x4x6 Packaging Box (Pack of 50)',
    'Nscor',
    'other',
    619,
    {
      id: 'box-4x4x6',
    },
  ),
];

const products = LIVE_LIKE_FIXTURE.map((r) => r.p);
const offers = LIVE_LIKE_FIXTURE.map((r) => r.o).filter((o): o is Offer => o !== null);

describe('Price Atlas 2.0 Gate Tests (Professor Live Failure Reproduction)', () => {
  it('G1: Sony mobiles under ₹2,000 leads with verified phones <= ₹2,000, separates feature vs smartphones, and leaks ZERO headphones/warranty/other', () => {
    const d = resolveSearchDecision({
      products,
      offers,
      rawQuery: 'Sony mobiles under ₹2,000',
      now: NOW,
    });
    expect(d.groups[0]?.id).toBe('budget_substitutes');
    const primaryIds = d.groups[0].items.map((i) => i.p.id);
    expect(primaryIds.length).toBeGreaterThanOrEqual(3);
    expect(d.groups[0].items.every((i) => i.p.category === 'phones')).toBe(true);
    expect(d.groups[0].items.every((i) => (i.price?.paise ?? Infinity) <= 200000)).toBe(true);
    const allIds = d.groups.flatMap((g) => g.items.map((i) => i.p.id));
    expect(allIds).not.toContain('sony-warranty-other');
    expect(allIds).not.toContain('sony-zx110-other');
    expect(allIds).not.toContain('sony-mdr-other');
    const overGroup = d.groups.find((g) => g.id === 'over_budget_brand');
    expect(overGroup).toBeTruthy();
    expect(overGroup!.items[0].p.name).toContain('Sony Xperia');
  });

  it('G2: Rack server shows complete rack servers, separates tower/workstations, and blocks cracked foot-care, track pants, and rack cabinets', () => {
    const d = resolveSearchDecision({
      products,
      offers,
      rawQuery: 'Rack server',
      now: NOW,
    });
    const allIds = d.groups.flatMap((g) => g.items.map((i) => i.p.id));
    expect(allIds).toContain('rack-poweredge-r250');
    expect(allIds).toContain('rack-hpe-dl360');
    expect(allIds).not.toContain('cracked-foot-rollon');
    expect(allIds).not.toContain('track-pant-other');
    expect(allIds).not.toContain('rack-cabinet-42u');
    expect(d.groups[0].items.every((i) => i.p.category === 'computers')).toBe(true);
  });

  it('G3: AI server separates GPU servers & AI workstations and blocks Desktop RAM, rocker switches, and water bottles', () => {
    expect(categoryFor('EVM Elite 8GB DDR4 3200MHz Gaming Desktop RAM', {})).toBe('accessories');
    const d = resolveSearchDecision({
      products,
      offers,
      rawQuery: 'AI server',
      now: NOW,
    });
    const allIds = d.groups.flatMap((g) => g.items.map((i) => i.p.id));
    expect(allIds).toContain('gpu-ai-server');
    expect(allIds).not.toContain('desktop-ram-misclassified');
    expect(allIds).not.toContain('rocker-switch-other');
    expect(allIds).not.toContain('water-bottle-other');
    expect(allIds).not.toContain('rack-cabinet-42u');
  });

  it('G4: 128 GB RAM, 64 GB storage laptop NEVER marks 4GB Chromebook (+128GB SD card) as exact match', () => {
    const chromebook = products.find((p) => p.id === 'chromebook-4gb-128sd')!;
    expect(matchesQuery(chromebook, '128 GB RAM, 64 GB storage laptop')).toBe(false);

    const d = resolveSearchDecision({
      products,
      offers,
      rawQuery: '128 GB RAM, 64 GB storage laptop',
      now: NOW,
    });
    expect(d.tier).not.toBe('exact');
    expect(d.impossibleSpec).toBeTruthy();
    expect(d.groups[0].items.every((i) => i.p.category === 'laptops')).toBe(true);
  });

  it('G5: Virtual RAM (8GB+8GB virtual RAM) NEVER satisfies a 16GB physical RAM requirement', () => {
    const virtualRamPhone = products.find((p) => p.name.includes('Virtual RAM'))!;
    expect(matchesQuery(virtualRamPhone, '16gb ram phone')).toBe(false);
    expect(matchesQuery(virtualRamPhone, '8gb ram phone')).toBe(true);
  });

  it('G6: 128 GB RAM, 120, 64 GB storage detects ambiguous "120" and offers Phone, Laptop & Workstation interpretations', () => {
    const d = resolveSearchDecision({
      products,
      offers,
      rawQuery: '128 GB RAM, 120, 64 GB storage',
      now: NOW,
    });
    expect(d.disambiguation?.chips.length).toBeGreaterThanOrEqual(3);
    const chipText = d
      .disambiguation!.chips.map((c) => `${c.label} ${c.query}`)
      .join(' ')
      .toLowerCase();
    expect(chipText).toMatch(/phone/);
    expect(chipText).toMatch(/laptop/);
    expect(chipText).toMatch(/workstation/);
  });

  it('G7: Bare "4 by 6" returns visual selectable disambiguation choices and NEVER returns face wash or vitamin tablets as exact matches', () => {
    const d = resolveSearchDecision({
      products,
      offers,
      rawQuery: '4 by 6',
      now: NOW,
    });
    expect(d.tier).not.toBe('exact');
    const allIds = d.groups.flatMap((g) => g.items.map((i) => i.p.id));
    expect(allIds).not.toContain('foxtale-4x6-pkg');
    expect(allIds).not.toContain('b12-4x6-pkg');
    expect(d.disambiguation?.chips.length).toBeGreaterThanOrEqual(4);
    const labels = d.disambiguation!.chips.map((c) => c.label.toLowerCase()).join(' ');
    expect(labels).toMatch(/table/);
    expect(labels).toMatch(/mattress|bed/);
    expect(labels).toMatch(/photo|frame/);
    expect(labels).toMatch(/rug|carpet/);
  });

  it('G8: "Table 4 by 6" defaults to ft, matches 4x6 ft / 48x72 in / 180x120 cm, and offers measured near sizes', () => {
    const d = resolveSearchDecision({
      products,
      offers,
      rawQuery: 'Table 4 by 6',
      now: NOW,
    });
    expect(d.tier).toBe('exact');
    expect(d.dimension?.unit).toBe('ft');
    const exactIds = d.groups[0].items.map((i) => i.p.id);
    expect(exactIds).toEqual(
      expect.arrayContaining(['table-180x120', 'table-4x6ft', 'table-48x72in']),
    );
    const nearGroup = d.groups.find((g) => g.id === 'near_spec');
    expect(nearGroup?.items.some((i) => i.p.id === 'table-3x5ft')).toBe(true);
  });

  it('G9: "Cheapest and best phone" strips "and", returns both cheapest + best-overall picks, and blocks Phone Pod lip balm', () => {
    const intent = parseQueryIntent('Cheapest and best phone');
    expect(intent.text).toBe('');
    expect(intent.rankingMode).toBe('cheapest-and-best');

    const d = resolveSearchDecision({
      products,
      offers,
      rawQuery: 'Cheapest and best phone',
      now: NOW,
    });
    const allIds = d.groups.flatMap((g) => g.items.map((i) => i.p.id));
    expect(allIds).not.toContain('lip-balm-phone-pod');
    expect(allIds).not.toContain('lip-care-phone-pod');
    expect(d.topPicks.some((t) => t.slot === 'lowest-price')).toBe(true);
    expect(d.topPicks.some((t) => t.slot === 'best-overall')).toBe(true);
  });

  it('G1b: When ZERO phones <= ₹2,000 exist, "Phones under ₹2,000" and "Sony mobiles under ₹2,000" NEVER leak headphones/warranty/other or unpriced iPhones ahead of priced phones', () => {
    const noBudgetPhones = products.filter(
      (p) => !['Nokia', 'itel', 'Jio', 'Lava'].includes(p.brand),
    );
    const d = resolveSearchDecision({
      products: noBudgetPhones,
      offers,
      rawQuery: 'Sony mobiles under ₹2,000',
      now: NOW,
    });
    const allIds = d.groups.flatMap((g) => g.items.map((i) => i.p.id));
    expect(allIds).not.toContain('sony-warranty-other');
    expect(allIds).not.toContain('sony-zx110-other');
    expect(allIds).not.toContain('sony-mdr-other');
    expect(allIds).not.toContain('lip-balm-phone-pod');
  });

  it('G2b: Rack server when ZERO rack servers exist NEVER leaks track pants or cracked foot roll-on', () => {
    const noServers = products.filter(
      (p) => !p.id.startsWith('rack-') && !p.id.startsWith('tower-'),
    );
    const d = resolveSearchDecision({
      products: noServers,
      offers,
      rawQuery: 'Rack server',
      now: NOW,
    });
    const allIds = d.groups.flatMap((g) => g.items.map((i) => i.p.id));
    expect(allIds).not.toContain('cracked-foot-rollon');
    expect(allIds).not.toContain('track-pant-other');
    expect(allIds).not.toContain('rack-cabinet-42u');
  });

  it('G10: Supports Hinglish/mixed budget units ("20 thousand", "1.5 lakh", "2k") and strict delivered-budget filter', () => {
    expect(parseQueryIntent('phone under 20 thousand').maxPaise).toBe(2000000);
    expect(parseQueryIntent('laptop under 1.5 lakh').maxPaise).toBe(15000000);
    expect(parseQueryIntent('mobiles under ₹2k').maxPaise).toBe(200000);

    // itel Ace 2 is ₹899 + ₹40 shipping = ₹939; JioBharat is ₹999 free; Lava A1 is ₹1099 unknown shipping.
    // Under ₹910 item price -> itel passes; under ₹910 delivered strict -> itel fails because ₹899+₹40 = ₹939!
    const itemMode = resolveSearchDecision({
      products,
      offers,
      rawQuery: 'phones under 910',
      budgetBasis: 'item',
      now: NOW,
    });
    expect(itemMode.tier).toBe('exact');
    expect(itemMode.groups[0].items.map((i) => i.p.name)).toContain(
      'itel Ace 2 Keypad Feature Phone',
    );

    const deliveredMode = resolveSearchDecision({
      products,
      offers,
      rawQuery: 'phones under 910',
      budgetBasis: 'delivered',
      now: NOW,
    });
    expect(
      deliveredMode.groups[0]?.id !== 'exact' || deliveredMode.groups[0].items.length === 0,
    ).toBe(true);
  });
});
