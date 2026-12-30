'use client';
import Link from 'next/link';
import { Bookmark, Check, Plus } from 'lucide-react';
import { money, rank, type Offer, type Product } from '@domain/index';
import { knownBrand } from '../../../packages/domain/tidy';
import { shortName, variantFacts } from '../../../packages/domain/display-name';
import { landedCost } from '../../../packages/domain/landed-cost';
import { dedupeOffers, shownOffers } from '../../../packages/domain/offer-rules';
import { knownPrice } from '../../../packages/domain/query-intent';
import { otherRetailerListings } from '../../../packages/domain/retailer-comparison';
import { unitPrice } from '../../../packages/domain/unit-price';
import { FxNote, FxPrice } from './fx-note';
import { shortDate } from './price-map';
import { ProductArt } from './product-art';

export function ProductCard({
  p,
  products,
  offers,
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
  const mine = dedupeOffers(
    offers.filter(
      (o) => o.productId === p.id && (effectiveStore === 'all' || o.store === effectiveStore),
    ),
  );
  const known = knownPrice(p.id, mine);
  const current = rank(mine, Date.now(), 'item').offers;
  const seen = shownOffers(mine).sort((a, b) => b.observedAt - a.observedAt)[0];
  const offer = current[0] ?? seen;
  const cost = offer ? landedCost(offer, p.category) : null;
  const foreign = Boolean(p.attributes['Source price'] && !mine.length);
  const currency = p.attributes['Source currency'];
  const minor = Math.round(
    Number(String(p.attributes['Source price'] ?? '').replace(/[^0-9.]/g, '')) * 100,
  );
  const paise = known?.paise ?? seen?.itemPrice ?? (p.basePrice && p.basePrice > 0 ? p.basePrice : null);
  const per = foreign ? null : unitPrice(p.name, p.attributes, paise, p.category);
  const also = demo
    ? []
    : otherRetailerListings(p, products, offers)
        .slice(0, 3)
        .map((other) => ({ other, price: knownPrice(other.id, offers, undefined, Date.now(), true) }))
        .filter(({ price }) => price?.store);
  const where = known
    ? known.fresh
      ? `at ${known.store}, ${shortDate(known.observedAt)}`
      : `seen ${shortDate(known.observedAt)} at ${known.store}`
    : seen
      ? `${seen.stock ? 'last seen' : 'sold out,'} ${shortDate(seen.observedAt)} at ${seen.store}`
      : foreign
        ? 'before shipping and import duty'
        : paise
          ? 'catalogue price, not checked'
          : effectiveStore !== 'all'
            ? `no recent price at ${effectiveStore}`
            : 'no recent price';
  // The date and the kind of phone stand on the card already.
  const plain = /^(?:dated check|smartphone|feature phone|keypad phone)$/i;
  const label = badge
    ?.split(' · ')
    .filter((part) => !plain.test(part.trim()))
    .join(', ');
  const notes = (reasons ?? []).filter(
    (r) => !plain.test(r.trim()) && r.trim().toLowerCase() !== badge?.trim().toLowerCase(),
  );
  const facts = variantFacts(p);
  const spread = current.length >= 2 ? current[current.length - 1].itemPrice - current[0].itemPrice : 0;

  return (
    <article className="product-card">
      <div className="card-pic">
        <Link prefetch={false} href={`/p/${p.slug}`} tabIndex={-1} aria-hidden="true">
          <ProductArt product={p} eager={index < 8} />
        </Link>
        <button
          type="button"
          className="card-save"
          aria-pressed={saved}
          aria-label={`${saved ? 'Unsave' : 'Save'} ${p.name}`}
          onClick={() => onSave(p)}
        >
          <Bookmark size={19} fill={saved ? 'currentColor' : 'none'} />
        </button>
      </div>
      <div className="card-words">
        {label && <span className="card-badge">{label}</span>}
        <Link prefetch={false} className="product-name" href={`/p/${p.slug}`} title={p.name}>
          {shortName(p.name)}
        </Link>
        {(facts.length > 0 || p.brand) && (
          <p className="card-facts">{facts.length ? facts.join(', ') : knownBrand(p.brand)}</p>
        )}
        <p className="card-money">
          <strong className="card-price">
            {foreign && currency && currency !== 'INR' ? (
              <FxPrice minor={minor} currency={currency} fallback={p.attributes['Source price']} />
            ) : foreign ? (
              p.attributes['Source price']
            ) : (
              money(paise)
            )}
          </strong>
          <span>{where}</span>
          {foreign && currency && currency !== 'INR' && <FxNote minor={minor} currency={currency} />}
        </p>
        {(cost || per) && (
          <p className="card-small">
            {[
              cost
                ? cost.deliveryPaise === null
                  ? 'delivery fee at checkout'
                  : cost.deliveryPaise === 0
                    ? 'free delivery'
                    : `${money(cost.totalPaise)} with delivery`
                : '',
              per ? `${money(per.paise)} per ${per.per}` : '',
            ]
              .filter(Boolean)
              .join(', ')}
          </p>
        )}
        {current.length >= 2 && (
          <p className="card-stores">
            {current.slice(1, 3).map((o) => (
              <span key={o.id}>
                {o.store} {money(o.itemPrice)}
              </span>
            ))}
            {spread >= 10_000 && <b>{money(spread)} apart</b>}
          </p>
        )}
        {also.length > 0 && (
          <p className="card-small">
            Similar listing{also.length > 1 ? 's' : ''}:{' '}
            {also.map(({ other, price }, i) => (
              <span key={other.id}>
                {i > 0 && ', '}
                <Link prefetch={false} href={`/p/${other.slug}`}>
                  {price!.store} {money(price!.paise)}
                </Link>
              </span>
            ))}
          </p>
        )}
        {notes.length > 0 && <p className="card-notes">{notes.slice(0, 2).join('. ')}</p>}
        <button
          type="button"
          className="card-compare"
          aria-pressed={compared}
          onClick={() => onToggleCompare(p.id)}
          aria-label={`${compared ? 'Remove' : 'Add'} ${p.name} ${compared ? 'from' : 'to'} comparison`}
        >
          {compared ? <Check size={16} /> : <Plus size={16} />} Compare
        </button>
      </div>
    </article>
  );
}
