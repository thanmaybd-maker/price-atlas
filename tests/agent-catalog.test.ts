import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { STORE_NAMES } from '../packages/domain/index';
import { retailers } from '../packages/domain/retailers';
import { shopsKnownFor, storesToAsk } from '../packages/domain/retailer-registry';
import { agentCatalog, agentRows } from '../packages/providers/agent-catalog';
import { readsOwnPage, readStorePage } from '../packages/providers/store-cards';

const answer = (products: unknown[]) =>
  JSON.stringify({ jsonrpc: '2.0', id: 1, result: { structuredContent: { products } } });
const inr = (amount: number) => ({ amount, currency: 'INR' });

describe('shops that answer assistants', () => {
  it('takes the cheapest version in stock, in whole paise, at the shop’s own address', () => {
    const page = readStorePage(
      'Minimalist',
      answer([
        {
          title: 'Niacinamide 10% Face Serum',
          handle: 'niacinamide-10',
          variants: [
            { title: '10ml', price: inr(12900), availability: { available: false } },
            { title: '30ml', price: inr(56905), availability: { available: true }, media: [{ url: 'https://cdn.shopify.com/a.jpg' }] },
            { title: '60ml', price: inr(99900), availability: { available: true } },
          ],
        },
      ]),
    );
    expect(page.cards).toHaveLength(1);
    expect(page.cards[0]).toMatchObject({
      store: 'Minimalist',
      title: 'Minimalist Niacinamide 10% Face Serum (30ml)',
      itemPrice: 56905,
      stock: true,
      url: 'https://beminimalist.co/products/niacinamide-10',
      imageUrl: 'https://cdn.shopify.com/a.jpg',
    });
  });
  it('never takes another currency, a broken price or a strange address', () => {
    expect(
      agentRows(
        answer([
          { title: 'A', handle: 'a', variants: [{ price: { amount: 100, currency: 'USD' } }] },
          { title: 'B', handle: 'b', price_range: { min: inr(0) } },
          { title: 'C', handle: '../../x', price_range: { min: inr(100) } },
          { title: '', handle: 'd', price_range: { min: inr(100) } },
          { title: 'E', handle: 'e', price_range: { min: inr(100.5) } },
        ]),
      ),
    ).toEqual([]);
    expect(agentRows('<html>')).toEqual([]);
  });
  it('says what "W20" is when the shop labels it', () => {
    const [row] = agentRows(answer([{ title: 'W20', handle: 'w20', tags: ['new', 'Earbuds'], price_range: { min: inr(89900) } }]), 'Boult');
    expect(row).toMatchObject({ name: 'W20 Earbuds', brand: 'Boult', price: 899 });
  });
  it('an empty list means nothing found, an odd page is an error', () => {
    expect(readStorePage('Toycra', answer([])).cards).toEqual([]);
    expect(() => readStorePage('Toycra', '{"error":{"code":-1}}')).toThrow(/result list/);
  });
  it('asks only the registered address, without following redirects', async () => {
    const fetcher = vi.fn(async () => new Response(answer([]), { status: 200 }));
    await agentCatalog('Toycra', 'hot wheels', 5000, fetcher as unknown as typeof fetch, 500);
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://toycra.com/api/ucp/mcp');
    expect(init.redirect).toBe('error');
    const sent = JSON.parse(String(init.body)).params.arguments.catalog;
    expect(sent).toMatchObject({ query: 'hot wheels', filters: { price: { max: 50000 } } });
    const no = vi.fn(async () => new Response('', { status: 403 }));
    await expect(agentCatalog('Toycra', 'x y', 5000, no as unknown as typeof fetch)).rejects.toMatchObject({ code: 'blocked' });
    await expect(agentCatalog('Amazon', 'x y', 5000, no as unknown as typeof fetch)).rejects.toThrow();
  });
  it('asks the shops that know such things, the named brand first, never all of them', () => {
    expect(shopsKnownFor('other', 'hot wheels')).toEqual(['Toycra']);
    expect(shopsKnownFor('books', 'atomic habits')).toEqual(['Crossword']);
    expect(shopsKnownFor('audio', 'boat airdopes 141')[0]).toBe('boAt');
    expect(shopsKnownFor('phones', 'iphone 15')).toEqual([]);
    for (const c of ['audio', 'personal-care', 'fashion', 'home-kitchen', 'accessories'])
      expect(shopsKnownFor(c, '').length).toBeLessThanOrEqual(7);
    expect(storesToAsk('phones', 'iphone 15')).toContain('Croma');
  });
  it('every such shop has its page address and stands in the database list', () => {
    const sql = readFileSync(new URL('../packages/database/migrations/017_more_shops.sql', import.meta.url), 'utf8');
    for (const store of STORE_NAMES) {
      expect(sql, store).toContain(`'${store}'`);
      const r = retailers[store];
      if (!r.agent) continue;
      expect(readsOwnPage(store), store).toBe(true);
      expect(r.productId(new URL(`https://${r.host}/products/some-thing`)), store).toBe('some-thing');
      expect(r.domains, store).toContain(r.host);
    }
  });
});

describe('a handle that is no address', () => {
  const thing = (title: string, handle: string) => ({ title, handle, price_range: { min: inr(9900) } });
  it.each(['50%-off', '../admin', 'a b', 'x?y=1', '%2e%2e%2fadmin'])(
    '%s is left out, the rest stays',
    (handle) =>
      expect(
        agentRows(answer([thing('Bad', handle), thing('Good', 'good-thing')])).map((r) => r.link),
      ).toEqual(['/products/good-thing']),
  );
});
