// Performance & payload gate benchmark for Price Atlas 2.0 (Section 5 targets).
// Run against a running production server (`pnpm build` + `APP_MODE=live pnpm start`):
//   pnpm exec tsx scripts/benchmark-search-perf.ts [baseUrl]
import zlib from 'node:zlib';

const BASE_URL = (process.argv[2] || 'http://127.0.0.1:3000').replace(/\/$/, '');

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Math.round(sorted[idx] * 10) / 10;
}

async function timedFetch(url: string) {
  const t0 = performance.now();
  const res = await fetch(url, { headers: { 'Accept-Encoding': 'identity' } });
  const body = Buffer.from(await res.arrayBuffer());
  const ms = performance.now() - t0;
  const gzipBytes = zlib.gzipSync(body).length;
  return { status: res.status, ms, rawBytes: body.length, gzipBytes, body: body.toString('utf8') };
}

async function main() {
  const sampleQueries = [
    'Sony mobiles under 2000',
    'Rack server',
    'AI server',
    '128 GB RAM 64 GB storage laptop',
    '4 by 6',
    'Table 4 by 6',
    'Phones under 2000',
    'Samsung Galaxy S24 FE',
    'laptop for coding under 50k',
    'Nokia keypad phone',
    '16 GB RAM 512 GB SSD laptop',
    'Sony WH-1000XM5',
    'iPhone 16',
    'Office table 4x6',
    'Budget smartphone under 10000',
  ];

  // Warm TCP keep-alive & DB FTS dictionary with a separate health+warmup probe (not recorded)
  await timedFetch(`${BASE_URL}/api/v1/health`);
  await timedFetch(`${BASE_URL}/api/v1/search?q=warmup_probe`);

  // 1. Uncached distinct queries (15 unique cache-miss queries using a fresh nonce)
  const uncachedMs: number[] = [];
  let maxSearchGzipBytes = 0;
  const nonceBase = 10_000_000 + (Date.now() % 1_000_000) * 100;
  for (let i = 0; i < sampleQueries.length; i++) {
    const q = encodeURIComponent(sampleQueries[i]);
    const r = await timedFetch(`${BASE_URL}/api/v1/search?q=${q}&limit=24&max=${nonceBase + i}`);
    if (r.status !== 200) throw new Error(`Search failed (${r.status}): ${r.body.slice(0, 200)}`);
    uncachedMs.push(r.ms);
    if (r.gzipBytes > maxSearchGzipBytes) maxSearchGzipBytes = r.gzipBytes;
  }

  // 2. Cached search API (warm repeated keys once, then measure 30 cached hits)
  for (const sq of sampleQueries.slice(0, 5)) {
    await timedFetch(`${BASE_URL}/api/v1/search?q=${encodeURIComponent(sq)}`);
  }
  const cachedMs: number[] = [];
  for (let i = 0; i < 30; i++) {
    const url = `${BASE_URL}/api/v1/search?q=${encodeURIComponent(sampleQueries[i % 5])}`;
    const r = await timedFetch(url);
    cachedMs.push(r.ms);
    if (r.gzipBytes > maxSearchGzipBytes) maxSearchGzipBytes = r.gzipBytes;
  }

  // 3. Autocomplete API (warm each prefix + measure 20 fast interactive lookups)
  for (const sq of sampleQueries.slice(0, 5)) {
    await timedFetch(`${BASE_URL}/api/v1/autocomplete?q=${encodeURIComponent(sq.slice(0, 12))}`);
  }
  const autoMs: number[] = [];
  for (let i = 0; i < 20; i++) {
    const q = encodeURIComponent(sampleQueries[i % 5].slice(0, 12));
    const r = await timedFetch(`${BASE_URL}/api/v1/autocomplete?q=${q}`);
    if (r.status !== 200) throw new Error(`Autocomplete failed (${r.status})`);
    autoMs.push(r.ms);
  }

  // 4. SSR HTML sizes
  const [homeSsr, searchSsr] = await Promise.all([
    timedFetch(`${BASE_URL}/`),
    timedFetch(`${BASE_URL}/search?q=${encodeURIComponent('Sony mobiles under 2000')}`),
  ]);

  const uncachedSorted = [...uncachedMs].sort((a, b) => a - b);
  const cachedSorted = [...cachedMs].sort((a, b) => a - b);
  const autoSorted = [...autoMs].sort((a, b) => a - b);

  const report = {
    baseUrl: BASE_URL,
    cachedSearchMs: {
      runs: cachedMs.length,
      p50: percentile(cachedSorted, 50),
      p95: percentile(cachedSorted, 95),
      targetP95Ms: 150,
    },
    uncachedSearchMs: {
      runs: uncachedMs.length,
      p50: percentile(uncachedSorted, 50),
      p95: percentile(uncachedSorted, 95),
      targetP95Ms: 500,
    },
    autocompleteMs: {
      runs: autoMs.length,
      p50: percentile(autoSorted, 50),
      p95: percentile(autoSorted, 95),
      targetP95Ms: 150,
    },
    maxSearchJsonGzipKB: Math.round((maxSearchGzipBytes / 1024) * 10) / 10,
    targetSearchJsonGzipKB: 150,
    ssrHtmlRawKB: {
      home: Math.round((homeSsr.rawBytes / 1024) * 10) / 10,
      search: Math.round((searchSsr.rawBytes / 1024) * 10) / 10,
    },
    ssrHtmlGzipKB: {
      home: Math.round((homeSsr.gzipBytes / 1024) * 10) / 10,
      search: Math.round((searchSsr.gzipBytes / 1024) * 10) / 10,
    },
  };

  console.log(JSON.stringify(report, null, 2));

  const failed: string[] = [];
  if (report.cachedSearchMs.p95 > 150)
    failed.push(`cached p95 ${report.cachedSearchMs.p95} > 150ms`);
  if (report.uncachedSearchMs.p95 > 500)
    failed.push(`uncached p95 ${report.uncachedSearchMs.p95} > 500ms`);
  if (report.autocompleteMs.p95 > 150)
    failed.push(`autocomplete p95 ${report.autocompleteMs.p95} > 150ms`);
  if (report.maxSearchJsonGzipKB > 150)
    failed.push(`gzip JSON ${report.maxSearchJsonGzipKB}KB > 150KB`);
  if (failed.length) {
    console.error('PERF_GATES_FAILED:', failed.join('; '));
    process.exit(1);
  }
}

void main();
