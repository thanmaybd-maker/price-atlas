// "At what delivery charge does the cheaper item stop winning?" Plain arithmetic on two
// current offers: one with a known delivered total, one whose delivery fee is not stated.
import { doubtfulOffers, eligible, total, type Offer, type Store } from './index';

export type BreakEven = {
  /** The store with the lower item price and no stated delivery fee. */
  store: Store;
  itemPaise: number;
  /** The best store with a known delivered total. */
  against: Store;
  againstPaise: number;
  /** `store` stays cheaper while its delivery fee is below this. */
  breakEvenPaise: number;
};

export function deliveryBreakEven(offers: Offer[], now = Date.now()): BreakEven | null {
  const doubtful = doubtfulOffers(offers);
  const current = offers.filter((o) => eligible(o, now) && !doubtful.has(o.id));
  const known = current
    .map((o) => ({ o, paise: total(o, 'delivered') }))
    .filter((r): r is { o: Offer; paise: number } => r.paise !== null)
    .sort((a, b) => a.paise - b.paise)[0];
  if (!known) return null;
  const open = current
    .filter((o) => total(o, 'delivered') === null && o.store !== known.o.store)
    // Known mandatory fees belong to the item side; only the delivery fee is missing.
    .map((o) => ({ o, paise: total(o, 'item')! + (o.charges || 0) }))
    .sort((a, b) => a.paise - b.paise)[0];
  if (!open || open.paise >= known.paise) return null;
  return {
    store: open.o.store,
    itemPaise: open.paise,
    against: known.o.store,
    againstPaise: known.paise,
    breakEvenPaise: known.paise - open.paise,
  };
}
