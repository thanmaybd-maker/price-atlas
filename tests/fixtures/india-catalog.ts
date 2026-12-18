// Labelled fixture catalog for Price Atlas search, relaxation, ranking, dimension,
// and entity-resolution evaluation suites. Never used as live production data.
import type { Offer, Product, Store } from '../../packages/domain/index';
import { categoryFor } from '../../packages/matching/index';

export const FIXTURE_NOW = Date.parse('2026-12-04T12:00:00Z');

let seq = 0;

export function makeProduct(
  id: string,
  name: string,
  brand: string,
  _expectedCategory: Product['category'],
  baseRupees: number,
  options: {
    subtitle?: string;
    color?: string;
    attributes?: Record<string, string>;
  } = {},
): Product {
  const attributes = { Retailer: 'Amazon', Condition: 'New', ...(options.attributes || {}) };
  return {
    id,
    slug: id,
    name,
    brand,
    category: categoryFor(name, attributes),
    color: options.color || 'Black',
    subtitle: options.subtitle || '',
    description: 'Fixture product for search & ranking verification.',
    attributes,
    basePrice: baseRupees * 100,
    accent: '#23455c',
    sourceKind: 'demo',
  };
}

export function makeOffer(
  productId: string,
  store: Store,
  rupees: number,
  options: {
    shipping?: number | null;
    stock?: boolean;
    observedAt?: number;
    validUntil?: number;
    condition?: string;
    currency?: string;
    id?: string;
  } = {},
): Offer {
  const observedAt = options.observedAt ?? FIXTURE_NOW - 1800_000;
  const validUntil = options.validUntil ?? FIXTURE_NOW + 3600_000;
  return {
    id: options.id || `fix-off-${++seq}-${productId}-${store}`,
    productId,
    store,
    itemPrice: rupees * 100,
    shipping: options.shipping === undefined ? 0 : options.shipping,
    charges: 0,
    discount: 0,
    currency: options.currency || 'INR',
    stock: options.stock ?? true,
    accepted: true,
    condition: options.condition || 'new',
    observedAt,
    validUntil,
    historyAllowed: true,
    alertsAllowed: true,
    displayAllowed: true,
    seller: `${store} Fixture Seller`,
    context: 'Fixture India PIN 560001',
  };
}

export function makeDailyHistory(productId: string, store: Store, dailyRupees: number[]): Offer[] {
  const days = dailyRupees.length;
  return dailyRupees.map((rupees, idx) => {
    const dayOffset = days - 1 - idx;
    const at = FIXTURE_NOW - dayOffset * 86_400_000 - 3_600_000;
    return makeOffer(productId, store, rupees, {
      id: `hist-${productId}-${store}-${idx}`,
      observedAt: at,
      validUntil: at + 86_400_000,
    });
  });
}

