// "Would this alert fire now?" Read-only: it uses the alert engine's own ranking and rules on
// the evidence already on the page, changes nothing and sends nothing.
import {
  alertableOffers,
  doubtfulOffers,
  eligible,
  money,
  rank,
  total,
  type Offer,
  type Rule,
  type Store,
} from './index';

export type TargetPreviewCode =
  | 'fires'
  | 'above'
  | 'delivery_unknown'
  | 'out_of_stock'
  | 'stale'
  | 'waiting';

export type TargetPreview = {
  code: TargetPreviewCode;
  headline: string;
  detail?: string;
  /** Price minus target, when both are known. */
  gapPaise?: number;
  store?: Store;
  observedAt?: number;
};

const clock = (at: number) =>
  new Date(at).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });

export function previewTarget(
  rule: Pick<Rule, 'productId' | 'target' | 'operator' | 'basis' | 'store'>,
  offers: Offer[],
  now = Date.now(),
): TargetPreview {
  const all = offers.filter((o) => o.productId === rule.productId);
  const mine = alertableOffers(all, rule.store);
  const place = rule.store === 'all' ? 'any store' : rule.store;
  const best = rank(mine, now, rule.basis).offers[0];

  // A cheaper store that this target deliberately ignores: say so instead of staying silent.
  const elsewhere =
    rule.store === 'all'
      ? undefined
      : rank(
          alertableOffers(all, 'all').filter((o) => o.store !== rule.store),
          now,
          rule.basis,
        ).offers[0];
  const bestPrice = best ? total(best, rule.basis)! : null;
  const elsewherePrice = elsewhere ? total(elsewhere, rule.basis)! : null;
  const ignored =
    elsewhere && elsewherePrice != null && (bestPrice == null || elsewherePrice < bestPrice)
      ? `${elsewhere.store} is lower at ${money(elsewherePrice)}, but this target watches ${rule.store} only.`
      : undefined;

  if (best && bestPrice != null) {
    const met = rule.operator === 'lte' ? bestPrice <= rule.target : bestPrice < rule.target;
    const base = { store: best.store, observedAt: best.observedAt };
    if (met)
      return {
        code: 'fires',
        headline: `Would alert now: ${money(bestPrice)} at ${best.store}.`,
        detail: `Checked ${clock(best.observedAt)} IST.`,
        gapPaise: bestPrice - rule.target,
        ...base,
      };
    return {
      code: 'above',
      headline: `${money(bestPrice - rule.target)} above your target at ${best.store}.`,
      detail: ignored ?? `${money(bestPrice)} when checked ${clock(best.observedAt)} IST.`,
      gapPaise: bestPrice - rule.target,
      ...base,
    };
  }

  // Nothing ranks on the delivered basis because the fee is not stated.
  if (rule.basis === 'delivered') {
    const item = rank(mine, now, 'item').offers[0];
    if (item) {
      const paise = total(item, 'item')!;
      const met = rule.operator === 'lte' ? paise <= rule.target : paise < rule.target;
      return {
        code: 'delivery_unknown',
        headline: met
          ? `Item price ${money(paise)} qualifies, but ${item.store} does not state delivery.`
          : `Item price ${money(paise)} is above your target before delivery.`,
        detail: 'Choose “Item only” to be alerted without waiting for a delivery fee.',
        store: item.store,
        observedAt: item.observedAt,
      };
    }
  }
  const doubted = doubtfulOffers(all);
  const odd = all.find(
    (o) => doubted.has(o.id) && (rule.store === 'all' || o.store === rule.store) && eligible(o, now),
  );
  if (odd)
    return {
      code: 'waiting',
      headline: `Waiting: ${money(odd.itemPrice)} at ${odd.store} looks wrong.`,
      detail: 'It is less than half of every other store, so it does not fire an alert.',
      store: odd.store,
      observedAt: odd.observedAt,
    };
  const latest = mine
    .filter((o) => o.accepted && o.observedAt <= now && !eligible(o, now))
    .sort((a, b) => b.observedAt - a.observedAt)[0];
  if (latest && !latest.stock)
    return {
      code: 'out_of_stock',
      headline: `Out of stock at ${latest.store} when last checked.`,
      detail: ignored ?? 'Your target stays on and waits for it to return.',
      store: latest.store,
      observedAt: latest.observedAt,
    };
  if (latest)
    return {
      code: 'stale',
      headline: `Waiting for a fresh check at ${latest.store}.`,
      detail:
        ignored ?? `Last seen at ${money(latest.itemPrice)} on ${clock(latest.observedAt)} IST.`,
      store: latest.store,
      observedAt: latest.observedAt,
    };
  return {
    code: 'waiting',
    headline: `Waiting for a current offer at ${place}.`,
    detail: ignored ?? 'Your target is kept exactly as you set it.',
  };
}
