import { beforeAll, afterAll, it, expect, vi } from 'vitest';
vi.mock('../packages/providers/nykaa-http', () => ({
  nykaaFetch: (...args: Parameters<typeof fetch>) => fetch(...args),
}));
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import * as store from '../packages/database/postgres';
import { demoPolicy } from '../packages/providers/index';
import { livePolicy } from '../packages/providers/live';
import {
  credentialFingerprint,
  availableCredentials,
  providerCredentials,
} from '../packages/jobs/provider-pool';
import {
  startCatalogExpansion,
  runCatalogExpansionStep,
  catalogExpansionStatus,
  parseCatalogPage,
} from '../packages/jobs/catalog-expansion';
import { deliverTestAlerts } from '../packages/notifications/test-alerts';
import { parseProductHtml } from '../packages/providers/scraper';
import { resetGeminiForTests } from '../packages/providers/gemini';
import { discoverProducts } from '../packages/jobs/discovery';
import {
  invalidateSearchCache,
  rememberedSearches,
  searchCatalogServer,
  syncProductSearchIndex,
  wholeCatalog,
} from '../packages/database/hybrid-search';
import { saveAgentResearch, cachedAgentResearch } from '../packages/jobs/agent-research-cache';
import { parseAgentResearch } from '../packages/providers/agent-research';
import { publishAgentResearch } from '../packages/jobs/publish-agent-research';
import {
  researchHeartbeat,
  requestAgentResearch,
  claimResearchJob,
  finishResearchJob,
} from '../packages/jobs/agent-research-queue';
import {
  deliverNotifications,
  reserveSource,
  reserveStores,
  runCollectionJob,
  fetchProductWithBudget,
  assistCollection,
} from '../packages/jobs/index';
import {
  createTelegramLink,
  handleTelegramUpdate,
  telegramStatus,
  disconnectTelegram,
  deliverTelegram,
  sendTelegramTest,
  TelegramError,
  reviewTelegramDelivery,
} from '../packages/notifications/telegram';
const db = new PGlite();
const alice = randomUUID(),
  bob = randomUUID();
const html = (price = '₹25,000') =>
  `<span id="productTitle">Test Phone 128 GB</span><span class="a-price"><span class="a-offscreen">${price}</span></span><div id="availability">In stock</div><input id="add-to-cart-button"><div id="deliveryBlockMessage">FREE delivery</div>`;
