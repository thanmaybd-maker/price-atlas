'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, Clock, Puzzle, Ruler, TrendingDown } from 'lucide-react';
import { money, type Offer, type Product } from '@domain/index';
import type { PriceInsight } from '../../../packages/domain/price-insight';
import { knownPrice, type KnownPrice } from '../../../packages/domain/query-intent';
import { buyNowOrWait, findCheaperEquivalents } from '../../../packages/domain/ranking';
import {
  compareDimensions,
  extractProductDimensions,
  parseDimensions,
  type DimUnit,
} from '../../../packages/domain/dimensions';

type CompatibilityItem = {
  product: Product;
  score: number;
  reason: string;
  offers: Offer[];
};

export function ProductDetailInsights({
  product,
  products,
  offers,
  headline,
  insight,
}: {
  product: Product;
  products: Product[];
  offers: Offer[];
  headline: (KnownPrice & { inStock: boolean }) | null;
  insight: PriceInsight;
}) {
  const [spaceInput, setSpaceInput] = useState('');
  const [spaceUnit, setSpaceUnit] = useState<DimUnit>('ft');
  const [compatible, setCompatible] = useState<CompatibilityItem[]>([]);

  const advice = buyNowOrWait(insight, headline);
  const productDim = extractProductDimensions(product);

  const offersByProduct = new Map<string, Offer[]>();
  for (const o of offers) {
    const list = offersByProduct.get(o.productId);
    if (list) list.push(o);
    else offersByProduct.set(o.productId, [o]);
  }
  const equivalents = headline
    ? findCheaperEquivalents(product, headline.paise, products, offersByProduct, Date.now(), 4)
    : [];

  useEffect(() => {
    if (!['phones', 'tablets', 'laptops', 'furniture', 'tvs', 'audio'].includes(product.category)) {
      return;
    }
    const ctrl = new AbortController();
    fetch(`/api/v1/compatibility?productId=${encodeURIComponent(product.id)}`, {
      signal: ctrl.signal,
    })
      .then((r) => (r.ok ? r.json() : { matches: [] }))
      .then((d) => {
        if (!ctrl.signal.aborted && Array.isArray(d.matches)) {
          setCompatible(d.matches.slice(0, 4));
        }
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [product.id, product.category]);

  const parsedSpace = spaceInput.trim()
    ? parseDimensions(spaceInput.trim(), { defaultUnit: spaceUnit })
    : null;
  const fitCheck =
    parsedSpace && productDim
      ? compareDimensions(parsedSpace, productDim, { mustFit: true })
      : null;

  return (
    <div className="detail-intelligence-stack">
      <div
        className={`advice-banner advice-${advice.action}`}
        role="region"
        aria-label="Buy now or wait recommendation"
      >
        <div className="advice-head">
          {advice.action === 'buy_now' ? (
            <CheckCircle2 size={18} />
          ) : advice.action === 'wait' ? (
            <AlertTriangle size={18} />
          ) : (
            <Clock size={18} />
          )}
          <strong>{advice.label}</strong>
        </div>
        <p>{advice.reason}</p>
        {insight.raisedBeforeDrop && (
          <p className="discount-warning">
            Discount Integrity Alert: listed price jumped {insight.raisedBeforeDrop.risePercent}% to{' '}
            {money(insight.raisedBeforeDrop.peak)} recently before this discount.
          </p>
        )}
      </div>

      {(productDim ||
        product.category === 'furniture' ||
        product.category === 'appliances' ||
        product.category === 'tvs') && (
        <section className="fit-checker-panel" aria-label="Dimension fit checker">
          <div className="fit-head">
            <Ruler size={16} />
            <strong>Dimension Fit Checker</strong>
            {productDim ? (
              <span className="muted small">
                Listed item dimensions: {productDim.displayA} × {productDim.displayB}{' '}
                {productDim.unit}
              </span>
            ) : (
              <span className="muted small">Listed item dimensions not supplied by retailer</span>
            )}
          </div>
          <div className="fit-controls">
            <input
              type="text"
              value={spaceInput}
              onChange={(e) => setSpaceInput(e.target.value)}
              placeholder="Enter available space (e.g. 5 by 7)"
              aria-label="Available space dimensions"
            />
            <select
              value={spaceUnit}
              onChange={(e) => setSpaceUnit(e.target.value as DimUnit)}
              aria-label="Available space unit"
            >
              <option value="ft">feet (ft)</option>
              <option value="in">inches (in)</option>
              <option value="cm">cm</option>
            </select>
          </div>
          {parsedSpace && !productDim && (
            <p className="small muted">
              Cannot confirm fit automatically because retailer omitted item measurements.
            </p>
          )}
          {fitCheck && (
            <p className={`fit-verdict ${fitCheck.fits ? 'fits' : 'no-fit'}`}>
              {fitCheck.fits ? 'Fits your available space' : 'Exceeds available space'} —{' '}
              {fitCheck.deltaLabel}
            </p>
          )}
        </section>
      )}

      {equivalents.length > 0 && (
        <section className="equivalents-panel" aria-label="Cheaper verified equivalents">
          <div className="equiv-head">
            <TrendingDown size={16} />
            <strong>Cheaper Verified Equivalents</strong>
          </div>
          <div className="equiv-grid">
            {equivalents.map((eq) => (
              <Link
                key={eq.product.id}
                prefetch={false}
                href={`/p/${eq.product.slug}`}
                className="equiv-card"
              >
                <strong>{eq.product.name}</strong>
                <span>
                  {money(eq.price.paise)} at {eq.price.store} · Save {money(eq.savingsPaise)}
                </span>
                <small>{eq.note}</small>
              </Link>
            ))}
          </div>
        </section>
      )}

      {compatible.length > 0 && (
        <section className="equivalents-panel" aria-label="Verified compatible accessories">
          <div className="equiv-head">
            <Puzzle size={16} />
            <strong>Compatible Accessories &amp; Add-ons</strong>
          </div>
          <div className="equiv-grid">
            {compatible.map((c) => {
              const p = knownPrice(c.product.id, c.offers);
              return (
                <Link
                  key={c.product.id}
                  prefetch={false}
                  href={`/p/${c.product.slug}`}
                  className="equiv-card"
                >
                  <strong>{c.product.name}</strong>
                  <span>{p ? `${money(p.paise)} at ${p.store}` : c.product.brand}</span>
                  <small>{c.reason}</small>
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
