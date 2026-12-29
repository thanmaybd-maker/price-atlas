'use client';
import { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { money } from '@domain/index';
import type { HomeStory } from '../../../packages/database/story';
import { shortName } from '../../../packages/domain/display-name';
import { backtestTarget, suggestTarget } from '../../../packages/domain/target-backtest';
import { Relief } from './relief';
import { PriceMap, backtestWords, linesFrom, shortDate } from './price-map';
import { StoreRuler } from './store-ruler';

const QUESTIONS: { ask: string; note: string }[] = [
  { ask: 'Cheapest and best phone', note: 'Weighs the price against what you get for it.' },
  { ask: '4 by 6', note: 'A table, a mattress or a rug? It shows what fits, by kind.' },
  { ask: '128 GB RAM, 64 GB storage laptop', note: 'Nobody sells one. It shows the closest and says what differs.' },
  { ask: 'Sony mobiles under ₹2,000', note: 'No Sony phone costs that. It says so and shows what does.' },
  { ask: 'Rack server', note: 'Finds servers, and leaves out the shoe racks.' },
  { ask: 'laptop under 1 lakh', note: 'Reads lakh, thousand and k the way you write them.' },
];

/** A shop picture that vanishes quietly when the store does not serve it. */
export function Picture({ src, alt = '' }: { src: string | null | undefined; alt?: string }) {
  const [gone, setGone] = useState(!src);
  if (gone || !src) return <span className="pic empty" aria-hidden="true" />;
  return (
    <span className="pic">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setGone(true)}
      />
    </span>
  );
}

function PlayGround({ story }: { story: HomeStory }) {
  const [at, setAt] = useState(0);
  const { product, observations } = story.play[at];
  const last = observations.filter((o) => o.stock && o.accepted).at(-1);
  const suggested = useMemo(
    () => suggestTarget(observations, last?.itemPrice ?? null) ?? 100_000,
    [observations, last],
  );
  const [chosen, setChosen] = useState<Record<string, number>>({});
  const target = chosen[product.id] ?? suggested;
  const lines = useMemo(() => linesFrom(observations), [observations]);
  const result = useMemo(
    () => backtestTarget(observations, { productId: product.id, target, basis: 'item', store: 'all' }),
    [observations, product.id, target],
  );
  const words = backtestWords(result, story.dayCount);
  return (
    <div className="play">
      <div className="play-tabs" role="tablist" aria-label="Products with recorded prices">
        {story.play.map((w, i) => (
          <button
            key={w.product.id}
            type="button"
            role="tab"
            aria-selected={i === at}
            onClick={() => setAt(i)}
          >
            <Picture src={w.product.imageUrl} />
            <span>{shortName(w.product.name)}</span>
          </button>
        ))}
      </div>
      <div className="play-body">
        <PriceMap
          key={product.id}
          lines={lines}
          target={target}
          onTarget={(paise) => setChosen((prior) => ({ ...prior, [product.id]: paise }))}
          backtest={result}
          now={story.takenAt}
        />
        <div className="play-side" aria-live="polite">
          <span className="play-label">If you had asked for {money(target)}</span>
          <strong className="play-count">{result.alerts.length}</strong>
          <span className="play-words">
            {words.count === 1 ? 'message' : 'messages'}
            {words.count ? `, ${words.line}` : ` ${words.line}`}
          </span>
          <Link
            prefetch={false}
            className="primary"
            href={`/p/${product.slug}?target=${Math.round(target / 100)}#price-map`}
          >
            Ask for {money(target)} <ArrowRight size={16} />
          </Link>
          <span className="fine">Drag the red line, or use the arrow keys.</span>
        </div>
      </div>
    </div>
  );
}

