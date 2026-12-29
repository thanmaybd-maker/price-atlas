// Basket plan: one order at one store, or the cheapest grouping across stores. Only current
// prices are totalled, every requested line is accounted for, and a delivery charge is dropped
// only when the store's own published threshold waives it.
import {
  doubtfulOffers,
  eligible,
  money,
  shownOffers,
  type Offer,
  type Product,
  type Store,
} from './index';
import { DELIVERY_RULES } from './landed-cost';

export type BasketItemInput = {
  productId: string;
  qty: number;
};
export type BasketLineStatus = 'confirmed' | 'dated' | 'unavailable' | 'unknown_product';
/** One line the shopper asked for, whether or not it can be priced now. */
export type BasketRequestLine = {
  productId: string;
  productName: string;
  qty: number;
  status: BasketLineStatus;
  note: string;
};
export type BasketStoreLine = {
  productId: string;
  productName: string;
  qty: number;
  store: Store;
  seller: string;
  itemPaise: number;
  chargesPaise: number;
  lineTotalPaise: number;
};
export type BasketOrder = {
  store: Store;
  subtotalPaise: number;
  /** null when the store does not state it. */
  deliveryPaise: number | null;
  /** page = shown on the product page; rule = the store's published delivery rule. */
  deliverySource: 'page' | 'rule' | 'unknown';
};
export type BasketPlan = {
  strategy: 'single-store' | 'split-stores';
  store?: Store;
  lines: BasketStoreLine[];
  orders: BasketOrder[];
  totalKnownPaise: number;
  hasUnknownShipping: boolean;
  hasEstimatedShipping: boolean;
  coveredCount: number;
  missingProductIds: string[];
  /** Every requested line is priced and every delivery charge is known. */
  complete: boolean;
};
export type BasketOptimizationResult = {
  requested: number;
  confirmed: number;
  requestLines: BasketRequestLine[];
  bestSingleStore: BasketPlan | null;
  optimalSplit: BasketPlan | null;
  recommended: 'single-store' | 'split-stores' | 'partial';
  savingsPaise: number;
  /** Both plans are complete, so their totals may be compared. */
  comparable: boolean;
  /** Every possible grouping was priced (false only for very large baskets). */
  exhaustive: boolean;
  explanation: string;
};

const MAX_LINES = 12;
const MAX_GROUPINGS = 20_000;
/** Below this, one order is simply more convenient; the difference is still shown. */
const WORTH_SPLITTING_PAISE = 5000;

type Choice = { offer: Offer; itemPaise: number; chargesPaise: number };
type Line = { product: Product; qty: number; choices: Choice[] };
type Pick = { line: Line; choice: Choice };

const unitPaise = (o: Offer) => o.itemPrice - (o.discount || 0);

function priceOrders(picks: Pick[]): BasketOrder[] {
  const byStore = new Map<Store, Pick[]>();
  for (const pick of picks) {
    const list = byStore.get(pick.choice.offer.store);
    if (list) list.push(pick);
    else byStore.set(pick.choice.offer.store, [pick]);
  }
  return [...byStore.entries()].map(([store, group]): BasketOrder => {
    const subtotalPaise = group.reduce(
      (sum, { choice }) => sum + choice.itemPaise + choice.chargesPaise,
      0,
    );
    const rule = DELIVERY_RULES[store];
    // The threshold can only waive a charge that exists because one item alone is below it.
    // A page that charges for an item already above the limit (bulky goods) keeps its charge.
    const chargedAnyway = group.some(
      ({ choice: { offer } }) =>
        rule && (offer.shipping ?? 0) > 0 && unitPaise(offer) >= rule.freeFromPaise,
    );
    if (rule && subtotalPaise >= rule.freeFromPaise && !chargedAnyway) {
      const shownFree = group.every(({ choice }) => choice.offer.shipping === 0);
      return { store, subtotalPaise, deliveryPaise: 0, deliverySource: shownFree ? 'page' : 'rule' };
    }
    // One charge per seller shipment: sellers on a marketplace ship separately.
    const shipments = new Map<string, number | null>();
    for (const { choice } of group) {
      const fee = choice.offer.shipping;
      const known = shipments.get(choice.offer.seller);
      shipments.set(
        choice.offer.seller,
        fee === null || known === null ? null : Math.max(known ?? 0, fee),
      );
    }
    const fees = [...shipments.values()];
    if (fees.every((fee): fee is number => fee !== null))
      return {
        store,
        subtotalPaise,
        deliveryPaise: fees.reduce((a, b) => a + b, 0),
        deliverySource: 'page',
      };
    if (rule?.feePaise != null)
      return { store, subtotalPaise, deliveryPaise: rule.feePaise, deliverySource: 'rule' };
    return { store, subtotalPaise, deliveryPaise: null, deliverySource: 'unknown' };
  });
}

