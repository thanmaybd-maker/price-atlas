'use client';
import { useEffect, useId, useMemo, useRef, useState, type PointerEvent } from 'react';
import { money, type Offer } from '@domain/index';
import type { Backtest } from '../../../packages/domain/target-backtest';

const DAY = 86_400_000;
export type MapLine = {
  store: string;
  /** Printed after the store: "other listing" for a sibling. */
  note?: string;
  own: boolean;
  points: { at: number; paise: number }[];
};

/** One line per store: the lowest recorded price of each day, sold-out checks left out. */
export function linesFrom(observations: Offer[], own = true, note?: string): MapLine[] {
  const stores = new Map<string, Map<number, { at: number; paise: number }>>();
  for (const o of observations) {
    if (!o.accepted || !o.stock || o.currency !== 'INR' || o.condition !== 'new') continue;
    const day = Math.floor((o.observedAt + 19_800_000) / DAY);
    const mine = stores.get(o.store) ?? new Map<number, { at: number; paise: number }>();
    stores.set(o.store, mine);
    const known = mine.get(day);
    if (!known || o.itemPrice < known.paise) mine.set(day, { at: o.observedAt, paise: o.itemPrice });
  }
  return [...stores].map(([store, days]) => ({
    store,
    own,
    note,
    points: [...days.values()].sort((a, b) => a.at - b.at),
  }));
}

export const shortDate = (at: number, year = false) =>
  new Date(at).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    ...(year ? { year: 'numeric' } : {}),
    timeZone: 'Asia/Kolkata',
  });

/** Steps a person would choose: hundreds for a phone, single rupees for a pen. */
export function priceStep(paise: number) {
  const r = paise / 100;
  return (r >= 50_000 ? 500 : r >= 10_000 ? 100 : r >= 2_000 ? 50 : r >= 500 ? 10 : 1) * 100;
}
function ticks(low: number, high: number) {
  const rough = (high - low) / 3.4;
  const power = 10 ** Math.floor(Math.log10(Math.max(1, rough)));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * power).find((s) => s >= rough) ?? 10 * power;
  const out: number[] = [];
  for (let v = Math.ceil(low / step) * step; v <= high; v += step) out.push(v);
  return out;
}

