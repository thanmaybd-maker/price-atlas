// Direct page and discovery checks share this request cap, including zero-credit checks.
// Paid provider credits remain independently capped below.
export const MAX_TOTAL_REQUESTS_PER_DAY = 9000;
export const NORMAL_REQUESTS_PER_DAY = 3000;
// Daily burst allowance; the monthly cap remains shared across all configured keys.
export const MAX_PAID_CREDITS_PER_DAY = 2500;
export const NORMAL_CREDITS_PER_DAY = 200;
export const MAX_PAID_CREDITS_PER_MONTH = 6000;
export const NORMAL_CREDITS_PER_MONTH = 3600;
export const MAX_PAID_CREDITS_PER_REQUEST = 10;
/** A limit from the settings: `normal` when nothing is set, never above `maximum`. */
export function boundedLimit(value: string | undefined, maximum: number, normal = maximum) {
  const configured = value === undefined ? normal : Number(value);
  if (!Number.isSafeInteger(configured) || configured < 0)
    throw new Error('Invalid collection limit');
  return Math.min(configured, maximum);
}
