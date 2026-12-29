'use client';
// The circle while a search runs: one tag for every shop that is asked. A shop that answers turns
// its tag to the front and shows its price. At the end the cheapest one stands in front.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { money, type Store } from '@domain/index';
import { retailerSearchUrl } from '../../../packages/domain/retailers';
import type { LookupSource } from '../../../packages/domain/retailer-outcomes';
import { lowestSaid, shopSaid } from '../lib/live-search';
import { reducedMotion } from './three-loader';

const BEAT = 520;
const REST = 1500;
/** Fewer tags than this would not make a circle. */
const LEAST = 9;

export function StoreRing({
  busy,
  asked,
  sources,
  place,
  pictures,
  onDone,
}: {
  busy: boolean;
  asked: Store[];
  sources: LookupSource[];
  place?: number;
  /** A picture of the cheapest thing each shop has. */
  pictures: Map<string, string>;
  onDone: () => void;
}) {
  const [told, setTold] = useState<Store[]>([]);
  const [front, setFront] = useState(0);
  const now = useRef({ busy, asked, sources, told, front, onDone });
  now.current = { busy, asked, sources, told, front, onDone };
  const slots = Math.max(LEAST, asked.length);
  const step = 360 / slots;
  const heard = sources.filter((s) => told.includes(s.store));
  const lowest = lowestSaid(heard);
  const over = !busy && heard.length === asked.length;

  useEffect(() => {
    const began = Date.now();
    let rest = 0;
    const turnTo = (index: number) =>
      setFront((f) => {
        const n = Math.max(LEAST, now.current.asked.length);
        const way = (((index - f) % n) + n) % n;
        return f + (way > n / 2 ? way - n : way);
      });
    const beat = setInterval(() => {
      const { busy, asked, sources, told, onDone } = now.current;
      const next = sources.filter((s) => !told.includes(s.store));
      // Known answers need no show.
      if (!busy && Date.now() - began < 1200) return onDone();
      if (next.length && (busy || next.length < 4)) {
        const one = next.find((s) => s.best) || next[0];
        setTold((t) => [...t, one.store]);
        turnTo(asked.indexOf(one.store));
      } else if (next.length) setTold(sources.map((s) => s.store));
      else if (busy && !(asked.length && told.length >= asked.length)) {
        const open = asked.findIndex((s, i) => i > 0 && !told.includes(s));
        if (open >= 0 && !told.length) setFront((f) => f + 1);
      } else if (!rest) {
        rest = Date.now();
        const best = lowestSaid(sources);
        if (best) turnTo(asked.indexOf(best.store));
      } else if (Date.now() - rest > REST) {
        clearInterval(beat);
        onDone();
      }
    }, BEAT);
    return () => clearInterval(beat);
  }, []);

  const flat = typeof window !== 'undefined' && reducedMotion();
  return (
    <section
      className={`shop-ring${flat ? ' flat' : ''}`}
      aria-label="Shops being asked right now"
      style={
        {
          '--reach': 0.5 / Math.tan(Math.PI / slots) + 0.42,
          '--turn': `${-front * step}deg`,
        } as CSSProperties
      }
    >
      <div className="shop-ring-stage" aria-hidden="true">
        <ul>
          {Array.from({ length: slots }, (_, i) => {
            const store = asked[i];
            const said = shopSaid(
              told.includes(store) ? sources.find((s) => s.store === store) : undefined,
            );
            const picture = said.tone === 'found' || said.tone === 'over' ? pictures.get(store) : '';
            const isFront = ((front % slots) + slots) % slots === i;
            return (
              <li
                key={store || i}
                className={`${store ? said.tone : 'blank'}${isFront ? ' front' : ''}${over && store && lowest?.store === store ? ' lowest' : ''}`}
                style={{ '--at': `${i * step}deg` } as CSSProperties}
              >
                <div className="shop-tag">
                  {store && (
                    <>
                      <b>{store}</b>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <i>{picture && <img src={picture} alt="" />}</i>
                      <strong key={said.big}>{said.big}</strong>
                      <span>{said.small}</span>
                    </>
                  )}
                </div>
                <div className="shop-tag-back" />
              </li>
            );
          })}
        </ul>
      </div>
      <p className="shop-ring-line" role="status">
        {place ? (
          <>Many people are searching. You are number {place} in the line.</>
        ) : !asked.length ? (
          <>Asking the shops…</>
        ) : (
          <>
            <b>
              {heard.length} of {asked.length}
            </b>{' '}
            shops have answered.
            {lowest && (
              <>
                {' '}
                Lowest so far <b>{money(lowest.best)}</b> at {lowest.store}.
              </>
            )}
          </>
        )}
      </p>
    </section>
  );
}

/** The same answers as a list, for the moment after the show. */
export function ShopsSaid({ question, sources }: { question: string; sources: LookupSource[] }) {
  if (!sources.length) return null;
  const order = { found: 0, over: 1, link: 2, none: 3, quiet: 4, wait: 5 };
  const rows = sources
    .map((source) => ({ source, said: shopSaid(source) }))
    .sort(
      (a, b) =>
        order[a.said.tone] - order[b.said.tone] ||
        (a.source.best || a.source.over || 0) - (b.source.best || b.source.over || 0),
    );
  const have = rows.filter((r) => r.said.tone === 'found');
  const lowest = lowestSaid(sources);
  const seconds = Math.max(...sources.map((s) => s.ms || 0)) / 1000;
  return (
    <details className="shops-said">
      <summary>
        <span>
          {sources.length === 1 ? sources[0].store : `${sources.length} shops`} asked
          {seconds > 0.1 && ` in ${seconds.toFixed(1)} seconds`}.{' '}
          {have.length ? (
            <>
              {have.length === 1 ? '1 has it' : `${have.length} have it`}, lowest{' '}
              <b>{money(lowest!.best)}</b> at {lowest!.store}.
            </>
          ) : rows[0].said.tone === 'over' ? (
            <>
              Nothing inside the budget. The closest is <b>{rows[0].said.big}</b> at{' '}
              {rows[0].source.store}.
            </>
          ) : (
            'None showed a price.'
          )}
        </span>
        <em>What each shop said</em>
      </summary>
      <ul>
        {rows.map(({ source, said }) => (
          <li key={source.store} className={said.tone}>
            <b>{source.store}</b>
            <strong>{said.big}</strong>
            <span>{said.small}</span>
            <a
              href={retailerSearchUrl(source.store, question)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Search ${source.store} yourself`}
            >
              Look there <ArrowUpRight size={13} />
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}
