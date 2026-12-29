/**
 * A whole-number setting with a normal value and a hard upper bound. A missing, broken or
 * oversized value never stops the site: it falls back to the normal value or the bound.
 */
export function setting(name: string, normal: number, most: number) {
  const value = Number(process.env[name]);
  return process.env[name] && Number.isSafeInteger(value) && value >= 1
    ? Math.min(value, most)
    : normal;
}
