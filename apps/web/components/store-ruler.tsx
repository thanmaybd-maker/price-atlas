'use client';
import Link from 'next/link';
import { money } from '@domain/index';
import { shortDate } from './price-map';

export type Pin = { store: string; paise: number; at: number; slug?: string; odd?: boolean };

/**
 * Stores on one line, as far apart as their prices. The cheapest sits at the start and the
 * line runs in percent above it, so rows of a list can be compared with each other.
 */
export function StoreRuler({ pins, reach, label }: { pins: Pin[]; reach: number; label: string }) {
  const sound = pins.filter((p) => !p.odd).sort((a, b) => a.paise - b.paise);
  const base = sound[0]?.paise;
  if (!base) return null;
  const at = (paise: number) => Math.max(0, Math.min(1, (paise / base - 1) / reach)) * 100;
  // Names swap sides of the line when two stores stand too close to read.
  let lastAbove = -100;
  const placed = sound.map((p) => {
    const x = at(p.paise);
    const below = x - lastAbove < 24;
    if (!below) lastAbove = x;
    return { p, x, below };
  });
  const far = placed[placed.length - 1];
  return (
    <div className="ruler" role="list" aria-label={label}>
      <span className="ruler-line" aria-hidden="true" />
      <span className="ruler-gap" aria-hidden="true" style={{ width: `${far.x}%` }} />
      {placed.map(({ p, x, below }, i) => {
        const side = x > 80 ? ' end' : x < 8 ? ' start' : '';
        const body = (
          <>
            <b>{money(p.paise)}</b>
            <span>
              {p.store}, {shortDate(p.at)}
            </span>
          </>
        );
        return (
          <div
            key={`${p.store}-${i}`}
            role="listitem"
            className={`ruler-pin${i === 0 ? ' best' : ''}${below ? ' below' : ''}${side}`}
            style={{ left: `${x}%` }}
          >
            <i aria-hidden="true" />
            {p.slug ? (
              <Link prefetch={false} href={`/p/${p.slug}`}>
                {body}
              </Link>
            ) : (
              <span>{body}</span>
            )}
          </div>
        );
      })}
    </div>
  );
}
