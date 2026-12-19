'use client';
import Link from 'next/link';
import { Bookmark, Check, Plus, TrendingDown } from 'lucide-react';
import { money, rank, STORE_NAMES, type Offer, type Product } from '@domain/index';
import { knownPrice } from '../../../packages/domain/query-intent';
import { dedupeOffers, shownOffers } from '../../../packages/domain/offer-rules';
import { landedCost } from '../../../packages/domain/landed-cost';
import { unitPrice } from '../../../packages/domain/unit-price';
import { otherRetailerListings } from '../../../packages/domain/retailer-comparison';
import { ProductArt } from './product-art';
import { FxNote, FxPrice } from './fx-note';

export function ProductCard({
  p,
  products,
  offers,
  categoryLabel,
  effectiveStore,
  demo,
  index = 0,
  badge,
  reasons,
  saved,
  compared,
  onSave,
  onToggleCompare,
}: {
  p: Product;
  products: Product[];
  offers: Offer[];
  categoryLabel: string;
  effectiveStore: string;
  demo: boolean;
  index?: number;
  badge?: string;
  reasons?: string[];
  saved: boolean;
  compared: boolean;
  onSave: (p: Product) => void;
  onToggleCompare: (id: string) => void;
}) {
  const po = dedupeOffers(
    offers.filter(
      (o) => o.productId === p.id && (effectiveStore === 'all' || o.store === effectiveStore),
    ),
  );
  const known = knownPrice(p.id, po);
  const r = rank(po);
  const itemRank = rank(po, Date.now(), 'item');
  const lastObserved = shownOffers(po).sort((a, b) => b.observedAt - a.observedAt)[0];
  const bestOffer = itemRank.offers[0] || r.offers[0] || lastObserved;
  const lc = bestOffer ? landedCost(bestOffer, p.category) : null;
  const activePrice =
    known?.paise ??
    lastObserved?.itemPrice ??
    (p.basePrice && p.basePrice > 0 ? p.basePrice : null);
  const per = !(p.attributes['Source price'] && !po.length)
    ? unitPrice(p.name, p.attributes, activePrice, p.category)
    : null;
  const also = !demo
    ? otherRetailerListings(p, products, offers)
        .slice(0, 3)
        .map((other) => ({
          other,
          price: knownPrice(other.id, offers, undefined, Date.now(), true),
        }))
        .filter(({ price }) => price && price.store)
    : [];

  return (
    <article className="product-card" style={{ animationDelay: `${Math.min(index, 12) * 35}ms` }}>
      <div className="card-art">
        <Link prefetch={false} href={`/p/${p.slug}`} tabIndex={-1} aria-hidden="true">
          <ProductArt product={p} eager={index < 8} />
        </Link>
        <span className="card-category">{categoryLabel}</span>
        <button
          className={`save-icon ${saved ? 'selected' : ''}`}
          aria-label={`${saved ? 'Unsave' : 'Save'} ${p.name}`}
          onClick={() => onSave(p)}
        >
          <Bookmark size={18} fill={saved ? 'currentColor' : 'none'} />
        </button>
      </div>
      <div className="card-body">
        {badge && <span className="near-match-badge">{badge}</span>}
        {(() => {
          const visibleReasons = (reasons || []).filter(
            (r) => !badge || r.trim().toLowerCase() !== badge.trim().toLowerCase(),
          );
          if (!visibleReasons.length) return null;
          return (
            <div className="match-reasons-row" title={visibleReasons.join(' · ')}>
              {visibleReasons.slice(0, 2).map((reason) => (
                <span key={reason} className="match-reason-tag">
                  {reason}
                </span>
              ))}
            </div>
          );
        })()}
        <p className="eyebrow brand">{p.brand}</p>
        <Link prefetch={false} className="product-name" href={`/p/${p.slug}`}>
          {p.name}
        </Link>
        <p className="variant">{p.subtitle}</p>
        <div className="card-price-row">
          <div>
            <span className="tiny-label">
              {known
                ? `${effectiveStore !== 'all' ? `${effectiveStore} · ` : itemRank.offers.length > 1 ? 'Lowest of ' + itemRank.offers.length + ' · ' : ''}${
                    known.fresh
                      ? 'item price'
                      : `last checked ${new Date(known.observedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}`
                  }`
                : lastObserved
                  ? `Last observed · ${new Date(lastObserved.observedAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}`
                  : p.attributes['Source price']
                    ? 'Source price · shipping/import fees extra'
                    : p.basePrice && p.basePrice > 0
                      ? effectiveStore !== 'all'
                        ? `${effectiveStore} · catalog price`
                        : 'Catalog base price'
                      : effectiveStore !== 'all'
                        ? `No recent ${effectiveStore} price`
                        : 'No recent price'}
            </span>
            <strong className="card-price">
              {p.attributes['Source price'] &&
              !po.length &&
              p.attributes['Source currency'] &&
              p.attributes['Source currency'] !== 'INR' ? (
                <FxPrice
                  minor={Math.round(
                    Number(String(p.attributes['Source price']).replace(/[^0-9.]/g, '')) * 100,
                  )}
                  currency={p.attributes['Source currency']}
                  fallback={p.attributes['Source price']}
                />
              ) : p.attributes['Source price'] && !po.length ? (
                p.attributes['Source price']
              ) : (
                money(activePrice)
              )}
            </strong>
            {lc && bestOffer && (
              <span className="card-delivery-note">
                {lc.deliveryPaise !== null
                  ? lc.deliveryPaise === 0
                    ? `Delivered ${money(lc.totalPaise)} · Free delivery`
                    : `Delivered ${money(lc.totalPaise)} (+${money(lc.deliveryPaise)} ship)`
                  : 'Delivery unconfirmed — check retailer'}
              </span>
            )}
            {per && (
              <span className="unit-price">
                {money(per.paise)} / {per.per}
              </span>
            )}
            {p.attributes['Source price'] &&
              !po.length &&
              p.attributes['Source currency'] &&
              p.attributes['Source currency'] !== 'INR' && (
                <FxNote
                  minor={Math.round(
                    Number(String(p.attributes['Source price']).replace(/[^0-9.]/g, '')) * 100,
                  )}
                  currency={p.attributes['Source currency']}
                />
              )}
          </div>
          <span className="micro-trend">
            <TrendingDown size={22} />
          </span>
        </div>
        {itemRank.offers.length >= 2 && (
          <div className="card-store-strip" aria-label="Verified store prices">
            {itemRank.offers.slice(0, 3).map((o) => (
              <span key={o.id} className="card-store-pill">
                <strong>{o.store}</strong> {money(o.itemPrice)}
              </span>
            ))}
            {itemRank.offers[itemRank.offers.length - 1].itemPrice - itemRank.offers[0].itemPrice >=
              10000 && (
              <span className="card-save-pill">
                Save{' '}
                {money(
                  itemRank.offers[itemRank.offers.length - 1].itemPrice -
                    itemRank.offers[0].itemPrice,
                )}
              </span>
            )}
          </div>
        )}
        {also.length > 0 && (
          <p className="card-also">
            Also at{' '}
            {also.map(({ other, price }, i) => (
              <span key={other.id}>
                {i > 0 && ' · '}
                <Link prefetch={false} href={`/p/${other.slug}`}>
                  {price!.store} {money(price!.paise)}
                </Link>
              </span>
            ))}{' '}
            <em>similar listing{also.length === 1 ? '' : 's'}</em>
          </p>
        )}
        <div className="card-bottom">
          <span>
            <i className="store-dot" />{' '}
            {(() => {
              const n = Math.max(r.offers.length, itemRank.offers.length);
              if (n > 0) return `${n} available offer${n === 1 ? '' : 's'}`;
              if (known?.store) return `Last checked · ${known.store}`;
              if (lastObserved?.store) return `Last observed · ${lastObserved.store}`;
              if (po.length > 0)
                return `${po.length} retailer listing${po.length === 1 ? '' : 's'}`;
              return 'No current offer';
            })()}
          </span>
          <button
            className={compared ? 'compare-button active' : 'compare-button'}
            onClick={() => onToggleCompare(p.id)}
            aria-label={`${compared ? 'Remove' : 'Add'} ${p.name} ${compared ? 'from' : 'to'} comparison`}
          >
            {compared ? <Check size={14} /> : <Plus size={14} />} Compare
          </button>
        </div>
      </div>
    </article>
  );
}
void STORE_NAMES;
