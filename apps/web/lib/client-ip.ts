/**
 * Extract the peer client IP from proxy headers without trusting caller-spoofed
 * leftmost X-Forwarded-For values.
 *
 * Render's single reverse proxy appends the real client IP on the right of
 * X-Forwarded-For, so taking the rightmost entry prevents bucket rotation via
 * forged leading X-Forwarded-For headers.
 */
export function clientIp(headers: { get(name: string): string | null }): string {
  const cf = headers.get('cf-connecting-ip')?.trim();
  if (cf) return cf;
  const real = headers.get('x-real-ip')?.trim();
  if (real) return real;
  const xff = headers.get('x-forwarded-for');
  if (xff) {
    const parts = xff
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const rightmost = parts.at(-1);
    if (rightmost) return rightmost;
  }
  return 'local';
}
