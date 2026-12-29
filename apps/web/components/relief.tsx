'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Pause, Play } from 'lucide-react';
import { money } from '@domain/index';
import type { PriceStory, ReliefRow } from '../../../packages/domain/price-story';
import {
  BANDS,
  MAP_INK,
  RIVER,
  TINTS,
  paintFlat,
  priceOn,
  reliefField,
  rgb,
  river,
} from '../lib/relief-field';
import { canWebGL, loadThree, reducedMotion } from './three-loader';

const W = 10;
const D = 7;
const UP = 1.35;
const DAY = 86_400_000;

type Spot = { row: number; day: number };
export const dayLabel = (firstDay: number, day: number) =>
  new Date((firstDay + day) * DAY + DAY / 2).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

/** Names a passer-by knows come first; the tour then walks once across the whole map. */
function tour(relief: ReliefRow[]): Spot[] {
  const known = /samsung|sony|iphone|apple|dell|asus|hp |lenovo|casio|philips|bose|jbl|motorola/i;
  const picks = relief
    .map((r, row) => ({ r, row }))
    .filter(({ r }) => known.test(r.name) && r.now > r.low * 1.03);
  const every = Math.max(1, Math.floor(picks.length / 9));
  return picks.filter((_, i) => i % every === 0).map(({ r, row }) => ({ row, day: r.lowDay }));
}

