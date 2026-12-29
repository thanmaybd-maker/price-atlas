import { describe, expect, it, vi } from 'vitest';
import { clientIp } from '../apps/web/lib/client-ip';
import { isBookAbout } from '../packages/domain/discovery-guard';
import { ScrapeError } from '../packages/providers/scraper';

const queryMock = vi.fn(async (sql: string) => {
  if (/SELECT state,data FROM atlas\.search_cache/.test(sql)) return { rows: [] };
  return { rows: [] };
});
const txMock = vi.fn(async (fn: (c: { query: typeof queryMock }) => Promise<unknown>) =>
  fn({ query: queryMock }),
);
const meantWordsMock = vi.fn(async (q: string) => q);

vi.mock('../packages/database/postgres', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../packages/database/postgres')>();
  return {
    ...actual,
    postgres: () => ({ query: queryMock }),
    tx: txMock,
  };
});

vi.mock('../packages/jobs/meant', () => ({
  meantWords: (q: string) => meantWordsMock(q),
}));

describe('pre-online security & relevance regressions', () => {
  it('uses rightmost X-Forwarded-For entry and ignores spoofed leading IPs', () => {
    const mk = (map: Record<string, string>) => ({
      get: (name: string) => map[name.toLowerCase()] ?? null,
    });
    expect(clientIp(mk({ 'x-forwarded-for': '1.2.3.4, 203.0.113.5' }))).toBe('203.0.113.5');
    expect(clientIp(mk({ 'x-forwarded-for': '198.51.100.1, 198.51.100.2, 198.51.100.99' }))).toBe(
      '198.51.100.99',
    );
    expect(clientIp(mk({ 'x-real-ip': '192.0.2.7', 'x-forwarded-for': '1.2.3.4' }))).toBe(
      '192.0.2.7',
    );
    expect(clientIp(mk({ 'cf-connecting-ip': '192.0.2.10', 'x-real-ip': '192.0.2.7' }))).toBe(
      '192.0.2.10',
    );
    expect(clientIp(mk({}))).toBe('local');
  });

  it('filters user manuals and foreign-language guides even when title starts with product name', () => {
    expect(isBookAbout('Kindle Paperwhite: Complete User Guide', 'Kindle Paperwhite')).toBe(true);
    expect(isBookAbout('Kindle Paperwhite', 'Kindle Paperwhite')).toBe(false);
    expect(isBookAbout('Nikon Z50 II - Das große Praxisbuch', 'Nikon Z50 II')).toBe(true);
    expect(
      isBookAbout('DJI Mini 4 Pro Guía del Usuario para Principiantes', 'DJI Mini 4 Pro'),
    ).toBe(true);
    expect(isBookAbout('Atomic Habits: Tiny Changes, Remarkable Results', 'Atomic Habits')).toBe(
      false,
    );
  });

  it('runs beforeNetwork rate-limiting BEFORE meantWords (Gemini) so blocked requests spend 0 Gemini calls', async () => {
    meantWordsMock.mockClear();
    queryMock.mockClear();
    const { discoverProducts } = await import('../packages/jobs/discovery');
    const res = await discoverProducts('wireles hedphones zq123', 'all', {
      beforeNetwork: async () => {
        throw new ScrapeError('rate_limited', 'Fresh discovery is busy.');
      },
    });
    expect(meantWordsMock).not.toHaveBeenCalled();
    expect(res?.message).toBe('Fresh discovery is busy.');
    expect(res?.sources?.length).toBeGreaterThan(0);
    expect(res?.sources?.every((s) => s.status === 'busy')).toBe(true);
    expect(queryMock.mock.calls.some(([sql]) => /DELETE FROM atlas\.search_cache/.test(sql))).toBe(
      true,
    );
  });
});