let productId: string, ruleId: string;
beforeAll(async () => {
  await db.exec(
    await readFile(
      new URL('../packages/database/migrations/001_live.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.exec(
    await readFile(
      new URL('../packages/database/migrations/002_telegram.sql', import.meta.url),
      'utf8',
    ),
  );
  const query = async (sql: string, params: unknown[] = []) => {
    const r = await db.query(
      sql,
      params.map((v) => (v && typeof v === 'object' && !Array.isArray(v) ? JSON.stringify(v) : v)),
    );
    return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
  };
  await db.exec(
    await readFile(
      new URL('../packages/database/migrations/003_collection_budget.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.exec(
    await readFile(
      new URL('../packages/database/migrations/004_test_alerts.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.exec(
    await readFile(
      new URL('../packages/database/migrations/005_credit_budget.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.exec(
    await readFile(
      new URL('../packages/database/migrations/006_live_search.sql', import.meta.url),
      'utf8',
    ),
  );
  // PGlite has one connection, so a transaction client is handed out one at a time (like a
  // real pool's separate connections, one transaction can't roll back another's writes).
  let held: Promise<void> = Promise.resolve();
  store.useTestDatabase({
    query,
    connect: async () => {
      const prior = held;
      let release!: () => void;
      held = new Promise<void>((done) => (release = done));
      await prior;
      return { query, release };
    },
  } as unknown as Pool);
  await db.exec(
    await readFile(
      new URL('../packages/database/migrations/007_retailers.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.exec(
    await readFile(
      new URL('../packages/database/migrations/008_provider_keys.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.exec(
    await readFile(
      new URL('../packages/database/migrations/009_catalog_expansion.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.exec(
    await readFile(
      new URL('../packages/database/migrations/010_provider_cursor.sql', import.meta.url),
      'utf8',
    ),
  );
  process.env.DATABASE_URL = 'isolated-tests';
  await db.exec(
    await readFile(
      new URL('../packages/database/migrations/011_retailer_coverage.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.exec(
    await readFile(
      new URL('../packages/database/migrations/012_discord.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.exec(
    await readFile(
      new URL('../packages/database/migrations/013_fx_rates.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.exec(
    await readFile(
      new URL('../packages/database/migrations/014_hardening.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.exec(
    await readFile(
      new URL('../packages/database/migrations/015_price_atlas_2_0.sql', import.meta.url),
      'utf8',
    ),
  );
  process.env.SOURCE_POLICIES_JSON = JSON.stringify({
    Amazon: {
      ...demoPolicy('Amazon'),
      mode: 'live',
      agreementReference: 'test-only-authorized-fixture',
      requestsPerMinute: 2,
    },
  });
  process.env.EMAIL_FROM = 'test@example.com';
  process.env.EMAIL_DELIVERY_ENABLED = 'true';
  process.env.UNSUBSCRIBE_SECRET = 'test-only-secret-that-is-at-least-32-characters';
  process.env.APP_ORIGIN = 'https://atlas.example';
  await store.syncAccount({ id: alice, email: 'alice@example.com', email_confirmed_at: 'now' });
  await store.syncAccount({ id: bob, email: 'bob@example.com', email_confirmed_at: 'now' });
  const result = await store.importScraped(
    parseProductHtml(html(), 'https://www.amazon.in/dp/B000000001'),
    'run1',
  );
  productId = result.productId;
}, 30000);
afterAll(async () => {
  delete process.env.SOURCE_POLICIES_JSON;
  delete process.env.EMAIL_DELIVERY_ENABLED;
  await db.close();
});
it('starts a live catalog without seeding any synthetic products', async () => {
  expect(await store.catalog()).toHaveLength(1);
  expect((await store.catalog())[0].sourceKind).toBe('live');
});
it('enforces RLS even when a query omits an ownership WHERE clause', async () => {
  await store.saveWatch(alice, productId);
  expect((await store.personal(alice)).watches).toHaveLength(1);
  expect((await store.personal(bob)).watches).toHaveLength(0);
  await store.removeWatch(bob, productId);
  expect((await store.personal(alice)).watches).toHaveLength(1);
  await expect(
    store.tx(
      (c) =>
        c.query('INSERT INTO atlas.watches VALUES($1,$2,$3,$4,$5)', [
          randomUUID(),
          alice,
          productId,
          'Intrusion',
          Date.now(),
        ]),
      bob,
    ),
  ).rejects.toThrow(/row-level security/);
});
it('deduplicates logical observations and keeps a late response from replacing the projection', async () => {
  const current = (await store.offers(productId))[0];
  await store.importScraped(
    parseProductHtml(html(), 'https://www.amazon.in/dp/B000000001', current.observedAt - 10000),
    'older',
  );
  expect((await store.offers(productId))[0].id).toBe(current.id);
  await store.importScraped(
    parseProductHtml(
      '<span id="productTitle">Old unavailable phone</span><div id="availability">Currently unavailable</div>',
      'https://www.amazon.in/dp/B000000001',
      current.observedAt - 20000,
    ),
    'older-unavailable',
  );
  expect((await store.offers(productId))[0].id).toBe(current.id);
  expect(
    (
      await store.importScraped(
        parseProductHtml(html(), 'https://www.amazon.in/dp/B000000001'),
        'run1',
      )
    ).observations,
  ).toBe(0);
});
it('creates one qualifying episode and refuses cross-account rule edits', async () => {
  const r = await store.saveRule(alice, {
    productId,
    target: 2500000,
    store: 'all',
    basis: 'delivered',
    operator: 'lte',
    enabled: true,
  });
  ruleId = r.id;
  await store.dispatch();
  expect((await store.personal(alice)).notifications).toHaveLength(1);
  expect((await store.personal(alice)).notifications[0].state).toBe('delivered');
  await expect(store.saveRule(bob, { ...r, target: 1 })).rejects.toThrow('Rule not found');
  await store.saveRule(alice, { ...r, enabled: false });
  await store.saveRule(alice, { ...r, enabled: true });
  expect((await store.personal(alice)).notifications).toHaveLength(1);
});
it('sends to an opted-in verified destination once and records the provider receipt', async () => {
  await store.preferences(alice, true, true);
  let sends = 0;
  await deliverNotifications({
    send: async () => {
      sends++;
      return { id: 'test-provider-id' };
    },
  });
  await deliverNotifications({
    send: async () => {
      sends++;
      return { id: 'unexpected' };
    },
  });
  expect(sends).toBe(1);
  expect((await store.personal(alice)).notifications[0].email_state).toBe('sent');
});
it('links Telegram with a single-use hashed token and keeps connection status private', async () => {
  process.env.TELEGRAM_BOT_TOKEN = 'isolated-test-token';
  process.env.TELEGRAM_BOT_USERNAME = 'atlas_test_bot';
  process.env.TELEGRAM_WEBHOOK_SECRET = 'isolated-test-webhook-secret-at-least-32-chars';
  const link = await createTelegramLink(alice),
    token = new URL(link.url).searchParams.get('start')!;
  expect(
    (await db.query<{ token_hash: string }>('SELECT token_hash FROM atlas.telegram_links')).rows[0]
      .token_hash,
  ).not.toBe(token);
  const update = {
    update_id: 1,
    message: {
      text: `/start ${token}`,
      from: { id: 123, is_bot: false },
      chat: { id: 123, type: 'private' },
    },
  };
  expect((await handleTelegramUpdate(update))?.text).toContain('Connected');
  expect(await telegramStatus(alice)).toMatchObject({ connected: true });
  expect(await telegramStatus(bob)).toMatchObject({ connected: false });
  expect(await handleTelegramUpdate(update)).toBeNull();
  expect((await handleTelegramUpdate({ ...update, update_id: 2 }))?.text).toContain('already used');
});
it('sends a Telegram test only to the caller’s own connected chat', async () => {
  const sent: string[] = [];
  const sender = async (chat: string) => (sent.push(chat), '77');
  expect(await sendTelegramTest(alice, sender)).toEqual({ ok: true, messageId: '77' });
  expect(sent).toEqual(['123']);
  expect(await sendTelegramTest(bob, sender)).toEqual({ ok: false, reason: 'not_connected' });
  expect(sent).toHaveLength(1);
  expect(
    await sendTelegramTest(alice, async () => {
      throw new TelegramError('blocked');
    }),
  ).toEqual({ ok: false, reason: 'blocked' });
});
it('refuses group linking, expired links and silent transfer of another account’s chat', async () => {
  let link = await createTelegramLink(bob),
    token = new URL(link.url).searchParams.get('start');
  const update = {
    update_id: 3,
    message: {
      text: `/start ${token}`,
      from: { id: 123, is_bot: false },
      chat: { id: 123, type: 'group' },
    },
  };
  expect(await handleTelegramUpdate(update)).toBeNull();
  expect(
    (
      await handleTelegramUpdate({
        ...update,
        message: { ...update.message, chat: { id: 123, type: 'private' } },
      })
    )?.text,
  ).toContain('another');
  await db.query('UPDATE atlas.telegram_links SET expires_at=1 WHERE user_id=$1', [bob]);
  expect(
    (
      await handleTelegramUpdate({
        ...update,
        update_id: 4,
        message: {
          ...update.message,
          chat: { id: 456, type: 'private' },
          from: { id: 456, is_bot: false },
        },
      })
    )?.text,
  ).toContain('expired');
  expect(await telegramStatus(bob)).toMatchObject({ connected: false });
});
it('delivers a new Telegram episode once without backfilling pre-connection alerts', async () => {
  let calls = 0;
  await deliverTelegram(async () => {
    calls++;
    return 'old-should-not-send';
  });
  expect(calls).toBe(0);
  const rule = (await store.personal(alice)).rules.find((r) => r.id === ruleId)!;
  await store.saveRule(alice, { ...rule, target: 2700000 });
  const botUsername = process.env.TELEGRAM_BOT_USERNAME;
  delete process.env.TELEGRAM_BOT_USERNAME;
  await db.query('UPDATE atlas.users SET suppressed=true WHERE id=$1', [alice]);
  let emailCalls = 0;
  await deliverNotifications({
    send: async () => {
      emailCalls++;
      return { id: 'should-not-send' };
    },
  });
  expect(emailCalls).toBe(0);
  await deliverTelegram(async (chat, text) => {
    calls++;
    expect(chat).toBe('123');
    expect(text).toContain('Test Phone');
    return 'telegram-1';
  });
  await deliverTelegram(async () => {
    calls++;
    return 'duplicate';
  });
  expect(calls).toBe(1);
  process.env.TELEGRAM_BOT_USERNAME = botUsername;
  await db.query('UPDATE atlas.users SET suppressed=false WHERE id=$1', [alice]);
  expect(
    (await db.query<{ state: string }>('SELECT state FROM atlas.telegram_deliveries')).rows[0]
      .state,
  ).toBe('sent');
});
it('holds ambiguous Telegram sends for review instead of retrying duplicate DMs', async () => {
  const rule = (await store.personal(alice)).rules.find((r) => r.id === ruleId)!;
  await store.saveRule(alice, { ...rule, target: 2800000 });
  let calls = 0;
  await deliverTelegram(async () => {
    calls++;
    throw new TelegramError('ambiguous');
  });
  await deliverTelegram(async () => {
    calls++;
    return 'duplicate';
  });
  expect(calls).toBe(1);
  expect(
    (
      await db.query<{ state: string }>(
        "SELECT state FROM atlas.telegram_deliveries WHERE last_error='ambiguous'",
      )
    ).rows[0].state,
  ).toBe('review');
});
it('respects Telegram retry-after and stops sending to blocked chats', async () => {
  const rule = (await store.personal(alice)).rules.find((r) => r.id === ruleId)!;
  await store.saveRule(alice, { ...rule, target: 2900000 });
  await deliverTelegram(async () => {
    throw new TelegramError('rate_limited', 120);
  });
  const row = (
    await db.query<{ next_attempt: number; state: string }>(
      "SELECT next_attempt,state FROM atlas.telegram_deliveries WHERE last_error='rate_limited'",
    )
  ).rows[0];
  expect(row.state).toBe('pending');
  expect(Number(row.next_attempt)).toBeGreaterThan(Date.now() + 110000);
  await db.query("UPDATE atlas.telegram_deliveries SET next_attempt=0 WHERE state='pending'");
  await deliverTelegram(async () => {
    throw new TelegramError('blocked');
  });
  expect(await telegramStatus(alice)).toMatchObject({ connected: false });
});
it('records operator closure of uncertain Telegram delivery without resending it', async () => {
  const row = (
    await db.query<{ notification_id: string }>(
      "SELECT notification_id FROM atlas.telegram_deliveries WHERE state='review'",
    )
  ).rows[0];
  await reviewTelegramDelivery(
    row.notification_id,
    'dismiss',
    alice,
    'Confirmed receipt in the test chat',
  );
  expect(
    (
      await db.query<{ state: string }>(
        'SELECT state FROM atlas.telegram_deliveries WHERE notification_id=$1',
        [row.notification_id],
      )
    ).rows[0].state,
  ).toBe('dismissed');
  expect(
    (
      await db.query('SELECT * FROM atlas.audit WHERE action=$1', [
        `telegram:dismiss:${row.notification_id}`,
      ])
    ).rows,
  ).toHaveLength(1);
});
it('disconnect and /stop remove only the linked account and invalidate pending link tokens', async () => {
  const link = await createTelegramLink(bob),
    token = new URL(link.url).searchParams.get('start');
  await handleTelegramUpdate({
    update_id: 5,
    message: {
      text: `/start ${token}`,
      from: { id: 456, is_bot: false },
      chat: { id: 456, type: 'private' },
    },
  });
  await disconnectTelegram(alice);
  expect(await telegramStatus(bob)).toMatchObject({ connected: true });
  // Telegram must suppress if the offer is no longer alert-eligible instead of falling back.
  const bobRule = await store.saveRule(bob, {
    productId,
    target: 2900000,
    operator: 'lte',
    basis: 'delivered',
    store: 'all',
    enabled: true,
  });
  await db.query(
    `UPDATE atlas.observations SET data = jsonb_set(data, '{alertsAllowed}', 'false'::jsonb)
     WHERE product_id=$1`,
    [productId],
  );
  let suppressedCalls = 0;
  await deliverTelegram(async () => {
    suppressedCalls++;
    return 'should-not-send';
  });
  expect(suppressedCalls).toBe(0);
  expect(
    (
      await db.query<{ state: string }>(
        `SELECT d.state FROM atlas.telegram_deliveries d
         JOIN atlas.notifications n ON n.id=d.notification_id
         WHERE n.rule_id=$1`,
        [bobRule.id],
      )
    ).rows[0].state,
  ).toBe('suppressed');
  await db.query(
    `UPDATE atlas.observations SET data = jsonb_set(data, '{alertsAllowed}', 'true'::jsonb)
     WHERE product_id=$1`,
    [productId],
  );
  await store.deleteRule(bob, bobRule.id);
  await handleTelegramUpdate({
    update_id: 6,
    message: {
      text: '/stop',
      from: { id: 456, is_bot: false },
      chat: { id: 456, type: 'private' },
    },
  });
  expect(await telegramStatus(bob)).toMatchObject({ connected: false });
  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.TELEGRAM_BOT_USERNAME;
  delete process.env.TELEGRAM_WEBHOOK_SECRET;
});
it('quarantines a major price anomaly without projecting or triggering it', async () => {
  const before = (await store.offers(productId))[0];
  const r = await store.importScraped(
    parseProductHtml(html('₹1'), 'https://www.amazon.in/dp/B000000001'),
    'anomaly',
  );
  expect(r.quarantined).toBe(true);
  expect((await store.offers(productId))[0].id).toBe(before.id);
});
it('reserves a source quota transactionally', async () => {
  await reserveSource('Amazon');
  await reserveSource('Amazon');
  await expect(reserveSource('Amazon')).rejects.toMatchObject({ code: 'rate_limited' });
});
it('revoked source capabilities immediately stop historical display and alert eligibility', async () => {
  const saved = process.env.SOURCE_POLICIES_JSON;
  process.env.SOURCE_POLICIES_JSON = JSON.stringify({
    Amazon: {
      ...demoPolicy('Amazon'),
      mode: 'retail',
      history: false,
      alerts: false,
      matching: false,
      agreementReference: null,
    },
  });
  expect(await store.history(productId)).toHaveLength(0);
  expect((await store.offers(productId))[0].alertsAllowed).toBe(false);
  process.env.SOURCE_POLICIES_JSON = saved;
});
it('removes a previous in-stock projection when the latest successful page has no stock or price', async () => {
  const unavailable = parseProductHtml(
    '<span id="productTitle">Test Phone 128 GB</span><div id="availability">Currently unavailable</div>',
    'https://www.amazon.in/dp/B000000001',
  );
  await store.importScraped(unavailable, 'no-stock');
  expect(await store.offers(productId)).toHaveLength(0);
});
it('reclaims expired job leases from the database', async () => {
  await db.query("INSERT INTO atlas.jobs VALUES('expired','collect','{}','running',0,1,1,NULL,0)");
  await store.maintenance();
  expect(
    (await db.query<{ state: string }>("SELECT state FROM atlas.jobs WHERE id='expired'")).rows[0]
      .state,
  ).toBe('pending');
});
it('uses deletion tombstones to prevent restored identities from resurrecting personal data', async () => {
  await store.deleteAccount(alice);
  expect((await store.personal(alice)).rules).toHaveLength(0);
  await expect(
    store.syncAccount({ id: alice, email: 'alice@example.com', email_confirmed_at: 'now' }),
  ).rejects.toThrow('deleted');
});
it('enables retailer tracking without pretending to hold a licensed feed agreement', () => {
  const saved = process.env.SOURCE_POLICIES_JSON;
  delete process.env.SOURCE_POLICIES_JSON;
  expect(livePolicy('Amazon')).toMatchObject({
    mode: 'retail',
    history: true,
    alerts: true,
    matching: true,
    agreementReference: null,
  });
  process.env.SOURCE_POLICIES_JSON = saved;
});
it('shares a canonical product only when exact category attributes agree', async () => {
  const base = {
    ...parseProductHtml(html(), 'https://www.amazon.in/dp/B000000010'),
    title: 'Sony WH-1000XM5 Bluetooth Headphones',
    attributes: {
      Brand: 'Sony',
      'Model Number': 'WH-1000XM5',
      Color: 'Black',
      Connectivity: 'Bluetooth',
    },
  };
  const a = await store.importScraped(base, 'match-amazon');
  const b = await store.importScraped(
    {
      ...base,
      store: 'Flipkart',
      externalId: 'ACC000000010',
      url: 'https://www.flipkart.com/headphones/p/itm123456789abc?pid=ACC000000010',
    },
    'match-flipkart',
  );
  expect(b.productId).toBe(a.productId);
  expect(await store.offers(a.productId)).toHaveLength(2);
  const different = await store.importScraped(
    {
      ...base,
      store: 'Flipkart',
      externalId: 'ACC000000011',
      attributes: { ...base.attributes, Color: 'Silver' },
    },
    'different-color',
  );
  expect(different.productId).not.toBe(a.productId);
  const incomplete = await store.importScraped(
    {
      ...base,
      store: 'Flipkart',
      externalId: 'ACC000000012',
      attributes: { Brand: 'Sony', 'Model Number': 'WH-1000XM5' },
    },
    'missing-fields',
  );
  expect(incomplete.productId).not.toBe(a.productId);
});
it('merges same-model, same-storage, same-color listings across stores even when search cards omit RAM', async () => {
  const amazonS24 = {
    ...parseProductHtml(html(), 'https://www.amazon.in/dp/B0S24FE128'),
    title: 'Samsung Galaxy S24 FE 5G AI Smartphone (Graphite, 8GB RAM, 128GB Storage)',
    attributes: {
      Brand: 'Samsung',
      'Model Number': 'SM-S721B',
      RAM: '8GB',
      Storage: '128GB',
      Color: 'Graphite',
      Connectivity: '5G',
    },
  };
  const flipkartCard = {
    ...parseProductHtml(html(), 'https://www.amazon.in/dp/B0S24FE128'),
    store: 'Flipkart' as const,
    externalId: 'MOB000S24FE1',
    url: 'https://www.flipkart.com/samsung-galaxy-s24-fe/p/itm111?pid=MOB000S24FE1',
    title: 'SAMSUNG Galaxy S24 FE 5G (Graphite, 128 GB)',
    attributes: { 'Variant memory': '128GB' },
  };
  const first = await store.importScraped(amazonS24, 's24fe-amazon');
  const second = await store.importScraped(flipkartCard, 's24fe-flipkart');
  expect(second.productId).toBe(first.productId);
  expect(await store.offers(first.productId)).toHaveLength(2);
  const evidenceRow = (
    await db.query<{ evidence: { matchConfidence?: string } }>(
      "SELECT evidence FROM atlas.listings WHERE store='Flipkart' AND external_id='MOB000S24FE1'",
    )
  ).rows[0];
  expect(evidenceRow.evidence.matchConfidence).toBe('probable');

  const wrongStorage = await store.importScraped(
    {
      ...flipkartCard,
      externalId: 'MOB000S24FE2',
      url: 'https://www.flipkart.com/samsung-galaxy-s24-fe/p/itm222?pid=MOB000S24FE2',
      title: 'SAMSUNG Galaxy S24 FE 5G (Graphite, 256 GB)',
      attributes: { 'Variant memory': '256GB' },
    },
    's24fe-wrong-storage',
  );
  expect(wrongStorage.productId).not.toBe(first.productId);
});
it('keeps simulated alerts out of live history and holds uncertain sends for review', async () => {
  const before = (await db.query('SELECT count(*) AS n FROM atlas.observations')).rows[0];
  await store.preferences(bob, true, true);
  const id = randomUUID(),
    message = {
      id,
      eventKey: id,
      userId: bob,
      email: 'bob@example.com',
      productId,
      title: 'Fixture',
      price: 10000,
      target: 11000,
      store: 'Amazon',
      observedAt: Date.now(),
      createdAt: Date.now(),
    };
  await db.query(
    "INSERT INTO atlas.test_alerts(id,user_id,channel,data,created_at) VALUES($1,$2,'email',$3,$4)",
    [id, bob, JSON.stringify({ message }), Date.now()],
  );
  let sends = 0;
  await deliverTestAlerts({
    send: async (m) => {
      expect(m.test).toBe(true);
      sends++;
      throw new Error('Ambiguous');
    },
  });
  await deliverTestAlerts({
    send: async () => {
      sends++;
      return { id: 'duplicate' };
    },
  });
  expect(sends).toBe(1);
  expect(
    (await db.query('SELECT state FROM atlas.test_alerts WHERE id=$1', [id])).rows[0].state,
  ).toBe('review');
  expect((await db.query('SELECT count(*) AS n FROM atlas.observations')).rows[0]).toEqual(before);
});
it('enforces the shared daily quota independently of each retailer minute quota', async () => {
  await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
  process.env.SCRAPER_REQUESTS_PER_DAY = '1';
  await db.query('DELETE FROM atlas.collection_budget');
  await reserveSource('Amazon');
  await expect(reserveSource('Flipkart')).rejects.toMatchObject({ code: 'daily_budget' });
  delete process.env.SCRAPER_REQUESTS_PER_DAY;
});
it('keeps tracked listings hourly after a successful refresh', async () => {
  const imported = await store.importScraped(
    parseProductHtml(html(), 'https://www.amazon.in/dp/B000000030'),
    'tracked-initial',
  );
  await store.saveRule(bob, {
    productId: imported.productId,
    target: 100,
    basis: 'item',
    operator: 'lte',
    store: 'all',
    enabled: true,
  });
  const now = Date.now();
  await store.importScraped(
    parseProductHtml(html(), 'https://www.amazon.in/dp/B000000030'),
    'tracked-refresh',
  );
  const row = (
    await db.query<{ next_check: number }>('SELECT next_check FROM atlas.listings WHERE id=$1', [
      imported.productId,
    ])
  ).rows[0];
  expect(Number(row.next_check) - now).toBeGreaterThanOrEqual(3600000);
  expect(Number(row.next_check) - now).toBeLessThan(3610000);
});
it('reuses recent imports and separates daily catalog display from hourly alert eligibility', async () => {
  const saved = process.env.SOURCE_POLICIES_JSON;
  delete process.env.SOURCE_POLICIES_JSON;
  try {
    const url = 'https://www.amazon.in/dp/B000000040';
    const result = await store.importScraped(
      parseProductHtml(html(), url, Date.now() - 2 * 3600000),
      'daily-display',
    );
    const offer = (await store.offers(result.productId))[0];
    expect(offer.validUntil).toBeGreaterThan(Date.now());
    expect(offer.alertsAllowed).toBe(false);
    expect(await store.reusableListing(url)).toBeNull();
    const freshUrl = 'https://www.amazon.in/dp/B000000041';
    const fresh = await store.importScraped(parseProductHtml(html(), freshUrl), 'reuse-fresh');
    expect(await store.reusableListing(freshUrl)).toMatchObject({
      productId: fresh.productId,
      cached: true,
      observations: 0,
    });
  } finally {
    process.env.SOURCE_POLICIES_JSON = saved;
  }
});
it('reserves premium credits across sources and defers jobs without counting a retailer failure', async () => {
  process.env.SCRAPER_PROVIDER = 'scrapingbee';
  process.env.SCRAPER_PREMIUM_PROXY = 'true';
  process.env.SCRAPER_CREDITS_PER_DAY = '10';
  process.env.SCRAPER_DIRECT_FIRST = 'false';
  try {
    await db.query('DELETE FROM atlas.collection_budget');
    await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
    await reserveSource('Amazon');
    await expect(reserveSource('Flipkart')).rejects.toMatchObject({ code: 'daily_budget' });
    const row = (
      await db.query<{ credits: number; requests: number }>(
        'SELECT credits,requests FROM atlas.collection_budget',
      )
    ).rows[0];
    expect(row).toEqual({ credits: 10, requests: 1 });
    const listingId = 'amazon-b000000030';
    const payload = {
      listingId,
      url: 'https://www.amazon.in/dp/B000000030',
      runKey: 'credit-deferred',
    };
    await db.query(
      "INSERT INTO atlas.jobs VALUES('credit-deferred','collect',$1,'pending',0,NULL,0,NULL,0)",
      [payload],
    );
    const before = (
      await db.query<{ failures: number }>('SELECT failures FROM atlas.listings WHERE id=$1', [
        listingId,
      ])
    ).rows[0];
    process.env.SCRAPER_REQUESTS_PER_DAY = '1';
    await runCollectionJob('credit-deferred');
    delete process.env.SCRAPER_REQUESTS_PER_DAY;
    expect(
      (
        await db.query(
          "SELECT state,attempts,last_error FROM atlas.jobs WHERE id='credit-deferred'",
        )
      ).rows[0],
    ).toEqual({ state: 'pending', attempts: 0, last_error: 'daily_budget' });
    expect(
      (await db.query('SELECT failures FROM atlas.listings WHERE id=$1', [listingId])).rows[0],
    ).toEqual(before);
    await db.query('UPDATE atlas.listings SET next_check=0 WHERE id=$1', [listingId]);
    await store.collect('no-duplicate-deferred');
    expect(
      (
        await db.query(
          "SELECT id FROM atlas.jobs WHERE payload->>'listingId'=$1 AND state IN ('pending','running')",
          [listingId],
        )
      ).rows,
    ).toHaveLength(1);
    process.env.SCRAPER_CREDITS_PER_DAY = '100';
    process.env.SCRAPER_CREDITS_PER_MONTH = '10';
    await expect(reserveSource('Flipkart')).rejects.toMatchObject({ code: 'monthly_budget' });
  } finally {
    delete process.env.SCRAPER_PROVIDER;
    delete process.env.SCRAPER_PREMIUM_PROXY;
    delete process.env.SCRAPER_CREDITS_PER_DAY;
    delete process.env.SCRAPER_CREDITS_PER_MONTH;
    delete process.env.SCRAPER_DIRECT_FIRST;
    delete process.env.SCRAPER_REQUESTS_PER_DAY;
  }
});
it('backs off a terminal blocked listing for a day instead of scraping it every minute', async () => {
  process.env.SCRAPER_PROVIDER = 'direct';
  process.env.ATLAS_WEB_ASSIST = 'false';
  const fetcher = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response('<title>Phone</title><button id="retry_btn">Retry</button>', {
      headers: { 'content-type': 'text/html' },
    }),
  );
  try {
    await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
    const id = 'terminal-blocked',
      listingId = 'amazon-b000000040';
    await db.query("INSERT INTO atlas.jobs VALUES($1,'collect',$2,'pending',0,NULL,0,NULL,0)", [
      id,
      { listingId, url: 'https://www.amazon.in/dp/B000000040', runKey: 'blocked-backoff' },
    ]);
    const before = Date.now();
    await runCollectionJob(id);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(
      (await db.query('SELECT state,last_error FROM atlas.jobs WHERE id=$1', [id])).rows[0],
    ).toEqual({ state: 'failed', last_error: 'blocked' });
    const next = (
      await db.query<{ next_check: number }>('SELECT next_check FROM atlas.listings WHERE id=$1', [
        listingId,
      ])
    ).rows[0];
    expect(Number(next.next_check)).toBeGreaterThanOrEqual(before + 86400000);
  } finally {
    fetcher.mockRestore();
    delete process.env.SCRAPER_PROVIDER;
    delete process.env.ATLAS_WEB_ASSIST;
  }
});
it('discovers a custom product, imports verified details, and reuses shared search results without scraping again', async () => {
  await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
  process.env.SCRAPER_CREDITS_PER_DAY = '0';
  process.env.SCRAPER_CREDITS_PER_MONTH = '0';
  const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL(String(input));
    if (!['www.amazon.in', 'www.flipkart.com'].includes(url.hostname))
      return new Response('<title>No results</title>');
    if (url.hostname === 'www.amazon.in' && url.pathname === '/s')
      return new Response(
        '<div data-component-type="s-search-result" data-asin="B000000090"><h2>Acme QZ9 Kitchen Mixer</h2></div>',
      );
    if (url.hostname === 'www.amazon.in')
      return new Response(
        '<span id="productTitle">Acme QZ9 Kitchen Mixer</span><span class="a-price"><span class="a-offscreen">₹4,200</span></span><div id="availability">In stock</div><input id="add-to-cart-button">',
      );
    if (url.pathname === '/search')
      return new Response(
        '<a href="/acme-qz9-mixer/p/itm999?pid=HOM000000090" title="Acme QZ9 Kitchen Mixer"></a>',
      );
    return new Response(
      '<h1>Acme QZ9 Kitchen Mixer</h1><div class="Nx9bqj">₹4,300</div><button>Add to cart</button>',
    );
  });
  try {
    const result = await discoverProducts('Acme QZ9 mixer');
    expect(result?.state).toBe('complete');
    expect(result?.products).toHaveLength(2);
    expect(result?.products.every((p) => p?.category === 'appliances')).toBe(true);
    expect(result?.offers.every((o) => o.itemPrice > 0)).toBe(true);
    const firstRequests = fetcher.mock.calls.length;
    expect(firstRequests).toBeGreaterThan(0);
    expect(result?.sources.some((s) => ['Nykaa', 'Myntra', 'AJIO'].includes(s.store))).toBe(false);
    expect(
      fetcher.mock.calls.some(([url]) => new URL(String(url)).hostname === 'app.scrapingbee.com'),
    ).toBe(false);
    const cached = await discoverProducts('  ACME qz9 Mixer  ');
    expect(cached?.cached).toBe(true);
    expect(cached?.products).toHaveLength(2);
    expect(fetcher).toHaveBeenCalledTimes(firstRequests);
    const network = vi.fn();
    const recorded = await discoverProducts('QZ9 Acme mixer', 'all', { beforeNetwork: network });
    expect(recorded?.products).toHaveLength(2);
    // A new wording asks the stores again: the visitor sees today's price, not only a saved one.
    expect(network).toHaveBeenCalledTimes(1);
    expect(recorded?.sources.some((source) => source.store === 'Amazon')).toBe(true);
    expect(recorded?.sources.some((source) => source.store === 'Flipkart')).toBe(true);
    expect(
      (
        await db.query('SELECT credits FROM atlas.collection_budget WHERE day=$1', [
          new Date().toISOString().slice(0, 10),
        ])
      ).rows[0].credits,
    ).toBe(10);
  } finally {
    fetcher.mockRestore();
    delete process.env.SCRAPER_CREDITS_PER_DAY;
    delete process.env.SCRAPER_CREDITS_PER_MONTH;
  }
});
it('permits free product checks but stops a denied lookup allowance before contacting the paid provider', async () => {
  await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
  process.env.SCRAPER_PROVIDER = 'scrapingbee';
  const fetcher = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(new Response('<title>Access denied</title>', { status: 403 }));
  try {
    await expect(
      fetchProductWithBudget('https://www.amazon.in/dp/B000000091', 1000, () => false),
    ).rejects.toMatchObject({ code: 'lookup_budget' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(new URL(String(fetcher.mock.calls[0][0])).hostname).toBe('www.amazon.in');
  } finally {
    fetcher.mockRestore();
    delete process.env.SCRAPER_PROVIDER;
  }
});
it('stores an international original-currency product without creating INR history or eligible offers', async () => {
  const url = 'https://www.bhphotovideo.com/c/product/1706293-REG/test.html';
  const product = parseProductHtml(
    '<script type="application/ld+json">' +
      JSON.stringify({
        '@type': 'Product',
        name: 'Test International Camera',
        url,
        offers: {
          '@type': 'Offer',
          url,
          price: 298,
          priceCurrency: 'USD',
          availability: 'InStock',
          itemCondition: 'NewCondition',
        },
      }) +
      '</script>',
    url,
  );
  const imported = await store.importScraped(product, 'foreign-only');
  expect(imported.observations).toBe(0);
  expect((await store.findProduct(imported.productId))?.attributes['Source currency']).toBe('USD');
  expect(await store.offers(imported.productId)).toHaveLength(0);
  expect(await store.history(imported.productId)).toHaveLength(0);
});
it('never spends paid credits during an ordinary product-name search', async () => {
  await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
  const policies = process.env.SOURCE_POLICIES_JSON;
  const key = process.env.SCRAPINGBEE_API_KEY;
  process.env.SOURCE_POLICIES_JSON = JSON.stringify({
    Amazon: { ...livePolicy('Amazon'), requestsPerMinute: 12 },
  });
  process.env.SCRAPER_PROVIDER = 'scrapingbee';
  process.env.SCRAPINGBEE_API_KEY = 'isolated-fixture';
  const paid: URL[] = [];
  const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL(String(input));
    if (url.hostname === 'html.duckduckgo.com') return new Response('<title>No results</title>');
    if (url.hostname !== 'app.scrapingbee.com') return new Response('Blocked', { status: 403 });
    const target = new URL(url.searchParams.get('url')!);
    paid.push(target);
    if (target.hostname === 'www.amazon.in' && target.pathname === '/s')
      return new Response(
        '<div data-component-type="s-search-result" data-asin="B000000092"><h2>Acme ZX8 Kitchen Mixer</h2></div>',
      );
    if (target.hostname === 'www.flipkart.com' && target.pathname === '/search')
      return new Response(
        '<a href="/acme-zx8/p/itm999?pid=HOM000000092" title="Acme ZX8 Kitchen Mixer"></a>',
      );
    if (target.hostname === 'www.amazon.in')
      return new Response(
        '<span id="productTitle">Acme ZX8 Kitchen Mixer</span><span class="a-price"><span class="a-offscreen">₹5,000</span></span><input id="add-to-cart-button">',
      );
    return new Response(
      '<h1>Acme ZX8 Kitchen Mixer</h1><div class="Nx9bqj">₹5,200</div><button>Add to cart</button>',
    );
  });
  try {
    const result = await discoverProducts('Acme ZX8 mixer');
    expect(result?.products).toHaveLength(0);
    expect(paid).toHaveLength(0);
  } finally {
    fetcher.mockRestore();
    process.env.SOURCE_POLICIES_JSON = policies;
    delete process.env.SCRAPER_PROVIDER;
    if (key) process.env.SCRAPINGBEE_API_KEY = key;
    else delete process.env.SCRAPINGBEE_API_KEY;
  }
});
it('fails over an exhausted account and skips it on subsequent requests without persisting API keys', async () => {
  await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
  const saved = { ...process.env };
  process.env.SCRAPER_PROVIDER = 'scrapingbee';
  process.env.SCRAPER_DIRECT_FIRST = 'false';
  process.env.SCRAPINGBEE_API_KEY = 'fixture-primary-exhausted';
  process.env.SCRAPINGBEE_FALLBACK_API_KEYS = 'fixture-backup-active';
  const auth: string[] = [];
  const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, options) => {
    const header = new Headers(options?.headers).get('Authorization') || '';
    auth.push(header);
    return header === 'Bearer fixture-primary-exhausted'
      ? new Response('', { status: 402 })
      : new Response(html());
  });
  try {
    await expect(
      fetchProductWithBudget('https://www.amazon.in/dp/B000000093'),
    ).resolves.toMatchObject({ itemPrice: 2500000 });
    expect(auth).toEqual(['Bearer fixture-primary-exhausted', 'Bearer fixture-backup-active']);
    const state = (
      await db.query('SELECT * FROM atlas.provider_keys WHERE fingerprint=$1', [
        credentialFingerprint('fixture-primary-exhausted'),
      ])
    ).rows[0];
    expect(state.disabled).toBe(true);
    expect(JSON.stringify(state)).not.toContain('fixture-primary');
    await db.query('DELETE FROM atlas.provider_keys WHERE fingerprint=$1', [
      credentialFingerprint('fixture-primary-exhausted'),
    ]);
    await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
    auth.length = 0;
    await fetchProductWithBudget('https://www.amazon.in/dp/B000000093');
    expect(auth).toEqual(['Bearer fixture-backup-active']);
  } finally {
    fetcher.mockRestore();
    for (const key of [
      'SCRAPER_PROVIDER',
      'SCRAPER_DIRECT_FIRST',
      'SCRAPINGBEE_API_KEY',
      'SCRAPINGBEE_FALLBACK_API_KEYS',
    ]) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
});
it('fails over a temporary provider outage but does not rotate accounts for a retailer CAPTCHA', async () => {
  await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
  const saved = { ...process.env };
  process.env.SCRAPER_PROVIDER = 'scrapingbee';
  process.env.SCRAPER_DIRECT_FIRST = 'false';
  process.env.SCRAPINGBEE_API_KEY = 'fixture-temporary';
  process.env.SCRAPINGBEE_FALLBACK_API_KEYS = 'fixture-temporary-backup';
  let calls = 0;
  const fetcher = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async () =>
      ++calls === 1 ? new Response('', { status: 503 }) : new Response(html()),
    );
  try {
    await fetchProductWithBudget('https://www.amazon.in/dp/B000000094');
    expect(calls).toBe(2);
    const state = (
      await db.query('SELECT disabled,retry_after FROM atlas.provider_keys WHERE fingerprint=$1', [
        credentialFingerprint('fixture-temporary'),
      ])
    ).rows[0];
    expect(state.disabled).toBe(false);
    expect(Number(state.retry_after)).toBeGreaterThan(Date.now());
    await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
    fetcher.mockResolvedValue(new Response('<title>Robot Check</title>'));
    fetcher.mockClear();
    await expect(
      fetchProductWithBudget('https://www.amazon.in/dp/B000000094'),
    ).rejects.toMatchObject({ code: 'blocked' });
    expect(fetcher).toHaveBeenCalledTimes(1);
  } finally {
    fetcher.mockRestore();
    for (const key of [
      'SCRAPER_PROVIDER',
      'SCRAPER_DIRECT_FIRST',
      'SCRAPINGBEE_API_KEY',
      'SCRAPINGBEE_FALLBACK_API_KEYS',
    ]) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
});
it('expands unique base products from free catalog discovery but saves only verified product-page prices', async () => {
  await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
  const url = 'https://www.nykaa.com/test-lipstick/p/900001';
  const listing = {
    categoryListing: {
      pageNumber: 1,
      listingData: {
        totalFound: 1,
        products: [
          { parentId: '900001', slug: '/test-lipstick/p/900001', name: 'Test Lipstick', price: 1 },
          {
            parentId: '900001',
            slug: '/test-lipstick/p/900001?skuId=900003',
            name: 'Other shade',
            price: 1,
          },
        ],
      },
    },
  };
  const listHtml = `<script>window.__PRELOADED_STATE__ = ${JSON.stringify(listing)}</script>`;
  expect(parseCatalogPage(listHtml, 1).products).toHaveLength(1);
  expect(() => parseCatalogPage(listHtml, 2)).toThrow();
  const secondPageHtml = listHtml.replace('"pageNumber":1', '"pageNumber":"2"');
  expect(parseCatalogPage(secondPageHtml, 2).products).toHaveLength(1);
  const variant = {
    childId: '900002',
    sku: 'TEST_ROSE',
    name: 'Test Lipstick Rose',
    offerPrice: 50,
    inStock: true,
    buttonText: 'ADD TO BAG',
    packSize: '4g',
    variantName: 'Rose',
  };
  const state = {
    productPage: { product: { id: '900001', selectedVariantId: '900002', variants: [variant] } },
  };
  const product = {
    '@type': 'Product',
    name: variant.name,
    sku: variant.sku,
    url,
    brand: 'Test',
    offers: { '@type': 'Offer', url, price: 50, priceCurrency: 'INR', availability: 'InStock' },
  };
  const pageHtml = `<script>window.__PRELOADED_STATE__ = ${JSON.stringify(state)}</script><script type="application/ld+json">${JSON.stringify(product)}</script>`;
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(
      async (input) => new Response(String(input).includes('/c/') ? listHtml : pageHtml),
    );
  await startCatalogExpansion(1);
  for (let i = 0; i < 5; i++) await runCatalogExpansionStep(fetcher);
  const status = await catalogExpansionStatus();
  expect(status.enabled).toBe(false);
  expect(status.counts.verified).toBe(1);
  const row = (
    await db.query(
      "SELECT product_id,catalog_interval_minutes FROM atlas.listings WHERE store='Nykaa' AND external_id='900002'",
    )
  ).rows[0];
  expect(row.catalog_interval_minutes).toBe(10080);
  expect((await store.offers(row.product_id))[0].itemPrice).toBe(5000);
  expect((await store.findProduct(row.product_id))?.category).toBe('beauty');
  expect(fetcher).toHaveBeenCalledTimes(4);
});
it('preserves the expansion frontier and pauses until the next UTC day when the shared request budget is exhausted', async () => {
  await startCatalogExpansion(2);
  await db.query(
    "INSERT INTO atlas.catalog_frontier(id,url,name,priority) VALUES('900010','https://www.nykaa.com/another-lipstick/p/900010','Another lipstick',0)",
  );
  const prior = process.env.SCRAPER_REQUESTS_PER_DAY;
  process.env.SCRAPER_REQUESTS_PER_DAY = '1';
  const fetcher = vi.fn<typeof fetch>();
  try {
    expect(await runCatalogExpansionStep(fetcher)).toMatchObject({
      event: 'catalog_budget_pause',
      code: 'daily_budget',
    });
    expect(fetcher).not.toHaveBeenCalled();
    const status = await catalogExpansionStatus();
    expect(Number(status.blocked_until)).toBeGreaterThan(Date.now());
    expect(status.counts.pending).toBe(1);
    expect(
      (await db.query("SELECT attempts,state FROM atlas.catalog_frontier WHERE id='900010'"))
        .rows[0],
    ).toEqual({ attempts: 0, state: 'pending' });
    expect(await runCatalogExpansionStep(fetcher)).toEqual({ event: 'catalog_idle' });
  } finally {
    if (prior === undefined) delete process.env.SCRAPER_REQUESTS_PER_DAY;
    else process.env.SCRAPER_REQUESTS_PER_DAY = prior;
  }
});

it('persists new retailer metadata without turning a partial page into a price observation', async () => {
  const url = 'https://www.ajio.com/acme-cotton-shirt/p/466655544_blue';
  const partial = parseProductHtml(
    `<link rel="canonical" href="${url}"><meta property="og:title" content="Acme Cotton Shirt">`,
    url,
  );
  const imported = await store.importScraped(partial, 'partial-ajio');
  expect(imported.observations).toBe(0);
  expect((await store.findProduct(imported.productId))?.attributes['Verification status']).toBe(
    'PARTIAL_UNVERIFIED',
  );
  expect(await store.offers(imported.productId)).toHaveLength(0);
});

it('loads a bounded public history batch with retained timestamps and supports a real-history overview', async () => {
  const single = await store.history(productId, 30);
  const batch = await store.historyOverview([productId], 30);
  expect(batch.products.some((product) => product.id === productId)).toBe(true);
  expect(batch.history[productId]).toEqual(
    single.filter((observation) => observation.observedAt <= Date.now()),
  );
  const featured = await store.historyOverview([], 30);
  expect(featured.products.length).toBeLessThanOrEqual(4);
  expect(Object.keys(featured.history)).toEqual(featured.products.map((product) => product.id));
  for (const observations of Object.values(featured.history))
    for (const observation of observations)
      expect(observation.observedAt).toBeLessThanOrEqual(Date.now());
});

it.each([
  {
    query: 'Samsung S25 Ultra',
    title: 'Samsung Galaxy S25 Ultra 12GB RAM 256GB Storage',
    slot: 77,
  },
  { query: '101 Panchatantra', title: '101 Panchatantra Stories Hardcover Book', slot: 78 },
  {
    query: 'Samsung S25 Ultra phone case',
    title: 'Samsung S25 Ultra Silicone Phone Case',
    slot: 79,
  },
  { query: 'Acme QZ77 Weighted Vest', title: 'Acme QZ77 Weighted Vest 3 kg', slot: 80 },
])(
  'a one-store catalog hit still discovers other retailers for $query',
  async ({ query, title, slot }) => {
    const saved = { ...process.env };
    process.env.SCRAPER_CREDITS_PER_DAY = '0';
    process.env.SCRAPER_CREDITS_PER_MONTH = '0';
    delete process.env.TINYFISH_API_KEY;
    await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
    const imported = await store.importScraped(
      parseProductHtml(
        `<span id="productTitle">${title}</span><span class="a-price"><span class="a-offscreen">₹1,200</span></span><div id="availability">In stock</div><input id="add-to-cart-button">`,
        `https://www.amazon.in/dp/B0CROSS0${slot}`,
      ),
      'seed-cross-store',
    );
    const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.hostname === 'www.flipkart.com' && url.pathname === '/search')
        return new Response(
          `<a href="/cross-store-product/p/itm777?pid=SPT0000000${slot}" title="${title}"></a>`,
        );
      if (url.hostname === 'www.flipkart.com')
        return new Response(
          `<h1>${title}</h1><div class="Nx9bqj">₹1,300</div><button>Add to cart</button>`,
        );
      return new Response('<title>No results</title>');
    });
    try {
      const result = await discoverProducts(query);
      expect(result?.productIds).toContain(imported.productId);
      expect(result?.offers.some((offer) => offer.store === 'Flipkart')).toBe(true);
      expect(result?.sources.some((source) => source.store === 'Amazon')).toBe(true);
      expect(result?.sources.some((source) => source.store === 'Flipkart')).toBe(true);
      const calls = fetcher.mock.calls.length;
      const cached = await discoverProducts(query);
      expect(cached?.cached).toBe(true);
      expect(fetcher).toHaveBeenCalledTimes(calls);
      await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
      fetcher.mockClear();
      const scopedResult = await discoverProducts(query + ' on Flipkart');
      expect(scopedResult?.offers.every((offer) => offer.store === 'Flipkart')).toBe(true);
      expect(scopedResult?.sources.every((source) => source.store === 'Flipkart')).toBe(true);
      expect(fetcher.mock.calls.every(([url]) => !String(url).includes('www.amazon.in'))).toBe(
        true,
      );
      expect(
        fetcher.mock.calls.some(([url]) =>
          /api\.firecrawl\.dev|app\.scrapingbee\.com/.test(String(url)),
        ),
      ).toBe(false);
    } finally {
      fetcher.mockRestore();
      process.env = saved;
    }
  },
);

it('uses privately researched retailer leads through normal verification without saving agent prices', async () => {
  const query = 'AtlasResearch ZX881 calculator';
  const report = parseAgentResearch(query, {
    products: [
      {
        title: 'AtlasResearch ZX881 Calculator',
        url: 'https://www.amazon.in/dp/B0AGENT881',
        price: 1,
      },
    ],
  });
  await saveAgentResearch(report);
  expect((await cachedAgentResearch(query))?.candidates).toHaveLength(1);
  const saved = { ...process.env };
  process.env.SCRAPER_CREDITS_PER_DAY = '0';
  process.env.SCRAPER_CREDITS_PER_MONTH = '0';
  await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
  const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    if (String(input) === 'https://www.amazon.in/dp/B0AGENT881')
      return new Response(
        html('₹1,234').replace('Test Phone 128 GB', 'AtlasResearch ZX881 Calculator'),
      );
    return new Response('<title>No results</title>');
  });
  try {
    const result = await discoverProducts(query, 'Amazon');
    expect(result?.sources).toEqual([
      expect.objectContaining({ store: 'Amazon', status: 'complete', count: 1, best: 123400 }),
    ]);
    expect(result?.offers[0].itemPrice).toBe(123400);
    expect(fetcher.mock.calls.some(([url]) => String(url).includes('/s?'))).toBe(false);
    expect(
      fetcher.mock.calls.some(([url]) => /firecrawl|scrapingbee|tinyfish/.test(String(url))),
    ).toBe(false);
    await saveAgentResearch({ ...report, researchedAt: Date.now() - 25 * 3600000 });
    expect(await cachedAgentResearch(query)).toBeNull();
  } finally {
    fetcher.mockRestore();
    process.env = saved;
  }
});

it('continues with another free listing when one researched page needs paid verification', async () => {
  const saved = { ...process.env };
  process.env.SCRAPER_PROVIDER = 'firecrawl';
  process.env.FIRECRAWL_API_KEY = 'retry-test-key';
  process.env.SCRAPER_CREDITS_PER_DAY = '0';
  process.env.SCRAPER_CREDITS_PER_MONTH = '0';
  await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0,paused=0');
  const q = 'BudgetRetry QX881';
  await saveAgentResearch(
    parseAgentResearch(q, {
      products: [
        { title: q, url: 'https://www.amazon.in/dp/B0RETRY001' },
        { title: q, url: 'https://www.amazon.in/dp/B0RETRY002' },
      ],
    }),
  );
  const f = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(
      async (input) =>
        new Response(
          String(input).includes('B0RETRY002')
            ? html('₹1,111').replace('Test Phone 128 GB', q)
            : '<title>Robot Check</title>',
        ),
    );
  try {
    const result = await discoverProducts(q, 'Amazon');
    expect(result?.offers.some((o) => o.itemPrice === 111100)).toBe(true);
    expect(f.mock.calls.some(([url]) => /firecrawl.dev/.test(String(url)))).toBe(false);
  } finally {
    f.mockRestore();
    process.env = saved;
  }
});

it('keeps matching listings and related variants from different retailers through cache and API reads', async () => {
  const q = 'CacheVariant Phone S25 256GB';
  const report = parseAgentResearch(q, {
    products: [
      { title: 'CacheVariant Phone S25 256GB', url: 'https://www.amazon.in/dp/B0CACHE256' },
      {
        title: 'CacheVariant Phone S25 512GB',
        url: 'https://www.flipkart.com/phone/p/itmabc?pid=MOBCACHE0512',
      },
    ],
  });
  await saveAgentResearch(report);
  expect((await cachedAgentResearch(q))?.otherVariants).toHaveLength(1);
  const result = await requestAgentResearch(q);
  expect(result.candidates.map((c) => c.store)).toEqual(['Amazon']);
  expect(result.otherVariants.map((c) => c.store)).toEqual(['Flipkart']);
});

it('allows free checks after 1000 requests without reopening exhausted paid credits', async () => {
  const saved = { ...process.env };
  const day = new Date().toISOString().slice(0, 10);
  const previous = (await db.query('SELECT * FROM atlas.collection_budget WHERE day=$1', [day]))
    .rows[0];
  process.env.SCRAPER_REQUESTS_PER_DAY = '3000';
  process.env.SCRAPER_CREDITS_PER_DAY = '130';
  process.env.SCRAPER_CREDITS_PER_MONTH = '3600';
  try {
    await db.query(
      'INSERT INTO atlas.collection_budget(day,requests,credits) VALUES($1,1000,130) ON CONFLICT(day) DO UPDATE SET requests=1000,credits=130',
      [day],
    );
    await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
    await expect(reserveSource('Amazon', { transport: 'direct' })).resolves.toBeUndefined();
    await expect(
      reserveSource('Amazon', { transport: 'firecrawl', apiKey: 'fixture-never-called' }),
    ).rejects.toMatchObject({ code: 'daily_budget' });
    expect(
      (await db.query('SELECT credits FROM atlas.collection_budget WHERE day=$1', [day])).rows[0]
        .credits,
    ).toBe(130);
    await db.query('UPDATE atlas.collection_budget SET requests=3000 WHERE day=$1', [day]);
    await expect(reserveSource('Amazon', { transport: 'direct' })).rejects.toMatchObject({
      code: 'daily_budget',
    });
  } finally {
    process.env = saved;
    if (previous)
      await db.query('UPDATE atlas.collection_budget SET requests=$2,credits=$3 WHERE day=$1', [
        day,
        previous.requests,
        previous.credits,
      ]);
    else await db.query('DELETE FROM atlas.collection_budget WHERE day=$1', [day]);
  }
});

it('allows the requested 200-credit daily cap and refuses spending above it', async () => {
  const saved = { ...process.env };
  const day = new Date().toISOString().slice(0, 10);
  const previous = (await db.query('SELECT * FROM atlas.collection_budget WHERE day=$1', [day]))
    .rows[0];
  process.env.SCRAPER_REQUESTS_PER_DAY = '3000';
  process.env.SCRAPER_CREDITS_PER_DAY = '200';
  process.env.SCRAPER_CREDITS_PER_MONTH = '3600';
  try {
    await db.query(
      'INSERT INTO atlas.collection_budget(day,requests,credits) VALUES($1,1000,199) ON CONFLICT(day) DO UPDATE SET requests=1000,credits=199',
      [day],
    );
    await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
    await expect(
      reserveSource('Amazon', { transport: 'firecrawl', apiKey: 'fixture-never-called' }),
    ).resolves.toBeUndefined();
    await expect(
      reserveSource('Amazon', { transport: 'firecrawl', apiKey: 'fixture-never-called' }),
    ).rejects.toMatchObject({ code: 'daily_budget' });
    expect(
      (await db.query('SELECT credits FROM atlas.collection_budget WHERE day=$1', [day])).rows[0]
        .credits,
    ).toBe(200);
  } finally {
    process.env = saved;
    if (previous)
      await db.query('UPDATE atlas.collection_budget SET requests=$2,credits=$3 WHERE day=$1', [
        day,
        previous.requests,
        previous.credits,
      ]);
    else await db.query('DELETE FROM atlas.collection_budget WHERE day=$1', [day]);
  }
});

it('publishes source links without holding the research queue for store verification', async () => {
  const q = 'QuickPublish QP991';
  const report = parseAgentResearch(q, {
    products: [{ title: q, url: 'https://www.amazon.in/dp/B0QUICK991' }],
  });
  const fetcher = vi
    .spyOn(globalThis, 'fetch')
    .mockRejectedValue(new Error('must not fetch stores'));
  try {
    const result = await publishAgentResearch(report, { verify: false });
    expect(result.published).toBe(true);
    expect(result.lookup).toBeNull();
    expect((await cachedAgentResearch(q))?.candidates).toHaveLength(1);
    expect(fetcher).not.toHaveBeenCalled();
  } finally {
    fetcher.mockRestore();
  }
});

it('deduplicates background research, grants one lease and enforces a shared daily attempt cap', async () => {
  const old = process.env.AGENT_RESEARCH_DAILY_LIMIT;
  process.env.AGENT_RESEARCH_DAILY_LIMIT = '1';
  try {
    expect((await requestAgentResearch('QueueTest QB991')).reason).toBe('offline');
    await researchHeartbeat();
    expect((await requestAgentResearch('QueueTest QB991')).reason).toBe('pending');
    expect((await requestAgentResearch('QueueTest QB991')).reason).toBe('pending');
    expect((await requestAgentResearch('QueueTest QB992')).reason).toBe('pending');
    const first = await claimResearchJob();
    expect(first?.query).toBe('QueueTest QB991');
    expect(await requestAgentResearch('QueueTest QB991')).toMatchObject({
      reason: 'pending',
      stage: 'researching',
    });
    expect(await claimResearchJob()).toBeNull();
    await finishResearchJob(first!.key, 'error');
    expect((await requestAgentResearch('QueueTest QB991')).reason).toBe('error');
    expect((await requestAgentResearch('QueueTest QB992')).reason).toBe('limited');
    expect(await claimResearchJob()).toBeNull();
  } finally {
    if (old === undefined) delete process.env.AGENT_RESEARCH_DAILY_LIMIT;
    else process.env.AGENT_RESEARCH_DAILY_LIMIT = old;
    await db.query(
      "DELETE FROM atlas.search_cache WHERE query_key LIKE 'agent-job-v2:%' OR query_key LIKE 'agent-usage-v1:%' OR query_key='agent-worker-v1'",
    );
  }
});

it('shows queued searches their position rather than claiming they are already running', async () => {
  await researchHeartbeat();
  try {
    const first = await requestAgentResearch('PositionTest PT991');
    expect(first).toMatchObject({ reason: 'pending', stage: 'queued', queuePosition: 1 });
    await claimResearchJob();
    const next = await requestAgentResearch('PositionTest PT992');
    expect(next).toMatchObject({ reason: 'pending', stage: 'queued', queuePosition: 2 });
  } finally {
    await db.query(
      "DELETE FROM atlas.search_cache WHERE query_key LIKE 'agent-job-v2:%' OR query_key LIKE 'agent-usage-v1:%' OR query_key='agent-worker-v1'",
    );
  }
});

it('features our distinct recorded days before imported history, repeated checks or service plans', async () => {
  const now = Date.now();
  const start = Math.floor((now + 19800000) / 86400000) * 86400000 - 19800000;
  const template = (await store.history(productId, 30))[0];
  expect(template).toBeTruthy();
  const base = await store.findProduct(productId);
  const cases = [
    { id: 'showcase-four', days: 4, source: 'primary', category: 'phones', repeats: 1 },
    { id: 'showcase-five', days: 5, source: 'primary', category: 'phones', repeats: 1 },
    { id: 'showcase-archive', days: 12, source: 'wayback', category: 'phones', repeats: 1 },
    { id: 'showcase-service', days: 9, source: 'primary', category: 'services', repeats: 1 },
    { id: 'showcase-repeats', days: 3, source: 'primary', category: 'phones', repeats: 20 },
  ];
  try {
    for (const fixture of cases) {
      const product = { ...base, id: fixture.id, name: fixture.id, category: fixture.category };
      await db.query('INSERT INTO atlas.products VALUES($1,$1,$2,$3)', [
        fixture.id,
        JSON.stringify(product),
        now,
      ]);
      await db.query(
        "INSERT INTO atlas.listings(id,product_id,store,external_id,url,evidence,next_check) VALUES($1,$1,'Amazon',$1,'https://www.amazon.in/dp/B09XS7JWHH','{}',$2)",
        [fixture.id, now],
      );
      for (let day = 0; day < fixture.days; day++)
        for (let check = 0; check < fixture.repeats; check++) {
          const id = `${fixture.id}-${day}-${check}`,
            at = start - day * 86400000 + check + 1;
          const offer = {
            ...template,
            id,
            productId: fixture.id,
            observedAt: at,
            source: fixture.source,
            accepted: true,
            stock: true,
            currency: 'INR',
            condition: 'new',
            historyAllowed: true,
          };
          await db.query('INSERT INTO atlas.observations VALUES($1,$2,$2,$1,$3,$4,$5)', [
            id,
            fixture.id,
            JSON.stringify(offer),
            at,
            now + 86400000,
          ]);
        }
    }
    const result = await store.historyOverview([], 30);
    expect(result.products[0].id).toBe('showcase-five');
    expect(result.products.findIndex((p) => p.id === 'showcase-four')).toBeLessThan(
      result.products.findIndex((p) => p.id === 'showcase-repeats'),
    );
    expect(result.products.map((p) => p.id)).not.toContain('showcase-archive');
    expect(result.products.map((p) => p.id)).not.toContain('showcase-service');
    expect(
      (await store.historyOverview(['showcase-archive'], 30)).history['showcase-archive'],
    ).toHaveLength(12);
  } finally {
    const ids = cases.map((fixture) => fixture.id);
    await db.query('DELETE FROM atlas.observations WHERE product_id=ANY($1::text[])', [ids]);
    await db.query('DELETE FROM atlas.listings WHERE product_id=ANY($1::text[])', [ids]);
    await db.query('DELETE FROM atlas.products WHERE id=ANY($1::text[])', [ids]);
  }
});

it('a retailer block on Firecrawl basic proxy is retried once through stealth, within the cap', async () => {
  const saved = { ...process.env };
  Object.assign(process.env, {
    SCRAPER_PROVIDER: 'firecrawl',
    SCRAPER_DIRECT_FIRST: 'false',
    FIRECRAWL_API_KEY: 'fixture-fc-stealth',
    SCRAPER_CREDITS_PER_DAY: '100',
    SCRAPER_CREDITS_PER_MONTH: '300',
  });
  delete process.env.FIRECRAWL_FALLBACK_API_KEYS;
  await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
  const proxies: string[] = [];
  const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    const proxy = JSON.parse(String(init?.body)).proxy;
    proxies.push(proxy);
    return proxy === 'basic'
      ? Response.json({
          success: true,
          data: { rawHtml: '<html></html>', metadata: { statusCode: 503 } },
        })
      : Response.json({ success: true, data: { rawHtml: html() } });
  });
  try {
    await expect(
      fetchProductWithBudget('https://www.amazon.in/dp/B000000097'),
    ).resolves.toMatchObject({ itemPrice: 2500000 });
    expect(proxies).toEqual(['basic', 'stealth']);
    proxies.length = 0;
    await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
    await expect(
      fetchProductWithBudget('https://www.amazon.in/dp/B000000097', 1000, (cost) => cost < 5),
    ).rejects.toMatchObject({ code: 'http_error' });
    expect(proxies).toEqual(['basic']);
  } finally {
    fetcher.mockRestore();
    process.env = saved;
  }
});
it('Firecrawl fails over exhausted keys, keeps the working account and enforces one shared lookup allowance', async () => {
  const saved = { ...process.env };
  const fields = [
    'SCRAPER_PROVIDER',
    'SCRAPER_DIRECT_FIRST',
    'FIRECRAWL_API_KEY',
    'FIRECRAWL_FALLBACK_API_KEYS',
    'SCRAPINGBEE_FALLBACK_API_KEYS',
    'SCRAPER_CREDITS_PER_DAY',
    'SCRAPER_CREDITS_PER_MONTH',
  ];
  Object.assign(process.env, {
    SCRAPER_PROVIDER: 'firecrawl',
    SCRAPER_DIRECT_FIRST: 'false',
    FIRECRAWL_API_KEY: 'fixture-fc-exhausted',
    FIRECRAWL_FALLBACK_API_KEYS: 'fixture-fc-active',
    SCRAPINGBEE_FALLBACK_API_KEYS: 'fixture-bee-never-use',
    SCRAPER_CREDITS_PER_DAY: '100',
    SCRAPER_CREDITS_PER_MONTH: '300',
  });
  await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
  const headers: string[] = [];
  const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    const auth = new Headers(init?.headers).get('Authorization') || '';
    headers.push(auth);
    return auth === 'Bearer fixture-fc-exhausted'
      ? new Response('', { status: 402 })
      : Response.json({ success: true, data: { rawHtml: html() } });
  });
  try {
    expect(providerCredentials(process.env.FIRECRAWL_API_KEY, 'firecrawl')).toEqual([
      'fixture-fc-exhausted',
      'fixture-fc-active',
    ]);
    const day = new Date().toISOString().slice(0, 10);
    const before = Number(
      (await db.query('SELECT credits FROM atlas.collection_budget WHERE day=$1', [day])).rows[0]
        ?.credits || 0,
    );
    await expect(
      fetchProductWithBudget('https://www.amazon.in/dp/B000000098'),
    ).resolves.toMatchObject({ itemPrice: 2500000 });
    expect(headers).toEqual(['Bearer fixture-fc-exhausted', 'Bearer fixture-fc-active']);
    const after = Number(
      (await db.query('SELECT credits FROM atlas.collection_budget WHERE day=$1', [day])).rows[0]
        .credits,
    );
    expect(after - before).toBe(2);
    const state = (
      await db.query('SELECT * FROM atlas.provider_keys WHERE fingerprint=$1', [
        credentialFingerprint('fixture-fc-exhausted'),
      ])
    ).rows[0];
    expect(state.disabled).toBe(false);
    expect(Number(state.retry_after)).toBeGreaterThan(Date.now());
    expect(JSON.stringify(state)).not.toContain('fixture-fc');
    expect(await availableCredentials(process.env.FIRECRAWL_API_KEY, 'firecrawl')).toEqual([
      'fixture-fc-active',
    ]);
    // A new source window; the two-attempt fixture limit remains enforced above.
    await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
    headers.length = 0;
    await fetchProductWithBudget('https://www.amazon.in/dp/B000000098');
    expect(headers).toEqual(['Bearer fixture-fc-active']);
    headers.length = 0;
    await expect(
      fetchProductWithBudget('https://www.amazon.in/dp/B000000098', 1000, () => false),
    ).rejects.toMatchObject({ code: 'lookup_budget' });
    expect(headers).toHaveLength(0);
  } finally {
    fetcher.mockRestore();
    for (const key of fields)
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
  }
});
it('a scheduled check refused by the retailer (429) is completed through Firecrawl the same run', async () => {
  const saved = { ...process.env };
  Object.assign(process.env, {
    SCRAPER_PROVIDER: 'direct',
    FIRECRAWL_API_KEY: 'fixture-fc-collect',
    SCRAPER_CREDITS_PER_DAY: '100',
    SCRAPER_CREDITS_PER_MONTH: '300',
  });
  delete process.env.FIRECRAWL_FALLBACK_API_KEYS;
  const hosts: string[] = [];
  const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const host = new URL(String(input)).hostname;
    hosts.push(host);
    return host === 'api.firecrawl.dev'
      ? Response.json({ success: true, data: { rawHtml: html() } })
      : new Response('Too many requests', { status: 429 });
  });
  try {
    await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
    const id = 'collect-429-fallback';
    await db.query("INSERT INTO atlas.jobs VALUES($1,'collect',$2,'pending',0,NULL,0,NULL,0)", [
      id,
      {
        listingId: 'amazon-b000000098',
        url: 'https://www.amazon.in/dp/B000000098',
        runKey: 'collect-429',
      },
    ]);
    await runCollectionJob(id);
    expect(hosts).toEqual(['www.amazon.in', 'api.firecrawl.dev']);
    expect((await db.query('SELECT state FROM atlas.jobs WHERE id=$1', [id])).rows[0].state).toBe(
      'complete',
    );
  } finally {
    fetcher.mockRestore();
    process.env = saved;
  }
});
it('a key-less worker gets a refused page through the web app assist for its running job', async () => {
  const saved = { ...process.env };
  Object.assign(process.env, { SCRAPER_PROVIDER: 'direct', ATLAS_WEB_ORIGIN: 'https://web.test' });
  delete process.env.FIRECRAWL_API_KEY;
  delete process.env.FIRECRAWL_FALLBACK_API_KEYS;
  const calls: string[] = [];
  const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    calls.push(url.host + url.pathname);
    if (url.host === 'web.test') {
      const { jobId, assistToken } = JSON.parse(String(init?.body));
      const running = (await db.query('SELECT state,payload FROM atlas.jobs WHERE id=$1', [jobId]))
        .rows[0];
      expect(running.state).toBe('running');
      expect(assistToken).toMatch(/^[a-f0-9-]{36}$/);
      expect(running.payload.assistToken).toBe(assistToken);
      const { parseProductHtml } = await import('../packages/providers/scraper');
      return Response.json({
        product: parseProductHtml(html(), 'https://www.amazon.in/dp/B000000099'),
      });
    }
    return new Response('Too many requests', { status: 429 });
  });
  try {
    await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
    const id = 'collect-assist-1';
    await db.query("INSERT INTO atlas.jobs VALUES($1,'collect',$2,'pending',0,NULL,0,NULL,0)", [
      id,
      {
        listingId: 'amazon-b000000099',
        url: 'https://www.amazon.in/dp/B000000099',
        runKey: 'assist',
      },
    ]);
    await runCollectionJob(id);
    expect(calls).toEqual(['www.amazon.in/dp/B000000099', 'web.test/api/v1/collect-assist']);
    expect((await db.query('SELECT state FROM atlas.jobs WHERE id=$1', [id])).rows[0].state).toBe(
      'complete',
    );
  } finally {
    fetcher.mockRestore();
    process.env = saved;
  }
});

it('collection assist rejects a guessed job id and a replay before spending provider credits', async () => {
  const saved = { ...process.env };
  process.env.FIRECRAWL_API_KEY = 'fixture-assist-capability';
  const fetcher = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(Response.json({ success: true, data: { rawHtml: html() } }));
  const id = 'assist-capability-guard';
  const token = randomUUID();
  try {
    await db.query("INSERT INTO atlas.jobs VALUES($1,'collect',$2,'running',0,$3,1,NULL,0)", [
      id,
      {
        listingId: 'amazon-b000000001',
        url: 'https://www.amazon.in/dp/B000000001',
        runKey: 'capability',
        assistToken: token,
      },
      Date.now() + 120000,
    ]);
    await expect(assistCollection(id)).rejects.toMatchObject({ code: 'invalid_query' });
    await expect(assistCollection(id, randomUUID())).rejects.toMatchObject({
      code: 'invalid_query',
    });
    expect(fetcher).not.toHaveBeenCalled();
    await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
    await assistCollection(id, token);
    const calls = fetcher.mock.calls.length;
    expect(calls).toBeGreaterThan(0);
    await expect(assistCollection(id, token)).rejects.toMatchObject({ code: 'invalid_query' });
    expect(fetcher.mock.calls).toHaveLength(calls);
  } finally {
    fetcher.mockRestore();
    process.env = saved;
  }
});

it.each([
  ['', false],
  ['Pro Mini 4 DJI', false],
  ['Genie Mini lamp', true],
])('nobody leaves with empty hands, also when Gemini heard "%s"', async (guess, another) => {
  const saved = { ...process.env };
  delete process.env.TINYFISH_API_KEY;
  process.env.GEMINI_API_KEY = 'fixture';
  resetGeminiForTests();
  await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0,paused=0');
  const asked: string[] = [];
  const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const u = new URL(String(input));
    if (u.hostname === 'generativelanguage.googleapis.com')
      return Response.json({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    query: 'DJI Mini 4 Pro',
                    category: 'cameras',
                    thing: 'drone',
                    real: true,
                    tries: ['DJI Mini 4 Pro', 'DJI Mini 3'],
                    guess,
                    also: [],
                  }),
                },
              ],
            },
          },
        ],
      });
    if (u.hostname === 'www.amazon.in' && u.pathname === '/s') {
      const words = u.searchParams.get('k') || '';
      asked.push(words);
      // The limit for one shop in one minute has its own test.
      await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
      if (words === 'drone')
        return new Response(
          '<div data-component-type="s-search-result" data-asin="B0DRONE001"><h2>IZI Mini X Nano 4K Drone With Camera</h2><a href="/dp/B0DRONE001">x</a><span class="a-price"><span class="a-offscreen">₹35,999</span></span></div>',
        );
    }
    return new Response('<title>No results</title>');
  });
  try {
    await db.query('DELETE FROM atlas.search_cache');
    const answer = await discoverProducts('DJI Mini 4 Pro', 'Amazon');
    // The same words in another order are not something else that was meant.
    expect(asked.some((w) => w.toLowerCase() === guess.toLowerCase())).toBe(another);
    expect(asked.filter((w) => w.toLowerCase() === 'dji mini 4 pro')).toHaveLength(1);
    expect(asked.at(-1)).toBe('drone');
    expect(answer?.near?.ids).toHaveLength(1);
    expect(answer?.near?.note).toContain('IZI Mini X');
  } finally {
    fetcher.mockRestore();
    process.env = saved;
    resetGeminiForTests();
  }
});

