// What one visitor may cost in a day. Reading the shops' own pages is free and only has a limit
// for each minute. Paid services are counted in credits, for each visitor and for all visitors
// together, so that nobody can empty the account the price alerts live on.
import { DAY, limited } from './rate-limit';
import { setting } from './settings';

/** May this visitor's question cost so many credits? Without a counter the answer is no. */
export async function mayPay(visitor: string, credits: number, count: typeof limited = limited) {
  try {
    const mine = setting('ATLAS_VISITOR_CREDITS_PER_DAY', 30, 2000);
    if (await count(`paid:${visitor}`, mine, DAY, credits)) return false;
    const everyone = setting('ATLAS_ALL_VISITORS_CREDITS_PER_DAY', 300, 2000);
    return !(await count('paid:everyone', everyone, DAY, credits));
  } catch {
    return false;
  }
}
