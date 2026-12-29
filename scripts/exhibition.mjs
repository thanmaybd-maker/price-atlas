// One command for the stage. START_EXHIBITION.bat calls it.
//   show     live site on 3000 and the recorded copy on 3001, both warmed up, both opened
//   offline  only the recorded copy, no internet and no key needed
//   morning  check the show products, take a new copy, keep its pictures, build again
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { networkInterfaces } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
process.chdir(root);
const COPY = 'exhibition/recorded-copy.json.gz';
const NEXT = 'node_modules/next/dist/bin/next';
const ENV = [process.env.PRICE_ATLAS_ENV, '.env', path.join('..', 'price atlas', '.env')].find(
  (file) => file && existsSync(file),
);
const say = (text = '') => console.log(text);
const QUESTIONS = [
  'Cheapest and best phone',
  '4 by 6',
  '128 GB RAM, 64 GB storage laptop',
  'Sony mobiles under ₹2,000',
  'Rack server',
  'laptop under 1 lakh',
  'samsung galaxy s25 ultra',
  'wireless headphones under 15000',
];

const free = (port) =>
  new Promise((done) => {
    const probe = createServer()
      .once('error', () => done(false))
      .once('listening', () => probe.close(() => done(true)))
      .listen(port, '0.0.0.0');
  });
const offlineEnv = () => {
  const env = { ...process.env, APP_MODE: 'demo', ATLAS_RECORDED: COPY };
  for (const key of Object.keys(env))
    if (/SUPABASE|DATABASE_URL|TOKEN|SECRET|API_KEY|REDIS|UPSTASH|RESEND/.test(key)) delete env[key];
  return env;
};

const children = [];
function serve(name, port, args, env) {
  const child = spawn(process.execPath, [...args, NEXT, 'start', 'apps/web', '-p', String(port)], {
    env,
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  child.stderr.on('data', (d) => {
    const line = String(d).trim();
    if (line && !/ExperimentalWarning|trace-warnings/.test(line)) say(`  ${name}: ${line.slice(0, 200)}`);
  });
  children.push(child);
  return child;
}
async function ready(port, seconds) {
  for (let i = 0; i < seconds * 2; i++) {
    try {
      const r = await fetch(`http://localhost:${port}/api/v1/health`, {
        signal: AbortSignal.timeout(4000),
      });
      if (r.ok) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}
async function warm(port) {
  let slowest = 0;
  for (const p of ['/', ...QUESTIONS.map((q) => `/search?q=${encodeURIComponent(q)}`), '/compare', '/alerts']) {
    await fetch(`http://localhost:${port}${p}`, { signal: AbortSignal.timeout(20000) }).catch(() => {});
    const t = performance.now();
    const again = await fetch(`http://localhost:${port}${p}`, { signal: AbortSignal.timeout(20000) }).catch(() => null);
    if (!again?.ok) say(`  ! ${p} answered ${again?.status ?? 'nothing'}`);
    await again?.text();
    slowest = Math.max(slowest, performance.now() - t);
  }
  return Math.round(slowest);
}
const open = (url) => spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
const stop = () => {
  for (const c of children) c.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

function run(title, args, env = process.env) {
  say(`\n> ${title}`);
  const r = spawnSync(process.execPath, args, { env, stdio: 'inherit' });
  if (r.status !== 0) say(`  ! That step ended with code ${r.status}. The last good copy stays in use.`);
  return r.status === 0;
}
function build() {
  return run('Building the pages', [NEXT, 'build', 'apps/web'], offlineEnv());
}

const mode = process.argv[2] ?? 'show';
if (mode === 'morning') {
  if (!ENV) {
    say('The .env file of the live project was not found. Nothing was changed.');
    process.exit(1);
  }
  run('Checking the show products at the stores', [`--env-file=${ENV}`, '--import', 'tsx', 'scripts/refresh-showcase.ts']);
  run('Taking a new copy', [`--env-file=${ENV}`, '--import', 'tsx', 'scripts/export-exhibition.ts']);
  run('Keeping its pictures', ['--import', 'tsx', 'scripts/cache-pictures.ts'], offlineEnv());
  build();
  say('\nDone. Now choose 1 to start the show.');
  process.exit(0);
}

if (!existsSync('.next/BUILD_ID')) build();
const live = mode === 'show' && ENV;
for (const port of live ? [3000, 3001] : [3001])
  if (!(await free(port))) {
    say(`Port ${port} is in use. Price Atlas may be running already: look for its other window.`);
    process.exit(1);
  }

say('\nStarting the offline copy ...');
serve('offline', 3001, [], offlineEnv());
if (live) {
  say('Starting the live site ...');
  serve('live', 3000, [`--env-file=${ENV}`], { ...process.env, APP_MODE: 'live', ATLAS_RECORDED: '' });
}
const offlineOk = await ready(3001, 30);
say(offlineOk ? `OFFLINE is ready. Slowest warm page: ${await warm(3001)} ms` : 'OFFLINE did not start.');
let liveOk = false;
if (live) {
  liveOk = await ready(3000, 30);
  say(liveOk ? `LIVE is ready. Slowest warm page: ${await warm(3000)} ms` : 'LIVE did not answer. Use the offline copy.');
}
const lan = Object.values(networkInterfaces())
  .flat()
  .find((n) => n?.family === 'IPv4' && !n.internal)?.address;
say('');
if (liveOk) say('  Live      http://localhost:3000   (alerts reach your phone)');
if (offlineOk) say('  Offline   http://localhost:3001   (if the Wi-Fi dies, switch to this tab)');
if (lan) say(`  Same Wi-Fi: http://${lan}:${liveOk ? 3000 : 3001}`);
say('\nLeave this window open. Ctrl+C stops everything.');
if (!process.argv.includes('--quiet')) {
  if (offlineOk) open('http://localhost:3001');
  if (liveOk) setTimeout(() => open('http://localhost:3000'), 1200);
}
void rmSync;