it('nearest discovery relaxes unmatched specs, skips accessories, and keeps exact cache separate', async () => {
  const saved = { ...process.env };
  delete process.env.TINYFISH_API_KEY;
  await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0,paused=0');
  const query = 'latptop lenovo 10gb ram, 60gb hard disk ssd';
  const searchQueries: string[] = [];
  const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const u = new URL(String(input));
    if (u.hostname === 'www.amazon.in' && u.pathname === '/s') {
      searchQueries.push(u.searchParams.get('k') || '');
      return new Response(
        '<div data-component-type="s-search-result" data-asin="B0NEAREST1">' +
          '<h2>Lenovo IdeaPad Slim 3 Laptop 8GB RAM 512GB SSD</h2>' +
          '</div>' +
          '<div data-component-type="s-search-result" data-asin="B0NEARBAG1">' +
          '<h2>Lenovo 15.6 inch Laptop Backpack</h2>' +
          '</div>',
      );
    }
    if (u.hostname === 'www.amazon.in' && u.pathname.includes('B0NEAREST1')) {
      return new Response(
        html('₹36,990').replace(
          'Test Phone 128 GB',
          'Lenovo IdeaPad Slim 3 Laptop 8GB RAM 512GB SSD',
        ),
      );
    }
    return new Response('<title>No results</title>');
  });
  try {
    const exact = await discoverProducts(query, 'Amazon');
    expect(exact?.products).toHaveLength(0);

    await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0,paused=0');
    const nearest = await discoverProducts(query, 'Amazon', { nearest: true });
    expect(nearest?.nearest).toBe(true);
    expect(nearest?.nearestQuery).toBe('lenovo laptop ssd');
    expect(searchQueries).toContain('lenovo laptop ssd');
    expect(nearest?.products).toHaveLength(1);
    expect(nearest?.products[0]?.name).toContain('Lenovo IdeaPad Slim 3');
    expect(nearest?.offers.some((o) => o.itemPrice === 3699000)).toBe(true);
    expect(nearest?.products.some((p) => p?.name.includes('Backpack'))).toBe(false);
  } finally {
    fetcher.mockRestore();
    process.env = saved;
  }
});

