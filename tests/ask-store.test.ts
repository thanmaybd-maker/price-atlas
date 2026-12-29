import { afterEach, describe, expect, it, vi } from 'vitest';
import { askStore, within, type StoreHelp } from '../packages/jobs/ask-store';
import { ScrapeError, type ScrapedProduct } from '../packages/providers/scraper';

const croma = (n: number) =>
  JSON.stringify({
    products: Array.from({ length: n }, (_, i) => ({
      name: `Acme Kettle ${i}`,
      url: `/acme-kettle-${i}/p/10000${i}`,
      price: { value: 999 + i },
    })),
  });
const priced = (url: string, itemPrice: number | null = 50_000) =>
  ({ store: 'JioMart', url, title: 'Acme Kettle', itemPrice }) as ScrapedProduct;
const link = (id: string, title = 'Acme Kettle') => ({
  store: 'JioMart' as const,
  title,
  url: `https://www.jiomart.com/p/kitchen/${id}`,
});
const help = (more: Partial<StoreHelp> = {}): StoreHelp => ({
  page: async () => croma(2),
  web: async () => [],
  product: async (url) => priced(url),
  deadline: Date.now() + 14_000,
  ...more,
});
afterEach(() => {
  vi.useRealTimers();
  delete process.env.ATLAS_STORES_OFF;
});

describe('one question to one store ends in one honest word', () => {
  it('found: its own page, no web search', async () => {
    const web = vi.fn(async () => []);
    const answer = await askStore('Croma', 'kettle', help({ web }));
    expect(answer).toMatchObject({ store: 'Croma', end: 'found', road: 1 });
    expect(answer.cards).toHaveLength(2);
    expect(web).not.toHaveBeenCalled();
  });
  it('nothing: the page opened and is empty, and nobody asks further', async () => {
    const web = vi.fn(async () => []);
    expect(await askStore('Croma', 'kettle', help({ page: async () => croma(0), web }))).toMatchObject({
      end: 'nothing',
      road: 1,
    });
    expect(web).not.toHaveBeenCalled();
  });
  it('a refusal is respected: the page is asked once and the web search takes over', async () => {
    const page = vi.fn(async () => {
      throw new ScrapeError('blocked', 'no');
    });
    const answer = await askStore('Croma', 'kettle', help({ page }));
    expect(answer).toMatchObject({ end: 'no_answer', road: 3, why: 'blocked' });
    expect(page).toHaveBeenCalledTimes(1);
  });
  it('a page without a result list is no answer, and the web search takes over', async () => {
    const answer = await askStore(
      'Croma',
      'kettle',
      help({
        page: async () => '<html>One moment</html>',
        web: async () => [
          { store: 'Croma', title: 'Acme Kettle', url: 'https://www.croma.com/acme/p/100001' },
        ],
      }),
    );
    expect(answer).toMatchObject({ end: 'found', road: 2, why: 'unreadable' });
  });
  it('a store without a readable page: web search, then its product pages', async () => {
    const page = vi.fn(async () => croma(2));
    const answer = await askStore(
      'JioMart',
      'kettle',
      help({ page, web: async () => [link('5901'), link('5902'), { ...link('5903'), store: 'Meesho' }] }),
    );
    expect(page).not.toHaveBeenCalled();
    expect(answer).toMatchObject({ end: 'found', road: 2 });
    expect(answer.cards).toHaveLength(2);
  });
  it('link only: pages without a price stay links', async () => {
    const answer = await askStore(
      'JioMart',
      'kettle',
      help({ web: async () => [link('5901')], product: async (url) => priced(url, null) }),
    );
    expect(answer).toMatchObject({ end: 'link_only', road: 2, cards: [] });
    expect(answer.links).toEqual([link('5901')]);
    expect(await askStore('JioMart', 'kettle', help())).toMatchObject({ end: 'link_only', road: 3 });
  });
  it('opens at most three pages and none that does not fit', async () => {
    const product = vi.fn(async (url: string) => priced(url));
    await askStore(
      'JioMart',
      'kettle',
      help({
        product,
        fits: (title) => !title.includes('Toy'),
        web: async () => ['1', '2', '3', '4', '5'].map((n) => link(`590${n}`, n === '1' ? 'Toy' : 'Acme')),
      }),
    );
    expect(product).toHaveBeenCalledTimes(3);
    expect(product.mock.calls.map(([url]) => url).join()).not.toContain('5901');
  });
  it('opens the page of a product that the list shows without a price', async () => {
    const page = async () =>
      JSON.stringify({ products: [{ name: 'Acme Kettle', url: '/acme-kettle/p/100001' }] });
    const answer = await askStore('Croma', 'kettle', help({ page }));
    expect(answer).toMatchObject({ end: 'found', road: 1 });
    expect(answer.cards).toHaveLength(1);
  });
  it('busy: our own limit, and off: switched off by hand', async () => {
    const page = async () => {
      throw new ScrapeError('rate_limited', 'ours');
    };
    expect(await askStore('Croma', 'kettle', help({ page }))).toMatchObject({ end: 'busy' });
    process.env.ATLAS_STORES_OFF = 'Croma';
    const never = vi.fn(async () => croma(2));
    expect(await askStore('Croma', 'kettle', help({ page: never }))).toMatchObject({ end: 'off' });
    expect(never).not.toHaveBeenCalled();
  });
  it('is finished before the deadline when nobody answers', async () => {
    vi.useFakeTimers();
    const silent = () => new Promise<never>(() => {});
    const started = Date.now();
    const answer = askStore(
      'Croma',
      'kettle',
      help({ page: silent, web: silent, product: silent, deadline: started + 14_000 }),
    );
    await vi.advanceTimersByTimeAsync(14_000);
    expect(await answer).toMatchObject({ end: 'no_answer', why: 'timeout' });
    expect((await answer).ms).toBeLessThanOrEqual(13_000);
  });
  it('within: gives the answer or an error, never silence', async () => {
    await expect(within(Promise.resolve(7), 50)).resolves.toBe(7);
    await expect(within(new Promise(() => {}), 5)).rejects.toMatchObject({ code: 'timeout' });
  });
});
