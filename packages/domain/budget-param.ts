/**
 * The `max` value in a public address is in rupees ("/search?q=laptop&max=40000"). Services
 * work in integer paise. This is the only place that converts, so a shared link, a reload and
 * a filter click always mean the same budget.
 *
 * undefined = no budget in the address (or an unusable one), null = explicitly cleared.
 */
export function maxPaiseFromUrl(raw: string | null | undefined): number | null | undefined {
  const text = (raw ?? '').trim();
  if (!text) return undefined;
  const rupees = Number(text);
  if (!Number.isFinite(rupees) || rupees < 0) return undefined;
  if (rupees === 0) return null;
  const paise = Math.round(rupees * 100);
  return paise > 0 && paise <= 1e12 ? paise : undefined;
}
