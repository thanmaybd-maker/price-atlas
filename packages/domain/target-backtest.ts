// "If I had set this price, when would you have told me?" The recorded checks are replayed
// through evaluate(), the same function that sends the real alerts, so the answer cannot
// drift away from what the product does.
import { evaluate, total, type Offer, type Rule } from './index';

export type BacktestAlert = { at: number; paise: number; store: Offer['store'] };
export type Backtest = {
  alerts: BacktestAlert[];
  /** Distinct moments at which a price was recorded. */
  checks: number;
  from: number | null;
  to: number | null;
};

const HOUR = 3_600_000;

export function backtestTarget(
  observations: Offer[],
  rule: Pick<Rule, 'productId' | 'target' | 'basis' | 'store'>,
): Backtest {
  const rows = observations
    .filter((o) => o.productId === rule.productId && o.itemPrice > 0)
    .sort((a, b) => a.observedAt - b.observedAt);
  const alerts: BacktestAlert[] = [];
  let state: Rule = {
    id: 'backtest',
    operator: 'lte',
    enabled: true,
    version: 1,
    episode: 0,
    activeEpisode: false,
    aboveCount: 0,
    lastTriggeredAt: null,
    lastEvidence: null,
    ...rule,
  };
  const times = [...new Set(rows.map((o) => o.observedAt))];
  for (const at of times) {
    // What was known at that moment: every store's check of the hour before it.
    const known = rows
      .filter((o) => o.observedAt <= at && o.observedAt > at - HOUR)
      .map((o) => ({ ...o, displayAllowed: true, validUntil: Math.max(o.validUntil, at + 1) }));
    const next = evaluate(state, known, at);
    state = next.state;
    if (next.trigger)
      alerts.push({ at, paise: total(next.trigger, rule.basis)!, store: next.trigger.store });
  }
  return {
    alerts,
    checks: times.length,
    from: times[0] ?? null,
    to: times[times.length - 1] ?? null,
  };
}

/** A round first suggestion: a little above the lowest recorded price, below the price now. */
export function suggestTarget(observations: Offer[], nowPaise: number | null): number | null {
  const prices = observations
    .filter((o) => o.accepted && o.stock && o.currency === 'INR' && o.itemPrice > 0)
    .map((o) => o.itemPrice);
  if (!prices.length) return nowPaise ? round(nowPaise * 0.9) : null;
  const low = Math.min(...prices);
  const now = nowPaise ?? prices[prices.length - 1];
  if (now <= low * 1.01) return round(low * 0.95);
  return round(Math.min(low + (now - low) * 0.5, now * 0.99));
}
/** Rounds to a price a person would say: 23,000 and not 22,996.50. */
function round(paise: number) {
  const rupees = paise / 100;
  const step =
    rupees >= 50_000 ? 500 : rupees >= 5_000 ? 100 : rupees >= 500 ? 10 : rupees >= 50 ? 5 : 1;
  return Math.max(1, Math.round(rupees / step) * step) * 100;
}
