export const STORE_NAMES = [
  'Amazon',
  'Flipkart',
  'Meesho',
  'JioMart',
  'Croma',
  'Reliance Digital',
  'Vijay Sales',
  'Poorvika',
  'MDComputers',
  'PrimeABGB',
  'Vedant Computers',
  'Dell India',
  'HPE',
  'Lenovo',
  'Pepperfry',
  'Urban Ladder',
  'IKEA India',
  'Wakefit',
  'Myntra',
  'AJIO',
  'Tata CLiQ',
  'Nykaa',
  'Purplle',
  'Bookswagon',
  'Ubuy India',
  'iHerb',
  'B&H',
  'Cashify',
  'Headphone Zone',
  'Crossword',
  'Toycra',
  'EliteHubs',
  'Genesis PC',
  'boAt',
  'Noise',
  'GOBOULT',
  'Mivi',
  'Portronics',
  'Ambrane',
  'Zebronics',
  'Kreo',
  'Mamaearth',
  'Minimalist',
  'Plum',
  'Dot & Key',
  'The Derma Co',
  'SUGAR',
  'Bombay Shaving Co',
  'Wonderchef',
  'AGARO',
  'Lifelong',
  'The Sleep Company',
  'Snitch',
  'U.S. Polo Assn',
] as const;

type Store = (typeof STORE_NAMES)[number];

export type RetailerCapabilities = {
  search: boolean;
  verifiedPrices: boolean;
  history: boolean;
  alerts: boolean;
  checkoutLinks: boolean;
  quoteOnly?: boolean;
  refurbished?: boolean;
  integrationTier: 'verified' | 'quote' | 'search_link';
};

export type Retailer = {
  id: string;
  host: string;
  domains: string[];
  productId: (url: URL) => string | undefined;
  searchPath: string;
  queryParam: string;
  searchDomain: string;
  international: boolean;
  quoteOnly?: boolean;
  refurbished?: boolean;
  shippingPolicy: string;
  deliveryNote: string;
  categories: string[];
  discoveryFirst?: boolean;
  /** Where the shop answers assistants (Shopify's public catalog address), if it does. */
  agent?: string;
  /** Asked when one of these words is in the question: its own brand, or what it is known for. */
  knownFor?: RegExp;
  /** The brand of a shop that sells only its own things. */
  ownBrand?: string;
  capabilities: RetailerCapabilities;
};

const capVerified = (search = true): RetailerCapabilities => ({
  search,
  verifiedPrices: true,
  history: true,
  alerts: true,
  checkoutLinks: true,
  integrationTier: 'verified',
});

const capQuote = (): RetailerCapabilities => ({
  search: true,
  verifiedPrices: false,
  history: false,
  alerts: false,
  checkoutLinks: true,
  quoteOnly: true,
  integrationTier: 'quote',
});

const capSearchLink = (): RetailerCapabilities => ({
  search: true,
  verifiedPrices: false,
  history: false,
  alerts: false,
  checkoutLinks: true,
  integrationTier: 'search_link',
});

