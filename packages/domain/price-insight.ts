// "Is this a good price?" from our own recorded daily lows. No model, no guess: the verdict
// is plain arithmetic on real checks, and it says so when there are too few days to judge.
import { dailyHistory } from './daily-history';
import { money, type Offer } from './index';

export type PriceInsight = {
  days: number;
  low: number | null;
  high: number | null;
  /** Whole rupees, for display. Decisions use the unrounded average. */
  average: number | null;
  /** The middle recorded day (midpoint of the two middle days for an even count). */
  usual: number | null;
  current: number | null;
  /** How far the current price sits above the lowest recorded day, in percent of that low. */
  aboveLowPercent: number | null;
  verdict: 'good' | 'fair' | 'high' | 'thin';
  reason: string;
  /** One store's own price rose and came back. Numbers only: a series cannot show why. */
  raisedBeforeDrop: { peak: number; usual: number; risePercent: number } | null;
  /** The lowest price rose on a day when fewer stores reported, so coverage explains it. */
  coverageShift: { stores: number; usualStores: number; peak: number; usual: number } | null;
};

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * The highest daily low in the last 14 days sat at least 10% above the usual (median) price,
 * and today's price is only back near that usual level (within 3%).
 */
export function raisedBeforeDrop(
  daily: (number | null)[],
  current: number | null,
): PriceInsight['raisedBeforeDrop'] {
  const recorded = daily.filter((p): p is number => p !== null);
  if (current == null || recorded.length < 7) return null;
  const usual = median(recorded)!;
  if (!(usual > 0)) return null;
  const recent = daily.slice(-15, -1).filter((p): p is number => p !== null);
  if (!recent.length) return null;
  const peak = Math.max(...recent);
  // "Back near usual" means within 3% either side; a price still inflated is not a drop.
  if (peak < usual * 1.1 || current >= peak || current < usual * 0.97 || current > usual * 1.03)
    return null;
  return { peak, usual, risePercent: Math.round(((peak - usual) / usual) * 100) };
}

/** Did one store raise its own price, or did the cheapest store simply not report that day? */
function explainRise(
  observations: Offer[],
  basis: 'item' | 'delivered',
  daily: (number | null)[],
  current: number | null,
  days: number,
  now: number,
): Pick<PriceInsight, 'raisedBeforeDrop' | 'coverageShift'> {
  const market = raisedBeforeDrop(daily, current);
  if (!market) return { raisedBeforeDrop: null, coverageShift: null };
  const byStore = new Map<string, Offer[]>();
  for (const o of observations) {
    const key = `${o.productId}::${o.store}`;
    const list = byStore.get(key);
    if (list) list.push(o);
    else byStore.set(key, [o]);
  }
  const series = [...byStore.values()].map((list) =>
    dailyHistory(list, basis, days, now).map((d) => d.price),
  );
  for (const own of series) {
    const pattern = raisedBeforeDrop(own, current);
    if (pattern) return { raisedBeforeDrop: pattern, coverageShift: null };
  }
  const reporting = daily.map((_, i) => series.filter((s) => s[i] !== null).length);
  const usualStores = Math.round(median(reporting.filter((n) => n > 0)) ?? 0);
  const stores = reporting[daily.lastIndexOf(market.peak, daily.length - 2)] ?? 0;
  return {
    raisedBeforeDrop: null,
    coverageShift:
      stores < usualStores
        ? { stores, usualStores, peak: market.peak, usual: market.usual }
        : null,
  };
}

export function priceInsight(
  observations: Offer[],
  basis: 'item' | 'delivered',
  current: number | null,
  days = 30,
  now = Date.now(),
): PriceInsight {
  const daily = dailyHistory(observations, basis, days, now).map((d) => d.price);
  const lows = daily.filter((p): p is number => p !== null);
  const recorded = lows.length;
  const low = recorded ? Math.min(...lows) : null;
  const high = recorded ? Math.max(...lows) : null;
  const exactAverage = recorded ? lows.reduce((a, b) => a + b, 0) / recorded : null;
  const aboveLowPercent =
    current != null && low ? Math.round(((current - low) / low) * 1000) / 10 : null;
  const base = {
    days: recorded,
    low,
    high,
    // Whole rupees: an average shown as ₹56,428.69 reads as false precision.
    average: exactAverage == null ? null : Math.round(exactAverage / 100) * 100,
    usual: median(lows),
    current,
    aboveLowPercent,
    ...explainRise(observations, basis, daily, current, days, now),
  };
  if (current == null || recorded < 7)
    return {
      ...base,
      verdict: 'thin',
      reason:
        current == null
          ? 'No current price to judge.'
          : `Only ${recorded} of ${days} days recorded so far; a verdict needs at least 7.`,
    };
  const gap = `${aboveLowPercent}% above the lowest day (${money(current - low!)} more)`;
  const sample = `${recorded} recorded days`;
  if (current <= low! * 1.02)
    return {
      ...base,
      verdict: 'good',
      reason: `At or within 2% of the lowest price in ${sample}.`,
    };
  if (Math.abs(current - exactAverage!) < 0.5)
    return { ...base, verdict: 'fair', reason: `At the average of ${sample}; ${gap}.` };
  if (current < exactAverage!)
    return { ...base, verdict: 'fair', reason: `Below the average of ${sample}, but ${gap}.` };
  return { ...base, verdict: 'high', reason: `Above the average of ${sample}; ${gap}.` };
}
