import {
  dataMode,
  findProduct,
  getShortlist,
  history,
  offers,
  recordedAt,
} from '@database/runtime';
import { heroTags, publicHomeSnapshot, shopCount } from '@/lib/public-data';
import { searchCatalogServer, versionsOf } from '../../../../packages/database/hybrid-search';
import { familyMembers } from '../../../../packages/database/story';
import { familyListings } from '../../../../packages/domain/model-family';
import Atlas from '@/components/atlas';
import { notFound, redirect } from 'next/navigation';
import { catalogCard } from '../../../../packages/domain/catalog-card';
import type { DimUnit } from '../../../../packages/domain/dimensions';
import { maxPaiseFromUrl } from '../../../../packages/domain/budget-param';
import { phoneTypeFrom } from '../../../../packages/domain/ranking';
import { retailerComparisonQuery } from '../../../../packages/domain/retailer-comparison';
import { knownPrice } from '../../../../packages/domain/query-intent';
import { kindOf, relatedTo } from '../../../../packages/domain/related';
import { modelKey, modelQuestion, variantGroups } from '../../../../packages/domain/variants';
export const dynamic = 'force-dynamic';

function firstParam(val: string | string[] | undefined): string {
  return Array.isArray(val) ? val[0] || '' : val || '';
}

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ path?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ path = [] }, sp] = await Promise.all([params, searchParams]);
  const source = { mode: dataMode(), recordedAt: recordedAt() };

  if (path[0] === 'p') {
    const product = await findProduct(path[1]);
    if (!product) notFound();
    const model = modelKey(product) ? modelQuestion(product) : '';
    // The other versions and what else there is are extras: the page never waits for a failure.
    const none = { products: [], offers: [] };
    const [observations, productOffers, found, versions, members] = await Promise.all([
      history(product.id, 90),
      offers(product.id),
      searchCatalogServer({
        query: retailerComparisonQuery(product),
        category: product.category,
        limit: 24,
      }),
      versionsOf(product).catch(() => none),
      source.mode === 'demo'
        ? []
        : Promise.all(
            familyMembers(product)
              .slice(0, 16)
              .map(async (id) => ({ product: await findProduct(id), offers: await offers(id) })),
          ),
    ]);
    const seen = new Set(found.products.map((p) => p.id));
    const added = members.filter((m) => m.product && !seen.has(m.product.id));
    const related = {
      products: [...found.products, ...added.map((m) => m.product!)],
      offers: [...found.offers, ...added.flatMap((m) => m.offers)],
    };
    // The cheapest listing of the same model at each other store brings its own history along.
    const family = familyListings(
      product,
      [product, ...related.products],
      [...productOffers, ...related.offers.filter((o) => o.productId !== product.id)],
    );
    const paise = knownPrice(product.id, productOffers)?.paise ?? null;
    const [siblings, others] = await Promise.all([
      Promise.all(
        (family?.stores ?? [])
          .filter((l) => l.product.id !== product.id)
          .slice(0, 3)
          .map((l) => history(l.product.id, 90)),
      ),
      searchCatalogServer({
        query: kindOf(product),
        category: product.category,
        limit: 48,
        // From the top down to it: the neighbours in price, not the cheapest of the shop.
        ...(paise ? { maxPaiseOverride: Math.round(paise * 1.5), sort: 'price-desc' } : {}),
      }).catch(() => none),
    ]);
    const all = {
      products: [...related.products, ...versions.products],
      offers: [
        ...productOffers,
        ...[...related.offers, ...versions.offers].filter((o) => o.productId !== product.id),
      ],
    };
    return (
      <Atlas
        route={path}
        {...source}
        initialSiblings={siblings.flat()}
        initialVariants={variantGroups(product, all.products, all.offers)}
        initialRelated={relatedTo(product, paise, others.products, others.offers)}
        modelQuestion={model}
        initialProducts={[product, ...related.products.filter((p) => p.id !== product.id)]}
        initialOffers={[
          ...productOffers,
          ...related.offers.filter((offer) => offer.productId !== product.id),
        ]}
        initialHistory={observations}
      />
    );
  }

  if (path[0] === 's') {
    const shortlist = await getShortlist(path[1]);
    if (!shortlist) notFound();
    const [products, slOffers] = await Promise.all([
      Promise.all(shortlist.productIds.map((pid) => findProduct(pid))).then((rows) =>
        rows.filter((r): r is NonNullable<typeof r> => Boolean(r)),
      ),
      Promise.all(shortlist.productIds.map((pid) => offers(pid))).then((rows) => rows.flat()),
    ]);
    return (
      <Atlas
        route={path}
        {...source}
        initialProducts={products}
        initialOffers={slOffers}
        initialHistory={[]}
        initialShortlist={shortlist}
      />
    );
  }

  if (path[0] === 'search' || path[0] === 'category') {
    const q = firstParam(sp.q);
    const category = path[0] === 'category' ? path[1] : firstParam(sp.category) || undefined;
    const brand = firstParam(sp.brand) || undefined;
    const store = firstParam(sp.store) || 'all';
    const sort = firstParam(sp.sort) || undefined;
    const maxPaiseOverride = maxPaiseFromUrl(firstParam(sp.max));
    const unitRaw = firstParam(sp.unit);
    const unitOverride =
      unitRaw === 'ft' ||
      unitRaw === 'in' ||
      unitRaw === 'cm' ||
      unitRaw === 'mm' ||
      unitRaw === 'm'
        ? (unitRaw as DimUnit)
        : undefined;
    const mustFit = firstParam(sp.fit) === '1';
    const budgetBasis = firstParam(sp.budgetBasis) === 'delivered' ? 'delivered' : 'item';
    const pageNum = Math.max(1, Math.floor(Number(firstParam(sp.page)) || 1));
    const cursor = Math.max(0, Number(firstParam(sp.cursor)) || (pageNum - 1) * 24);
    const includeInternational = firstParam(sp.intl) === '1';

    const saved = searchCatalogServer({
      query: q,
      category,
      brand,
      store,
      sort,
      maxPaiseOverride,
      unitOverride,
      mustFit,
      budgetBasis,
      cursor,
      limit: 24,
      includeInternational,
      phoneType: phoneTypeFrom(firstParam(sp.type)),
    }).catch((error) => {
      console.error(JSON.stringify({ event: 'saved_search_failed', code: error?.code || error?.name }));
      return null;
    });
    // Saved things come with the page when they are quick. When the database is busy the page opens
    // without them, the shops are asked at once, and the browser fetches the saved ones itself.
    const searchRes = await Promise.race([
      saved,
      new Promise<null>((done) => setTimeout(() => done(null), 4000)),
    ]);
    return (
      <Atlas
        route={path}
        {...source}
        initialProducts={searchRes?.products ?? []}
        initialOffers={searchRes?.offers ?? []}
        initialHistory={[]}
        initialSearch={searchRes}
      />
    );
  }

  if (path[0] === 'compare') {
    const rawItems = firstParam(sp.items)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 4);
    if (rawItems.length) {
      const [cmpProducts, cmpOffers] = await Promise.all([
        Promise.all(rawItems.map((pid) => findProduct(pid))).then((rows) =>
          rows.filter((r): r is NonNullable<typeof r> => Boolean(r)),
        ),
        Promise.all(rawItems.map((pid) => offers(pid))).then((rows) => rows.flat()),
      ]);
      return (
        <Atlas
          route={path}
          {...source}
          initialProducts={cmpProducts}
          initialOffers={cmpOffers}
          initialHistory={[]}
        />
      );
    }
  }

  if (!path.length && firstParam(sp.q)) redirect(`/search?q=${encodeURIComponent(firstParam(sp.q))}`);
  const [snapshot, tags, shops] = await Promise.all([
    publicHomeSnapshot(),
    path.length ? [] : heroTags().catch(() => []),
    path.length ? 0 : shopCount(),
  ]);
  return (
    <Atlas
      route={path}
      {...source}
      initialProducts={path.length === 0 ? snapshot.products.map(catalogCard) : snapshot.products}
      initialOffers={snapshot.offers}
      initialHistory={[]}
      initialCategoryCounts={snapshot.categoryCounts}
      heroTags={tags}
      shopCount={shops}
    />
  );
}