/** A shop that offers its catalog to assistants: price, stock and versions, no page to read. */
const agentShop = (
  id: string,
  host: string,
  agent: string,
  categories: string[],
  words: string,
  ownBrand = '',
): Retailer => ({
  id,
  host,
  domains: [...new Set([host, host.replace(/^www\./, ''), agent, `www.${agent}`])],
  productId: (u) => {
    const handle = u.pathname.match(/\/products\/([^/?#]{1,250})\/?$/i)?.[1];
    return handle ? decodeURIComponent(handle).toLowerCase() : undefined;
  },
  searchPath: '/search',
  queryParam: 'q',
  searchDomain: `${agent}/products`,
  international: false,
  shippingPolicy: `https://${host}/policies/shipping-policy`,
  deliveryNote: 'Delivery fee and date are shown at checkout; verify your pincode.',
  categories,
  agent,
  knownFor: new RegExp(`(?:^|\\s)(?:${words})(?:\\s|$)`, 'i'),
  ownBrand,
  capabilities: capVerified(true),
});

export const retailers: Record<Store, Retailer> = {
  Amazon: {
    id: 'amazon_in',
    host: 'www.amazon.in',
    domains: ['amazon.in', 'www.amazon.in'],
    productId: (u) =>
      u.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?:\/|$)/i)?.[1]?.toUpperCase(),
    searchPath: '/s',
    queryParam: 'k',
    searchDomain: 'amazon.in/dp',
    international: false,
    shippingPolicy: 'https://www.amazon.in/gp/help/customer/display.html',
    deliveryNote: 'Retailer default location; your pincode has not been checked.',
    categories: ['all'],
    capabilities: capVerified(true),
  },
  Flipkart: {
    id: 'flipkart',
    host: 'www.flipkart.com',
    domains: ['flipkart.com', 'www.flipkart.com'],
    productId: (u) => {
      const pid = u.searchParams.get('pid');
      return pid
        ? /^[A-Z0-9]{8,30}$/i.test(pid)
          ? pid.toUpperCase()
          : undefined
        : u.pathname.match(/\/p\/(itm[a-f0-9]{10,24})(?:\/|$)/i)?.[1]?.toUpperCase();
    },
    searchPath: '/search',
    queryParam: 'q',
    searchDomain: 'flipkart.com',
    international: false,
    shippingPolicy: 'https://www.flipkart.com/pages/shipping',
    deliveryNote: 'Retailer default location; your pincode has not been checked.',
    categories: ['all'],
    capabilities: capVerified(true),
  },
  Meesho: {
    id: 'meesho',
    host: 'www.meesho.com',
    domains: ['meesho.com', 'www.meesho.com'],
    productId: (u) =>
      u.pathname.match(/\/(?:[^/]+\/)?p\/([a-z0-9]{4,20})(?:\/|$)/i)?.[1]?.toLowerCase(),
    searchPath: '/search',
    queryParam: 'q',
    searchDomain: 'meesho.com',
    international: false,
    shippingPolicy: 'https://www.meesho.com',
    deliveryNote: 'Seller and pincode dependent. Verify pack size and delivery at checkout.',
    categories: ['all'],
    capabilities: capVerified(true),
  },
  JioMart: {
    id: 'jiomart',
    host: 'www.jiomart.com',
    domains: ['jiomart.com', 'www.jiomart.com'],
    productId: (u) => u.pathname.match(/\/p\/[^/]+\/([a-z0-9-]{4,30})/i)?.[1]?.toLowerCase(),
    searchPath: '/search',
    queryParam: 'q',
    searchDomain: 'jiomart.com/p',
    international: false,
    shippingPolicy: 'https://www.jiomart.com/faqs',
    deliveryNote: 'PIN code availability and delivery fee confirmed at JioMart checkout.',
    categories: ['phones', 'electronics', 'home-kitchen', 'personal-care', 'appliances'],
    capabilities: capVerified(true),
  },
  Croma: {
    id: 'croma',
    host: 'www.croma.com',
    domains: ['croma.com', 'www.croma.com'],
    productId: (u) => u.pathname.match(/\/p\/(\d{4,12})(?:\/|$)/)?.[1],
    searchPath: '/searchB',
    queryParam: 'q',
    searchDomain: 'croma.com',
    international: false,
    shippingPolicy: 'https://www.croma.com/shipping-information',
    deliveryNote: 'Verify Pincode at Checkout. Stock depends on local fulfillment.',
    categories: [
      'phones',
      'laptops',
      'tablets',
      'wearables',
      'audio',
      'monitors',
      'tvs',
      'computers',
      'appliances',
      'accessories',
      'stationery',
      'personal-care',
    ],
    capabilities: capVerified(true),
  },
  'Reliance Digital': {
    id: 'reliance_digital',
    host: 'www.reliancedigital.in',
    domains: ['reliancedigital.in', 'www.reliancedigital.in'],
    productId: (u) =>
      u.pathname.match(/\/(?:p|product)\/(\d{6,16})(?:\/|$)/)?.[1] ||
      u.pathname.match(/\/product\/[^/]+-([a-z0-9]{6,40})(?:\.html)?\/?$/i)?.[1],
    searchPath: '/products',
    queryParam: 'q',
    searchDomain: 'reliancedigital.in',
    international: false,
    shippingPolicy: 'https://www.reliancedigital.in',
    deliveryNote: 'Verify Pincode at Checkout. Regional store and warehouse availability varies.',
    categories: [
      'phones',
      'laptops',
      'tablets',
      'wearables',
      'audio',
      'monitors',
      'tvs',
      'computers',
      'appliances',
      'accessories',
      'stationery',
      'personal-care',
    ],
    capabilities: capVerified(true),
  },
  'Vijay Sales': {
    id: 'vijay_sales',
    host: 'www.vijaysales.com',
    domains: ['vijaysales.com', 'www.vijaysales.com'],
    productId: (u) => u.pathname.match(/\/p\/([a-z0-9-]{4,30})/i)?.[1]?.toLowerCase(),
    searchPath: '/search',
    queryParam: 'q',
    searchDomain: 'vijaysales.com',
    international: false,
    shippingPolicy: 'https://www.vijaysales.com/shipping-policy',
    deliveryNote: 'Regional warehouse stock and pincode delivery checked at checkout.',
    categories: [
      'phones',
      'laptops',
      'tablets',
      'tvs',
      'monitors',
      'audio',
      'appliances',
      'wearables',
    ],
    capabilities: capVerified(true),
  },
  Poorvika: {
    id: 'poorvika',
    host: 'www.poorvika.com',
    domains: ['poorvika.com', 'www.poorvika.com'],
    productId: (u) => u.pathname.match(/\/([a-z0-9-]{4,60})\/p$/i)?.[1]?.toLowerCase(),
    searchPath: '/search',
    queryParam: 'q',
    searchDomain: 'poorvika.com',
    international: false,
    shippingPolicy: 'https://www.poorvika.com/shipping-policy',
    deliveryNote: 'Store pickup or regional courier delivery; verify pincode.',
    categories: ['phones', 'laptops', 'tablets', 'wearables', 'audio', 'tvs'],
    capabilities: capVerified(true),
  },
  MDComputers: {
    id: 'mdcomputers',
    host: 'mdcomputers.in',
    domains: ['mdcomputers.in', 'www.mdcomputers.in'],
    productId: (u) => u.pathname.match(/\/([a-z0-9-]{4,80})\.html$/i)?.[1]?.toLowerCase(),
    searchPath: '/index.php',
    queryParam: 'search',
    searchDomain: 'mdcomputers.in',
    international: false,
    shippingPolicy: 'https://mdcomputers.in/shipping-policy',
    deliveryNote: 'Shipping calculated by weight & PIN at checkout.',
    categories: ['computers', 'laptops', 'monitors', 'accessories'],
    capabilities: capVerified(true),
  },
  PrimeABGB: {
    id: 'primeabgb',
    host: 'www.primeabgb.com',
    domains: ['primeabgb.com', 'www.primeabgb.com'],
    productId: (u) =>
      u.pathname.match(/\/online-price-reviews-india\/([^/]+)/i)?.[1]?.toLowerCase(),
    searchPath: '/',
    queryParam: 's',
    searchDomain: 'primeabgb.com',
    international: false,
    shippingPolicy: 'https://www.primeabgb.com/shipping-delivery/',
    deliveryNote: 'Standard courier shipping by weight; verify PIN.',
    categories: ['computers', 'monitors', 'accessories'],
    capabilities: capVerified(true),
  },
  'Vedant Computers': {
    id: 'vedant_computers',
    host: 'www.vedantcomputers.com',
    domains: ['vedantcomputers.com', 'www.vedantcomputers.com'],
    productId: (u) => u.pathname.match(/\/([a-z0-9-]{6,80})$/i)?.[1]?.toLowerCase(),
    searchPath: '/index.php',
    queryParam: 'search',
    searchDomain: 'vedantcomputers.com',
    international: false,
    shippingPolicy: 'https://www.vedantcomputers.com/shipping-policy',
    deliveryNote: 'Courier charges apply by weight and PIN.',
    categories: ['computers', 'laptops', 'monitors', 'accessories'],
    capabilities: capVerified(true),
  },
  'Dell India': {
    id: 'dell_india',
    host: 'www.dell.com',
    domains: ['dell.com', 'www.dell.com'],
    productId: (u) =>
      u.pathname.match(/\/pd\/([^/]+)/i)?.[1]?.toLowerCase() ||
      u.pathname.match(/\/spd\/([^/]+)/i)?.[1]?.toLowerCase(),
    searchPath: '/en-in/search',
    queryParam: 'q',
    searchDomain: 'dell.com/en-in',
    international: false,
    quoteOnly: true,
    shippingPolicy: 'https://www.dell.com/en-in',
    deliveryNote:
      'Enterprise server configurations may require an official Dell India sales quote.',
    categories: ['computers', 'laptops', 'monitors'],
    capabilities: capQuote(),
  },
  HPE: {
    id: 'hpe_india',
    host: 'www.hpe.com',
    domains: ['hpe.com', 'www.hpe.com', 'buy.hpe.com'],
    productId: (u) => u.pathname.match(/\/p\/([a-z0-9-]{4,40})/i)?.[1]?.toLowerCase(),
    searchPath: '/in/en/search.html',
    queryParam: 'q',
    searchDomain: 'hpe.com/in',
    international: false,
    quoteOnly: true,
    shippingPolicy: 'https://www.hpe.com/in/en/home.html',
    deliveryNote: 'Enterprise ProLiant servers ship via HPE authorized partners or sales quote.',
    categories: ['computers'],
    capabilities: capQuote(),
  },
  Lenovo: {
    id: 'lenovo_india',
    host: 'www.lenovo.com',
    domains: ['lenovo.com', 'www.lenovo.com'],
    productId: (u) => u.pathname.match(/\/p\/([a-z0-9-]{5,30})/i)?.[1]?.toLowerCase(),
    searchPath: '/in/en/search',
    queryParam: 'text',
    searchDomain: 'lenovo.com/in/en',
    international: false,
    quoteOnly: true,
    shippingPolicy: 'https://www.lenovo.com/in/en/shopping-faq/',
    deliveryNote:
      'Free standard shipping on Lenovo.com India orders; ThinkSystem servers via quote.',
    categories: ['computers', 'laptops', 'tablets', 'monitors'],
    capabilities: capQuote(),
  },
  Pepperfry: {
    id: 'pepperfry',
    host: 'www.pepperfry.com',
    domains: ['pepperfry.com', 'www.pepperfry.com'],
    productId: (u) => u.pathname.match(/\/product\/[^/]+-(\d{5,12})\.html/i)?.[1],
    searchPath: '/site_product/search',
    queryParam: 'q',
    searchDomain: 'pepperfry.com/product',
    international: false,
    shippingPolicy: 'https://www.pepperfry.com/shipping-and-delivery.html',
    deliveryNote: 'Assembly and shipping fees depend on PIN code and item category.',
    categories: ['furniture', 'home-kitchen'],
    capabilities: capVerified(true),
  },
  'Urban Ladder': {
    id: 'urban_ladder',
    host: 'www.urbanladder.com',
    domains: ['urbanladder.com', 'www.urbanladder.com'],
    productId: (u) => u.pathname.match(/\/products?\/([^/?#]+)/i)?.[1]?.toLowerCase(),
    searchPath: '/products/search',
    queryParam: 'keywords',
    searchDomain: 'urbanladder.com/products',
    international: false,
    shippingPolicy: 'https://www.urbanladder.com/shipping-policy',
    deliveryNote: 'Verify PIN code delivery & installation charges.',
    categories: ['furniture', 'home-kitchen'],
    capabilities: capVerified(true),
  },
  'IKEA India': {
    id: 'ikea_india',
    host: 'www.ikea.com',
    domains: ['ikea.com', 'www.ikea.com'],
    productId: (u) => u.pathname.match(/\/in\/en\/p\/[^/]+-(\d{8})\/?$/i)?.[1],
    searchPath: '/in/en/search/',
    queryParam: 'q',
    searchDomain: 'ikea.com/in/en/p',
    international: false,
    shippingPolicy: 'https://www.ikea.com/in/en/customer-service/services/delivery/',
    deliveryNote: 'Parcel or truck delivery charges depend on weight and PIN code.',
    categories: ['furniture', 'home-kitchen'],
    capabilities: capVerified(true),
  },
  Wakefit: {
    id: 'wakefit',
    host: 'www.wakefit.co',
    domains: ['wakefit.co', 'www.wakefit.co'],
    productId: (u) =>
      u.pathname.match(/\/(?:product|mattress|furniture)\/([^/?#]+)/i)?.[1]?.toLowerCase(),
    searchPath: '/search',
    queryParam: 'q',
    searchDomain: 'wakefit.co',
    international: false,
    shippingPolicy: 'https://www.wakefit.co/shipping-policy',
    deliveryNote: 'Free doorstep delivery across major Indian PIN codes.',
    categories: ['furniture', 'home-kitchen'],
    capabilities: capVerified(true),
  },
  Myntra: {
    id: 'myntra',
    host: 'www.myntra.com',
    domains: ['myntra.com', 'www.myntra.com'],
    productId: (u) => u.pathname.match(/\/(\d{5,12})\/buy\/?$/)?.[1],
    searchPath: '/search',
    queryParam: 'q',
    searchDomain: 'myntra.com',
    international: false,
    discoveryFirst: true,
    shippingPolicy: 'https://www.myntra.com',
    deliveryNote: 'Pincode and size dependent. Discovery links do not verify stock or price.',
    categories: ['fashion', 'beauty', 'personal-care', 'accessories', 'wearables'],
    capabilities: capSearchLink(),
  },
  AJIO: {
    id: 'ajio',
    host: 'www.ajio.com',
    domains: ['ajio.com', 'www.ajio.com'],
    productId: (u) => u.pathname.match(/\/p\/([a-z0-9_]{6,40})(?:\/|$)/i)?.[1],
    searchPath: '/search/',
    queryParam: 'text',
    searchDomain: 'ajio.com',
    international: false,
    discoveryFirst: true,
    shippingPolicy: 'https://www.ajio.com',
    deliveryNote: 'Verify pincode and selected size at checkout.',
    categories: ['fashion', 'accessories', 'home-kitchen', 'furniture', 'beauty'],
    capabilities: capSearchLink(),
  },
  'Tata CLiQ': {
    id: 'tata_cliq',
    host: 'www.tatacliq.com',
    domains: ['tatacliq.com', 'www.tatacliq.com'],
    productId: (u) => u.pathname.match(/\/p-([a-z0-9]{6,25})/i)?.[1]?.toLowerCase(),
    searchPath: '/search/',
    queryParam: 'text',
    searchDomain: 'tatacliq.com',
    international: false,
    shippingPolicy: 'https://www.tatacliq.com/shipping-policy',
    deliveryNote: 'Check seller and pincode delivery fee at checkout.',
    categories: ['phones', 'laptops', 'wearables', 'audio', 'fashion', 'beauty', 'appliances'],
    capabilities: capVerified(true),
  },
  Nykaa: {
    id: 'nykaa',
    host: 'www.nykaa.com',
    domains: ['nykaa.com', 'www.nykaa.com'],
    productId: (u) => {
      const id = u.pathname.match(/\/p\/(\d{3,12})(?:\/|$)/)?.[1],
        sku = u.searchParams.get('skuId');
      return id && (!sku || /^\d{3,12}$/.test(sku)) ? sku || id : undefined;
    },
    searchPath: '/search/result/',
    queryParam: 'q',
    searchDomain: 'nykaa.com',
    international: false,
    shippingPolicy: 'https://www.nykaa.com/shipping-policy',
    deliveryNote:
      'Indian delivery is subject to product and pincode availability. Preserve shade and size.',
    categories: ['beauty', 'personal-care'],
    capabilities: capVerified(true),
  },
  Purplle: {
    id: 'purplle',
    host: 'www.purplle.com',
    domains: ['purplle.com', 'www.purplle.com'],
    productId: (u) => u.pathname.match(/\/product\/([^/?#]+)/i)?.[1]?.toLowerCase(),
    searchPath: '/search',
    queryParam: 'q',
    searchDomain: 'purplle.com',
    international: false,
    shippingPolicy: 'https://www.purplle.com/shipping-policy',
    deliveryNote: 'Standard delivery fee applies below threshold; verify shade & pack.',
    categories: ['beauty', 'personal-care'],
    capabilities: capVerified(true),
  },
  Bookswagon: {
    id: 'bookswagon',
    host: 'www.bookswagon.com',
    domains: ['bookswagon.com', 'www.bookswagon.com'],
    productId: (u) => u.pathname.match(/\/book\/[^/]+\/(\d{10,13})/i)?.[1],
    searchPath: '/search-books/',
    queryParam: 'q',
    searchDomain: 'bookswagon.com/book',
    international: false,
    shippingPolicy: 'https://www.bookswagon.com/shipping',
    deliveryNote: 'Verify ISBN-13 edition & courier charge at checkout.',
    categories: ['books'],
    capabilities: capVerified(true),
  },
  'Ubuy India': {
    id: 'ubuy_in',
    host: 'www.ubuy.co.in',
    domains: ['ubuy.co.in', 'www.ubuy.co.in'],
    productId: (u) => u.pathname.match(/\/product\/([a-z0-9-]{4,30})/i)?.[1]?.toLowerCase(),
    searchPath: '/search/',
    queryParam: 'q',
    searchDomain: 'ubuy.co.in/product',
    international: true,
    shippingPolicy: 'https://www.ubuy.co.in/faq',
    deliveryNote:
      'International import: international shipping and Indian customs charges apply at checkout.',
    categories: ['all'],
    capabilities: capSearchLink(),
  },
  iHerb: {
    id: 'iherb_in',
    host: 'in.iherb.com',
    domains: ['iherb.com', 'www.iherb.com', 'in.iherb.com'],
    productId: (u) => u.pathname.match(/^\/pr\/[^/]+\/(\d{3,12})(?:\/|$)/)?.[1],
    searchPath: '/search',
    queryParam: 'kw',
    searchDomain: 'in.iherb.com/pr',
    international: true,
    shippingPolicy: 'https://www.iherb.com/shipping/in',
    deliveryNote:
      'Cross-border: verify India eligibility, shipping, import duty and KYC at checkout. Listed price is not a landed total.',
    categories: ['personal-care', 'beauty', 'home-kitchen', 'other'],
    capabilities: capSearchLink(),
  },
  'B&H': {
    id: 'bhphoto',
    host: 'www.bhphotovideo.com',
    domains: ['bhphotovideo.com', 'www.bhphotovideo.com'],
    productId: (u) =>
      u.pathname
        .match(/^\/c\/product\/(\d{3,12}-(?:REG|USA|IMP))\/[^/]+\.html(?:\/|$)/i)?.[1]
        ?.toUpperCase(),
    searchPath: '/c/search',
    queryParam: 'Ntt',
    searchDomain: 'bhphotovideo.com/c/product',
    international: true,
    shippingPolicy: 'https://www.bhphotovideo.com/c/find/HelpCenter/International.jsp',
    deliveryNote:
      'International retailer. India eligibility varies by item. Excludes international shipping and Indian import duty; native USD price.',
    categories: ['audio', 'laptops', 'computers', 'accessories', 'monitors', 'other'],
    capabilities: capSearchLink(),
  },
  Cashify: {
    id: 'cashify',
    host: 'www.cashify.in',
    domains: ['cashify.in', 'www.cashify.in'],
    productId: (u) => u.pathname.match(/\/buy-refurbished-[^/]+\/p-([^/?#]+)/i)?.[1]?.toLowerCase(),
    searchPath: '/search',
    queryParam: 'q',
    searchDomain: 'cashify.in',
    international: false,
    refurbished: true,
    shippingPolicy: 'https://www.cashify.in/terms-and-conditions',
    deliveryNote: 'Refurbished device grading (Fair/Good/Superb) and warranty apply; verify grade.',
    categories: ['phones', 'laptops', 'tablets', 'wearables'],
    capabilities: capVerified(true),
  },
  'Headphone Zone': agentShop('headphone_zone', 'www.headphonezone.in', 'headphonezone.in', ['audio'], 'headphone zone|iem|iems|dac'),
  Crossword: agentShop('crossword', 'www.crossword.in', 'crossword.in', ['books', 'stationery', 'other'], 'crossword|book|books|novel|toy|toys|board game'),
  Toycra: agentShop('toycra', 'toycra.com', 'toycra.com', ['other'], 'toycra|toy|toys|lego|hot wheels|barbie|funko|nerf|puzzle|rubik|doll|board game'),
  EliteHubs: agentShop('elitehubs', 'elitehubs.com', 'elitehubs.com', ['computers', 'monitors'], 'elitehubs|rtx|gtx|radeon|graphics card|gpu|ryzen|motherboard|ssd|ddr5|ddr4|psu|cabinet|gaming pc|cpu'),
  'Genesis PC': agentShop('genesis_pc', 'www.genesispc.in', 'genesispc.in', ['computers'], 'genesis pc|gaming mouse|mechanical keyboard|gaming keyboard|mousepad|aula|atk|keycaps'),
  boAt: agentShop('boat', 'www.boat-lifestyle.com', 'boat-lifestyle.com', ['audio', 'wearables'], 'boat', 'boAt'),
  Noise: agentShop('noise', 'www.gonoise.com', 'gonoise.com', ['wearables', 'audio'], 'noise|noisefit|colorfit', 'Noise'),
  GOBOULT: agentShop('goboult', 'goboult.co.in', 'boultaudio.com', ['audio'], 'boult|goboult', 'Boult'),
  Mivi: agentShop('mivi', 'mivi.in', 'mivi.in', ['audio'], 'mivi|duopods', 'Mivi'),
  Portronics: agentShop('portronics', 'www.portronics.com', 'portronics.com', ['accessories'], 'portronics', 'Portronics'),
  Ambrane: agentShop('ambrane', 'ambraneindia.com', 'ambraneindia.com', ['accessories'], 'ambrane|power bank|powerbank', 'Ambrane'),
  Zebronics: agentShop('zebronics', 'zebronics.com', 'zebronics.com', ['accessories'], 'zebronics|zeb', 'Zebronics'),
  Kreo: agentShop('kreo', 'kreo-tech.com', 'kreo-tech.com', ['accessories'], 'kreo|mechanical keyboard|gaming keyboard|webcam', 'Kreo'),
  Mamaearth: agentShop('mamaearth', 'mamaearth.in', 'mamaearth.in', ['personal-care'], 'mamaearth', 'Mamaearth'),
  Minimalist: agentShop('minimalist', 'beminimalist.co', 'beminimalist.co', ['personal-care'], 'minimalist|niacinamide|salicylic|retinol|serum', 'Minimalist'),
  Plum: agentShop('plum', 'plumgoodness.com', 'plumgoodness.com', ['personal-care'], 'plum', 'Plum'),
  'Dot & Key': agentShop('dot_key', 'www.dotandkey.com', 'dotandkey.com', ['personal-care'], 'dot key|dot and key|dot & key|sunscreen', 'Dot & Key'),
  'The Derma Co': agentShop('derma_co', 'thedermaco.com', 'thedermaco.com', ['personal-care'], 'derma co|sunscreen', 'The Derma Co'),
  SUGAR: agentShop('sugar', 'www.sugarcosmetics.com', 'sugarcosmetics.com', ['beauty'], 'sugar cosmetics|sugar|lipstick|kajal|foundation|eyeliner', 'SUGAR'),
  'Bombay Shaving Co': agentShop('bombay_shaving', 'www.bombayshavingcompany.com', 'bombayshavingcompany.com', ['personal-care'], 'bombay shaving|trimmer|razor|shaving', 'Bombay Shaving Company'),
  Wonderchef: agentShop('wonderchef', 'www.wonderchef.com', 'wonderchef.com', ['home-kitchen', 'appliances'], 'wonderchef|nutri blend|mixer|cookware|tawa|kadai|pan', 'Wonderchef'),
  AGARO: agentShop('agaro', 'agarolifestyle.com', 'agarolifestyle.com', ['appliances', 'home-kitchen'], 'agaro|vacuum cleaner|air fryer|kettle|massager', 'AGARO'),
  Lifelong: agentShop('lifelong', 'www.lifelongindiaonline.com', 'lifelongindiaonline.com', ['home-kitchen', 'appliances'], 'lifelong|treadmill|exercise bike|cycle|mixer|dumbbell|dumbbells', 'Lifelong'),
  'The Sleep Company': agentShop('sleep_company', 'thesleepcompany.in', 'thesleepcompany.in', ['furniture'], 'sleep company|mattress|pillow|office chair|recliner', 'The Sleep Company'),
  Snitch: agentShop('snitch', 'www.snitch.co.in', 'snitch.co.in', ['fashion'], 'snitch|shirt|shirts|jeans|trousers|t shirt|jacket|hoodie', 'Snitch'),
  'U.S. Polo Assn': agentShop('uspa', 'uspoloassn.in', 'uspoloassn.in', ['fashion'], 'us polo|u s polo|uspa|polo', 'U.S. Polo Assn.'),
};

export function retailerForUrl(url: URL) {
  return STORE_NAMES.find((store) => retailers[store].domains.includes(url.hostname.toLowerCase()));
}

const enc = encodeURIComponent;
const dashed = (question: string) =>
  question
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** Stores whose search box opens another address than `searchPath?queryParam=words`. */
const SEARCH_PAGE: Partial<Record<Store, (question: string) => string>> = {
  Croma: (q) => `/searchB?q=${enc(q)}%3Arelevance&text=${enc(q)}`,
  Poorvika: (q) => `/s?q=${enc(q)}`,
  Myntra: (q) => `/${dashed(q) || 'search'}?rawQuery=${enc(q)}`,
  Bookswagon: (q) => `/search-books/${dashed(q)}`,
  PrimeABGB: (q) => `/?s=${enc(q)}&post_type=product`,
  'Urban Ladder': (q) => `/products/?q=${enc(q)}`,
  MDComputers: (q) => `/?route=product/search&search=${enc(q)}`,
  'Vedant Computers': (q) => `/index.php?route=product/search&search=${enc(q)}`,
  Lenovo: (q) => `/in/en/search?fq=&text=${enc(q)}&rows=20&sort=relevance`,
};
/** Two stores load their results from a public data address of their own. */
const SEARCH_DATA: Partial<Record<Store, (question: string) => string>> = {
  Croma: (q) =>
    `https://api.croma.com/searchservices/v1/search?currentPage=0&query=${enc(q)}%3Arelevance&fields=FULL&channel=WEB&channelCode=400049&spellOpt=DEFAULT`,
  'IKEA India': (q) =>
    `https://sik.search.blue.cdtapps.com/in/en/search-result-page?types=PRODUCT&q=${enc(q)}&size=24`,
};

/** Where a store keeps its answer to a question. A visitor's link is `retailerSearchUrl`. */
function plainSearchAddress(store: Store, question: string) {
  return SEARCH_DATA[store]?.(question.trim()) ?? retailerSearchUrl(store, question.trim());
}

/** Where a store is asked. Two stores also take the visitor's budget, in whole rupees. */
export function storeSearchAddress(store: Store, query: string, maxRupees?: number): string {
  const address = plainSearchAddress(store, query);
  if (!maxRupees || !Number.isSafeInteger(maxRupees)) return address;
  if (store === 'Amazon') return `${address}&high-price=${maxRupees}`;
  if (store === 'Flipkart')
    return `${address}&${new URLSearchParams([
      ['p[]', 'facets.price_range.from=Min'],
      ['p[]', `facets.price_range.to=${maxRupees}`],
    ])}`;
  return address;
}

/**
 * The stores worth asking about a kind of thing. A question whose kind nobody can tell ("Yonex
 * Astrox", "Atomic Habits") goes to every store that sells more than one shelf.
 */
const ANY_KIND: Store[] = [
  'Amazon',
  'Flipkart',
  'Croma',
  'Reliance Digital',
  'Myntra',
  'AJIO',
  'Nykaa',
  'IKEA India',
  'Pepperfry',
  'Bookswagon',
  'JioMart',
  'Meesho',
];
export function storesToAsk(category: string, question = ''): Store[] {
  const wide =
    category === 'other'
      ? ANY_KIND
      : storesForCategory(category).filter(
          (store) => !retailers[store].international && !retailers[store].agent,
        );
  return [...wide, ...shopsKnownFor(category, question)];
}

/** At most this many small shops per question, so that an answer stays quick. */
const MOST_SMALL_SHOPS = 7;
/** Small shops worth asking: first the brand that was named, then those known for such things. */
export function shopsKnownFor(category: string, question = ''): Store[] {
  const words = question
    .toLowerCase()
    .replace(/[^a-z0-9&]+/g, ' ')
    .trim();
  const named = (store: Store) => {
    const brand = retailers[store].ownBrand?.toLowerCase().replace(/[^a-z0-9&]+/g, ' ').trim();
    return Boolean(brand) && ` ${words} `.includes(` ${brand} `);
  };
  return STORE_NAMES.filter((store) => retailers[store].agent)
    .map((store) => ({
      store,
      rank: named(store)
        ? 0
        : words && retailers[store].knownFor?.test(words)
          ? 1
          : category !== 'other' && retailers[store].categories.includes(category)
            ? 2
            : 9,
    }))
    .filter((s) => s.rank < 9)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, MOST_SMALL_SHOPS)
    .map((s) => s.store);
}

/** Stores left out by hand (`ATLAS_STORES_OFF="Croma,Myntra"`), for a store that misbehaves. */
export function switchedOff(store: Store) {
  return (process.env.ATLAS_STORES_OFF || '')
    .split(',')
    .some((name) => name.trim().toLowerCase() === store.toLowerCase());
}

export function storesForCategory(category: string) {
  return STORE_NAMES.filter(
    (store) =>
      category === 'other' ||
      retailers[store].categories.some((c) => c === 'all' || c === category),
  );
}

export function retailerSearchUrl(store: Store, query: string) {
  const r = retailers[store];
  const own = SEARCH_PAGE[store]?.(query);
  if (own) return new URL(own, `https://${r.host}`).href;
  const url = new URL(r.searchPath, `https://${r.host}`);
  url.searchParams.set(r.queryParam, query);
  return url.href;
}

/** The shops we may name: those the database knows, or, without one, the ones it always knew. */
export function retailerCapabilitySummary(open?: ReadonlySet<string>) {
  return STORE_NAMES.filter((store) =>
    open?.size ? open.has(store) : !retailers[store].agent,
  ).map((store) => {
    const r = retailers[store];
    return {
      store,
      id: r.id,
      international: r.international,
      quoteOnly: Boolean(r.quoteOnly),
      refurbished: Boolean(r.refurbished),
      ...r.capabilities,
      deliveryNote: r.deliveryNote,
      shippingPolicy: r.shippingPolicy,
    };
  });
}