export const INDIA_FIXTURE_PRODUCTS: Product[] = [
  // Phones under ₹2,000 + budget smartphones + flagships
  makeProduct('nokia-105', 'Nokia 105 Classic Keypad Phone Dual SIM', 'Nokia', 'phones', 1299, {
    subtitle: 'Keypad feature phone · Charcoal',
    attributes: { Brand: 'Nokia', 'Model Number': 'TA-1575', Color: 'Charcoal', Storage: '4MB' },
  }),
  makeProduct('itel-ace2', 'itel Ace 2 Keypad Mobile Phone', 'itel', 'phones', 899, {
    subtitle: '1000 mAh · Dual SIM feature phone',
    attributes: { Brand: 'itel', 'Model Number': 'IT2165', Color: 'Black' },
  }),
  makeProduct('lava-a1', 'Lava A1 Josh Feature Phone', 'Lava', 'phones', 1049, {
    subtitle: '800 mAh · Keypad feature phone',
    attributes: { Brand: 'Lava', 'Model Number': 'A1-JOSH', Color: 'Blue' },
  }),
  makeProduct('jiobharat-v2', 'JioBharat V2 4G Keypad Phone', 'Jio', 'phones', 999, {
    subtitle: '4G feature phone · Ash Blue',
    attributes: { Brand: 'Jio', 'Model Number': 'JBV2', Color: 'Blue', Connectivity: '4G' },
  }),
  makeProduct(
    'redmi-a3',
    'Redmi A3 4G Smartphone (4GB RAM, 64GB Storage)',
    'Redmi',
    'phones',
    6999,
    {
      subtitle: '4 GB RAM · 64 GB · Midnight Black',
      attributes: {
        Brand: 'Redmi',
        'Model Number': '23129RN51X',
        RAM: '4GB',
        Storage: '64GB',
        Color: 'Black',
        Connectivity: '4G',
      },
    },
  ),
  makeProduct(
    'samsung-m05',
    'Samsung Galaxy M05 4G Smartphone (4GB RAM, 64GB)',
    'Samsung',
    'phones',
    6499,
    {
      subtitle: '4 GB RAM · 64 GB · Mint Green',
      attributes: {
        Brand: 'Samsung',
        'Model Number': 'SM-M055F',
        RAM: '4GB',
        Storage: '64GB',
        Color: 'Green',
        Connectivity: '4G',
      },
    },
  ),
  makeProduct(
    'moto-g06',
    'Motorola g06 Power 5G Smartphone (4GB RAM, 128GB)',
    'Motorola',
    'phones',
    11999,
    {
      subtitle: '4 GB RAM · 128 GB · 5G',
      attributes: {
        Brand: 'Motorola',
        'Model Number': 'XT2409',
        RAM: '4GB',
        Storage: '128GB',
        Color: 'Blue',
        Connectivity: '5G',
      },
    },
  ),
  makeProduct(
    'sony-xperia-1vi',
    'Sony Xperia 1 VI 5G (12GB RAM, 256GB Storage)',
    'Sony',
    'phones',
    119990,
    {
      subtitle: '12 GB RAM · 256 GB · Black',
      attributes: {
        Brand: 'Sony',
        'Model Number': 'XQ-EC72',
        RAM: '12GB',
        Storage: '256GB',
        Color: 'Black',
        Connectivity: '5G',
      },
    },
  ),
  makeProduct(
    'iphone-15-pm-256',
    'Apple iPhone 15 Pro Max (256 GB) - Natural Titanium',
    'Apple',
    'phones',
    134900,
    {
      subtitle: '256 GB · Natural Titanium',
      attributes: {
        Brand: 'Apple',
        'Model Number': 'MU793HN/A',
        Storage: '256GB',
        Color: 'Natural Titanium',
        Connectivity: '5G',
      },
    },
  ),
  makeProduct('iphone-16-128', 'Apple iPhone 16 (128 GB) - Black', 'Apple', 'phones', 69900, {
    subtitle: '128 GB · Black',
    attributes: {
      Brand: 'Apple',
      'Model Number': 'MYE73HN/A',
      Storage: '128GB',
      Color: 'Black',
      Connectivity: '5G',
    },
  }),
  makeProduct(
    's24-fe-128-graphite',
    'Samsung Galaxy S24 FE 5G (Graphite, 8GB RAM, 128GB Storage)',
    'Samsung',
    'phones',
    44999,
    {
      subtitle: '8 GB RAM · 128 GB · Graphite',
      attributes: {
        Brand: 'Samsung',
        'Model Number': 'SM-S721B',
        RAM: '8GB',
        Storage: '128GB',
        Color: 'Graphite',
        Connectivity: '5G',
      },
    },
  ),
  makeProduct(
    's24-fe-256-graphite',
    'Samsung Galaxy S24 FE 5G (Graphite, 8GB RAM, 256GB Storage)',
    'Samsung',
    'phones',
    50999,
    {
      subtitle: '8 GB RAM · 256 GB · Graphite',
      attributes: {
        Brand: 'Samsung',
        'Model Number': 'SM-S721B-256',
        RAM: '8GB',
        Storage: '256GB',
        Color: 'Graphite',
        Connectivity: '5G',
      },
    },
  ),

  // Laptops & accessories
  makeProduct(
    'lenovo-v15',
    'Lenovo V15 Intel Core i3 (8 GB RAM / 256 GB SSD / Windows 11)',
    'Lenovo',
    'laptops',
    32990,
    {
      attributes: {
        Brand: 'Lenovo',
        'Model Number': 'V15-G4',
        RAM: '8GB',
        Storage: '256GB',
        Processor: 'Core i3',
      },
    },
  ),
  makeProduct(
    'asus-vivo-15',
    'ASUS Vivobook 15 (8 GB RAM / 512 GB SSD)',
    'ASUS',
    'laptops',
    38990,
    {
      attributes: {
        Brand: 'ASUS',
        'Model Number': 'X1504ZA',
        RAM: '8GB',
        Storage: '512GB',
        Processor: 'Core i3',
      },
    },
  ),
  makeProduct(
    'lenovo-thinkpad-16',
    'Lenovo ThinkPad E14 (16 GB RAM / 512 GB SSD)',
    'Lenovo',
    'laptops',
    64990,
    {
      attributes: {
        Brand: 'Lenovo',
        'Model Number': '21JKS0',
        RAM: '16GB',
        Storage: '512GB',
        Processor: 'Core i5',
      },
    },
  ),
  makeProduct(
    'hp-victus-32',
    'HP Victus Gaming Laptop (32 GB RAM / 1 TB SSD / RTX 4060)',
    'HP',
    'laptops',
    114990,
    {
      attributes: {
        Brand: 'HP',
        'Model Number': '16-r0075TX',
        RAM: '32GB',
        Storage: '1TB',
        Processor: 'Core i7',
        Graphics: 'RTX 4060',
      },
    },
  ),
  makeProduct(
    'macbook-pro-64',
    'Apple MacBook Pro 16 (64 GB RAM / 2 TB SSD / M4 Max)',
    'Apple',
    'laptops',
    349900,
    {
      attributes: {
        Brand: 'Apple',
        'Model Number': 'MX2W3HN/A',
        RAM: '64GB',
        Storage: '2TB',
        Processor: 'M4 Max',
      },
    },
  ),
  makeProduct(
    'laptop-bag',
    'Wildcraft 15.6 inch Laptop Bag Backpack',
    'Wildcraft',
    'accessories',
    999,
  ),

  // Furniture & Dimension Confounders
  makeProduct(
    'dining-table-4x6',
    'Wooden Dining Table 4x6 ft Sheesham Teak Finish',
    'UrbanWood',
    'furniture',
    24999,
    {
      subtitle: '4 x 6 ft · 6 Seater Solid Wood',
      attributes: {
        Brand: 'UrbanWood',
        'Product Dimensions': '4 x 6 ft',
        Material: 'Sheesham Wood',
      },
    },
  ),
  makeProduct(
    'study-table-48x72',
    'Craftsman Solid Wood Study & Office Table 48 x 72 inch',
    'Wakefit',
    'furniture',
    18999,
    {
      subtitle: '48 x 72 in assembled',
      attributes: {
        Brand: 'Wakefit',
        'Product Dimensions': '48 x 72 x 30 inches',
        Material: 'Engineered Wood',
      },
    },
  ),
  makeProduct(
    'conf-table-near',
    'Nilkamal Office Conference Table 4 x 5.5 ft',
    'Nilkamal',
    'furniture',
    15499,
    {
      subtitle: '4 x 5.5 ft',
      attributes: { Brand: 'Nilkamal', 'Product Dimensions': '4 x 5.5 ft' },
    },
  ),
  makeProduct(
    'folding-table-3x5',
    'IKEA Melltorp Dining Table 3 x 5 ft White',
    'IKEA',
    'furniture',
    7990,
    {
      subtitle: '3 x 5 ft',
      attributes: { Brand: 'IKEA', 'Product Dimensions': '3 x 5 ft' },
    },
  ),
  makeProduct(
    'small-pkg-table',
    'Compact Side Study Table (Assembled: 2 x 3 ft)',
    'Solimo',
    'furniture',
    3999,
    {
      subtitle: 'Compact desk',
      attributes: {
        Brand: 'Solimo',
        'Product Dimensions': '2 x 3 ft',
        'Package Dimensions': '4 x 6 ft',
      },
    },
  ),
  makeProduct(
    'table-cover-4x6',
    'Waterproof PVC Dining Table Cover 4x6 ft',
    'HomeCentre',
    'accessories',
    499,
  ),
  makeProduct(
    'baby-bed-4-6',
    'Portable Baby Bed 4 in 1 with 6 Toys',
    'LuvLap',
    'home-kitchen',
    2999,
  ),
  makeProduct(
    'galaxy-tab-4-6',
    'Samsung Galaxy Tablet 4 6 Wi-Fi Edition',
    'Samsung',
    'tablets',
    16999,
  ),
  makeProduct(
    'usha-table-fan',
    'Usha Table Fan 4 Blade 6 inch Personal Cooling',
    'Usha',
    'appliances',
    1499,
  ),
  makeProduct(
    'photo-frame-4x6',
    'Wooden Photo Frame 4 x 6 inch Set of 1',
    'ArtStreet',
    'home-kitchen',
    399,
    {
      attributes: { Brand: 'ArtStreet', 'Product Dimensions': '4 x 6 inch' },
    },
  ),

  // Servers, Workstations & Enclosure Confounders
  makeProduct(
    'dell-poweredge-t160',
    'Dell PowerEdge T160 Tower Server Intel Xeon E-2414 16GB 1TB',
    'Dell',
    'computers',
    142000,
    {
      attributes: {
        Brand: 'Dell',
        'Model Number': 'T160',
        RAM: '16GB',
        Storage: '1TB',
        Processor: 'Xeon E-2414',
      },
    },
  ),
  makeProduct(
    'hpe-dl380',
    'HPE ProLiant DL380 Gen11 2U Rack Server 32GB RAM',
    'HPE',
    'computers',
    325000,
    {
      attributes: { Brand: 'HPE', 'Model Number': 'DL380-G11', RAM: '32GB', Storage: '1.92TB' },
    },
  ),
  makeProduct(
    'lenovo-p3-ws',
    'Lenovo ThinkStation P3 GPU Workstation RTX 4000 Ada 32GB 1TB',
    'Lenovo',
    'computers',
    219000,
    {
      attributes: {
        Brand: 'Lenovo',
        'Model Number': '30GS',
        RAM: '32GB',
        Storage: '1TB',
        Graphics: 'RTX 4000',
      },
    },
  ),
  makeProduct(
    'jetson-orin',
    'NVIDIA Jetson Orin Nano Developer Kit Edge AI Computer',
    'NVIDIA',
    'computers',
    49999,
    {
      attributes: { Brand: 'NVIDIA', 'Model Number': '945-13766-0005-000', RAM: '8GB' },
    },
  ),
  makeProduct(
    'asus-nuc-14',
    'ASUS NUC 14 Pro AI Mini PC Core Ultra 5 16GB 512GB',
    'ASUS',
    'computers',
    64990,
    {
      attributes: { Brand: 'ASUS', 'Model Number': 'NUC14RVH', RAM: '16GB', Storage: '512GB' },
    },
  ),
  makeProduct('cctv-rack-1u', 'Raise 1U CCTV DVR Rack Cabinet', 'Raise', 'accessories', 1650, {
    subtitle: 'Amazon listing · variant details from source',
  }),
  makeProduct(
    'rack-cab-42u',
    '42U Server Rack Cabinet with Air Vents',
    'NetRack',
    'accessories',
    34500,
  ),

  // Audio, Shoes, Bottles, Open Box Confounders
  makeProduct(
    'sony-xm5',
    'Sony WH-1000XM5 Wireless Noise Cancelling Headphones Black',
    'Sony',
    'audio',
    24990,
    {
      attributes: {
        Brand: 'Sony',
        'Model Number': 'WH-1000XM5',
        Color: 'Black',
        Connectivity: 'Bluetooth',
      },
    },
  ),
  makeProduct('sony-ch520', 'Sony WH-CH520 Wireless Bluetooth Headphones', 'Sony', 'audio', 2989, {
    attributes: {
      Brand: 'Sony',
      'Model Number': 'WH-CH520',
      Color: 'Black',
      Connectivity: 'Bluetooth',
    },
  }),
  makeProduct(
    'sony-case',
    'Sony Xperia Phone Case Shockproof TPU Cover',
    'Sony',
    'accessories',
    499,
  ),
  makeProduct(
    'sony-bravia-65',
    'Sony Bravia 65 inch 4K Ultra HD Smart LED Google TV',
    'Sony',
    'tvs',
    79990,
    {
      subtitle: '65 inch · 4K Google TV',
      attributes: {
        Brand: 'Sony',
        'Model Number': 'K-65S25',
        Display: '65 inch',
        Resolution: '4K',
      },
    },
  ),
  makeProduct('open-box-ear', 'Open Box Earphone Wired 3.5mm', 'Generic', 'audio', 199),
  makeProduct(
    'prestige-kettle',
    'Prestige Electric Kettle 1.5 L Stainless Steel',
    'Prestige',
    'appliances',
    799,
  ),
  makeProduct(
    'milton-bottle',
    'Milton Thermosteel Water Bottle 2 L',
    'Milton',
    'home-kitchen',
    1199,
  ),
  makeProduct(
    'nike-airmax-270',
    'Nike Air Max 270 Running Shoes Men Black',
    'Nike',
    'fashion',
    11995,
  ),
  makeProduct(
    'fireboltt-watch',
    'Fire-Boltt Ninja Call Pro Plus Smart Watch',
    'Fire-Boltt',
    'wearables',
    1499,
  ),
  makeProduct('boat-airdopes-141', 'boAt Airdopes 141 Bluetooth Earbuds', 'boAt', 'audio', 999),
];

