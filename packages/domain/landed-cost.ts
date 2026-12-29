// What a shopper pays at checkout, estimated from the checked item price.
//
// Indian retail prices already include GST, so GST is shown as the part of the price that
// is tax (price x rate / (100 + rate)), never added on top. Delivery uses the price the
// store page showed when it was read; otherwise the store's published free-delivery rule.
import type { Category, Offer, Store } from './index';

/** Typical GST slab per category after the September 2025 rate changes (5% / 18%). */
export function gstRate(category: Category, pricePaise: number): number {
  switch (category) {
    case 'books':
      return 0;
    case 'fashion':
      return pricePaise <= 250000 ? 5 : 18;
    case 'home-kitchen':
      return 5;
    case 'services':
      return 18;
    default:
      return 18;
  }
}

type DeliveryRule = { freeFromPaise: number; feePaise: number | null; source: string };
/** Published single-order rules; fee null = charged below the threshold but not published. */
export const DELIVERY_RULES: Partial<Record<Store, DeliveryRule>> = {
  Amazon: {
    freeFromPaise: 49900,
    feePaise: null,
    source: 'Amazon.in: free delivery from ₹499 on items fulfilled by Amazon',
  },
  Flipkart: {
    freeFromPaise: 50000,
    feePaise: 4000,
    source: 'Flipkart: ₹40 standard shipping below ₹500 on eligible items; verify PIN',
  },
  Croma: {
    freeFromPaise: 50000,
    feePaise: null,
    source: 'Croma: free standard delivery on eligible orders from ₹500; verify PIN',
  },
  'Reliance Digital': {
    freeFromPaise: 50000,
    feePaise: null,
    source: 'Reliance Digital: standard delivery from ₹500; verify PIN at checkout',
  },
  Nykaa: {
    freeFromPaise: 29900,
    feePaise: 7000,
    source: 'Nykaa shipping policy: ₹70 below ₹299, free from ₹299',
  },
  Myntra: {
    freeFromPaise: 119900,
    feePaise: 7900,
    source: 'Myntra: ₹79 shipping/platform fee estimate below ₹1,199; verify bag',
  },
  AJIO: {
    freeFromPaise: 119900,
    feePaise: 9900,
    source: 'AJIO: ₹99 delivery fee below ₹1,199; verify bag at checkout',
  },
  Meesho: {
    freeFromPaise: Number.POSITIVE_INFINITY,
    feePaise: null,
    source: 'Meesho: shipping varies by seller and PIN; verify checkout total',
  },
  JioMart: {
    freeFromPaise: 25000,
    feePaise: 2500,
    source: 'JioMart: free standard delivery on eligible orders from ₹250; verify PIN',
  },
  'Vijay Sales': {
    freeFromPaise: 50000,
    feePaise: null,
    source: 'Vijay Sales: free delivery on eligible electronics from ₹500; verify PIN',
  },
  Poorvika: {
    freeFromPaise: 50000,
    feePaise: null,
    source: 'Poorvika: regional store delivery or pickup; verify PIN',
  },
  MDComputers: {
    freeFromPaise: Number.POSITIVE_INFINITY,
    feePaise: null,
    source: 'MDComputers: courier charge calculated by weight and PIN at checkout',
  },
  PrimeABGB: {
    freeFromPaise: Number.POSITIVE_INFINITY,
    feePaise: null,
    source: 'PrimeABGB: courier charge calculated by weight and PIN at checkout',
  },
  'Vedant Computers': {
    freeFromPaise: Number.POSITIVE_INFINITY,
    feePaise: null,
    source: 'Vedant Computers: courier charge calculated by weight and PIN at checkout',
  },
  Pepperfry: {
    freeFromPaise: 99900,
    feePaise: null,
    source: 'Pepperfry: furniture shipping/assembly depends on PIN and item',
  },
  'Urban Ladder': {
    freeFromPaise: 99900,
    feePaise: null,
    source: 'Urban Ladder: delivery and installation depend on PIN',
  },
  'IKEA India': {
    freeFromPaise: Number.POSITIVE_INFINITY,
    feePaise: null,
    source: 'IKEA India: parcel/truck delivery fee calculated by weight and PIN',
  },
  Wakefit: {
    freeFromPaise: 0,
    feePaise: 0,
    source: 'Wakefit: free doorstep delivery across serviceable Indian PIN codes',
  },
  'Tata CLiQ': {
    freeFromPaise: 49900,
    feePaise: null,
    source: 'Tata CLiQ: free delivery from ₹499 on eligible items; verify PIN',
  },
  Purplle: {
    freeFromPaise: 39900,
    feePaise: 5000,
    source: 'Purplle: ₹50 shipping estimate below ₹399, free from ₹399',
  },
  Bookswagon: {
    freeFromPaise: 50000,
    feePaise: 3900,
    source: 'Bookswagon: ₹39 standard shipping below ₹500',
  },
  Cashify: {
    freeFromPaise: 0,
    feePaise: 0,
    source: 'Cashify: free delivery on refurbished devices across serviceable PINs',
  },
};

export type LandedCost = {
  itemPaise: number;
  gstRate: number;
  gstPaise: number;
  deliveryPaise: number | null;
  deliveryNote: string;
  totalPaise: number | null;
};

export function landedCost(offer: Offer, category: Category): LandedCost {
  // Same item amount the alert engine ranks: a separate, unconditional reduction counts once.
  const item = offer.itemPrice - (offer.discount || 0);
  const rate = gstRate(category, item);
  const gst = Math.round((item * rate) / (100 + rate) / 100) * 100; // whole rupees
  let delivery: number | null;
  let note: string;
  if (offer.shipping !== null) {
    delivery = offer.shipping;
    note =
      offer.shipping === 0 ? 'Free delivery (shown on store page)' : 'Delivery shown on store page';
  } else {
    const rule = DELIVERY_RULES[offer.store];
    if (rule && item >= rule.freeFromPaise) {
      delivery = 0;
      note = `Free delivery · ${rule.source}`;
    } else if (rule && rule.feePaise != null) {
      delivery = rule.feePaise;
      note = rule.source;
    } else {
      delivery = null;
      note = rule
        ? `Delivery fee applies below ₹${rule.freeFromPaise / 100}; shown at checkout`
        : 'Delivery fee shown at checkout';
    }
  }
  const fees = offer.charges || 0;
  return {
    itemPaise: item,
    gstRate: rate,
    gstPaise: gst,
    deliveryPaise: delivery,
    deliveryNote: note,
    totalPaise: delivery === null ? null : item + delivery + fees,
  };
}
