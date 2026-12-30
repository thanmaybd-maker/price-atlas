// For the stand: one real price target in the owner's own account, without signing in.
// The shop is asked now; the price is under the target, so Telegram and Discord get the alert.
// The target is archived afterwards. Usage: SEND PRICE ALERT.bat, or  send-alert.mts --once "words"
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';

const root = path.resolve(import.meta.dirname, '..');
process.chdir(root);
process.env.APP_MODE = 'live';
process.env.SCRAPER_REQUESTS_PER_DAY ||= '9000';
if (existsSync('exhibition/address.txt'))
  process.env.EMAIL_LINK_ORIGIN = readFileSync('exhibition/address.txt', 'utf8').trim();
const { postgres, saveRule, deleteRule, removeWatch } = await import('../packages/database/postgres');
const { livePinCheck } = await import('../packages/jobs/pin-check');
const LIVE = 'http://127.0.0.1:3000';
const DEFAULT = 'iphone 16 128gb white';
const rupees = (paise: number) => `Rs ${Math.round(paise / 100).toLocaleString('en-IN')}`;
const rows = async (sql: string, values: unknown[] = []) => (await postgres().query(sql, values)).rows;

type Answer = {
  state?: string;
  products?: { id: string; name: string }[];
  offers?: { productId: string; store: string; itemPrice: number; stock: boolean | null }[];
};
async function find(words: string) {
  let answer: Answer = await (
    await fetch(`${LIVE}/api/v1/discovery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: LIVE },
      body: JSON.stringify({ query: words, store: 'all' }),
    })
  ).json();
  while (answer.state === 'pending') {
    await new Promise((done) => setTimeout(done, 800));
    answer = await (
      await fetch(`${LIVE}/api/v1/discovery?q=${encodeURIComponent(words)}&store=all`)
    ).json();
  }
  for (const product of answer.products || []) {
    const best = (answer.offers || [])
      .filter((o) => o.productId === product.id && o.stock)
      .sort((a, b) => a.itemPrice - b.itemPrice)[0];
    if (best) return { product, best };
  }
  return null;
}
async function send(words: string) {
  const people = await rows(
    'SELECT t.user_id FROM atlas.telegram_connections t JOIN atlas.discord_connections d USING(user_id) WHERE t.enabled',
  );
  if (people.length !== 1) throw new Error('Not exactly one account has Telegram and Discord.');
  const user = people[0].user_id as string;
  const found = await find(words);
  if (!found) return console.log('  No shop shows this in stock right now. Try another product.');
  const { product, best } = found;
  const target = best.itemPrice + 10000;
  console.log(`\n  ${product.name}\n  ${rupees(best.itemPrice)} at ${best.store}. Target set to ${rupees(target)}. Asking the shop now ...`);
  const had =
    (await rows('SELECT 1 FROM atlas.watches WHERE user_id=$1 AND product_id=$2', [user, product.id])).length > 0;
  const started = Date.now();
  const rule = await saveRule(user, {
    productId: product.id, target, store: 'all', basis: 'item', operator: 'lte', enabled: true,
  });
  try {
    await livePinCheck(user, rule, started);
    const sent = await rows(
      `SELECT t.state AS telegram, d.state AS discord FROM atlas.notifications n
       LEFT JOIN atlas.telegram_deliveries t ON t.notification_id=n.id
       LEFT JOIN atlas.discord_deliveries d ON d.notification_id=n.id WHERE n.rule_id=$1`,
      [rule.id],
    );
    if (sent.length)
      console.log(`  Telegram: ${sent[0].telegram || 'not sent'}   Discord: ${sent[0].discord || 'not sent'}   after ${((Date.now() - started) / 1000).toFixed(1)} s`);
    else console.log('  No alert: the price changed in this moment. A "now watching" note was sent instead.');
  } finally {
    await deleteRule(user, rule.id);
    if (!had) await removeWatch(user, product.id);
  }
}
const once = process.argv.indexOf('--once');
if (once > 0) await send(process.argv[once + 1] || DEFAULT);
else {
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  console.log('\n  PRICE ATLAS: send a real alert to Telegram and Discord');
  for (;;) {
    const words = (await ask.question(`\n  Product (Enter = ${DEFAULT}, x = close): `)).trim();
    if (words.toLowerCase() === 'x') break;
    await send(words || DEFAULT).catch((e: Error) => console.log('  Did not work:', e.message.slice(0, 160)));
  }
  ask.close();
}
process.exit(0);
