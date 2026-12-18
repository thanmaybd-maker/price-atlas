// Basket Optimizer (Feature #16): compares buying a multi-item shopping basket
// from one single store vs splitting across stores to minimize total delivered cost.
import { eligible, shownOffers, type Offer, type Product, type Store } from './index';
import { landedCost } from './landed-cost';

export type BasketItemInput = {
  productId: string;
  qty: number;
};

export type BasketStoreLine = {
  productId: string;
  productName: string;
  qty: number;
  store: Store;
  itemPaise: number;
  shippingPaise: number | null;
  chargesPaise: number;
  lineTotalPaise: number | null;
  shippingKnown: boolean;
};

export type BasketPlan = {
  strategy: 'single-store' | 'split-stores';
  store?: Store;
  lines: BasketStoreLine[];
  totalKnownPaise: number;
  hasUnknownShipping: boolean;
  coveredCount: number;
  missingProductIds: string[];
};

export type BasketOptimizationResult = {
  bestSingleStore: BasketPlan | null;
  optimalSplit: BasketPlan | null;
  recommended: 'single-store' | 'split-stores' | 'partial';
  savingsPaise: number;
  explanation: string;
};

function bestOfferForProduct(
  product: Product,
  offers: Offer[],
  storeFilter?: Store,
  now = Date.now(),
): { offer: Offer; deliveredTotal: number | null; itemPaise: number } | null {
  const candidates = shownOffers(offers).filter(
    (o) =>
      o.productId === product.id &&
      o.stock &&
      (!storeFilter || o.store === storeFilter) &&
      (o.validUntil > now || o.observedAt > now - 14 * 86400000),
  );
  if (!candidates.length) return null;
  candidates.sort((a, b) => {
    const aFresh = eligible(a, now) ? 0 : 1;
    const bFresh = eligible(b, now) ? 0 : 1;
    if (aFresh !== bFresh) return aFresh - bFresh;
    const aDeliv = landedCost(a, product.category).totalPaise ?? a.itemPrice;
    const bDeliv = landedCost(b, product.category).totalPaise ?? b.itemPrice;
    return aDeliv - bDeliv;
  });
  const offer = candidates[0];
  const lc = landedCost(offer, product.category);
  return { offer, deliveredTotal: lc.totalPaise, itemPaise: offer.itemPrice };
}

