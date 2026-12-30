'use client';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Bell, Bookmark, Check, Pause, Play, Plus, X } from 'lucide-react';
import {
  eligible,
  money,
  shownOffers,
  total,
  type Offer,
  type Product,
  type Rule,
  type Store,
} from '@domain/index';
import { alertStores, dedupeOffers, matchingRule } from '../../../packages/domain/offer-rules';
import { deliveryBreakEven } from '../../../packages/domain/break-even';
import { shortName, variantFacts } from '../../../packages/domain/display-name';
import { historyEvidence } from '../../../packages/domain/evidence';
import { landedCost } from '../../../packages/domain/landed-cost';
import { familyListings } from '../../../packages/domain/model-family';
import { priceInsight } from '../../../packages/domain/price-insight';
import { knownPrice } from '../../../packages/domain/query-intent';
import { otherRetailerListings } from '../../../packages/domain/retailer-comparison';
import { retailers, retailerSearchUrl } from '../../../packages/domain/retailers';
import { publicSpecs } from '../../../packages/domain/specs';
import { storeStatuses } from '../../../packages/domain/store-status';
import { backtestTarget, suggestTarget } from '../../../packages/domain/target-backtest';
import { previewTarget } from '../../../packages/domain/target-status';
import { unitPrice } from '../../../packages/domain/unit-price';
import type { LookupSource } from '../../../packages/domain/retailer-outcomes';
import { PriceMap, backtestWords, linesFrom, priceStep, shortDate } from './price-map';
import { Stage } from './objects';
import { ProductArt } from './product-art';
import { AlsoLookedAt, ProductExtras } from './product-detail';
import { VariantChooser } from './variant-chooser';
import type { Related } from '../../../packages/domain/related';
import type { VariantGroup } from '../../../packages/domain/variants';
import { nativeMoney } from '../../../packages/providers/fx';
import { FxNote } from './fx-note';

const DAY = 86_400_000;
const HOUR = 3_600_000;
type Basis = 'item' | 'delivered';

const seenAt = (at: number, now: number) => {
  const time = new Date(at).toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
  return now - at < 36 * HOUR ? `${shortDate(at)}, ${time}` : shortDate(at);
};

export type ProductPageProps = {
  product: Product;
  products: Product[];
  offers: Offer[];
  history: Offer[];
  /** Recorded prices of other listings of the same model and memory. */
  siblings: Offer[];
  variants: VariantGroup[];
  related: Related[];
  modelQuestion: string;
  category: string;
  rules: Rule[];
  saved: boolean;
  compared: boolean;
  demo: boolean;
  offline: boolean;
  /** Live lookups of this visit, for "why is this store missing". */
  sources: LookupSource[];
  checking: boolean;
  stores: Store[];
  wantedTarget: number | null;
  wantedRule: string | null;
  onSave: () => void;
  onCompare: () => void;
  onPin: (rupees: number, store: string, basis: Basis, ruleId?: string) => Promise<boolean>;
  onToggleRule: (rule: Rule) => Promise<void>;
  onRemoveRule: (rule: Rule) => Promise<void>;
  onReport: () => void;
  notify: (message: string) => void;
};

/** What the shopper pays in the end, in one sentence with every known part. */
function PaySentence({ offer, category }: { offer: Offer; category: Product['category'] }) {
  const c = landedCost(offer, category);
  const parts = [
    c.deliveryPaise === null
      ? 'the delivery fee is shown at checkout'
      : c.deliveryPaise === 0
        ? 'delivery is free'
        : `${money(c.deliveryPaise)} delivery`,
    offer.charges > 0 ? `${money(offer.charges)} store fees` : '',
  ].filter(Boolean);
  return (
    <p className="pay" title={c.deliveryNote}>
      {c.totalPaise === null
        ? `${money(c.itemPaise)} for the item; ${parts.join(', ')}.`
        : `You pay about ${money(c.totalPaise)}: ${parts.join(', ')}.`}
      {c.gstRate ? ` GST of ${c.gstRate}% (about ${money(c.gstPaise)}) is already inside.` : ''}
    </p>
  );
}

