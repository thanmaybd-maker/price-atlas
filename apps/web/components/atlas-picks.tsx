'use client';
import Link from 'next/link';
import { Award, ArrowRight } from 'lucide-react';
import { money } from '@domain/index';
import type { TopPick } from '../../../packages/domain/ranking';

export function AtlasPicks({ picks }: { picks: TopPick[] }) {
  if (!picks.length) return null;
  return (
    <section className="atlas-picks" aria-label="Price Atlas Top Picks">
      <div className="atlas-picks-head">
        <Award size={16} />
        <strong>Price Atlas Top Picks</strong>
        <span>Ranked by verified price, fit, and history — not sponsored placement</span>
      </div>
      <div className="atlas-picks-grid">
        {picks.map((pick) => (
          <Link
            key={`${pick.slot}-${pick.product.id}`}
            prefetch={false}
            href={`/p/${pick.product.slug}`}
            className="atlas-pick-card"
          >
            <span className="atlas-pick-slot">{pick.label}</span>
            <strong className="atlas-pick-title">{pick.product.name}</strong>
            <div className="atlas-pick-price-row">
              <span className="atlas-pick-price">{money(pick.price.paise)}</span>
              <span className="atlas-pick-store">{pick.price.store}</span>
            </div>
            <p className="atlas-pick-reason">
              {pick.reason} <ArrowRight size={12} />
            </p>
          </Link>
        ))}
      </div>
    </section>
  );
}