export function PriceMap({
  lines,
  target,
  onTarget,
  backtest,
  now,
}: {
  lines: MapLine[];
  target: number | null;
  onTarget: (paise: number) => void;
  backtest: Backtest;
  now: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(760);
  const [hover, setHover] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const clip = useId().replace(/[^\w]/g, '');
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watcher = new ResizeObserver(([entry]) =>
      setWidth(Math.max(280, Math.round(entry.contentRect.width))),
    );
    watcher.observe(el);
    return () => watcher.disconnect();
  }, []);

  const drawn = lines.filter((l) => l.points.length > 0);
  const narrow = width < 560;
  const height = narrow ? 260 : 330;
  const pad = { left: 14, right: narrow ? 88 : 148, top: 22, bottom: 30 };
  const all = drawn.flatMap((l) => l.points);
  const view = useMemo(() => {
    const prices = all.map((p) => p.paise);
    // The target joins the frame only while it is near the prices; a wild value must not
    // squash the line that it is compared with.
    const low = Math.min(...prices);
    const high = Math.max(...prices);
    const room = Math.max(high - low, high * 0.06);
    const near =
      target != null && target > low - room * 1.2 && target < high + room * 0.8 ? target : low;
    return {
      from: Math.min(now - 14 * DAY, Math.min(...all.map((p) => p.at)) - DAY / 2),
      min: Math.min(low, near) - room * 0.16,
      max: Math.max(high, near) + room * 0.12,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, target, now]);
  if (!drawn.length) return null;

  const x = (at: number) =>
    pad.left + ((at - view.from) / (now - view.from)) * (width - pad.left - pad.right);
  const y = (paise: number) =>
    pad.top + ((view.max - paise) / (view.max - view.min)) * (height - pad.top - pad.bottom);
  const priceAt = (py: number) =>
    view.max - ((py - pad.top) / (height - pad.top - pad.bottom)) * (view.max - view.min);
  const step = priceStep(target ?? all[0].paise);
  const ty = target == null ? null : Math.min(height - pad.bottom, Math.max(pad.top - 8, y(target)));
  const move = (event: PointerEvent) => {
    const rect = svg.current!.getBoundingClientRect();
    const raw = priceAt(((event.clientY - rect.top) / rect.height) * height);
    const clamped = Math.min(view.max, Math.max(view.min, raw));
    onTarget(Math.max(100, Math.round(clamped / step) * step));
  };
  const path = (points: MapLine['points'], end: number) =>
    points
      .map((p, i) =>
        i
          ? `H${x(p.at).toFixed(1)}V${y(p.paise).toFixed(1)}`
          : `M${x(p.at).toFixed(1)} ${y(p.paise).toFixed(1)}`,
      )
      .join('') + `H${x(end).toFixed(1)}`;
  const labels = drawn
    .map((l) => ({ l, last: l.points[l.points.length - 1] }))
    .map((r) => ({ ...r, y: y(r.last.paise) }))
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < labels.length; i++)
    labels[i].y = Math.max(labels[i].y, labels[i - 1].y + (narrow ? 26 : 30));
  const over = Math.max(0, (labels[labels.length - 1]?.y ?? 0) - (height - pad.bottom));
  if (over) for (const l of labels) l.y -= over;

  const span = now - view.from;
  const dateStep = Math.max(1, Math.round(span / DAY / (narrow ? 3 : 6)));
  const dates = Array.from({ length: Math.floor(span / DAY / dateStep) + 1 }, (_, i) => now - i * dateStep * DAY).filter(
    (at) => x(at) > 24 && x(at) < width - pad.right - 4,
  );
  const near =
    hover == null
      ? null
      : drawn
          .map((l) => {
            const past = l.points.filter((p) => p.at <= hover + DAY / 2);
            return past.length ? { l, p: past[past.length - 1] } : null;
          })
          .filter((r): r is { l: MapLine; p: { at: number; paise: number } } => r !== null);

  return (
    <div className={`pmap${dragging ? ' dragging' : ''}`} ref={box}>
      <svg
        ref={svg}
        viewBox={`0 0 ${width} ${height}`}
        width={width}
        height={height}
        role="group"
        aria-label={`Recorded prices of ${drawn.map((l) => l.store).join(', ')} since ${shortDate(view.from)}`}
        onPointerMove={(e) => {
          if (dragging) return move(e);
          const rect = svg.current!.getBoundingClientRect();
          const px = ((e.clientX - rect.left) / rect.width) * width;
          const at = view.from + ((px - pad.left) / (width - pad.left - pad.right)) * span;
          setHover(at >= view.from && at <= now ? at : null);
        }}
        onPointerLeave={() => setHover(null)}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
      >
        <defs>
          <clipPath id={`below-${clip}`}>
            <rect x={0} y={ty ?? height} width={width - pad.right} height={height} />
          </clipPath>
        </defs>
        {ticks(view.min, view.max).map((v) => (
          <g key={v} className="pmap-tick">
            <line x1={pad.left} x2={width - pad.right} y1={y(v)} y2={y(v)} />
            {/* The scale gives way where your own line runs. */}
            {(ty == null || Math.abs(y(v) - 5 - ty) > 24) && (
              <text x={pad.left} y={y(v) - 5}>
                {money(Math.round(v / 100) * 100)}
              </text>
            )}
          </g>
        ))}
        {dates.map((at) => (
          <text key={at} className="pmap-date" x={x(at)} y={height - 9} textAnchor="middle">
            {shortDate(at)}
          </text>
        ))}
        {ty != null &&
          drawn
            .filter((l) => l.own)
            .map((l) => (
              <path
                key={`valley-${l.store}`}
                className="pmap-valley"
                clipPath={`url(#below-${clip})`}
                d={`${path(l.points, Math.min(now, l.points[l.points.length - 1].at + DAY))}V0H${x(l.points[0].at)}Z`}
              />
            ))}
        {drawn.map((l, i) => {
          const last = l.points[l.points.length - 1];
          return (
            <g key={`${l.store}-${l.note ?? ''}-${i}`} className={l.own ? 'pmap-own' : 'pmap-other'}>
              <path className="pmap-line" d={path(l.points, last.at)} />
              <path
                className="pmap-since"
                d={`M${x(last.at)} ${y(last.paise)}H${width - pad.right}`}
              />
              {l.own &&
                l.points.map((p) => (
                  <circle key={p.at} cx={x(p.at)} cy={y(p.paise)} r={narrow ? 1.6 : 2.2} />
                ))}
            </g>
          );
        })}
        {labels.map(({ l, last, y: at }, i) => (
          <g key={`label-${i}`} className={`pmap-label${l.own ? ' own' : ''}`}>
            <path d={`M${width - pad.right} ${y(last.paise)}L${width - pad.right + 9} ${at}`} />
            <text x={width - pad.right + 13} y={at - 2}>
              {l.store}
            </text>
            <text x={width - pad.right + 13} y={at + 12} className="pmap-label-price">
              {money(last.paise)}
              {!narrow && now - last.at > DAY ? ` · ${shortDate(last.at)}` : ''}
            </text>
          </g>
        ))}
        {hover != null && near && near.length > 0 && !dragging && (
          <g className="pmap-hover" pointerEvents="none">
            <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={height - pad.bottom} />
            {near.map(({ l, p }, i) => (
              <circle key={i} cx={x(hover)} cy={y(p.paise)} r={4} className={l.own ? 'own' : ''} />
            ))}
          </g>
        )}
        {ty != null && target != null && (
          <g
            className="pmap-target"
            role="slider"
            tabIndex={0}
            aria-label="Your price"
            aria-orientation="vertical"
            aria-valuemin={Math.round(view.min / 100)}
            aria-valuemax={Math.round(view.max / 100)}
            aria-valuenow={Math.round(target / 100)}
            aria-valuetext={money(target)}
            onPointerDown={(e) => {
              e.preventDefault();
              (e.currentTarget as SVGGElement).focus({ preventScroll: true });
              svg.current?.setPointerCapture(e.pointerId);
              setDragging(true);
              move(e);
            }}
            onKeyDown={(e) => {
              const by: Record<string, number> = {
                ArrowUp: step,
                ArrowRight: step,
                ArrowDown: -step,
                ArrowLeft: -step,
                PageUp: step * 10,
                PageDown: -step * 10,
              };
              if (!(e.key in by)) return;
              e.preventDefault();
              onTarget(Math.max(100, target + by[e.key]));
            }}
          >
            <rect className="pmap-grip" x={0} y={ty - 22} width={width - pad.right} height={44} />
            <line x1={pad.left} x2={width - pad.right} y1={ty} y2={ty} />
            <g transform={`translate(${narrow ? 28 : 34} ${ty})`}>
              <rect className="pmap-tag" x={0} y={-15} width={narrow ? 104 : 132} height={30} rx={15} />
              <path className="pmap-arrows" d="M14 -3l4 -5l4 5M14 3l4 5l4 -5" />
              <text x={30} y={5}>
                {money(target)}
              </text>
            </g>
          </g>
        )}
        {backtest.alerts.map((a) => (
          <g
            key={a.at}
            className="pmap-alert"
            transform={`translate(${x(a.at)} ${y(a.paise)})`}
            pointerEvents="none"
          >
            <circle r={11} />
            <path d="M-4.2 2.6h8.4c-1.2-1.1-1.5-2-1.5-4.1a2.7 2.7 0 0 0-5.4 0c0 2.1-.3 3-1.5 4.1zM-1.1 4.2a1.1 1.1 0 0 0 2.2 0" />
          </g>
        ))}
      </svg>
      {hover != null && near && near.length > 0 && !dragging && (
        <div
          className="pmap-tip"
          style={{ left: Math.min(Math.max(x(hover), 76), width - pad.right - 10) }}
        >
          <strong>{shortDate(hover)}</strong>
          {near.slice(0, 4).map(({ l, p }, i) => (
            <span key={i}>
              {l.store} <b>{money(p.paise)}</b>
              {hover - p.at > DAY * 1.5 ? ` seen ${shortDate(p.at)}` : ''}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** The replay in one sentence. */
export function backtestWords(b: Backtest, days: number) {
  if (!b.checks) return { count: 0, line: 'No recorded prices to replay yet.' };
  const n = b.alerts.length;
  if (!n) return { count: 0, line: `never in the last ${days} days` };
  const last = b.alerts[n - 1];
  return {
    count: n,
    line: `${n === 1 ? 'on' : 'last on'} ${shortDate(last.at)}, at ${money(last.paise)} on ${last.store}`,
  };
}
