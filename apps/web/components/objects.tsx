'use client';
import { useEffect, useRef } from 'react';
import { reducedMotion } from './three-loader';

/**
 * One of our own 3D objects (scripts/objects-3d.js). It stands still as an 8 KB picture and
 * turns once around when its link is touched, and once when it first comes into view.
 */
export function TurnObject({ name, delay = 0 }: { name: string; delay?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || reducedMotion()) return;
    const host = el.closest('a, button, [data-turn]') ?? el;
    let busy = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const turn = () => {
      if (busy) return;
      busy = true;
      const sheet = new Image();
      sheet.onload = () => {
        el.style.setProperty('--sheet', `url("${sheet.src}")`);
        el.classList.add('turning');
      };
      sheet.onerror = () => (busy = false);
      sheet.src = `/objects/${name}-turn.webp`;
    };
    const end = (e: AnimationEvent) => {
      if (e.animationName !== 'turn-rows') return;
      el.classList.remove('turning');
      busy = false;
    };
    // On a phone it waits for a finger: nineteen turning things would cost data on every visit.
    const small = matchMedia('(max-width: 760px)').matches;
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        seen.disconnect();
        if (small) return;
        timer = setTimeout(turn, 250 + delay);
      },
      { threshold: 0.6 },
    );
    seen.observe(el);
    host.addEventListener('pointerenter', turn);
    host.addEventListener('focusin', turn);
    el.addEventListener('animationend', end);
    return () => {
      clearTimeout(timer);
      seen.disconnect();
      host.removeEventListener('pointerenter', turn);
      host.removeEventListener('focusin', turn);
      el.removeEventListener('animationend', end);
    };
  }, [name, delay]);
  return (
    <span className="turn" ref={ref} aria-hidden="true">
      <img src={`/objects/${name}.webp`} alt="" width={400} height={400} loading="lazy" decoding="async" />
    </span>
  );
}

/** A picture on a stage that leans a little towards the pointer. */
export function Stage({ className, children }: { className: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div
      className={`${className} tilt`}
      ref={ref}
      onPointerMove={(e) => {
        const el = ref.current;
        if (!el || e.pointerType !== 'mouse' || reducedMotion()) return;
        const box = el.getBoundingClientRect();
        const x = (e.clientX - box.left) / box.width - 0.5;
        const y = (e.clientY - box.top) / box.height - 0.5;
        el.style.setProperty('--rx', `${(-y * 9).toFixed(2)}deg`);
        el.style.setProperty('--ry', `${(x * 12).toFixed(2)}deg`);
        el.style.setProperty('--gx', `${((x + 0.5) * 100).toFixed(0)}%`);
        el.style.setProperty('--gy', `${((y + 0.5) * 100).toFixed(0)}%`);
      }}
      onPointerLeave={() => {
        for (const v of ['--rx', '--ry']) ref.current?.style.removeProperty(v);
      }}
    >
      {children}
    </div>
  );
}

/** Depth lines of a chart of the sea, the way an atlas draws them. */
const LINES = Array.from({ length: 11 }, (_, i) => {
  const r = 120 + i * 74;
  const points = Array.from({ length: 73 }, (_, k) => {
    const a = (k / 72) * Math.PI * 2;
    const wave = 1 + 0.055 * Math.sin(a * 3 + i * 0.42) + 0.035 * Math.sin(a * 5 - i * 0.7);
    return `${Math.round(1000 + Math.cos(a) * r * wave * 1.12)} ${Math.round(1000 + Math.sin(a) * r * wave)}`;
  });
  return `M${points.join('L')}Z`;
});
export function DepthLines() {
  return (
    <svg className="depth" viewBox="0 0 2000 2000" aria-hidden="true">
      {LINES.map((d, i) => (
        <path key={i} d={d} style={{ animationDelay: `${i * 90}ms` }} pathLength={1} />
      ))}
    </svg>
  );
}

/** The waterline between the deep blue and the page. */
export function Waterline() {
  const wave = (a: number, b: number) =>
    `M0 60 Q 180 ${60 - a} 360 60 T 720 60 T 1080 60 T 1440 60 T 1800 60 T 2160 60 T 2520 60 T 2880 60 V ${b} H 0 Z`;
  return (
    <svg className="waterline" viewBox="0 0 1440 120" preserveAspectRatio="none" aria-hidden="true">
      <path className="w1" d={wave(46, 130)} />
      <path className="w2" d={wave(-34, 130)} />
      <path className="w3" d={wave(24, 130)} />
    </svg>
  );
}
