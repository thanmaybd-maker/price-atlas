import { afterEach, expect, it, vi } from 'vitest';
import { alertText, sendTelegram, telegramSecretValid } from '../packages/notifications/telegram';
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it('rejects absent or mismatched webhook secrets', () => {
  vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', 'test-webhook-secret-with-more-than-32-chars');
  expect(telegramSecretValid(null)).toBe(false);
  expect(telegramSecretValid('wrong')).toBe(false);
  expect(telegramSecretValid('test-webhook-secret-with-more-than-32-chars')).toBe(true);
});
it('sends plain text without HTML parsing or preview leakage and records a message receipt', async () => {
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test-token');
  const fetcher = vi.fn(
    async () =>
      new Response(JSON.stringify({ ok: true, result: { message_id: 42 } }), { status: 200 }),
  );
  vi.stubGlobal('fetch', fetcher);
  expect(await sendTelegram('123', 'Product <name>')).toBe('42');
  const options = fetcher.mock.calls[0] as unknown as [string, RequestInit];
  expect(JSON.parse(String(options[1].body))).toEqual({
    chat_id: '123',
    text: 'Product <name>',
    link_preview_options: { is_disabled: true },
  });
});
it('uses Telegram’s rate-limit delay without exposing provider details', async () => {
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test-token');
  vi.stubGlobal(
    'fetch',
    async () =>
      new Response(
        JSON.stringify({ ok: false, error_code: 429, parameters: { retry_after: 180 } }),
        { status: 429 },
      ),
  );
  await expect(sendTelegram('123', 'alert')).rejects.toMatchObject({
    code: 'rate_limited',
    retryAfter: 180,
  });
});
it('classifies blocked destinations and ambiguous network responses separately', async () => {
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test-token');
  vi.stubGlobal(
    'fetch',
    async () => new Response(JSON.stringify({ ok: false, error_code: 403 }), { status: 403 }),
  );
  await expect(sendTelegram('123', 'alert')).rejects.toMatchObject({ code: 'blocked' });
  vi.stubGlobal('fetch', async () => {
    throw new Error('URL contains private token');
  });
  await expect(sendTelegram('123', 'alert')).rejects.toMatchObject({
    code: 'ambiguous',
    message: 'Telegram delivery could not be confirmed.',
  });
});

it('an alert says price, shop, distance to the target and Indian time', () => {
  const alert = {
    title: 'Apple iPhone 16 (128GB, White)',
    store: 'Reliance Digital',
    price: 6990000,
    target: 7100000,
    observedAt: Date.UTC(2026, 11, 30, 5, 50),
  };
  const text = alertText(alert);
  expect(text).toContain('₹69,900 at Reliance Digital');
  expect(text).toContain('₹1,100 under your target of ₹71,000');
  expect(text).toMatch(/30 Dec,? 11:20/);
  expect(alertText({ ...alert, target: alert.price })).toContain('Exactly your target of ₹69,900');
});
it('a card carries the picture and the button, and only over https', async () => {
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test-token');
  const bodies: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    bodies.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ ok: true, result: { message_id: 7 } }));
  });
  const button = { text: 'See every shop’s price', url: 'https://atlas.test/p/x' };
  await sendTelegram('123', 'alert', { imageUrl: 'https://img.test/a.jpg', button });
  await sendTelegram('123', 'alert', {
    imageUrl: 'http://img.test/a.jpg',
    button: { ...button, url: 'http://atlas.test/p/x' },
  });
  expect(bodies[0]).toMatchObject({
    link_preview_options: { url: 'https://img.test/a.jpg', show_above_text: true },
    reply_markup: { inline_keyboard: [[button]] },
  });
  expect(bodies[1].link_preview_options).toEqual({ is_disabled: true });
  expect(bodies[1]).not.toHaveProperty('reply_markup');
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