export function ProductPage(props: ProductPageProps) {
  const { product: p, products, offers, history, siblings, rules, demo, offline, notify } = props;
  // Rounded to the hour, so the server and the browser draw the same picture.
  const now = Math.ceil(Date.now() / HOUR) * HOUR;
  const [range, setRange] = useState(90);
  const [busy, setBusy] = useState(false);

  const mine = useMemo(() => dedupeOffers(offers.filter((o) => o.productId === p.id)), [offers, p.id]);
  const domestic = mine.filter((o) => !retailers[o.store].international);
  const abroad = mine.filter((o) => retailers[o.store].international);
  const own = shownOffers(domestic);
  const odd = domestic.filter((o) => o.condition !== 'new' || !o.accepted);
  const headline = knownPrice(p.id, mine);
  const lead =
    own
      .filter((o) => headline && o.store === headline.store && o.itemPrice === headline.paise)
      .sort((a, b) => b.observedAt - a.observedAt)[0] ?? null;
  const family = useMemo(() => familyListings(p, products, offers), [p, products, offers]);
  const cheaper =
    family?.best && family.best.product.id !== p.id && headline && family.best.price.paise < headline.paise
      ? family.best
      : null;

  const recorded = useMemo(
    () =>
      history.filter(
        (o) =>
          o.productId === p.id &&
          o.currency === 'INR' &&
          !retailers[o.store].international &&
          o.accepted &&
          o.condition === 'new' &&
          o.observedAt >= now - range * DAY,
      ),
    [history, p.id, range, now],
  );
  const lines = useMemo(() => {
    const chosen = new Map(
      (family?.stores ?? [])
        .filter((s) => s.product.id !== p.id)
        .map((s) => [s.product.id, s.price.store]),
    );
    return [
      ...linesFrom(recorded),
      ...linesFrom(
        siblings.filter(
          (o) => chosen.get(o.productId) === o.store && o.observedAt >= now - range * DAY,
        ),
        false,
      ),
    ];
  }, [recorded, siblings, family, p.id, range, now]);
  const insight = priceInsight(recorded, 'item', headline?.paise ?? null, range);
  const days = recorded.length
    ? Math.max(1, Math.round((now - Math.min(...recorded.map((o) => o.observedAt))) / DAY))
    : 0;

  // The target being edited: the one the link names, or this product's first.
  const mineRules = rules.filter((r) => r.productId === p.id);
  const editing = mineRules.find((r) => r.id === props.wantedRule) ?? mineRules[0];
  const [store, setStore] = useState<string>(editing?.store ?? 'all');
  const [basis, setBasis] = useState<Basis>(editing?.basis ?? 'item');
  const [target, setTarget] = useState<number>(
    () =>
      props.wantedTarget ??
      editing?.target ??
      suggestTarget(recorded, headline?.paise ?? null) ??
      100_000,
  );
  const [typed, setTyped] = useState<string | null>(null);
  // Signing in, or a target from another device, arrives after the first paint.
  const editingKey = editing ? `${editing.id}:${editing.version}` : '';
  useEffect(() => {
    if (!editing) return;
    setStore(editing.store);
    setBasis(editing.basis);
    if (!props.wantedTarget) setTarget(editing.target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingKey]);
  const rule = matchingRule(mineRules, { productId: p.id, store, basis });
  const replay = useMemo(
    () => backtestTarget(recorded, { productId: p.id, target, basis, store: store as Rule['store'] }),
    [recorded, p.id, target, basis, store],
  );
  const words = backtestWords(replay, Math.min(range, days || range));
  const preview = previewTarget(
    { productId: p.id, target, basis, store: store as Rule['store'], operator: 'lte' },
    offers,
  );
  const watchable = alertStores(mine);
  const foreignOnly =
    Boolean(p.attributes['Source currency']) ||
    Boolean(retailers[p.attributes.Retailer as Store]?.international);

  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'That did not work. Please try again.');
    } finally {
      setBusy(false);
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    void act(() => props.onPin(target / 100, store, basis, rule?.id));
  }

  // One table: this product, then other listings of the same model and memory, by price.
  const others = (family?.listings ?? []).filter((l) => l.product.id !== p.id);
  const familyIds = new Set([p.id, ...others.map((l) => l.product.id), ...(family?.odd ?? []).map((l) => l.product.id)]);
  const versions = otherRetailerListings(p, products, offers)
    .concat(products.filter((o) => family && family.listings.length && !familyIds.has(o.id) && shortName(o.name) === shortName(p.name)))
    .filter((o, i, list) => !familyIds.has(o.id) && list.findIndex((x) => x.id === o.id) === i)
    .map((o) => ({ product: o, price: knownPrice(o.id, offers, undefined, Date.now(), true) }))
    .sort((a, b) => (a.price?.paise ?? Infinity) - (b.price?.paise ?? Infinity));
  const priced = versions.filter((v) => v.price);
  const unpriced = versions.filter((v) => !v.price);
  const rows = [
    ...own.map((o) => ({
      key: o.id,
      store: o.store,
      what: 'This product',
      paise: o.itemPrice,
      at: o.observedAt,
      fresh: eligible(o),
      stock: o.stock,
      href: demo ? null : (o.purchaseUrl ?? null),
      external: true,
      own: true,
      offer: o as Offer | null,
    })),
    ...others.map((l) => ({
      key: l.product.id,
      store: l.price.store,
      what: `Same model and memory${variantFacts(l.product).slice(2).length ? `, ${variantFacts(l.product).slice(2).join(', ')}` : ''}`,
      paise: l.price.paise,
      at: l.price.observedAt,
      fresh: l.price.fresh,
      stock: true,
      href: `/p/${l.product.slug}`,
      external: false,
      own: false,
      offer: null as Offer | null,
    })),
  ].sort((a, b) => Number(b.stock) - Number(a.stock) || a.paise - b.paise);
  const lowest = rows.find((r) => r.stock)?.paise;
  const known = new Set<string>(rows.map((r) => r.store));
  const silent = props.stores.filter((s) => !known.has(s));
  const why = storeStatuses({
    stores: silent,
    offers: mine,
    sources: props.sources,
    pending: props.checking,
  });
  const breakEven = deliveryBreakEven(domestic);
  const facts = variantFacts(p);
  // What the chooser below already says is not said twice.
  const chosen = props.variants
    .flatMap((g) => g.options.filter((o) => o.current).map((o) => o.label))
    .join(' ')
    .toLowerCase();
  const shownFacts = (facts.length ? facts : [p.brand]).filter(
    (f) => f && !chosen.includes(f.toLowerCase().replace(/ ram$/, '')),
  );
  const specs = publicSpecs(p.attributes).filter(
    ([key, value]) =>
      !/^(?:variant memory|condition|brand)$/i.test(key) && !(/^size$/i.test(key) && /^[2-5]g$/i.test(value)),
  );
  const perUnit = unitPrice(p.name, p.attributes, headline?.paise, p.category);
  const title = shortName(p.name);
  const mood = !headline?.fresh && insight.verdict !== 'thin' ? 'dated' : insight.verdict;
  const verdict = insight.raisedBeforeDrop
    ? `It rose ${insight.raisedBeforeDrop.risePercent}% to ${money(insight.raisedBeforeDrop.peak)} and is back at its usual ${money(insight.raisedBeforeDrop.usual)}. That is no discount.`
    : insight.reason;

  return (
    <article className="page-width product">
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link prefetch={false} href="/">
          Price Atlas
        </Link>
        <Link prefetch={false} href={`/category/${p.category}`}>
          {props.category}
        </Link>
        <span>{title}</span>
      </nav>

      <div className="product-top">
        <Stage className="product-picture">
          <ProductArt product={p} hero />
        </Stage>
        <div className="product-words">
          <h1>{title}</h1>
          {shownFacts.length > 0 && (
            <ul className="facts">
              {shownFacts.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          )}
          <VariantChooser
            groups={props.variants}
            ask={offline || demo ? '' : props.modelQuestion}
          />
          {headline ? (
            <>
              <p className="price-now">
                <strong>{money(headline.paise)}</strong>
                <span>
                  {headline.fresh ? 'at' : 'last seen at'} {headline.store},{' '}
                  {seenAt(headline.observedAt, now)}
                  {perUnit ? `. ${money(perUnit.paise)} per ${perUnit.per}` : ''}
                </span>
              </p>
              {lead && <PaySentence offer={lead} category={p.category} />}
              <p className={`verdict ${mood}`}>
                <b>
                  {mood === 'good'
                    ? 'In its valley.'
                    : mood === 'fair'
                      ? 'A fair price.'
                      : mood === 'high'
                        ? 'Dearer than usual.'
                        : mood === 'dated'
                          ? 'This price is dated.'
                          : 'Too few days to judge.'}
                </b>{' '}
                {mood === 'dated'
                  ? `Seen ${shortDate(headline.observedAt)}. Check it on the store before you buy.`
                  : verdict}
              </p>
            </>
          ) : p.attributes['Source price'] ? (
            <p className="price-now">
              <strong>
                {p.attributes['Source price']} {p.attributes['Source currency']}
              </strong>
              <span>at {p.attributes.Retailer}, outside India. Shipping and import duty come on top.</span>
            </p>
          ) : (
            <p className="price-now">
              <strong>No price right now</strong>
              <span>We keep this listing and look again.</span>
            </p>
          )}
          {cheaper && headline && (
            <p className="cheaper">
              <b>{money(headline.paise - cheaper.price.paise)} less</b> at {cheaper.price.store} for
              the same model and memory:{' '}
              <Link prefetch={false} href={`/p/${cheaper.product.slug}`}>
                {money(cheaper.price.paise)}, seen {shortDate(cheaper.price.observedAt)}
              </Link>
              .
            </p>
          )}
          <div className="product-actions">
            {!demo && lead?.purchaseUrl ? (
              <a className="primary" href={lead.purchaseUrl} target="_blank" rel="noopener noreferrer">
                Buy at {lead.store} <ArrowUpRight size={17} />
              </a>
            ) : !demo && p.attributes['Product URL'] ? (
              <a
                className="primary"
                href={p.attributes['Product URL']}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open at {p.attributes.Retailer || 'the store'} <ArrowUpRight size={17} />
              </a>
            ) : null}
            {!offline && p.attributes['Product URL'] && !headline?.fresh && (
              <Link
                prefetch={false}
                className="outline-button"
                href={`/search?q=${encodeURIComponent(p.attributes['Product URL'])}&verify=1`}
              >
                Check the price now
              </Link>
            )}
            <button
              type="button"
              className={`outline-button${props.saved ? ' saved' : ''}`}
              aria-pressed={props.saved}
              onClick={props.onSave}
            >
              <Bookmark size={17} /> {props.saved ? 'Saved' : 'Save'}
            </button>
            <button
              type="button"
              className="outline-button"
              aria-pressed={props.compared}
              onClick={props.onCompare}
            >
              {props.compared ? <Check size={17} /> : <Plus size={17} />} Compare
            </button>
          </div>
        </div>
      </div>

      <section className="map-panel" id="price-map" aria-labelledby="map-title">
        <header>
          <h2 id="map-title">
            {lines.length ? `Its prices since ${shortDate(now - (days || 1) * DAY)}` : 'Its prices'}
          </h2>
          {days > 30 && (
            <div className="range" role="group" aria-label="Period">
              {[30, 90].map((d) => (
                <button key={d} type="button" aria-pressed={range === d} onClick={() => setRange(d)}>
                  {d === 30 ? '30 days' : 'All'}
                </button>
              ))}
            </div>
          )}
        </header>
        <div className="map-body">
          {lines.length ? (
            <PriceMap lines={lines} target={foreignOnly ? null : target} onTarget={setTarget} backtest={replay} now={now} />
          ) : (
            <p className="map-empty">
              No recorded prices yet. The first check draws the first point, and we never invent the
              days before it.
            </p>
          )}
          {!foreignOnly && (
            <form className="ask-price" onSubmit={submit}>
              <label htmlFor="target-rupees">Tell me when it costs</label>
              <div className="ask-money">
                <span aria-hidden="true">₹</span>
                <input
                  id="target-rupees"
                  inputMode="numeric"
                  autoComplete="off"
                  value={typed ?? (target / 100).toLocaleString('en-IN')}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/[^\d]/g, '').slice(0, 9);
                    setTyped(digits ? Number(digits).toLocaleString('en-IN') : '');
                    if (Number(digits) >= 1) setTarget(Number(digits) * 100);
                  }}
                  onBlur={() => setTyped(null)}
                  onKeyDown={(e) => {
                    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                    e.preventDefault();
                    const by = priceStep(target) * (e.key === 'ArrowUp' ? 1 : -1);
                    setTyped(null);
                    setTarget(Math.max(100, target + by));
                  }}
                />
                <span>or less</span>
              </div>
              <div className="ask-scope">
                <select
                  aria-label="Store to watch"
                  value={store}
                  onChange={(e) => setStore(e.target.value)}
                >
                  <option value="all">at any store</option>
                  {[...new Set([...watchable, ...(store === 'all' ? [] : [store])])].map((s) => (
                    <option key={s} value={s}>
                      only at {s}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Which price to watch"
                  value={basis}
                  onChange={(e) => setBasis(e.target.value as Basis)}
                >
                  <option value="item">price of the item</option>
                  <option value="delivered">price with delivery</option>
                </select>
              </div>
              <dl className="ask-facts">
                <div>
                  <dt>{replay.alerts.length}</dt>
                  <dd>
                    {replay.checks
                      ? `${words.count === 1 ? 'message' : 'messages'} it would have sent${words.count ? `, ${words.line}` : ` in ${Math.min(range, days || range)} days`}`
                      : 'No recorded prices to replay yet.'}
                  </dd>
                </div>
                <div className={`now-${preview.code}`}>
                  <dt>Now</dt>
                  <dd>
                    {preview.headline} {preview.detail}
                  </dd>
                </div>
              </dl>
              <button className="primary" disabled={busy || target < 100}>
                <Bell size={17} /> {rule ? 'Change my price' : 'Tell me'}
              </button>
              {mineRules.length > 0 && (
                <ul className="my-rules" aria-label="Your prices for this product">
                  {mineRules.map((r) => (
                    <li key={r.id}>
                      <span>
                        {money(r.target)} {r.store === 'all' ? 'at any store' : `at ${r.store}`}
                        {r.basis === 'delivered' ? ', with delivery' : ''}
                        {r.enabled ? '' : ' (paused)'}
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`${r.enabled ? 'Pause' : 'Resume'} ${money(r.target)}`}
                        onClick={() => void act(() => props.onToggleRule(r))}
                      >
                        {r.enabled ? <Pause size={15} /> : <Play size={15} />}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`Remove ${money(r.target)}`}
                        onClick={() => void act(() => props.onRemoveRule(r))}
                      >
                        <X size={15} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </form>
          )}
        </div>
      </section>

      <section className="chapter stores" aria-labelledby="stores-title">
        <header>
          <h2 id="stores-title">
            {rows.length > 1 ? `${new Set(rows.map((r) => r.store)).size === 1 ? 'One store' : `${new Set(rows.map((r) => r.store)).size} stores`}, ${rows.length} listings` : 'Where it is sold'}
          </h2>
          {breakEven && (
            <p>
              {breakEven.store} asks {money(breakEven.itemPaise)} and does not state its delivery fee.
              It stays cheaper than {breakEven.against} while delivery costs less than{' '}
              <b>{money(breakEven.breakEvenPaise)}</b>.
            </p>
          )}
        </header>
        {rows.length ? (
          <ul className="store-rows">
            {rows.map((r) => (
              <li key={r.key} className={r.stock && r.paise === lowest ? 'best' : ''}>
                <strong>{r.store}</strong>
                <span className="what">{r.what}</span>
                <span className="paise">
                  {money(r.paise)}
                  {r.stock && r.paise === lowest && rows.length > 1 ? <em>lowest</em> : null}
                  {r.offer && total(r.offer) !== null && total(r.offer) !== r.paise ? (
                    <small>{money(total(r.offer))} with delivery</small>
                  ) : null}
                </span>
                <span className="when">
                  {r.stock ? (r.fresh ? 'In stock' : 'Was in stock') : 'Sold out'},{' '}
                  {seenAt(r.at, now)}
                </span>
                {r.href ? (
                  r.external ? (
                    <a href={r.href} target="_blank" rel="noopener noreferrer">
                      Open store <ArrowUpRight size={15} />
                    </a>
                  ) : (
                    <Link prefetch={false} href={r.href}>
                      See listing
                    </Link>
                  )
                ) : (
                  <span className="when">Demo offer</span>
                )}
              </li>
            ))}
            {(family?.odd ?? []).map((l) => (
              <li key={`odd-${l.product.id}`} className="odd">
                <strong>{l.price.store}</strong>
                <span className="what">Looks wrong, so it does not count</span>
                <span className="paise">
                  <s>{money(l.price.paise)}</s>
                </span>
                <span className="when">
                  Its siblings cost about {money(Math.round((family?.listings[Math.floor((family.listings.length - 1) / 2)]?.price.paise ?? 0) / 100) * 100)}
                </span>
                <Link prefetch={false} href={`/p/${l.product.slug}`}>
                  See listing
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No Indian store has a verified price for this exact product.</p>
        )}
        {versions.length > 0 && (
          <details className="fold">
            <summary>
              {priced.length ? `${priced.length} other versions` : ''}
              {priced.length && unpriced.length ? ' and ' : ''}
              {unpriced.length ? `${unpriced.length} listings without a price` : ''}
            </summary>
            <ul className="store-rows small">
              {versions.map(({ product: o, price }) => (
                <li key={o.id}>
                  <strong>{price?.store ?? o.attributes.Retailer ?? 'Store'}</strong>
                  <span className="what">
                    {shortName(o.name)}
                    {variantFacts(o).length ? `, ${variantFacts(o).join(', ')}` : ''}
                  </span>
                  <span className="paise">{price ? money(price.paise) : 'No price'}</span>
                  <span className="when">{price ? seenAt(price.observedAt, now) : 'Not checked yet'}</span>
                  <Link prefetch={false} href={`/p/${o.slug}`}>
                    See listing
                  </Link>
                </li>
              ))}
            </ul>
          </details>
        )}
        {why.length > 0 && !demo && (
          <details className="fold">
            <summary>Why are other stores missing?</summary>
            <ul className="why">
              {why.map((s) => (
                <li key={s.store}>
                  <a
                    href={retailerSearchUrl(s.store, title)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {s.store} <ArrowUpRight size={14} />
                  </a>
                  <span>
                    {s.code === 'not_checked' && offline
                      ? 'No matching listing in this copy.'
                      : s.message}
                  </span>
                </li>
              ))}
            </ul>
            {!offline && (
              <Link
                prefetch={false}
                className="outline-button"
                href={`/search?q=${encodeURIComponent(`${title} ${facts[0] ?? ''}`.trim())}&store=all`}
              >
                Ask every store now
              </Link>
            )}
          </details>
        )}
        {odd.length > 0 && (
          <details className="fold">
            <summary>{odd.length} used or unconfirmed offers, not ranked</summary>
            <ul className="why">
              {odd.map((o) => (
                <li key={o.id}>
                  <span>
                    {o.store}: {money(o.itemPrice)}, {o.condition === 'new' ? 'match not confirmed' : o.condition}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
        {abroad.length > 0 && (
          <div className="abroad">
            <h3>Outside India</h3>
            <p>Shipping and import duty are not included, so these never count as the lowest price.</p>
            {abroad.map((o) => (
              <p key={o.id}>
                {o.store}: {o.currency === 'INR' ? money(o.itemPrice) : nativeMoney(o.itemPrice, o.currency)}{' '}
                <FxNote
                  minor={o.itemPrice}
                  currency={o.currency}
                  date={new Date(o.observedAt).toISOString().slice(0, 10)}
                />{' '}
                {o.purchaseUrl && (
                  <a href={o.purchaseUrl} target="_blank" rel="noopener noreferrer">
                    Open store
                  </a>
                )}
              </p>
            ))}
          </div>
        )}
      </section>

      <ProductExtras product={p} products={products} offers={offers} headline={headline} />
      <AlsoLookedAt items={props.related} category={props.category} categoryId={p.category} />

      <section className="chapter proof" aria-labelledby="proof-title">
        <header>
          <h2 id="proof-title">Check our work</h2>
          <p>
            {recorded.length} recorded checks, the newest{' '}
            {recorded.length
              ? seenAt(Math.max(...recorded.map((o) => o.observedAt)), now)
              : 'still to come'}
            .
          </p>
        </header>
        <p className="listed-as">
          Listed as: <q>{p.name}</q>
        </p>
        {specs.length > 0 && (
          <dl className="specs">
            {specs.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        )}
        {lead && (
          <p className="fine">
            Read from {lead.store} by {lead.extractionMethod || 'a method that was not recorded'}.{' '}
            {lead.context}
          </p>
        )}
        <div className="product-actions">
          <button
            type="button"
            className="outline-button"
            disabled={!recorded.some((o) => o.historyAllowed)}
            onClick={() => {
              const url = URL.createObjectURL(
                new Blob([historyEvidence(p, recorded, 'item')], { type: 'text/csv;charset=utf-8' }),
              );
              const link = document.createElement('a');
              link.href = url;
              link.download = `price-atlas-${p.slug}-${range}d.csv`;
              link.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}
          >
            Download the prices (CSV)
          </button>
          <button type="button" className="outline-button" onClick={props.onReport}>
            Report a wrong price
          </button>
        </div>
      </section>
    </article>
  );
}
