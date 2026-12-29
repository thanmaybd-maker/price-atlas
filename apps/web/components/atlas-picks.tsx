'use client';
import Link from 'next/link';
import { money } from '@domain/index';
import { shortName, variantFacts } from '../../../packages/domain/display-name';
import type { TopPick } from '../../../packages/domain/ranking';
import { Picture } from './home-story';
import { shortDate } from './price-map';

export function AtlasPicks({ picks }: { picks: TopPick[] }) {
  if (!picks.length) return null;
  return (
    <section className="picks" aria-label="Our picks from these results">
      {picks.map((pick) => (
        <Link
          key={`${pick.slot}-${pick.product.id}`}
          prefetch={false}
          href={`/p/${pick.product.slug}`}
        >
          <Picture src={pick.product.imageUrl} />
          <span className="pick-words">
            <em>{pick.label.charAt(0) + pick.label.slice(1).toLowerCase()}</em>
            <strong>{shortName(pick.product.name)}</strong>
            <span>{variantFacts(pick.product).slice(0, 2).join(', ')}</span>
            <b>{money(pick.price.paise)}</b>
            <span>
              {pick.price.fresh ? 'at' : 'seen'}{' '}
              {pick.price.fresh
                ? `${pick.price.store}, ${shortDate(pick.price.observedAt)}`
                : `${shortDate(pick.price.observedAt)} at ${pick.price.store}`}
            </span>
          </span>
        </Link>
      ))}
    </section>
  );
}