it('counts a full hall together, and a busy database costs nobody the answer', async () => {
  await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0,paused=0');
  await db.query('DELETE FROM atlas.collection_budget');
  vi.stubEnv('ATLAS_STORE_REQUESTS_PER_MINUTE', '12');
  vi.stubEnv('SCRAPER_REQUESTS_PER_DAY', '1000');
  const pool = store.postgres();
  let steps = 0;
  try {
    store.useTestDatabase({
      query: pool.query,
      connect: () => (steps++, pool.connect()),
    } as unknown as Pool);
    const answers = await Promise.all(
      Array.from({ length: 20 }, () => reserveStores(['Croma', 'Flipkart'])),
    );
    // The first search is counted at once, the nineteen others together.
    expect(steps).toBe(2);
    expect(answers.filter((a) => a.size === 0)).toHaveLength(12);
    expect(answers.at(-1)!.get('Croma')).toBe('rate_limited');
    const { rows } = await db.query(
      "SELECT requests FROM atlas.provider_state WHERE store IN ('Croma','Flipkart')",
    );
    expect(rows).toEqual([{ requests: 12 }, { requests: 12 }]);
    expect((await db.query('SELECT requests FROM atlas.collection_budget')).rows).toEqual([
      { requests: 24 },
    ]);
    // Somebody else holds the lock: no shop is asked, and nothing is thrown at the visitor.
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    store.useTestDatabase({
      query: pool.query,
      connect: async () => {
        throw Object.assign(new Error('canceling statement due to lock timeout'), {
          code: '55P03',
        });
      },
    } as unknown as Pool);
    expect([...(await reserveStores(['Croma', 'Flipkart']))]).toEqual([
      ['Croma', 'busy'],
      ['Flipkart', 'busy'],
    ]);
    expect(quiet.mock.calls.join()).toContain('55P03');
    quiet.mockRestore();
  } finally {
    store.useTestDatabase(pool);
    vi.unstubAllEnvs();
    await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
  }
});