function buildPlan(
  strategy: BasketPlan['strategy'],
  picks: Pick[],
  requestedIds: string[],
  store?: Store,
): BasketPlan {
  const orders = priceOrders(picks);
  const covered = new Set(picks.map((p) => p.line.product.id));
  const missingProductIds = requestedIds.filter((id) => !covered.has(id));
  const hasUnknownShipping = orders.some((o) => o.deliveryPaise === null);
  return {
    strategy,
    ...(store ? { store } : {}),
    lines: picks.map(({ line, choice }) => ({
      productId: line.product.id,
      productName: line.product.name,
      qty: line.qty,
      store: choice.offer.store,
      seller: choice.offer.seller,
      itemPaise: choice.itemPaise,
      chargesPaise: choice.chargesPaise,
      lineTotalPaise: choice.itemPaise + choice.chargesPaise,
    })),
    orders,
    totalKnownPaise: orders.reduce((sum, o) => sum + o.subtotalPaise + (o.deliveryPaise ?? 0), 0),
    hasUnknownShipping,
    hasEstimatedShipping: orders.some((o) => o.deliverySource === 'rule'),
    coveredCount: picks.length,
    missingProductIds,
    complete: picks.length > 0 && !missingProductIds.length && !hasUnknownShipping,
  };
}

/** A fully known total beats an open one; then the lower total; then fewer orders. */
const better = (a: BasketPlan, b: BasketPlan) =>
  Number(a.hasUnknownShipping) - Number(b.hasUnknownShipping) ||
  a.totalKnownPaise - b.totalKnownPaise ||
  a.orders.length - b.orders.length;

const seenOn = (at: number) =>
  new Date(at).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  });

