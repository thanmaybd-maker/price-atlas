'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { money, type Offer, type Product } from '@domain/index';
import { shortName, variantFacts } from '../../../packages/domain/display-name';
import { knownPrice, type KnownPrice } from '../../../packages/domain/query-intent';
import { findCheaperEquivalents } from '../../../packages/domain/ranking';
import {
  compareDimensions,
  extractProductDimensions,
  parseDimensions,
  type DimUnit,
} from '../../../packages/domain/dimensions';
import { shortDate } from './price-map';
import { ProductArt } from './product-art';
import type { Related } from '../../../packages/domain/related';

type Companion = {
  product: Product;
  score: number;
  reason: string;
  /** "confirmed" names this model or its connector; "check" only shares the kind of plug. */
  status?: 'confirmed' | 'check';
  offers: Offer[];
};

/** Other models near this price, so the page is never the end of the road. */
export function AlsoLookedAt({
  items,
  category,
  categoryId,
}: {
  items: Related[];
  category: string;
  categoryId: Product['category'];
}) {
  if (!items.length) return null;
  return (
    <section className="chapter also-looked" aria-labelledby="also-title">
      <header>
        <h2 id="also-title">People also look at</h2>
        <Link prefetch={false} href={`/category/${categoryId}`}>
          All {category.toLowerCase()}
        </Link>
      </header>
      <ul className="also-row">
        {items.map((r) => (
          <li key={r.id}>
            <Link prefetch={false} href={`/p/${r.slug}`}>
              <ProductArt product={r.art as Product} />
              <strong>{r.name}</strong>
              {r.facts && <span>{r.facts}</span>}
              <b>{money(r.paise)}</b>
              <small>
                {r.store}
                {r.fresh ? '' : `, seen ${shortDate(r.observedAt)}`}
              </small>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What a shopper asks next: does it fit, is there something like it for less, what goes with it. */
export function ProductExtras({
  product,
  products,
  offers,
  headline,
}: {
  product: Product;
  products: Product[];
  offers: Offer[];
  headline: (KnownPrice & { inStock: boolean }) | null;
}) {
  const [space, setSpace] = useState('');
  const [unit, setUnit] = useState<DimUnit>('ft');
  const [companions, setCompanions] = useState<Companion[]>([]);
  const size = extractProductDimensions(product);
  const similar = useMemo(() => {
    if (!headline) return [];
    const byProduct = new Map<string, Offer[]>();
    for (const o of offers) {
      const list = byProduct.get(o.productId);
      if (list) list.push(o);
      else byProduct.set(o.productId, [o]);
    }
    const seen = new Set<string>();
    return findCheaperEquivalents(product, headline.paise, products, byProduct, Date.now(), 8)
      .filter((e) => {
        const name = shortName(e.product.name);
        if (seen.has(name) || name === shortName(product.name)) return false;
        seen.add(name);
        return true;
      })
      .slice(0, 4);
  }, [product, products, offers, headline]);

  useEffect(() => {
    if (!['phones', 'tablets', 'laptops', 'furniture', 'tvs', 'audio'].includes(product.category))
      return;
    const ctrl = new AbortController();
    fetch(`/api/v1/compatibility?productId=${encodeURIComponent(product.id)}`, {
      signal: ctrl.signal,
    })
      .then((r) => (r.ok ? r.json() : { matches: [] }))
      .then((d) => {
        if (!ctrl.signal.aborted && Array.isArray(d.matches)) setCompanions(d.matches.slice(0, 4));
      })
      // Accessories are an extra: without them the page is still complete.
      .catch(() => {});
    return () => ctrl.abort();
  }, [product.id, product.category]);

  const wanted = space.trim() ? parseDimensions(space.trim(), { defaultUnit: unit }) : null;
  const fit = wanted && size ? compareDimensions(wanted, size, { mustFit: true }) : null;
  const measurable = size || ['furniture', 'appliances', 'tvs'].includes(product.category);
  if (!measurable && !similar.length && !companions.length) return null;

  return (
    <div className="extras">
      {measurable && (
        <section className="chapter" aria-labelledby="fit-title">
          <header>
            <h2 id="fit-title">Does it fit?</h2>
            <p>
              {size
                ? `It measures ${size.displayA} × ${size.displayB} ${size.unit}.`
                : 'The store does not state its size, so we cannot tell.'}
            </p>
          </header>
          {size && (
            <div className="fit">
              <input
                value={space}
                onChange={(e) => setSpace(e.target.value)}
                placeholder="Your space, for example 5 by 7"
                aria-label="Your space, two sides"
              />
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value as DimUnit)}
                aria-label="Unit of your space"
              >
                <option value="ft">feet</option>
                <option value="in">inches</option>
                <option value="cm">cm</option>
              </select>
              {fit && (
                <p role="status" className={fit.fits ? 'yes' : 'no'}>
                  {fit.fits ? 'It fits.' : 'It does not fit.'} {fit.deltaLabel}
                </p>
              )}
            </div>
          )}
        </section>
      )}
      {similar.length > 0 && (
        <section className="chapter" aria-labelledby="similar-title">
          <header>
            <h2 id="similar-title">Similar, for less</h2>
            <p>Different products with the same job. The note says what differs.</p>
          </header>
          <ul className="tiles">
            {similar.map((e) => (
              <li key={e.product.id}>
                <Link prefetch={false} href={`/p/${e.product.slug}`}>
                  <strong>{shortName(e.product.name)}</strong>
                  <span>{variantFacts(e.product).slice(0, 2).join(', ')}</span>
                  <b>{money(e.price.paise)}</b>
                  <small>
                    {e.price.store}, {shortDate(e.price.observedAt)}. {e.note}
                  </small>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {companions.length > 0 && (
        <section className="chapter" aria-labelledby="with-title">
          <header>
            <h2 id="with-title">Goes with it</h2>
            <p>
              {companions.some((c) => c.status !== 'confirmed')
                ? 'Where we could not confirm the match from the listing, it says so.'
                : 'Each listing names this model or its connector.'}
            </p>
          </header>
          <ul className="tiles">
            {companions.map((c) => {
              const price = knownPrice(c.product.id, c.offers);
              return (
                <li key={c.product.id}>
                  <Link prefetch={false} href={`/p/${c.product.slug}`}>
                    <strong>{shortName(c.product.name)}</strong>
                    <b>{price ? money(price.paise) : 'No price right now'}</b>
                    <small>
                      {c.status === 'confirmed' ? 'Fits: ' : 'Check first: '}
                      {c.reason}
                    </small>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
