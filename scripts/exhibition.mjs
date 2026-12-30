// One command for the stage. START_EXHIBITION.bat calls it.
//   show     live site and the recorded copy, both warmed up, both opened
//   offline  only the recorded copy, no internet and no key needed
//   test     asks the running live site for ten products and says what is right
//   morning  asks for all sixty products, takes a new copy with fresh prices, builds again
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { parseEnv } from 'node:util';

const root = path.resolve(import.meta.dirname, '..');
process.chdir(root);
const COPY = 'exhibition/recorded-copy.json.gz';
const NEXT = 'node_modules/next/dist/bin/next';
const say = (text = '') => console.log(text);
const settings = (file) => (file && existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {});
const ENV = [process.env.PRICE_ATLAS_ENV, '.env', path.join('..', 'price atlas', '.env')].find(
  (file) => file && existsSync(file),
);
// A full hall: many searches at once, from one address.
const SHOW_DAY = {
  SCRAPER_REQUESTS_PER_DAY: '9000',
  SCRAPER_CREDITS_PER_DAY: '2500',
  SCRAPER_CREDITS_PER_MONTH: '6000',
  ATLAS_SEARCHES_PER_MINUTE: '120',
  ATLAS_SEARCHES_AT_ONCE: '12',
  DB_POOL_SIZE: '14',
  ATLAS_STORE_REQUESTS_PER_MINUTE: '60',
  GEMINI_DAILY_LIMIT: '1000',
  // Everybody at the stand types on this one laptop, so its one address may use the day's share.
  ATLAS_VISITOR_CREDITS_PER_DAY: '2000',
  ATLAS_ALL_VISITORS_CREDITS_PER_DAY: '2000',
};
/** Where the site stands on the internet, for the links in alerts. One line, or no file. */
const PUBLIC =
  process.env.PRICE_ATLAS_PUBLIC ||
  (existsSync('exhibition/address.txt') ? readFileSync('exhibition/address.txt', 'utf8').trim() : '');
const QUESTIONS = [
  'Cheapest and best phone',
  'laptop under 1 lakh',
  'samsung galaxy s25 ultra',
  'wireless headphones under 15000',
  'Rack server',
];

/** The settings of the live site. They stay inside the started program and are never shown. */
function liveEnv() {
  const own = settings(ENV);
  const gemini = [ENV, path.join('..', 'Astra', '.env.local'), path.join('..', 'Steady app', '.env')]
    .map((file) => settings(file).GEMINI_API_KEY)
    .find(Boolean);
  return {
    ...process.env,
    ...own,
    ...(gemini ? { GEMINI_API_KEY: gemini } : {}),
    ...SHOW_DAY,
    ...(PUBLIC ? { EMAIL_LINK_ORIGIN: PUBLIC } : {}),
    APP_MODE: 'live',
    ATLAS_RECORDED: '',
  };
}
function offlineEnv() {
  const env = { ...process.env, APP_MODE: 'demo', ATLAS_RECORDED: COPY };
  for (const key of Object.keys(env))
    if (/SUPABASE|DATABASE_URL|TOKEN|SECRET|API_KEY|REDIS|UPSTASH|RESEND/.test(key)) delete env[key];
  return env;
}
// The live site only takes orders from its own address, so that one is opened.
const LIVE = /^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(settings(ENV).APP_ORIGIN || '')
  ? settings(ENV).APP_ORIGIN
  : 'http://localhost:3000';
const LIVE_PORT = Number(new URL(LIVE).port);
const OFFLINE = 'http://localhost:3001';

const free = (port) =>
  new Promise((done) => {
    const probe = createServer()
      .once('error', () => done(false))
      .once('listening', () => probe.close(() => done(true)))
      .listen(port, '0.0.0.0');
  });