export function HomeStoryPage({
  story,
  hero,
  categories,
  recent,
  note,
}: {
  /** Null for made-up fixtures: they have no story to tell. */
  story: HomeStory | null;
  /** The search box, shared with the other pages. */
  hero: ReactNode;
  categories: { id: string; name: string; count: number }[];
  recent: ReactNode;
  note: string;
}) {
  const gaps = story?.gaps ?? [];
  const thrown = story?.thrown ?? [];
  const totals = story?.totals;
  const widest = gaps[0];
  const reach = Math.max(0.1, ...gaps.map((g) => g.stores.at(-1)!.paise / g.stores[0].paise - 1)) * 1.02;
  const count = (n: number) => n.toLocaleString('en-IN');
  return (
    <div className="story">
      <section className="hero-map">
        <div className="hero-words">
          <h1>Every price has a valley.</h1>
          <p>
            Price Atlas records real prices from Indian stores, day by day. Search anything, see
            where its price stands today, and get a message when it comes down to yours.
          </p>
          {hero}
          <p className="fine">{note}</p>
        </div>
        {story && <Relief story={story} />}
      </section>

      {widest && (
        <section className="chapter" aria-labelledby="gaps-title">
          <header>
            <h2 id="gaps-title">Same product, {money(widest.gapPaise)} apart.</h2>
            <p>
              One model, one memory size, different stores. Each line runs from the cheapest store to
              the dearest. Every price carries the day we saw it.
            </p>
          </header>
          <ol className="gaps">
            {gaps.slice(0, 6).map((g) => (
              <li key={g.slug}>
                <Picture src={g.image} />
                <div className="gap-name">
                  <Link prefetch={false} href={`/p/${g.slug}`}>
                    {g.name}
                  </Link>
                  <span>{g.facts.join(', ')}</span>
                </div>
                <StoreRuler pins={g.stores} reach={reach} label={`${g.name}: prices by store`} />
                <strong className="gap-size">
                  {money(g.gapPaise)}
                  <span>apart</span>
                </strong>
              </li>
            ))}
          </ol>
        </section>
      )}

      {story && story.play.length > 0 && (
        <section className="chapter" aria-labelledby="play-title">
          <header>
            <h2 id="play-title">Name your price. We replay the last {story.dayCount} days.</h2>
            <p>
              Drag the line and count the messages you would have received. The answer comes from the
              same code that sends the real alerts, run over the prices we recorded.
            </p>
          </header>
          <PlayGround story={story} />
        </section>
      )}

      {thrown.length > 0 && (
        <section className="chapter thrown" aria-labelledby="thrown-title">
          <header>
            <h2 id="thrown-title">Too cheap to be true? It doesn’t win.</h2>
            <p>
              Far below every other listing of the same model, a wrong match is likelier than a
              bargain. We show such a price, and keep it out of the ranking and the alerts.
            </p>
          </header>
          <ul>
            {thrown.slice(0, 3).map((t) => (
              <li key={t.slug}>
                <s>{money(t.paise)}</s>
                <p>
                  <Link prefetch={false} href={`/p/${t.slug}`}>
                    {t.name}
                    {t.facts.length ? `, ${t.facts[0]}` : ''}
                  </Link>{' '}
                  at {t.store}, seen {shortDate(t.at)}. {t.listings === 1 ? 'Its' : `The other ${t.listings}`}{' '}
                  {t.listings === 1 ? 'sibling costs' : 'listings cost'} about{' '}
                  <b>{money(Math.round(t.usualPaise / 100) * 100)}</b>.
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="chapter" aria-labelledby="ask-title">
        <header>
          <h2 id="ask-title">Ask it the way you talk.</h2>
          <p>Six questions that break most shop searches. Try one.</p>
        </header>
        <ul className="asks">
          {QUESTIONS.map((q) => (
            <li key={q.ask}>
              <Link prefetch={false} href={`/search?q=${encodeURIComponent(q.ask)}`}>
                <strong>{q.ask}</strong>
                <span>{q.note}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="chapter" aria-labelledby="recent-title">
        <header>
          <h2 id="recent-title">Checked most recently.</h2>
        </header>
        {recent}
      </section>

      <section className="chapter index" aria-labelledby="index-title">
        <header>
          <h2 id="index-title">Index</h2>
          {totals && (
            <p>
              {count(totals.products)} products and {count(totals.prices)} recorded prices from{' '}
              {totals.stores} stores, over {totals.days} days.
            </p>
          )}
        </header>
        <ul>
          {categories.map((c) => (
            <li key={c.id}>
              <Link prefetch={false} href={`/category/${c.id}`}>
                <span>{c.name}</span>
                <i aria-hidden="true" />
                <b>{count(c.count)}</b>
              </Link>
            </li>
          ))}
        </ul>
        <p className="index-note">
          Some stores turn robots away. Then you see the last price with its date, or a plain link to
          the store. You never see a guess.{' '}
          <Link prefetch={false} href="/help">
            How it works
          </Link>
        </p>
      </section>
    </div>
  );
}