export function Relief({ story }: { story: PriceStory }) {
  const { relief, dayCount, firstDay } = story;
  const host = useRef<HTMLDivElement>(null);
  const flat = useRef<HTMLCanvasElement>(null);
  const flag = useRef<HTMLDivElement>(null);
  const stops = useMemo(() => tour(relief), [relief]);
  const [spot, setSpot] = useState<Spot>(() => stops[0] ?? { row: 0, day: relief[0]?.lowDay ?? 0 });
  const [playing, setPlaying] = useState(true);
  const [risen, setRisen] = useState(false);
  const spotRef = useRef(spot);
  const playingRef = useRef(playing);
  const touched = useRef(0);
  spotRef.current = spot;
  playingRef.current = playing;

  useEffect(() => {
    if (flat.current && relief.length > 3) paintFlat(flat.current, relief, dayCount);
    if (reducedMotion()) setPlaying(false);
  }, [relief, dayCount]);

  // The tour moves the flag from one real valley to the next.
  useEffect(() => {
    if (!playing || stops.length < 2) return;
    let i = 0;
    const id = setInterval(() => {
      if (document.hidden || Date.now() - touched.current < 6000) return;
      i = (i + 1) % stops.length;
      setSpot(stops[i]);
    }, 4200);
    return () => clearInterval(id);
  }, [playing, stops]);

  useEffect(() => {
    const el = host.current;
    if (!el || relief.length < 4 || !canWebGL()) return;
    let dead = false;
    let stop = () => {};
    void loadThree()
      .then((THREE) => {
        if (dead) return;
        const field = reliefField(relief, dayCount);
        const nx = Math.min(240, dayCount * 4);
        const nz = Math.min(200, relief.length * 4);
        const renderer = new THREE.WebGLRenderer({
          antialias: true,
          alpha: true,
          powerPreference: 'high-performance',
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
        const canvas: HTMLCanvasElement = renderer.domElement;
        canvas.className = 'relief-gl';
        canvas.setAttribute('aria-hidden', 'true');
        el.appendChild(canvas);
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(27, 1, 0.1, 60);

        const land = new THREE.BufferGeometry();
        const position = new Float32Array((nx + 1) * (nz + 1) * 3);
        const height = new Float32Array((nx + 1) * (nz + 1));
        const slope = new Float32Array((nx + 1) * (nz + 1) * 2);
        for (let j = 0; j <= nz; j++)
          for (let i = 0; i <= nx; i++) {
            const k = j * (nx + 1) + i;
            const u = i / nx;
            const v = j / nz;
            position[k * 3] = (u - 0.5) * W;
            position[k * 3 + 2] = (v - 0.5) * D;
            height[k] = field.at(u, v);
            slope[k * 2] =
              (field.at(Math.min(1, u + 1 / nx), v) - field.at(Math.max(0, u - 1 / nx), v)) /
              ((2 / nx) * W);
            slope[k * 2 + 1] =
              (field.at(u, Math.min(1, v + 1 / nz)) - field.at(u, Math.max(0, v - 1 / nz))) /
              ((2 / nz) * D);
          }
        const index = new Uint32Array(nx * nz * 6);
        let n = 0;
        for (let j = 0; j < nz; j++)
          for (let i = 0; i < nx; i++) {
            const a = j * (nx + 1) + i;
            const c = a + nx + 1;
            index.set([a, c, a + 1, a + 1, c, c + 1], n);
            n += 6;
          }
        land.setAttribute('position', new THREE.BufferAttribute(position, 3));
        land.setAttribute('aH', new THREE.BufferAttribute(height, 1));
        land.setAttribute('aS', new THREE.BufferAttribute(slope, 2));
        land.setIndex(new THREE.BufferAttribute(index, 1));
        const unit = (hex: string) => new THREE.Vector3(...rgb(hex).map((c) => c / 255));
        const rise = { value: 0 };
        const landMaterial = new THREE.ShaderMaterial({
          uniforms: {
            uRise: rise,
            uTint: { value: TINTS.map(unit) },
            uInk: { value: unit(MAP_INK) },
          },
          extensions: { derivatives: true },
          vertexShader: `
            attribute float aH; attribute vec2 aS;
            uniform float uRise; varying float vH; varying vec3 vN;
            void main() {
              vH = aH;
              float k = uRise * ${UP.toFixed(2)};
              vN = normalize(vec3(-aS.x * k * 1.6, 1.0, -aS.y * k * 1.6));
              gl_Position = projectionMatrix * modelViewMatrix
                * vec4(position.x, aH * k, position.z, 1.0);
            }`,
          fragmentShader: `
            uniform vec3 uTint[${TINTS.length}]; uniform vec3 uInk;
            varying float vH; varying vec3 vN;
            vec3 ramp(float h) {
              float at = clamp(h, 0.0, 0.9999) * ${(TINTS.length - 1).toFixed(1)};
              vec3 c = uTint[0];
              for (int i = 1; i < ${TINTS.length}; i++)
                c = mix(c, uTint[i], clamp(at - float(i - 1), 0.0, 1.0));
              return c;
            }
            void main() {
              float f = vH * ${BANDS.toFixed(1)};
              vec3 c = mix(ramp((floor(f) + 0.5) / ${BANDS.toFixed(1)}), ramp(vH), 0.3);
              float light = dot(normalize(vN), normalize(vec3(-0.62, 0.72, -0.32)));
              c *= 0.52 + 0.68 * max(light, 0.0);
              float d = abs(fract(f - 0.5) - 0.5) / max(fwidth(f), 0.0001);
              float line = 1.0 - smoothstep(0.55, 1.35, d);
              gl_FragColor = vec4(mix(c, uInk, line * 0.5), 1.0);
            }`,
        });
        scene.add(new THREE.Mesh(land, landMaterial));

        // The cut edge of the block, so the land reads as a model on the table.
        const edge: number[] = [];
        const edgeH: number[] = [];
        const base = -0.32;
        const wall = (steps: number, at: (t: number) => [number, number]) => {
          for (let i = 0; i < steps; i++) {
            const [u0, v0] = at(i / steps);
            const [u1, v1] = at((i + 1) / steps);
            const p0 = [(u0 - 0.5) * W, (v0 - 0.5) * D];
            const p1 = [(u1 - 0.5) * W, (v1 - 0.5) * D];
            const h0 = field.at(u0, v0);
            const h1 = field.at(u1, v1);
            const quad: [number[], number, number][] = [
              [p0, 0, h0],
              [p0, base, -1],
              [p1, 0, h1],
              [p1, 0, h1],
              [p0, base, -1],
              [p1, base, -1],
            ];
            for (const [p, y, h] of quad) {
              edge.push(p[0], y, p[1]);
              edgeH.push(h);
            }
          }
        };
        wall(nx, (t) => [t, 1]);
        wall(nz, (t) => [1, 1 - t]);
        wall(nz, (t) => [0, t]);
        wall(nx, (t) => [1 - t, 0]);
        const side = new THREE.BufferGeometry();
        side.setAttribute('position', new THREE.BufferAttribute(new Float32Array(edge), 3));
        side.setAttribute('aH', new THREE.BufferAttribute(new Float32Array(edgeH), 1));
        const sideMaterial = new THREE.ShaderMaterial({
          uniforms: { uRise: rise, uA: { value: unit('#d9c79a') }, uB: { value: unit('#a48f60') } },
          side: THREE.DoubleSide,
          vertexShader: `
            attribute float aH; uniform float uRise; varying float vY;
            void main() {
              float y = aH < 0.0 ? position.y : aH * uRise * ${UP.toFixed(2)};
              vY = y;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position.x, y, position.z, 1.0);
            }`,
          fragmentShader: `
            uniform vec3 uA; uniform vec3 uB; varying float vY;
            void main() {
              float strata = step(0.5, fract(vY * 5.0)) * 0.05;
              vec3 c = mix(uB, uA, smoothstep(${base.toFixed(2)}, 1.1, vY)) - strata;
              gl_FragColor = vec4(c, 1.0);
            }`,
        });
        scene.add(new THREE.Mesh(side, sideMaterial));

        const course = river(relief, dayCount);
        const bed: number[] = [];
        const bedH: number[] = [];
        const steps = 220;
        const uAt = (v: number) => {
          const x = v * (course.length - 1);
          const i = Math.min(course.length - 2, Math.floor(x));
          const t = x - i;
          const s = t * t * (3 - 2 * t);
          return course[i] + (course[i + 1] - course[i]) * s;
        };
        for (let i = 0; i < steps; i++) {
          const make = (v: number, sideways: number): [number, number, number] => {
            const wide = 0.035 + 0.05 * v;
            const u = Math.min(1, Math.max(0, uAt(v) + (sideways * wide) / W));
            return [(u - 0.5) * W, (v - 0.5) * D, field.at(u, v) + 0.012];
          };
          const v0 = i / steps;
          const v1 = (i + 1) / steps;
          const quad = [make(v0, -1), make(v1, -1), make(v0, 1), make(v0, 1), make(v1, -1), make(v1, 1)];
          for (const [x, z, h] of quad) {
            bed.push(x, 0, z);
            bedH.push(h);
          }
        }
        const water = new THREE.BufferGeometry();
        water.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bed), 3));
        water.setAttribute('aH', new THREE.BufferAttribute(new Float32Array(bedH), 1));
        const waterMaterial = new THREE.ShaderMaterial({
          uniforms: { uRise: rise, uC: { value: unit(RIVER) } },
          side: THREE.DoubleSide,
          vertexShader: `
            attribute float aH; uniform float uRise;
            void main() {
              gl_Position = projectionMatrix * modelViewMatrix
                * vec4(position.x, aH * uRise * ${UP.toFixed(2)} + 0.02, position.z, 1.0);
            }`,
          fragmentShader: `uniform vec3 uC; void main() { gl_FragColor = vec4(uC, 1.0); }`,
        });
        scene.add(new THREE.Mesh(water, waterMaterial));

        const poleGeometry = new THREE.CylinderGeometry(0.018, 0.018, 0.9, 8);
        poleGeometry.translate(0, 0.45, 0);
        const poleMaterial = new THREE.MeshBasicMaterial({ color: 0x0e2f26 });
        const pole = new THREE.Mesh(poleGeometry, poleMaterial);
        const knobGeometry = new THREE.SphereGeometry(0.075, 18, 12);
        const knobMaterial = new THREE.MeshBasicMaterial({ color: 0xc84129 });
        const knob = new THREE.Mesh(knobGeometry, knobMaterial);
        scene.add(pole, knob);

        let width = 0;
        let tall = 0;
        const size = () => {
          const box = el.getBoundingClientRect();
          if (!box.width || !box.height) return;
          width = box.width;
          tall = box.height;
          renderer.setSize(width, tall, false);
          camera.aspect = width / tall;
          camera.updateProjectionMatrix();
        };
        size();
        const watcher = new ResizeObserver(size);
        watcher.observe(el);

        const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
        const ray = new THREE.Raycaster();
        const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.55 * UP);
        const hit = new THREE.Vector3();
        const read = (event: PointerEvent) => {
          const box = canvas.getBoundingClientRect();
          const mx = ((event.clientX - box.left) / box.width) * 2 - 1;
          const my = -((event.clientY - box.top) / box.height) * 2 + 1;
          pointer.tx = mx;
          pointer.ty = my;
          ray.setFromCamera({ x: mx, y: my }, camera);
          if (!ray.ray.intersectPlane(plane, hit)) return;
          const u = hit.x / W + 0.5;
          const v = hit.z / D + 0.5;
          if (u < 0 || u > 1 || v < 0 || v > 1) return;
          touched.current = Date.now();
          const next = {
            row: Math.round(v * (relief.length - 1)),
            day: Math.round(u * (dayCount - 1)),
          };
          if (next.row !== spotRef.current.row || next.day !== spotRef.current.day) setSpot(next);
        };
        el.addEventListener('pointermove', read);
        el.addEventListener('pointerdown', read);

        let visible = true;
        const seen = new IntersectionObserver(([entry]) => {
          visible = entry.isIntersecting;
          if (visible) wake();
        });
        seen.observe(el);

        const still = reducedMotion();
        const place = new THREE.Vector3();
        const flagAt = { x: 0, z: 0, h: 0.5, set: false };
        const start = performance.now();
        let frame = 0;
        let last = start;
        let clock = 0;
        const draw = (now: number) => {
          frame = 0;
          const dt = Math.min(0.05, (now - last) / 1000);
          last = now;
          if (playingRef.current) clock += dt;
          const t = still ? 1 : Math.min(1, (now - start) / 1700);
          rise.value = 1 - Math.pow(1 - t, 3);
          pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 3);
          pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 3);
          const turn = -0.24 + (still ? 0 : Math.sin(clock * 0.2) * 0.11) + pointer.x * 0.08;
          const lift = 0.94 + pointer.y * 0.05;
          // Far enough that the whole block fits, whatever the shape of the panel.
          const far = Math.max(20.5, 28.5 / Math.max(0.6, camera.aspect));
          camera.position.set(
            Math.sin(turn) * Math.cos(lift) * far,
            Math.sin(lift) * far,
            Math.cos(turn) * Math.cos(lift) * far,
          );
          camera.lookAt(0, 0.25, 0.1);
          const s = spotRef.current;
          const u = s.day / Math.max(1, dayCount - 1);
          const v = s.row / Math.max(1, relief.length - 1);
          const goal = { x: (u - 0.5) * W, z: (v - 0.5) * D, h: field.at(u, v) };
          const ease = flagAt.set ? Math.min(1, dt * 7) : 1;
          flagAt.set = true;
          flagAt.x += (goal.x - flagAt.x) * ease;
          flagAt.z += (goal.z - flagAt.z) * ease;
          flagAt.h += (goal.h - flagAt.h) * ease;
          const ground = flagAt.h * rise.value * UP;
          pole.position.set(flagAt.x, ground, flagAt.z);
          knob.position.set(flagAt.x, ground + 0.9, flagAt.z);
          renderer.render(scene, camera);
          if (flag.current) {
            place.set(flagAt.x, ground + 0.98, flagAt.z).project(camera);
            const px = (place.x * 0.5 + 0.5) * width;
            const py = (-place.y * 0.5 + 0.5) * tall;
            const half = Math.min(150, width / 2 - 8);
            const cx = Math.max(half, Math.min(width - half, px));
            flag.current.style.transform = `translate(${cx.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -100%)`;
          }
          if (visible && !document.hidden) wake();
        };
        function wake() {
          if (!frame && !dead) frame = requestAnimationFrame(draw);
        }
        const back = () => {
          if (!document.hidden) {
            last = performance.now();
            wake();
          }
        };
        document.addEventListener('visibilitychange', back);
        const lost = (event: Event) => {
          event.preventDefault();
          setRisen(false);
          stop();
        };
        canvas.addEventListener('webglcontextlost', lost);
        wake();
        setRisen(true);

        stop = () => {
          stop = () => {};
          if (frame) cancelAnimationFrame(frame);
          frame = -1;
          watcher.disconnect();
          seen.disconnect();
          document.removeEventListener('visibilitychange', back);
          canvas.removeEventListener('webglcontextlost', lost);
          el.removeEventListener('pointermove', read);
          el.removeEventListener('pointerdown', read);
          for (const thing of [
            land,
            side,
            water,
            poleGeometry,
            knobGeometry,
            landMaterial,
            sideMaterial,
            waterMaterial,
            poleMaterial,
            knobMaterial,
            renderer,
          ])
            thing.dispose();
          canvas.remove();
        };
      })
      .catch(() => setRisen(false));
    return () => {
      dead = true;
      stop();
    };
  }, [relief, dayCount]);

  const row = relief[spot.row];
  if (!row) return null;
  const then = priceOn(row, spot.day);
  const extra = then.paise - row.low;
  return (
    <figure className="relief">
      <div className={`relief-stage${risen ? ' risen' : ''}`} ref={host}>
        <canvas className="relief-flat" ref={flat} aria-hidden="true" />
        <div className="relief-flag" ref={flag}>
          <Link prefetch={false} href={`/p/${row.slug}`}>
            <strong>{row.name}</strong>
            <span>
              <b>{money(then.paise)}</b> {dayLabel(firstDay, then.day)}
              {extra > 0 ? (
                <em> {money(extra)} above its valley</em>
              ) : (
                <em className="low"> its lowest price</em>
              )}
            </span>
          </Link>
        </div>
      </div>
      <figcaption>
        <span className="relief-scale" aria-hidden="true">
          {TINTS.map((c) => (
            <i key={c} style={{ background: c }} />
          ))}
        </span>
        <span>
          {relief.length} real products, {dayCount} days. Green is the cheapest day of each, brown
          the dearest. The river joins the valleys.
        </span>
        <button
          type="button"
          onClick={() => setPlaying(!playing)}
          aria-label={playing ? 'Pause the map' : 'Move the map'}
        >
          {playing ? <Pause size={15} /> : <Play size={15} />}
        </button>
      </figcaption>
    </figure>
  );
}
