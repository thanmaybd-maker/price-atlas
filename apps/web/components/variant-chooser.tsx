'use client';
import Link from 'next/link';
import { money } from '@domain/index';
import type { VariantGroup } from '../../../packages/domain/variants';

/** A dot in the colour the shop names. Unknown names get no dot instead of a wrong one. */
const DOTS: [RegExp, string][] = [
  [/silverblue|icy ?blue|sky|light blue|ice/, '#a9c4d8'],
  [/navy|midnight|dark blue|deep blue/, '#243250'],
  [/mint|sage/, '#b9d6c4'],
  [/lavender|lilac|violet|purple/, '#a99bc9'],
  [/natural titanium|desert|sand|beige|cream|champagne|starlight/, '#d8c9b3'],
  [/jetblack|black|onyx|obsidian|graphite|charcoal/, '#23262a'],
  [/titanium|grey|gray|silver|platinum|marble/, '#b4b8bc'],
  [/white|ivory|pearl/, '#f7f6f2'],
  [/ultramarine|cobalt|blue/, '#3f66b0'],
  [/teal|cyan|aqua/, '#4d9a98'],
  [/green|olive/, '#5a8a5f'],
  [/orange|copper/, '#e07a3a'],
  [/yellow|amber|gold/, '#e3b844'],
  [/pink|rose|coral/, '#e6a4ad'],
  [/red|maroon|burgundy/, '#b23b3b'],
  [/brown|mocha|coffee|chocolate|bronze/, '#7d5a45'],
];
const dot = (label: string) => DOTS.find(([re]) => re.test(label.toLowerCase()))?.[1];

/** Choose the storage, colour or size: each choice is another real listing with its own price. */
export function VariantChooser({ groups, ask }: { groups: VariantGroup[]; ask: string }) {
  if (!groups.length && !ask) return null;
  return (
    <div className="variants">
      {groups.map((g) => (
        <div key={g.name} role="group" aria-label={`Choose the ${g.name.toLowerCase()}`}>
          <h2>
            {g.name}
            {g.options.some((o) => o.current) && (
              <span>: {g.options.find((o) => o.current)!.label}</span>
            )}
          </h2>
          <ul>
            {g.options.map((o) => {
              const color = g.name === 'Colour' ? dot(o.label) : undefined;
              const words = (
                <>
                  {color && <i style={{ background: color }} aria-hidden="true" />}
                  <span>{o.label}</span>
                  <small>
                    {!o.price ? 'No price yet' : o.price.inStock ? money(o.price.paise) : 'Sold out'}
                  </small>
                </>
              );
              return (
                <li key={o.label}>
                  {o.current ? (
                    <span className="chosen" aria-current="true">
                      {words}
                    </span>
                  ) : (
                    <Link prefetch={false} href={`/p/${o.slug}`} scroll={false}>
                      {words}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {ask && (
        <p>
          {groups.length ? 'Yours is not here?' : 'Another storage, colour or size?'}{' '}
          <Link prefetch={false} href={`/search?q=${encodeURIComponent(ask)}&store=all`}>
            Ask every shop for {ask}
          </Link>
        </p>
      )}
    </div>
  );
}