export function optimizeBasket(
  items: BasketItemInput[],
  products: Product[],
  offers: Offer[],
  now = Date.now(),
): BasketOptimizationResult {
  const productMap = new Map(products.map((p) => [p.id, p]));
  const cleanItems = items.filter((i) => i.qty > 0 && productMap.has(i.productId)).slice(0, 12);
  if (!cleanItems.length) {
    return {
      bestSingleStore: null,
      optimalSplit: null,
      recommended: 'partial',
      savingsPaise: 0,
      explanation: 'Add at least 1 product to optimize basket checkout.',
    };
  }

  // 1. Optimal Split-Stores Plan
  const splitLines: BasketStoreLine[] = [];
  const splitMissing: string[] = [];
  for (const item of cleanItems) {
    const p = productMap.get(item.productId)!;
    const best = bestOfferForProduct(p, offers, undefined, now);
    if (!best) {
      splitMissing.push(item.productId);
      continue;
    }
    const lc = landedCost(best.offer, p.category);
    splitLines.push({
      productId: p.id,
      productName: p.name,
      qty: item.qty,
      store: best.offer.store,
      itemPaise: best.itemPaise * item.qty,
      shippingPaise: lc.deliveryPaise,
      chargesPaise: (best.offer.charges || 0) * item.qty,
      lineTotalPaise:
        lc.totalPaise != null
          ? best.itemPaise * item.qty +
            (lc.deliveryPaise || 0) +
            (best.offer.charges || 0) * item.qty
          : null,
      shippingKnown: lc.deliveryPaise !== null,
    });
  }

  // Group split shipping by store: one order per store applies threshold once against combined subtotal!
  const storeSubtotals = new Map<
    Store,
    { subtotal: number; maxShipping: number; unknown: boolean }
  >();
  for (const l of splitLines) {
    const prev = storeSubtotals.get(l.store) || { subtotal: 0, maxShipping: 0, unknown: false };
    prev.subtotal += l.itemPaise + l.chargesPaise;
    if (!l.shippingKnown) prev.unknown = true;
    else prev.maxShipping = Math.max(prev.maxShipping, l.shippingPaise || 0);
    storeSubtotals.set(l.store, prev);
  }
  let splitTotal = 0;
  let splitUnknown = false;
  for (const [, st] of storeSubtotals) {
    splitTotal += st.subtotal + (st.subtotal >= 50000 ? 0 : st.maxShipping);
    if (st.unknown && st.subtotal < 50000) splitUnknown = true;
  }

  const optimalSplit: BasketPlan = {
    strategy: 'split-stores',
    lines: splitLines,
    totalKnownPaise: splitTotal,
    hasUnknownShipping: splitUnknown,
    coveredCount: splitLines.length,
    missingProductIds: splitMissing,
  };

  // 2. Best Single-Store Plan
  const allStores = [
    ...new Set(
      offers.filter((o) => cleanItems.some((i) => i.productId === o.productId)).map((o) => o.store),
    ),
  ];
  const singlePlans: BasketPlan[] = [];
  for (const store of allStores) {
    const lines: BasketStoreLine[] = [];
    const missing: string[] = [];
    let subtotal = 0;
    let shipping = 0;
    let unknownShip = false;
    for (const item of cleanItems) {
      const p = productMap.get(item.productId)!;
      const best = bestOfferForProduct(p, offers, store, now);
      if (!best) {
        missing.push(item.productId);
        continue;
      }
      const lc = landedCost(best.offer, p.category);
      const lineSub = best.itemPaise * item.qty + (best.offer.charges || 0) * item.qty;
      subtotal += lineSub;
      if (lc.deliveryPaise === null) unknownShip = true;
      else shipping = Math.max(shipping, lc.deliveryPaise);
      lines.push({
        productId: p.id,
        productName: p.name,
        qty: item.qty,
        store,
        itemPaise: best.itemPaise * item.qty,
        shippingPaise: lc.deliveryPaise,
        chargesPaise: (best.offer.charges || 0) * item.qty,
        lineTotalPaise:
          lc.totalPaise != null && lc.deliveryPaise != null ? lineSub + lc.deliveryPaise : null,
        shippingKnown: lc.deliveryPaise !== null,
      });
    }
    const totalPaise = subtotal + (subtotal >= 50000 ? 0 : shipping);
    singlePlans.push({
      strategy: 'single-store',
      store,
      lines,
      totalKnownPaise: totalPaise,
      hasUnknownShipping: unknownShip && subtotal < 50000,
      coveredCount: lines.length,
      missingProductIds: missing,
    });
  }

  singlePlans.sort(
    (a, b) => b.coveredCount - a.coveredCount || a.totalKnownPaise - b.totalKnownPaise,
  );
  const bestSingleStore = singlePlans[0] || null;

  if (!bestSingleStore || bestSingleStore.coveredCount < optimalSplit.coveredCount) {
    return {
      bestSingleStore,
      optimalSplit,
      recommended: 'split-stores',
      savingsPaise: 0,
      explanation: `No single store stocks all ${cleanItems.length} items; splitting across ${storeSubtotals.size} stores covers ${optimalSplit.coveredCount} items.`,
    };
  }

  const savingsPaise = Math.max(0, bestSingleStore.totalKnownPaise - optimalSplit.totalKnownPaise);
  const recommended = savingsPaise >= 5000 ? 'split-stores' : 'single-store';
  const explanation =
    recommended === 'split-stores'
      ? `Splitting across ${storeSubtotals.size} stores saves ₹${Math.round(savingsPaise / 100).toLocaleString('en-IN')} compared to ${bestSingleStore.store} alone.`
      : `Buying all ${bestSingleStore.coveredCount} items at ${bestSingleStore.store} matches or beats split shipping costs.`;

  return { bestSingleStore, optimalSplit, recommended, savingsPaise, explanation };
}