it('loads the whole catalogue once for everybody, and never because the database is busy', async () => {
  const pool = store.postgres();
  const asked: string[] = [];
  let busy = false;
  store.useTestDatabase({
    connect: pool.connect,
    query: async (sql: string, params?: unknown[]) => {
      asked.push(sql);
      if (busy && sql.includes('product_search_index'))
        throw Object.assign(new Error('timeout exceeded when trying to connect'));
      return (pool.query as (s: string, p?: unknown[]) => unknown)(sql, params);
    },
  } as unknown as Pool);
  const everything = () => asked.filter((sql) => /SELECT data FROM atlas\.products p WHERE/.test(sql));
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('', { status: 503 })),
  );
  try {
    const copies = await Promise.all(Array.from({ length: 5 }, () => wholeCatalog()));
    expect(everything()).toHaveLength(1);
    expect(copies[4].products.length).toBe(copies[0].products.length);
    busy = true;
    asked.length = 0;
    await db.query('UPDATE atlas.provider_state SET window_start=0,requests=0');
    const answer = await discoverProducts('zebra patterned umbrella stand', 'Croma');
    expect(everything()).toHaveLength(0);
    expect(answer?.state).toBe('complete');
    expect(quiet.mock.calls.join()).toContain('"step":"saved"');
  } finally {
    store.useTestDatabase(pool);
    vi.unstubAllGlobals();
    quiet.mockRestore();
  }
});

