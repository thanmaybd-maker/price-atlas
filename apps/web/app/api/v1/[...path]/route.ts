import { livePinCheck } from '../../../../../../packages/jobs/pin-check';
import { assistCollection, openShops } from '../../../../../../packages/jobs/index';
import {
  connectDiscord,
  deliverDiscord,
  disconnectDiscord,
  discordStatus,
  reviewDiscordDelivery,
  sendDiscordTest,
} from '../../../../../../packages/notifications/discord';
import { NextRequest, NextResponse, after } from 'next/server';
import { publicHomeSnapshot, publicHistory } from '@/lib/public-data';
import { z } from 'zod';
import * as data from '@database/runtime';
import {
  searchCatalogServer,
  autocompleteCatalogServer,
  getCategoryCounts,
  invalidateSearchCache,
} from '../../../../../../packages/database/hybrid-search';
import { account, authClient, isAdmin, safeReturn } from '@/lib/auth';
import { clientIp } from '@/lib/client-ip';
import {
  importScraped,
  postgres,
  reviewMatch,
  reviewAnomaly,
  retryJob,
  reusableListing,
} from '@database/postgres';
import { ScrapeError } from '../../../../../../packages/providers/scraper';
import { fetchProductWithBudget } from '../../../../../../packages/jobs/index';
import { discoverProducts, lookupStatus } from '../../../../../../packages/jobs/discovery';
import { setting } from '../../../../../../packages/jobs/settings';
import { catalogExpansionStatus } from '../../../../../../packages/jobs/catalog-expansion';
import { categoryLabels } from '../../../../../../packages/domain/categories';
import { matchesQuery } from '../../../../../../packages/domain/search';
import { retailers, retailerCapabilitySummary } from '../../../../../../packages/domain/retailers';
import {
  getAdapterMetricsSummary,
  listRegisteredAdapters,
} from '../../../../../../packages/providers/retailer-adapters';
import { optimizeBasket } from '../../../../../../packages/domain/basket-optimizer';
import { findCompatibleAccessories } from '../../../../../../packages/domain/compatibility';
import {
  extractImageSignature,
  rankVisualMatches,
} from '../../../../../../packages/domain/visual-search';
import { knownApiPath } from '../../../../../../packages/domain/routes';
import { limited } from '../../../../../../packages/jobs/rate-limit';
import { mayPay } from '../../../../../../packages/jobs/allowance';
import { assistQuery } from '../../../../../../packages/providers/gemini';
import { discoverWithGemini } from '../../../../../../packages/providers/gemini-discover';
import {
  hasResearchWorkerHeartbeat,
  requestAgentResearch,
} from '../../../../../../packages/jobs/agent-research-queue';
import { firecrawlProductSearch, flipkartSearch } from '../../../../../../packages/jobs/web-search';
import { applyIntent, parseQueryIntent } from '../../../../../../packages/domain/query-intent';
import { resolveSearchDecision } from '../../../../../../packages/domain/relaxation';
import { disambiguationChipsFor } from '../../../../../../packages/domain/synonyms';
import { phoneTypeFrom } from '../../../../../../packages/domain/ranking';
import { buildNearestQuery } from '../../../../../../packages/domain/nearest';
import { type DimUnit } from '../../../../../../packages/domain/dimensions';
import { fxReference } from '../../../../../../packages/providers/fx';
import {
  verifyUnsubscribe,
  emailDeliveryEnabled,
} from '../../../../../../packages/notifications/index';
import {
  telegramStatus,
  sendTelegramTest,
  createTelegramLink,
  disconnectTelegram,
  reviewTelegramDelivery,
  deliverTelegram,
} from '../../../../../../packages/notifications/telegram';
import { STORE_NAMES, parseRetailUrl, rank } from '@domain/index';
import { randomUUID, timingSafeEqual } from 'node:crypto';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const ruleSchema = z.object({
  id: z.string().uuid().optional(),
  productId: z.string().max(100),
  target: z.number().int().positive().max(10000000000),
  store: z.enum(['all', ...STORE_NAMES]).default('all'),
  basis: z.enum(['delivered', 'item']).default('delivered'),
  operator: z.enum(['lte', 'lt']).default('lte'),
  enabled: z.boolean().default(true),
});
const buckets = new Map<string, { count: number; until: number }>();
const aiDiscoverCache = new Map<string, { data: unknown; expiresAt: number }>();
async function handler(req: NextRequest) {
  const requestId = randomUUID();
  const path = req.nextUrl.pathname.replace('/api/v1/', '').split('/');
  const token = req.cookies.get('atlas_session')?.value;
  let user: Awaited<ReturnType<typeof account>> = null;
  const json = (value: unknown, status = 200) =>
    NextResponse.json(value, {
      status,
      headers: { 'Cache-Control': 'no-store', 'X-Request-ID': requestId },
    });
  try {
    if (!knownApiPath(path)) return json({ error: 'API endpoint not found.', requestId }, 404);
    const publicRead =
      req.method === 'GET' &&
      [
        'health',
        'catalog',
        'assist',
        'ai-discover',
        'fx',
        'search',
        'suggestions',
        'autocomplete',
        'retailers',
        'shortlists',
        'compatibility',
        'offers',
        'products',
        'discovery',
        'history',
      ].includes(path[0]);
    if (!publicRead) user = await account(token);
    if (req.method !== 'GET') {
      const origin = req.headers.get('origin');
      const expectedOrigin =
        process.env.APP_ORIGIN || `${req.nextUrl.protocol}//${req.headers.get('host')}`;
      if (origin && origin !== expectedOrigin)
        return json({ error: 'Cross-origin request rejected.', requestId }, 403);
      if (
        path[0] === 'discovery' &&
        expectedOrigin.startsWith('https://') &&
        !origin &&
        req.headers.get('sec-fetch-site') !== 'same-origin'
      )
        return json({ error: 'Same-origin request required.', requestId }, 403);
      if (Number(req.headers.get('content-length') ?? 0) > 16384)
        return json({ error: 'Request too large.', requestId }, 413);
      const key = user?.id || clientIp(req.headers);
      if (
        data.isLive() &&
        (await limited(`${path[0]}:${key}`, ['auth', 'imports'].includes(path[0]) ? 5 : 60))
      )
        return json({ error: 'Too many requests. Try again shortly.' }, 429);
      const now = Date.now();
      if (buckets.size > 10000) for (const [k, b] of buckets) if (b.until < now) buckets.delete(k);
      const bucket = buckets.get(key);
      if (bucket && bucket.until > now) {
        if (++bucket.count > 100)
          return json({ error: 'Too many requests. Try again shortly.', requestId }, 429);
      } else buckets.set(key, { count: 1, until: now + 60000 });
    }
    if (req.method === 'GET') {
      if (path[0] === 'history') {
        const raw = req.nextUrl.searchParams.get('ids');
        const ids = raw
          ? z
              .array(
                z
                  .string()
                  .min(1)
                  .max(100)
                  .regex(/^[a-zA-Z0-9_-]+$/),
              )
              .max(4)
              .parse(raw.split(','))
          : [];
        const days = z.coerce
          .number()
          .int()
          .min(1)
          .max(30)
          .parse(req.nextUrl.searchParams.get('days') || 30);
        return json(await publicHistory(ids, days));
      }
      if (path[0] === 'catalog' && path[1] === 'status' && data.isLive()) {
        const counts = (
          await postgres().query(
            "SELECT p.data->>'category' AS category,count(*)::integer AS count FROM atlas.products p WHERE EXISTS(SELECT 1 FROM atlas.listings l WHERE l.product_id=p.id AND l.match_state<>'rejected') GROUP BY p.data->>'category'",
          )
        ).rows;
        const expansion = await catalogExpansionStatus();
        return json({
          mode: 'live',
          checkedAt: Date.now(),
          products: counts.reduce((sum, row) => sum + row.count, 0),
          categories: Object.entries(categoryLabels).map(([id, name]) => ({
            id,
            name,
            count: counts.find((row) => row.category === id)?.count || 0,
          })),
          expansion: {
            enabled: expansion.enabled || false,
            target: expansion.target || 2500,
            verifiedBaseProducts: expansion.counts.verified || 0,
            pendingBaseProducts: expansion.counts.pending || 0,
            blockedUntil: Number(expansion.blocked_until || 0),
            nextAttemptAt: expansion.nextAttemptAt,
            lastError: expansion.last_error || null,
          },
        });
      }
      if (path[0] === 'catalog' && path[1] === 'status') {
        const [items, counts] = await Promise.all([data.catalog(), getCategoryCounts()]);
        return json({
          mode: data.dataMode(),
          checkedAt: Date.now(),
          products: items.length,
          categories: Object.entries(categoryLabels).map(([id, name]) => ({
            id,
            name,
            count: counts.find((row) => row.id === id)?.count || 0,
          })),
        });
      }
      if (path[0] === 'discovery' && data.isLive()) {
        const query = z.string().min(2).max(2000).parse(req.nextUrl.searchParams.get('q'));
        const scope = z
          .enum(['all', ...STORE_NAMES])
          .parse(req.nextUrl.searchParams.get('store') || 'all');
        const nearest = req.nextUrl.searchParams.get('nearest') === '1';
        const exact = req.nextUrl.searchParams.get('exact') === '1';
        return json((await lookupStatus(query, scope, { nearest, exact })) || { state: 'missing' });
      }
      if (path[0] === 'health')
        return json({
          status: 'ok',
          mode: data.dataMode(),
          database: data.isLive()
            ? Boolean((await postgres().query('SELECT 1')).rowCount)
            : Boolean(await data.admin()),
          commit:
            process.env.VERCEL_GIT_COMMIT_SHA ||
            process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA ||
            process.env.GIT_COMMIT_SHA ||
            'unknown',
        });
      if (path[0] === 'session')
        return json({
          user: user ?? null,
          delivery: { emailAvailable: emailDeliveryEnabled() },
          ...(user ? await data.personal(user.id) : { watches: [], rules: [], notifications: [] }),
        });
      if (path[0] === 'offers') {
        const id = z
          .string()
          .min(1)
          .max(100)
          .optional()
          .parse(req.nextUrl.searchParams.get('productId') ?? undefined);
        const idsRaw = req.nextUrl.searchParams.get('ids');
        if (idsRaw) {
          const ids = idsRaw
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 50);
          const allMatched = (await Promise.all(ids.map((pid) => data.offers(pid)))).flat();
          return json({
            offers: allMatched,
            mode: data.dataMode(),
          });
        }
        if (id) {
          return json({
            offers: await data.offers(id),
            mode: data.dataMode(),
          });
        }
        if (data.isLive()) {
          const snap = await publicHomeSnapshot();
          return json({
            offers: snap.offers,
            mode: 'live',
          });
        }
        return json({
          offers: await data.offers(undefined),
          mode: 'demo',
        });
      }
      if (path[0] === 'ai-discover') {
        if (req.headers.get('sec-fetch-site') === 'cross-site')
          return json({ error: 'Cross-origin request rejected.', requestId }, 403);
        const q = z.string().trim().min(2).max(200).parse(req.nextUrl.searchParams.get('q'));
        const cacheKey = q.toLowerCase();
        const cachedAi = aiDiscoverCache.get(cacheKey);
        if (cachedAi && cachedAi.expiresAt > Date.now()) {
          return json(cachedAi.data);
        }
        const who = clientIp(req.headers);
        if (
          process.env.AGENT_RESEARCH_ENABLED === 'true' &&
          data.isLive() &&
          (await hasResearchWorkerHeartbeat().catch(() => false))
        ) {
          if (
            req.headers.get('origin') &&
            req.headers.get('origin') !== (process.env.APP_ORIGIN || req.nextUrl.origin)
          )
            return json({ error: 'Cross-origin request rejected.' }, 403);
          return json(
            await requestAgentResearch(
              q,
              async () =>
                !process.env.REDIS_URL ||
                !(await limited(`agent-enqueue:${who}`, 6).catch(() => true)),
            ),
          );
        }
        if (process.env.REDIS_URL) {
          if (await limited(`ai-discover:${who}`, 8).catch(() => false))
            return json({
              provider: 'gemini',
              available: true,
              query: q,
              candidates: [],
              sources: [],
              reason: 'limited',
            });
        }
        // Only signed-in users trigger paid Firecrawl scraping from GET ai-discover;
        // anonymous callers receive Gemini/cached suggestions while live store search
        // runs through rate-limited POST /api/v1/discovery.
        const [found, live] = await Promise.all([
          discoverWithGemini(q),
          user ? flipkartSearch(q).catch(() => []) : Promise.resolve([]),
        ]);
        let payload: Record<string, unknown> = found;
        // Web results are worth showing with or without Gemini (signed-in callers only for paid web search).
        if (user && found.reason !== 'limited') {
          let extra = live;
          if (!found.candidates.length && !live.length)
            extra = (
              await firecrawlProductSearch(q).catch(() => ({ candidates: [], reason: 'error' }))
            ).candidates;
          if (extra.length) {
            const seen = new Set(extra.map((c) => c.url));
            payload = {
              ...found,
              available: true,
              candidates: [...extra, ...found.candidates.filter((c) => !seen.has(c.url))].slice(
                0,
                8,
              ),
              reason: undefined,
              via: 'web-search',
            };
          }
        }
        if (
          payload.reason !== 'limited' &&
          payload.reason !== 'timeout' &&
          payload.reason !== 'error'
        ) {
          if (aiDiscoverCache.size >= 128) {
            const oldest = aiDiscoverCache.keys().next().value;
            if (oldest) aiDiscoverCache.delete(oldest);
          }
          aiDiscoverCache.set(cacheKey, { data: payload, expiresAt: Date.now() + 300_000 });
        }
        return json(payload);
      }
      if (path[0] === 'fx') {
        const from = z
          .string()
          .regex(/^[A-Z]{3}$/)
          .parse(req.nextUrl.searchParams.get('from'));
        const dateReq = req.nextUrl.searchParams.get('date') ?? undefined;
        const reference = await fxReference(from, 'INR', fetch, Date.now(), dateReq);
        const res = json(
          reference
            ? {
                reference,
                rate_date: reference.date,
                ...(reference.requested_date ? { requested_date: reference.requested_date } : {}),
                note: 'Indicative only. Excludes shipping, import duty and card fees.',
              }
            : { reference: null },
        );
        res.headers.set('Cache-Control', 'public, s-maxage=21600, stale-while-revalidate=86400');
        return res;
      }
      if (path[0] === 'assist') {
        const q = z.string().trim().min(1).max(2000).parse(req.nextUrl.searchParams.get('q'));
        const disambiguation = disambiguationChipsFor(q);
        const impossibleSpec = buildNearestQuery(q).impossibleSpec || null;
        if (
          process.env.AGENT_RESEARCH_ENABLED === 'true' &&
          data.isLive() &&
          (await hasResearchWorkerHeartbeat().catch(() => false))
        )
          return json({
            provider: 'gemini',
            available: false,
            original: q,
            reason: 'not_applicable',
            disambiguation,
            impossibleSpec,
          });
        if (process.env.REDIS_URL) {
          const who = clientIp(req.headers);
          if (await limited(`assist:${who}`, 20).catch(() => false))
            return json({
              provider: 'gemini',
              available: true,
              original: q,
              reason: 'limited',
              disambiguation,
              impossibleSpec,
            });
        }
        const assisted = await assistQuery(q);
        return json({ ...assisted, disambiguation, impossibleSpec });
      }
      if (path[0] === 'search' || path[0] === 'suggestions' || path[0] === 'autocomplete') {
        const query = req.nextUrl.searchParams.get('q') || '';
        const category = req.nextUrl.searchParams.get('category') || undefined;
        const brand = req.nextUrl.searchParams.get('brand') || undefined;
        const sort = req.nextUrl.searchParams.get('sort') || undefined;
        const store = req.nextUrl.searchParams.get('store') || 'all';
        const maxRaw = req.nextUrl.searchParams.get('max');
        const maxPaiseOverride =
          maxRaw === '0' ? null : maxRaw && Number(maxRaw) > 0 ? Number(maxRaw) : undefined;
        const unitRaw = req.nextUrl.searchParams.get('unit');
        const unitOverride =
          unitRaw === 'ft' ||
          unitRaw === 'in' ||
          unitRaw === 'cm' ||
          unitRaw === 'mm' ||
          unitRaw === 'm'
            ? (unitRaw as DimUnit)
            : undefined;
        const mustFit = req.nextUrl.searchParams.get('fit') === '1';
        const budgetBasis =
          req.nextUrl.searchParams.get('budgetBasis') === 'delivered' ? 'delivered' : 'item';
        const cursor = Math.max(0, Number(req.nextUrl.searchParams.get('cursor')) || 0);
        const rawLimit = Number(req.nextUrl.searchParams.get('limit'));
        const limit =
          path[0] === 'autocomplete'
            ? 8
            : Number.isFinite(rawLimit) && rawLimit > 0
              ? Math.min(48, rawLimit)
              : 24;
        const includeInternational = req.nextUrl.searchParams.get('intl') === '1';

        const publicCacheHeader = 'public, s-maxage=30, stale-while-revalidate=120';

        if (path[0] === 'autocomplete') {
          const autoRes = await autocompleteCatalogServer(query, 8);
          const res = json(autoRes);
          res.headers.set('Cache-Control', publicCacheHeader);
          return res;
        }

        const serverRes = await searchCatalogServer({
          query,
          category,
          brand,
          store,
          sort,
          maxPaiseOverride,
          unitOverride,
          mustFit,
          budgetBasis,
          cursor,
          limit,
          includeInternational,
          phoneType: phoneTypeFrom(req.nextUrl.searchParams.get('type')),
        });

        if (path[0] === 'suggestions') {
          const res = json({
            products: serverRes.products.slice(0, 24),
            total: serverRes.total,
            mode: serverRes.mode,
            timingMs: serverRes.timingMs,
          });
          res.headers.set('Cache-Control', publicCacheHeader);
          return res;
        }

        const res = json(serverRes);
        res.headers.set('Cache-Control', publicCacheHeader);
        return res;
      }
      if (path[0] === 'retailers') {
        const res = json({
          retailers: retailerCapabilitySummary(
            data.dataMode() === 'live' ? await openShops().catch(() => undefined) : undefined,
          ),
          registeredAdapters: listRegisteredAdapters(),
          adapterTelemetry: getAdapterMetricsSummary(),
          mode: data.dataMode(),
        });
        res.headers.set('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
        return res;
      }
      if (path[0] === 'shortlists' && path[1]) {
        const shortlist = await data.getShortlist(path[1]);
        if (!shortlist) return json({ error: 'Shortlist not found.', requestId }, 404);
        const [products, offers] = await Promise.all([
          Promise.all(shortlist.productIds.map((pid) => data.findProduct(pid))).then((rows) =>
            rows.filter((r): r is NonNullable<typeof r> => Boolean(r)),
          ),
          Promise.all(shortlist.productIds.map((pid) => data.offers(pid))).then((rows) =>
            rows.flat(),
          ),
        ]);
        const res = json({ shortlist, products, offers, mode: data.dataMode() });
        res.headers.set('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
        return res;
      }
      if (path[0] === 'compatibility') {
        const pid = z
          .string()
          .trim()
          .min(1)
          .max(100)
          .parse(req.nextUrl.searchParams.get('productId'));
        const target = await data.findProduct(pid);
        if (!target) return json({ error: 'Product not found.', requestId }, 404);
        const candRes = await searchCatalogServer({
          query: target.name,
          category: 'accessories',
          limit: 48,
        });
        const matches = findCompatibleAccessories(target, candRes.products, 8);
        const matchedIds = new Set(matches.map((m) => m.product.id));
        const res = json({
          productId: target.id,
          matches: matches.map((m) => ({
            ...m,
            offers: candRes.offers.filter(
              (o) => matchedIds.has(o.productId) && o.productId === m.product.id,
            ),
          })),
        });
        res.headers.set('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
        return res;
      }
      if (path[0] === 'products') {
        if (!path[1]) {
          const rawIds = req.nextUrl.searchParams.get('ids') || '';
          const ids = [
            ...new Set(
              rawIds
                .split(',')
                .map((s) => s.trim())
                .filter((s) => /^[a-zA-Z0-9_-]{1,100}$/.test(s)),
            ),
          ].slice(0, 50);
          if (!ids.length) {
            return json({ products: [], offers: [], mode: data.dataMode() });
          }
          const [foundProducts, foundOffers] = await Promise.all([
            Promise.all(ids.map((pid) => data.findProduct(pid))).then((rows) =>
              rows.filter((r): r is NonNullable<typeof r> => Boolean(r)),
            ),
            Promise.all(ids.map((pid) => data.offers(pid))).then((rows) => rows.flat()),
          ]);
          return json({
            products: foundProducts,
            offers: foundOffers,
            mode: data.dataMode(),
          });
        }
        const product = await data.findProduct(path[1]);
        if (!product) return json({ error: 'Product not found.', requestId }, 404);
        const [offers, history] = await Promise.all([
          data.offers(product.id),
          data.history(
            product.id,
            Math.min(365, Math.max(1, Number(req.nextUrl.searchParams.get('days')) || 30)),
          ),
        ]);
        return json({
          product,
          offers,
          history,
          mode: data.dataMode(),
        });
      }
      if (path[0] === 'admin') {
        if (data.isLive() && !(await isAdmin()))
          return json({ error: 'Operator access requires an approved account with MFA.' }, 403);
        const summary = await data.admin();
        return json({ ...summary, adapterTelemetry: getAdapterMetricsSummary() });
      }
      if (path[0] === 'export') {
        if (!user) return json({ error: 'Start a demo session first.', requestId }, 401);
        return json({ user, ...(await data.personal(user.id)) });
      }
    }
    if (req.method === 'POST' && path[0] === 'session') {
      if (data.isLive()) return json({ error: 'Use verified email or Google sign-in.' }, 400);
      const body = z.object({ name: z.string().trim().min(1).max(60) }).parse(await req.json());
      const result = data.createSession(body.name);
      const res = json({ user: result.user });
      res.cookies.set('atlas_session', result.token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: req.nextUrl.protocol === 'https:',
        path: '/',
        maxAge: 30 * 86400,
      });
      return res;
    }
    if (req.method === 'DELETE' && path[0] === 'session') {
      if (data.isLive()) await (await authClient()).auth.signOut();
      else if (token) data.logout(token);
      const res = json({ ok: true });
      res.cookies.delete('atlas_session');
      return res;
    }
    if (req.method === 'POST' && path[0] === 'imports') {
      const body = z.object({ url: z.string().max(2000) }).parse(await req.json());
      const parsed = parseRetailUrl(body.url);
      if (data.isLive()) {
        if (!user) return json({ error: 'Sign in to import a live product.' }, 401);
        const cached = await reusableListing(body.url);
        if (cached) return json({ status: 'complete', ...cached }, 200);
        const result = await importScraped(
          await fetchProductWithBudget(body.url),
          `import-${randomUUID()}`,
        );
        return json({ status: result.quarantined ? 'review' : 'complete', ...result }, 201);
      }
      return json(
        {
          status: 'source_not_connected',
          ...parsed,
          message:
            'The link is valid. Live resolution needs an authorized source connection. Search the synthetic catalog to explore the demo.',
        },
        422,
      );
    }
    if (req.method === 'POST' && path[0] === 'collect-assist' && data.isLive()) {
      // Firecrawl fetch on behalf of a key-less worker, only for a job running right now;
      // the shared daily credit budget still applies.
      const b = z
        .object({ jobId: z.string().min(8).max(100), assistToken: z.string().uuid() })
        .parse(await req.json());
      const product = await assistCollection(b.jobId, b.assistToken);
      return json({ product });
    }
    if (req.method === 'POST' && path[0] === 'discovery' && data.isLive()) {
      const body = z
        .object({
          query: z.string().trim().min(2).max(2000),
          store: z.enum(['all', ...STORE_NAMES]).default('all'),
          searchMore: z.boolean().default(false),
          nearest: z.boolean().default(false),
          exact: z.boolean().default(false),
        })
        .parse(await req.json());
      const key = user?.id || clientIp(req.headers);
      const isDirectUrl = /^https?:\/\//i.test(body.query);
      const result = await discoverProducts(body.query, body.store, {
        searchMore: Boolean(user) && body.searchMore,
        nearest: body.nearest,
        exact: body.exact,
        ...(user ? {} : { maxPaidCredits: 0 }),
        // A paid web search for the shops without a readable page has an allowance for the day.
        pay: (credits) => mayPay(key, credits),
        beforeNetwork: async () => {
          // One hall shares one address, so a show day opens this door wider via env.
          if (await limited(`discovery-fetch:${key}`, setting('ATLAS_SEARCHES_PER_MINUTE', 5, 240)))
            throw new ScrapeError(
              'rate_limited',
              'Fresh discovery is busy. Saved catalog results remain available; try again in a minute.',
            );
          if (!user && isDirectUrl && (await limited(`discovery-url:${key}`, 2)))
            throw new ScrapeError(
              'rate_limited',
              'Too many direct link checks from this connection. Wait a minute or sign in.',
            );
        },
      });
      return json(result, result?.state === 'pending' ? 202 : 200);
    }
    if (path[0] === 'admin' && req.method === 'POST') {
      const configured = process.env.ADMIN_TOKEN;
      const provided = req.headers.get('x-admin-token') || '';
      if (
        data.isLive()
          ? !(await isAdmin())
          : !configured ||
            provided.length !== configured.length ||
            !timingSafeEqual(Buffer.from(provided), Buffer.from(configured))
      )
        return json({ error: 'Operator actions require the server ADMIN_TOKEN.', requestId }, 403);
      if (path[1] === 'anomaly' && data.isLive()) {
        const b = z
          .object({
            id: z.string().max(100),
            accept: z.boolean(),
            reason: z.string().min(5).max(300),
          })
          .parse(await req.json());
        await reviewAnomaly(b.id, b.accept, user!.id, b.reason);
        return json({ ok: true });
      }
      if (path[1] === 'retry' && data.isLive()) {
        const b = z
          .object({ id: z.string().max(100), reason: z.string().min(5).max(300) })
          .parse(await req.json());
        await retryJob(b.id, user!.id, b.reason);
        return json({ ok: true });
      }
      if (path[1] === 'telegram' && data.isLive()) {
        const b = z
          .object({
            id: z.string().uuid(),
            decision: z.enum(['retry', 'dismiss']),
            reason: z.string().trim().min(5).max(300),
            duplicateRiskAccepted: z.boolean().optional(),
          })
          .parse(await req.json());
        if (b.decision === 'retry' && !b.duplicateRiskAccepted)
          return json(
            {
              error:
                'Confirm that you checked the chat and accept the risk of a duplicate message.',
            },
            400,
          );
        await reviewTelegramDelivery(b.id, b.decision, user!.id, b.reason);
        return json({ ok: true });
      }
      if (path[1] === 'discord' && data.isLive()) {
        const b = z
          .object({
            id: z.string().uuid(),
            decision: z.enum(['retry', 'dismiss']),
            reason: z.string().trim().min(3).max(300).optional(),
          })
          .parse(await req.json());
        await reviewDiscordDelivery(
          b.id,
          b.decision,
          user!.id,
          b.reason ?? 'Operator console action',
        );
        return json({ ok: true });
      }
      if (path[1] === 'match' && data.isLive()) {
        const b = z
          .object({
            listingId: z.string().max(100),
            productId: z.string().max(100),
            reason: z.string().min(5).max(300),
          })
          .parse(await req.json());
        await reviewMatch(b.listingId, b.productId, user!.id, b.reason);
        return json({ ok: true });
      }
      if (path[1] === 'collect') {
        const res = await data.collect();
        invalidateSearchCache();
        return json(res);
      }
      if (path[1] === 'provider') {
        const b = z
          .object({
            store: z.enum(STORE_NAMES),
            paused: z.boolean(),
            reason: z.string().min(3).max(300),
          })
          .parse(await req.json());
        await data.pauseProvider(b.store, b.paused, 'operator', b.reason);
        return json({ ok: true });
      }
    }
    if (path[0] === 'auth' && req.method === 'POST' && data.isLive()) {
      const body = z
        .object({
          provider: z.enum(['email', 'google']),
          email: z.email().max(254).optional(),
          next: z.string().max(2000).optional(),
        })
        .parse(await req.json());
      const client = await authClient();
      const origin = process.env.APP_ORIGIN || req.nextUrl.origin;
      const redirectTo = `${origin}/auth/callback?next=${encodeURIComponent(safeReturn(body.next || null))}`;
      if (body.provider === 'email') {
        if (!body.email) return json({ error: 'Enter an email address.' }, 400);
        const { error } = await client.auth.signInWithOtp({
          email: body.email,
          options: { emailRedirectTo: redirectTo },
        });
        return error
          ? json(
              { error: 'Could not send the sign-in link. Check Supabase email configuration.' },
              400,
            )
          : json({ ok: true });
      }
      const { data: result, error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo },
      });
      return error
        ? json({ error: 'Google sign-in is not enabled in Supabase.' }, 400)
        : json({ url: result.url });
    }
    if (path[0] === 'unsubscribe' && req.method === 'POST' && data.isLive()) {
      const body = z.object({ token: z.string().max(300) }).parse(await req.json());
      const id = verifyUnsubscribe(body.token);
      if (!id) return json({ error: 'This unsubscribe link is invalid or expired.' }, 400);
      await postgres().query('UPDATE atlas.users SET email_enabled=false WHERE id=$1', [id]);
      return json({ ok: true });
    }
    if (path[0] === 'shortlists' && req.method === 'POST') {
      const b = z
        .object({
          title: z.string().trim().min(1).max(120),
          query: z.string().trim().max(300).optional(),
          productIds: z.array(z.string().trim().min(1).max(100)).min(1).max(12),
        })
        .parse(await req.json());
      const shortlist = await data.createShortlist({
        title: b.title,
        query: b.query,
        productIds: b.productIds,
        userId: user?.id ?? null,
      });
      return json({ id: shortlist.id, url: `/s/${shortlist.id}`, shortlist }, 201);
    }
    if (path[0] === 'visual-search' && req.method === 'POST') {
      const b = z
        .object({
          filename: z.string().trim().max(200).optional(),
          imageBase64: z.string().max(4_000_000).optional(),
          hint: z.string().trim().max(200).optional(),
          category: z.string().trim().max(60).optional(),
        })
        .parse(await req.json());
      const rawBytes = b.imageBase64
        ? Buffer.from(b.imageBase64.replace(/^data:[^;]+;base64,/, ''), 'base64')
        : new Uint8Array();
      const sig = extractImageSignature(rawBytes, b.filename || '');
      const queryText = [b.hint, ...sig.filenameTokens].filter(Boolean).join(' ').trim();
      const candRes = await searchCatalogServer({
        query: queryText,
        category: b.category || undefined,
        limit: 48,
      });
      const matches = rankVisualMatches(
        candRes.products,
        {
          dominantColor: sig.dominantColor,
          rgb: sig.rgb,
          filenameTokens: sig.filenameTokens,
          hint: b.hint,
          category:
            (b.category as Parameters<typeof rankVisualMatches>[1]['category']) || undefined,
        },
        12,
      );
      const matchedIds = new Set(matches.map((m) => m.product.id));
      return json({
        signature: {
          dominantColor: sig.dominantColor,
          aspect: sig.aspect,
          filenameTokens: sig.filenameTokens,
        },
        matches,
        offers: candRes.offers.filter((o) => matchedIds.has(o.productId)),
        mode: candRes.mode,
      });
    }
    if (path[0] === 'basket-optimize' && req.method === 'POST') {
      const b = z
        .object({
          items: z
            .array(
              z.object({
                productId: z.string().trim().min(1).max(100),
                qty: z.number().int().min(1).max(20).default(1),
              }),
            )
            .min(1)
            .max(12),
        })
        .parse(await req.json());
      const [products, offers] = await Promise.all([
        Promise.all(b.items.map((i) => data.findProduct(i.productId))).then((rows) =>
          rows.filter((r): r is NonNullable<typeof r> => Boolean(r)),
        ),
        Promise.all(b.items.map((i) => data.offers(i.productId))).then((rows) => rows.flat()),
      ]);
      const plan = optimizeBasket(b.items, products, offers);
      return json({ ...plan, mode: data.dataMode() });
    }
    if (!user)
      return json(
        {
          error: data.isLive()
            ? 'Sign in to save products, connect alerts, and manage targets.'
            : 'Start a demo session to save products and targets.',
          requestId,
        },
        401,
      );
    if (path[0] === 'telegram' && data.isLive()) {
      if (req.method === 'GET') return json(await telegramStatus(user.id));
      if (req.method === 'POST' && req.nextUrl.searchParams.get('test') === '1') {
        if (await limited(`telegram-test:${user.id}`, 3).catch(() => false))
          return json({ ok: false, reason: 'rate_limited' }, 429);
        return json(await sendTelegramTest(user.id));
      }
      if (req.method === 'POST') {
        if (!(await telegramStatus(user.id)).configured)
          return json(
            {
              error:
                'Telegram is awaiting bot setup. Try again once the operator has configured it.',
            },
            503,
          );
        return json(await createTelegramLink(user.id));
      }
      if (req.method === 'DELETE') {
        await disconnectTelegram(user.id);
        return json({ ok: true });
      }
    }
    if (path[0] === 'discord' && data.isLive()) {
      if (req.method === 'GET') return json(await discordStatus(user.id));
      if (req.method === 'POST' && req.nextUrl.searchParams.get('test') === '1') {
        if (await limited(`discord-test:${user.id}`, 3).catch(() => false))
          return json({ ok: false, reason: 'rate_limited' }, 429);
        return json(await sendDiscordTest(user.id));
      }
      if (
        req.method === 'PUT' ||
        (req.method === 'POST' && req.nextUrl.searchParams.get('connect') === '1')
      ) {
        if (await limited(`discord-connect:${user.id}`, 5).catch(() => false))
          return json({ ok: false, reason: 'rate_limited' }, 429);
        const b = z.object({ url: z.string().trim().max(300) }).parse(await req.json());
        const result = await connectDiscord(user.id, b.url);
        if (result.ok) {
          try {
            await deliverDiscord();
          } catch {
            console.error('Initial Discord delivery failed');
          }
        }
        return json(result, result.ok ? 200 : 400);
      }
      if (req.method === 'DELETE') {
        await disconnectDiscord(user.id);
        return json({ ok: true });
      }
    }
    if (path[0] === 'mfa' && req.method === 'POST' && data.isLive()) {
      const b = z
        .object({
          action: z.enum(['enroll', 'verify']),
          factorId: z.string().uuid().optional(),
          code: z
            .string()
            .regex(/^\d{6}$/)
            .optional(),
        })
        .parse(await req.json());
      const client = await authClient();
      if (b.action === 'enroll') {
        const factors = await client.auth.mfa.listFactors();
        const verified = factors.data?.totp.find((f) => f.status === 'verified');
        if (verified) return json({ id: verified.id, qr: null });
        const { data: factor, error } = await client.auth.mfa.enroll({
          factorType: 'totp',
          friendlyName: 'Price Atlas operator',
        });
        if (error || !factor)
          return json(
            { error: 'Could not enroll an authenticator. Check existing factors in Supabase.' },
            400,
          );
        return json({
          id: factor.id,
          qr: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(factor.totp.qr_code),
        });
      }
      if (!b.factorId || !b.code)
        return json({ error: 'Enter your six-digit authenticator code.' }, 400);
      const { data: challenge, error: challengeError } = await client.auth.mfa.challenge({
        factorId: b.factorId,
      });
      if (challengeError || !challenge)
        return json({ error: 'Authenticator challenge failed.' }, 400);
      const { error } = await client.auth.mfa.verify({
        factorId: b.factorId,
        challengeId: challenge.id,
        code: b.code,
      });
      return error ? json({ error: 'The code was invalid or expired.' }, 400) : json({ ok: true });
    }
    if (path[0] === 'observations') {
      const threeDaysAgo = Date.now() - 3 * 86400000;
      if (data.isLive()) {
        const rows = (
          await postgres().query(
            `SELECT to_char(to_timestamp(observed_at / 1000) AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day,
                    COUNT(*)::int AS observations,
                    COUNT(DISTINCT product_id)::int AS products,
                    COUNT(DISTINCT data->>'store')::int AS stores
             FROM atlas.observations
             WHERE observed_at >= $1
             GROUP BY 1
             ORDER BY 1 DESC`,
            [threeDaysAgo],
          )
        ).rows;
        return json({ ok: true, days: rows });
      }
      return json({ ok: true, days: [] });
    }
    if (path[0] === 'watches') {
      if (req.method === 'POST') {
        const b = z
          .object({
            productId: z.string().max(100),
            collection: z.string().trim().min(1).max(60).optional(),
          })
          .parse(await req.json());
        await data.saveWatch(user.id, b.productId, b.collection);
        return json({ ok: true });
      }
      if (req.method === 'DELETE') {
        await data.removeWatch(user.id, path[1]);
        return json({ ok: true });
      }
    }
    if (path[0] === 'rules') {
      if (req.method === 'POST' || req.method === 'PATCH') {
        const pinnedAt = Date.now();
        const rule = await data.saveRule(user.id, ruleSchema.parse(await req.json()), false);
        // Pinning checks the store live, so an alert (or a "now watching" note) arrives in
        // seconds instead of after the hourly schedule. Bounded per user.
        if (
          data.isLive() &&
          rule.enabled &&
          !(await limited(`pin-check:${user.id}`, 6).catch(() => false))
        ) {
          const check = await livePinCheck(user.id, rule, pinnedAt).catch(() => null);
          if (check) return json({ rule, check }, 201);
        }
        try {
          await data.dispatch();
          await deliverTelegram().catch(() => 0);
          await deliverDiscord().catch(() => 0);
        } catch {
          console.error('In-app alert dispatch failed', { requestId });
        }
        return json({ rule }, 201);
      }
      if (req.method === 'DELETE') {
        await data.deleteRule(user.id, path[1]);
        return json({ ok: true });
      }
    }
    if (path[0] === 'saved-searches') {
      if (req.method === 'GET') {
        return json({ savedSearches: await data.savedSearches(user.id) });
      }
      if (req.method === 'POST') {
        const b = z
          .object({
            query: z.string().trim().min(1).max(300),
            maxPaise: z.number().int().positive().max(10_000_000_000).nullable().optional(),
            constraints: z.record(z.string(), z.unknown()).optional(),
          })
          .parse(await req.json());
        const saved = await data.saveSavedSearch(user.id, b);
        return json({ savedSearch: saved }, 201);
      }
      if (req.method === 'DELETE' && path[1]) {
        await data.deleteSavedSearch(user.id, path[1]);
        return json({ ok: true });
      }
    }
    if (path[0] === 'preferences' && req.method === 'PATCH') {
      const b = z
        .object({ enabled: z.boolean(), emailEnabled: z.boolean().optional() })
        .parse(await req.json());
      if (data.isLive() && b.emailEnabled && !emailDeliveryEnabled())
        return json(
          { error: 'Email alerts are unavailable. Connect Telegram or use in-app alerts.' },
          400,
        );
      await data.preferences(user.id, b.enabled, b.emailEnabled);
      return json({ ok: true });
    }
    if (path[0] === 'account' && req.method === 'DELETE') {
      await data.deleteAccount(user.id);
      if (data.isLive()) await (await authClient()).auth.signOut();
      const res = json({ ok: true });
      res.cookies.delete('atlas_session');
      return res;
    }
    if (path[0] === 'reports' && req.method === 'POST') {
      const b = z
        .object({ productId: z.string().max(100), reason: z.string().trim().min(5).max(1000) })
        .parse(await req.json());
      return json({ reference: await data.report(user.id, b.productId, b.reason) }, 201);
    }
    return json({ error: 'Endpoint not found.', requestId }, 404);
  } catch (error) {
    if (error instanceof ScrapeError)
      return json(
        { error: error.message, code: error.code, requestId },
        error.code === 'invalid_query'
          ? 400
          : ['rate_limited', 'daily_budget', 'monthly_budget'].includes(error.code)
            ? 429
            : 502,
      );
    if (error instanceof z.ZodError)
      return json({ error: error.issues[0]?.message || 'Invalid input.', requestId }, 400);
    return json(
      {
        error: data.isLive()
          ? 'The operation could not be completed. Check configuration or contact support with this request ID.'
          : error instanceof Error
            ? error.message
            : 'Request failed.',
        requestId,
      },
      400,
    );
  }
}
export { handler as GET, handler as POST, handler as PATCH, handler as DELETE, handler as PUT };