export const INDIA_FIXTURE_OFFERS: Offer[] = [
  makeOffer('nokia-105', 'Amazon', 1299),
  makeOffer('nokia-105', 'Flipkart', 1249),
  makeOffer('itel-ace2', 'Flipkart', 899),
  makeOffer('lava-a1', 'Amazon', 1049),
  makeOffer('jiobharat-v2', 'Reliance Digital', 999),
  makeOffer('redmi-a3', 'Amazon', 6999),
  makeOffer('redmi-a3', 'Flipkart', 6799),
  makeOffer('samsung-m05', 'Amazon', 6499),
  makeOffer('moto-g06', 'Flipkart', 11999),
  makeOffer('sony-xperia-1vi', 'Amazon', 119990),
  makeOffer('iphone-15-pm-256', 'Amazon', 134900),
  makeOffer('iphone-15-pm-256', 'Croma', 136900),
  makeOffer('iphone-16-128', 'Amazon', 69900),
  makeOffer('iphone-16-128', 'Flipkart', 68999),
  makeOffer('s24-fe-128-graphite', 'Amazon', 44999),
  makeOffer('s24-fe-128-graphite', 'Flipkart', 43999),
  makeOffer('s24-fe-256-graphite', 'Amazon', 50999),
  makeOffer('lenovo-v15', 'Amazon', 32990),
  makeOffer('asus-vivo-15', 'Flipkart', 38990),
  makeOffer('lenovo-thinkpad-16', 'Amazon', 64990),
  makeOffer('lenovo-thinkpad-16', 'Croma', 63990),
  makeOffer('hp-victus-32', 'Amazon', 114990),
  makeOffer('macbook-pro-64', 'Croma', 349900),
  makeOffer('laptop-bag', 'Amazon', 999),
  makeOffer('dining-table-4x6', 'Amazon', 24999),
  makeOffer('dining-table-4x6', 'Flipkart', 23999),
  makeOffer('study-table-48x72', 'Flipkart', 18999),
  makeOffer('conf-table-near', 'Amazon', 15499),
  makeOffer('folding-table-3x5', 'Amazon', 7990),
  makeOffer('small-pkg-table', 'Amazon', 3999),
  makeOffer('table-cover-4x6', 'Meesho', 499),
  makeOffer('baby-bed-4-6', 'Amazon', 2999),
  makeOffer('galaxy-tab-4-6', 'Amazon', 16999),
  makeOffer('usha-table-fan', 'Flipkart', 1499),
  makeOffer('photo-frame-4x6', 'Amazon', 399),
  makeOffer('dell-poweredge-t160', 'Amazon', 142000),
  makeOffer('hpe-dl380', 'Amazon', 325000),
  makeOffer('lenovo-p3-ws', 'Amazon', 219000),
  makeOffer('jetson-orin', 'Amazon', 49999),
  makeOffer('asus-nuc-14', 'Amazon', 64990),
  makeOffer('cctv-rack-1u', 'Amazon', 1650),
  makeOffer('rack-cab-42u', 'Amazon', 34500),
  makeOffer('sony-xm5', 'Amazon', 24990),
  makeOffer('sony-xm5', 'Flipkart', 23999),
  makeOffer('sony-xm5', 'Croma', 25490),
  makeOffer('sony-ch520', 'Amazon', 2989),
  makeOffer('sony-case', 'Amazon', 499),
  makeOffer('sony-bravia-65', 'Amazon', 79990),
  makeOffer('sony-bravia-65', 'Croma', 78990),
  makeOffer('open-box-ear', 'Meesho', 199),
  makeOffer('prestige-kettle', 'Amazon', 799),
  makeOffer('milton-bottle', 'Amazon', 1199),
  makeOffer('nike-airmax-270', 'Myntra', 11995),
  makeOffer('fireboltt-watch', 'Flipkart', 1499),
  makeOffer('boat-airdopes-141', 'Amazon', 999),
];

// Price-history records for ranking / fake-discount verification:
// - `redmi-a3`: currently at 30-day low (₹6,799 vs usual ₹7,999)
// - `samsung-m05`: fake-discount raisedBeforeDrop (usual ₹6,499, spiked to ₹7,999 recently, back to ₹6,499)
// - `nokia-105`: genuine lowest recorded in 14 days (₹1,249 vs usual ₹1,399)
export const INDIA_FIXTURE_HISTORY: Record<string, Offer[]> = {
  'redmi-a3': makeDailyHistory(
    'redmi-a3',
    'Flipkart',
    [7999, 7999, 7899, 7999, 7999, 7799, 7899, 7999, 7699, 6799],
  ),
  'samsung-m05': makeDailyHistory(
    'samsung-m05',
    'Amazon',
    [6499, 6499, 6499, 6499, 6499, 6499, 7999, 7999, 6499, 6499],
  ),
  'nokia-105': makeDailyHistory(
    'nokia-105',
    'Flipkart',
    [1399, 1399, 1399, 1349, 1399, 1399, 1349, 1349, 1299, 1249],
  ),
};
