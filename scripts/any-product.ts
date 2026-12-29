// The one test that counts: a visitor types any product. Does the site show the right thing, how
// soon, and from how many stores? It asks the running site through the same address as the page.
//
//   node --import tsx scripts/any-product.ts [--first 10] [--from 20] [--only "words"] [--at URL]
//        [--questions FILE] [--together 2] [--cached] [--save FILE]
//
// Passes when 9 of 10 questions show a right first result, 2 of 3 come from two stores or more,
// the first result is there within 4 s in the middle, and nobody waits longer than 16 s.
import { readFileSync, writeFileSync } from 'node:fs';

type Question = { q: string; right: string; wrong: string; saved?: boolean; max?: number };
type Item = { name: string; id: string };
type Offer = { productId: string; store: string; itemPrice: number; stock?: boolean };
type Reply = {
  state?: string;
  products?: Item[];
  offers?: Offer[];
  sources?: { store: string; status: string }[];
  message?: string;
  error?: string;
};

const args = process.argv.slice(2);
const option = (name: string) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? undefined : (args[at + 1] ?? '');
};
const base = option('at') || 'http://localhost:3000';
const file = option('questions') || 'exhibition/questions.json';
const together = Math.max(1, Math.min(30, Number(option('together') || 2)));
const only = option('only')?.toLowerCase();
const all = (JSON.parse(readFileSync(file, 'utf8')) as Question[])
  .filter((x) => !only || x.q.toLowerCase().includes(only))
  .slice(Number(option('from') || 0))
  .slice(0, Number(option('first') || 999));

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
async function ask(path: string, init?: RequestInit): Promise<Reply> {
  const response = await fetch(base + path, { ...init, signal: AbortSignal.timeout(60_000) });
  return (await response.json()) as Reply;
}

async function type(question: Question) {
  const start = performance.now();
  let first = 0;
  let done = false;
  const address = `/api/v1/discovery?q=${encodeURIComponent(question.q)}&store=all`;
  const finished = ask('/api/v1/discovery', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: question.q,
      store: 'all',
      searchMore: !args.includes('--cached'),
    }),
  })
    .catch((error: Error) => ({ error: error.message }) as Reply)
    .then((reply) => {
      done = true;
      return reply;
    });
  // The page looks once a second whether something has arrived.
  void (async () => {
    while (!done) {
      await wait(500);
      const now = await ask(address).catch(() => ({}) as Reply);
      if (!first && now.products?.length) first = performance.now() - start;
    }
  })();
  let reply = await finished;
  while (reply.state === 'pending' && performance.now() - start < 40_000) {
    await wait(700);
    reply = await ask(address);
  }
  const total = performance.now() - start;
  if (!first && reply.products?.length) first = total;
  const right = new RegExp(question.right, 'i');
  const wrong = new RegExp(question.wrong, 'i');
  const price = (id: string) =>
    Math.min(
      ...(reply.offers || []).filter((o) => o.productId === id).map((o) => o.itemPrice / 100),
    );
  const items = reply.products || [];
  const good = items.filter(
    (p) =>
      right.test(p.name) && !wrong.test(p.name) && (!question.max || price(p.id) <= question.max),
  );
  const stores = new Set(
    (reply.offers || []).filter((o) => good.some((p) => p.id === o.productId)).map((o) => o.store),
  );
  return {
    question,
    first: first / 1000,
    total: total / 1000,
    found: items.length,
    good: good.length,
    leads: Boolean(items[0] && good.includes(items[0])),
    stores: [...stores],
    asked: (reply.sources || []).length,
    answered: (reply.sources || []).filter((s) => s.status === 'complete').length,
    names: items.slice(0, 3).map((p) => p.name.slice(0, 46)),
    trouble: items.length ? '' : (reply.error || reply.message || reply.state || '').slice(0, 90),
  };
}

const rows: Awaited<ReturnType<typeof type>>[] = [];
const queue = [...all];
await Promise.all(
  Array.from({ length: together }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const row = await type(next);
      rows.push(row);
      const mark = row.good && row.leads ? 'ok   ' : row.good ? 'order' : 'EMPTY';
      console.log(
        `${mark} ${row.question.q.slice(0, 38).padEnd(38)} ${row.first.toFixed(1).padStart(5)}s ${row.total.toFixed(1).padStart(5)}s  ${String(row.good).padStart(2)}/${String(row.found).padEnd(3)} ${String(row.answered)}/${row.asked} stores ${row.stores.length ? `[${row.stores.join(', ')}]` : ''} ${row.names[0] || row.trouble}`,
      );
    }
  }),
);

const middle = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)] || 0;
const right = rows.filter((r) => r.good).length;
const leads = rows.filter((r) => r.leads).length;
const two = rows.filter((r) => r.stores.length >= 2).length;
const firsts = middle(rows.filter((r) => r.first).map((r) => r.first));
const slowest = Math.max(...rows.map((r) => r.total));
console.log(
  `\n${rows.length} questions: ${right} with a right result, ${leads} with a right one first, ${two} from two or more stores.` +
    `\nFirst result after ${firsts.toFixed(1)} s in the middle, finished after ${middle(rows.map((r) => r.total)).toFixed(1)} s, slowest ${slowest.toFixed(1)} s.`,
);
const bad = rows.filter((r) => !r.good).map((r) => r.question.q);
if (bad.length) console.log(`Nothing right for: ${bad.join(' | ')}`);
if (option('save')) writeFileSync(option('save')!, JSON.stringify(rows, null, 1));
const pass =
  right >= rows.length * 0.9 && two >= rows.length * 0.66 && firsts <= 4 && slowest <= 16;
console.log(pass ? 'ANY-PRODUCT-OK' : 'ANY-PRODUCT-FAILED');
process.exit(pass ? 0 : 1);