export function optimizeBasket(
  items: BasketItemInput[],
  products: Product[],
  offers: Offer[],
  now = Date.now(),
): BasketOptimizationResult {
  const quantities = new Map<string, number>();
  for (const i of items)
    if (i.qty > 0) quantities.set(i.productId, (quantities.get(i.productId) || 0) + i.qty);
  const wanted = [...quantities.entries()].slice(0, MAX_LINES);
  const productMap = new Map(products.map((p) => [p.id, p]));
  const doubtful = doubtfulOffers(offers);
  const shown = shownOffers(offers).filter((o) => !doubtful.has(o.id));
  const lines: Line[] = [];

  const requestLines = wanted.map(([productId, qty]): BasketRequestLine => {
    const product = productMap.get(productId);
    if (!product)
      return {
        productId,
        productName: 'Saved item',
        qty,
        status: 'unknown_product',
        note: 'This product is no longer in the catalogue.',
      };
    const mine = shown.filter((o) => o.productId === productId && o.stock);
    const cost = (c: Choice) => c.itemPaise + c.chargesPaise + (c.offer.shipping ?? 0);
    const perStore = new Map<Store, Choice>();
    for (const offer of mine) {
      if (!eligible(offer, now)) continue;
      const choice = {
        offer,
        itemPaise: unitPaise(offer) * qty,
        chargesPaise: (offer.charges || 0) * qty,
      };
      const held = perStore.get(offer.store);
      if (!held || cost(choice) < cost(held)) perStore.set(offer.store, choice);
    }
    const base = { productId, productName: product.name, qty };
    if (perStore.size) {
      lines.push({
        product,
        qty,
        choices: [...perStore.values()].sort((a, b) => a.itemPaise - b.itemPaise),
      });
      return {
        ...base,
        status: 'confirmed',
        note: `Current price at ${perStore.size} store${perStore.size === 1 ? '' : 's'}`,
      };
    }
    const dated = mine
      .filter((o) => o.observedAt <= now)
      .sort((a, b) => b.observedAt - a.observedAt)[0];
    return dated
      ? {
          ...base,
          status: 'dated',
          note: `Last seen at ${money(dated.itemPrice)} at ${dated.store} on ${seenOn(dated.observedAt)}; needs a fresh price`,
        }
      : { ...base, status: 'unavailable', note: 'No store has it in stock right now' };
  });

  const requested = requestLines.length;
  const confirmed = lines.length;
  const requestedIds = requestLines.map((l) => l.productId);
  const empty: BasketOptimizationResult = {
    requested,
    confirmed,
    requestLines,
    bestSingleStore: null,
    optimalSplit: null,
    recommended: 'partial',
    savingsPaise: 0,
    comparable: false,
    exhaustive: true,
    explanation: 'Add at least 1 product to plan a basket.',
  };
  if (!requested) return empty;
  if (!confirmed)
    return {
      ...empty,
      explanation: `0 of ${requested} confirmed. No item in this basket has a current price yet.`,
    };

  // The cheapest grouping needs every combination: a shared delivery charge can make two
  // dearer-looking choices cheaper together.
  const groupings = lines.reduce((n, l) => n * l.choices.length, 1);
  const exhaustive = groupings <= MAX_GROUPINGS;
  const perLine = Math.max(1, Math.floor(MAX_GROUPINGS ** (1 / lines.length)));
  const options = lines.map((l) => (exhaustive ? l.choices : l.choices.slice(0, perLine)));
  let optimalSplit: BasketPlan | null = null;
  const picks: Pick[] = [];
  const visit = (index: number) => {
    if (index === lines.length) {
      const plan = buildPlan('split-stores', picks, requestedIds);
      if (!optimalSplit || better(plan, optimalSplit) < 0) optimalSplit = plan;
      return;
    }
    for (const choice of options[index]) {
      picks[index] = { line: lines[index], choice };
      visit(index + 1);
    }
  };
  visit(0);
  const split = optimalSplit as unknown as BasketPlan;

  const stores = [...new Set(lines.flatMap((l) => l.choices.map((c) => c.offer.store)))];
  const single = stores
    .map((store) =>
      buildPlan(
        'single-store',
        lines.flatMap((line) => {
          const choice = line.choices.find((c) => c.offer.store === store);
          return choice ? [{ line, choice }] : [];
        }),
        requestedIds,
        store,
      ),
    )
    .sort((a, b) => b.coveredCount - a.coveredCount || better(a, b))[0];

  const result = { ...empty, exhaustive, bestSingleStore: single, optimalSplit: split };
  if (confirmed < requested) {
    const waiting = requestLines
      .filter((l) => l.status !== 'confirmed')
      .map((l) => `${l.productName}: ${l.note}`)
      .join('. ');
    return { ...result, explanation: `${confirmed} of ${requested} confirmed. ${waiting}.` };
  }

  const orders = split.orders.length;
  const about = (plan: BasketPlan) =>
    `${plan.hasEstimatedShipping ? 'about ' : ''}${money(plan.totalKnownPaise)}`;
  const open = (plan: BasketPlan) =>
    `${money(plan.totalKnownPaise)} known subtotal; delivery is not confirmed at ${plan.orders
      .filter((o) => o.deliveryPaise === null)
      .map((o) => o.store)
      .join(' and ')}`;
  if (single.coveredCount < requested)
    return {
      ...result,
      recommended: 'split-stores',
      explanation: `No single store has all ${requested} items. Suggested split across ${orders} stores: ${split.hasUnknownShipping ? open(split) : about(split)}.`,
    };
  if (!single.complete || !split.complete)
    return {
      ...result,
      explanation: `${open(single.complete ? split : single)}. No final saving can be stated yet.`,
    };

  const savingsPaise = Math.max(0, single.totalKnownPaise - split.totalKnownPaise);
  if (orders <= 1 || savingsPaise === 0)
    return {
      ...result,
      comparable: true,
      recommended: 'single-store',
      explanation: `One order at ${single.store} is the cheapest way to buy all ${requested}: ${about(single)}.`,
    };
  return {
    ...result,
    comparable: true,
    savingsPaise,
    recommended: savingsPaise >= WORTH_SPLITTING_PAISE ? 'split-stores' : 'single-store',
    explanation: `Save ${money(savingsPaise)} with ${orders} orders, or pay ${money(savingsPaise)} more for one order at ${single.store}.`,
  };
}