const children = [];
function serve(name, port, env) {
  const child = spawn(process.execPath, [NEXT, 'start', 'apps/web', '-p', String(port)], {
    env,
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  child.stderr.on('data', (d) => {
    const line = String(d).trim();
    if (line && !/ExperimentalWarning|trace-warnings/.test(line)) say(`  ${name}: ${line.slice(0, 200)}`);
  });
  children.push(child);
}
const look = (url, ms) => fetch(url, { signal: AbortSignal.timeout(ms) }).catch(() => null);
async function ready(at, seconds) {
  for (let i = 0; i < seconds * 2; i++) {
    if ((await look(`${at}/api/v1/health`, 4000))?.ok) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}
async function warm(at) {
  let slowest = 0;
  const pages = ['/', ...QUESTIONS.map((q) => `/search?q=${encodeURIComponent(q)}`), '/compare', '/alerts'];
  for (const page of pages) {
    await look(at + page, 20000);
    const began = performance.now();
    const again = await look(at + page, 20000);
    if (!again?.ok) say(`  ! ${page} answered ${again?.status ?? 'nothing'}`);
    await again?.text();
    slowest = Math.max(slowest, performance.now() - began);
  }
  return Math.round(slowest);
}
const open = (url) => spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
const stop = (code = 0) => {
  for (const c of children) c.kill();
  process.exit(code);
};
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());

function run(title, args, env = process.env) {
  say(`\n> ${title}`);
  const r = spawnSync(process.execPath, args, { env, stdio: 'inherit' });
  if (r.status !== 0) say(`  ! That step ended with code ${r.status}.`);
  return r.status === 0;
}
// The pages are built once for each version of the code, so a later change is never missing.
const BUILT = '.next/atlas-version';
const version = () => (spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout || '').trim();
const build = () => {
  if (!run('Building the pages', [NEXT, 'build', 'apps/web'], offlineEnv())) return false;
  writeFileSync(BUILT, version());
  return true;
};
const built = () =>
  existsSync('.next/BUILD_ID') &&
  (!version() || (existsSync(BUILT) && readFileSync(BUILT, 'utf8').trim() === version()));
const ask = (first) =>
  run(`Asking the live site for ${first} products`, ['--import', 'tsx', 'scripts/any-product.ts', '--at', LIVE, '--first', String(first)]);

const mode = process.argv[2] ?? 'show';
if (mode === 'test') {
  if (!(await ready(LIVE, 2))) say('The live site is not running. Choose 1 in another window first.');
  else ask(10);
  process.exit(0);
}
if (mode === 'morning') {
  if (!ENV) {
    say('The .env file of the live project was not found. Nothing was changed.');
    process.exit(1);
  }
  const running = await ready(LIVE, 1);
  if (!running && !built()) build();
  if (!running) serve('live', LIVE_PORT, liveEnv());
  if (await ready(LIVE, 30)) ask(60);
  if (run('Taking a new copy', ['--import', 'tsx', 'scripts/export-exhibition.ts'], liveEnv()))
    run('Keeping its pictures', ['--import', 'tsx', 'scripts/cache-pictures.ts'], offlineEnv());
  else say('  The last good copy stays in use.');
  say('\nDone. Now choose 1 to start the show.');
  stop();
}

if (!built() && (await free(LIVE_PORT)) && !build() && !existsSync('.next/BUILD_ID')) stop(1);
const live = mode === 'show' && ENV;
if (mode === 'show' && !ENV) say('No .env file found, so only the offline copy can start.');
for (const port of live ? [LIVE_PORT, 3001] : [3001])
  if (!(await free(port))) {
    say(`Port ${port} is in use. Price Atlas may be running already: look for its other window.`);
    process.exit(1);
  }
say('\nStarting the offline copy ...');
serve('offline', 3001, offlineEnv());
const env = live ? liveEnv() : {};
if (live) {
  say('Starting the live site ...');
  serve('live', LIVE_PORT, env);
}
const offlineOk = await ready(OFFLINE, 30);
say(offlineOk ? `OFFLINE is ready. Slowest page: ${await warm(OFFLINE)} ms` : 'OFFLINE did not start.');
let liveOk = false;
if (live) {
  liveOk = await ready(LIVE, 40);
  say(liveOk ? `LIVE is ready. Slowest page: ${await warm(LIVE)} ms` : 'LIVE did not answer. Use the offline copy.');
}
say('');
if (liveOk) say(`  Live      ${LIVE}   (type any product)`);
if (offlineOk) say(`  Offline   ${OFFLINE}   (if the internet dies, switch to this tab)`);
if (liveOk)
  say(`  Gemini ${env.GEMINI_API_KEY ? 'on' : 'OFF'}, Telegram ${env.TELEGRAM_BOT_TOKEN ? 'on' : 'OFF'}, Discord on`);
say('\nLeave this window open. Ctrl+C stops everything.');
if (!process.argv.includes('--quiet')) {
  if (offlineOk) open(OFFLINE);
  if (liveOk) setTimeout(() => open(LIVE), 1200);
}
if (!offlineOk && !liveOk) stop(1);
