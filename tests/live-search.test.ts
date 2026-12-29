import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { liveSearch, lowestSaid, shopSaid, type LiveAnswer } from '../apps/web/lib/live-search';

const reply = (body: unknown, ok = true) =>
  ({ ok, json: async () => body }) as unknown as Response;
const product = (id: string) => ({ id }) as LiveAnswer['products'][number];
beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a search is told while the shops are still answering', () => {
  it('tells every new answer once and ends with the complete one', async () => {
    const steps = [
      { state: 'pending', asked: ['Croma', 'Amazon'] },
      { state: 'pending', asked: ['Croma', 'Amazon'], products: [product('a')], sources: [{ store: 'Croma' }] },
      { state: 'pending', asked: ['Croma', 'Amazon'], products: [product('a')], sources: [{ store: 'Croma' }] },
    ];
    let finish = (_: Response) => {};
    vi.stubGlobal('fetch', (_: string, init?: RequestInit) =>
      init?.method === 'POST'
        ? new Promise<Response>((done) => (finish = done))
        : Promise.resolve(reply(steps.length > 1 ? steps.shift() : steps[0])),
    );
    const news: LiveAnswer[] = [];
    const search = liveSearch({ query: 'kettle' }, new AbortController().signal, (a) => news.push(a));
    await vi.advanceTimersByTimeAsync(4000);
    expect(news.map((a) => [a.asked.length, a.products.length])).toEqual([
      [2, 0],
      [2, 1],
    ]);
    finish(reply({ state: 'complete', products: [product('a'), product('b')] }));
    const last = await search;
    expect(last.products).toHaveLength(2);
    expect(last.over).toEqual([]);
    await vi.advanceTimersByTimeAsync(4000);
    expect(news).toHaveLength(2);
  });
  it('waits for a search that somebody else has started', async () => {
    let looks = 0;
    vi.stubGlobal('fetch', async (_: string, init?: RequestInit) =>
      init?.method === 'POST'
        ? reply({ state: 'pending' })
        : reply(++looks < 3 ? { state: 'pending' } : { state: 'complete', products: [product('a')] }),
    );
    const search = liveSearch({ query: 'kettle' }, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(5000);
    expect((await search).products).toHaveLength(1);
  });
  it('says what went wrong, and stops when the visitor asks something else', async () => {
    vi.stubGlobal('fetch', async () => reply({ error: 'Too many questions at once.' }, false));
    await expect(liveSearch({ query: 'kettle' }, new AbortController().signal)).rejects.toThrow(
      'Too many questions at once.',
    );
    const stop = new AbortController();
    const asked = vi.fn(async (_: string, init?: RequestInit) =>
      init?.method === 'POST' ? new Promise<Response>(() => {}) : reply({ state: 'pending' }),
    );
    vi.stubGlobal('fetch', asked);
    void liveSearch({ query: 'kettle' }, stop.signal).catch(() => {});
    await vi.advanceTimersByTimeAsync(1000);
    stop.abort();
    const before = asked.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(asked.mock.calls.length).toBe(before);
  });
});

describe('what a shop said, in plain words', () => {
  const said = (more: object) => shopSaid({ store: 'Croma', method: 'x', status: 'complete', ...more });
  it.each([
    [{ best: 6_490_000, count: 3 }, 'found', '₹64,900', '3 matches'],
    [{ status: 'no_results' }, 'none', 'no match', 'does not sell it'],
    [{ status: 'no_results', over: 8_049_000 }, 'over', '₹80,490', 'above your budget'],
    [{ status: 'candidates_only' }, 'link', 'link only', 'price not readable'],
    [{ status: 'blocked' }, 'quiet', 'no answer', 'lets no program in'],
    [{ status: 'unavailable' }, 'quiet', 'no answer', 'not in time'],
    [{ status: 'busy' }, 'quiet', 'skipped', 'our own limit'],
  ])('%j', (source, tone, big, small) => {
    expect(said(source)).toEqual({ tone, big, small });
  });
  it('waits for a shop that has not spoken, and finds the lowest price', () => {
    expect(shopSaid(undefined).tone).toBe('wait');
    expect(
      lowestSaid([
        { store: 'Croma', method: 'x', status: 'complete', best: 200 },
        { store: 'Amazon', method: 'x', status: 'complete', best: 100 },
        { store: 'AJIO', method: 'x', status: 'no_results' },
      ])?.store,
    ).toBe('Amazon');
  });
});