it('writes the search index for all products of a search with one question', async () => {
  const pool = store.postgres();
  let writes = 0;
  store.useTestDatabase({
    connect: pool.connect,
    query: (sql: string, params?: unknown[]) => {
      if (/INSERT INTO atlas\.product_search_index/.test(sql)) writes++;
      return (pool.query as (s: string, p?: unknown[]) => unknown)(sql, params);
    },
  } as unknown as Pool);
  try {
    const ids = ['a', 'b', 'c'].map((x) => `index-test-${x}`);
    for (const [i, id] of ids.entries())
      await db.query('INSERT INTO atlas.products(id,slug,data,created_at) VALUES($1,$1,$2,$3)', [
        id,
        JSON.stringify({
          id,
          slug: id,
          name: `Samsung Galaxy S${20 + i} 8 GB RAM 128 GB "Black, it's {new}"`,
          brand: 'Samsung',
          category: 'phones',
          attributes: { RAM: '8 GB', Storage: '128 GB' },
        }),
        Date.now(),
      ]);
    expect(await syncProductSearchIndex(ids)).toBe(3);
    // A second time the same rows are renewed, not doubled.
    expect(await syncProductSearchIndex([...ids].reverse())).toBe(3);
    expect(writes).toBe(2);
    const { rows } = await db.query(
      "SELECT product_id,category,brand_norm,ram_gb::int ram,storage_gb::int storage,stores,store_count,search_text,search_tsv @@ to_tsquery('english','galaxy') hit,jsonb_typeof(embedding_json) kind FROM atlas.product_search_index WHERE product_id LIKE 'index-test-%' ORDER BY product_id",
    );
    expect(rows).toHaveLength(3);
    expect(rows[1]).toMatchObject({
      product_id: 'index-test-b',
      category: 'phones',
      brand_norm: 'samsung',
      ram: 8,
      storage: 128,
      stores: [],
      store_count: 0,
      hit: true,
      kind: 'array',
    });
    expect((rows[1] as { search_text: string }).search_text).toContain('"Black, it\'s {new}"');
  } finally {
    store.useTestDatabase(pool);
    await db.query("DELETE FROM atlas.product_search_index WHERE product_id LIKE 'index-test-%'");
    await db.query("DELETE FROM atlas.products WHERE id LIKE 'index-test-%'");
  }
});

it('a finished search forgets its own remembered answer and nobody else\'s', async () => {
  vi.stubEnv('APP_MODE', 'live');
  try {
    invalidateSearchCache();
    await searchCatalogServer({ query: 'test phone' });
    await searchCatalogServer({ query: 'Test Phone', store: 'Amazon' });
    await searchCatalogServer({ query: 'blue kettle' });
    expect(rememberedSearches()).toBe(3);
    invalidateSearchCache('test  phone');
    expect(rememberedSearches()).toBe(1);
    invalidateSearchCache();
    expect(rememberedSearches()).toBe(0);
  } finally {
    vi.unstubAllEnvs();
  }
});
