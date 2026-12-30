'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { canWebGL, loadThree, reducedMotion } from './three-loader';

// Three counter-rotating rings of price tags. Drag or scroll to spin them faster;
// fast spins push the tags back into depth. The phrase in the middle cycles.
const WORDS = ['Search.', 'Compare.', 'Track.', 'Save.'];
const UNIQUE = 24;

const post = `
  uniform sampler2D tDiffuse; uniform vec2 iResolution; uniform float iTime;
  uniform float uShift; uniform float uGrain; uniform float uVig; uniform float uReveal;
  varying vec2 vUv;
  float rnd(vec2 co){ float dt = dot(co, vec2(12.9898, 78.233)); return fract(sin(mod(dt, 3.14)) * 43758.5453); }
  void main(){
    vec2 uv = vUv;
    float n = rnd(uv + iTime) * 0.5 + 0.5;
    vec2 off = uShift * vec2(cos(n), sin(n));
    vec4 t = texture2D(tDiffuse, uv + off * 0.5);
    vec3 col = vec3(texture2D(tDiffuse, uv + off).r, t.g, texture2D(tDiffuse, uv + off * 0.25).b);
    col += (rnd(uv + iTime) - 0.5) * uGrain * t.a;
    // The canvas is see-through: tags dissolve into the water with their distance from the ring.
    vec2 p = uv - 0.5; p.x *= iResolution.x / iResolution.y;
    float k = 1.0 - smoothstep(0.47, 0.74, length(p)) * uVig;
    vec2 e = smoothstep(vec2(0.0), vec2(0.1, 0.03), uv) * smoothstep(vec2(0.0), vec2(0.005, 0.03), 1.0 - uv);
    k *= e.x * e.y;
    // circular reveal
    k *= 1.0 - smoothstep(-0.2, 0.0, length(p) - uReveal * sqrt(2.2));
    gl_FragColor = vec4(col, t.a) * k;
  }`;

export type HeroTag = {
  slug: string;
  name: string;
  store: string;
  paise: number;
  /** A picture from this site: the product's own, or our 3D object of its shelf. */
  picture: string | null;
};
const W = 320;
const H = 400;

/** A real price tag: picture, name, price and shop of something in the catalogue. */
function paint(
  x: CanvasRenderingContext2D,
  tag: HeroTag | undefined,
  picture: HTMLImageElement | null,
  look: { ink: string; accent: string; surface: string },
) {
  const r = 26;
  x.clearRect(0, 0, W, H);
  x.fillStyle = look.surface;
  x.beginPath();
  x.moveTo(r, 0);
  x.arcTo(W, 0, W, H, r);
  x.arcTo(W, H, 0, H, r);
  x.arcTo(0, H, 0, 0, r);
  x.arcTo(0, 0, W, 0, r);
  x.closePath();
  x.fill();
  x.strokeStyle = 'rgba(0,0,0,0.08)';
  x.lineWidth = 3;
  x.stroke();
  // punched hole like a shop tag
  x.globalCompositeOperation = 'destination-out';
  x.beginPath();
  x.arc(W / 2, 28, 11, 0, Math.PI * 2);
  x.fill();
  x.globalCompositeOperation = 'source-over';
  if (!tag) return;
  if (picture) {
    x.fillStyle = '#fff';
    x.fillRect(24, 52, W - 48, 172);
    const k = Math.min((W - 72) / picture.naturalWidth, 156 / picture.naturalHeight);
    const [w, h] = [picture.naturalWidth * k, picture.naturalHeight * k];
    x.drawImage(picture, (W - w) / 2, 60 + (156 - h) / 2, w, h);
  }
  x.fillStyle = look.ink;
  x.textAlign = 'left';
  x.font = '600 23px "Schibsted Grotesk", system-ui, sans-serif';
  const lines = [''];
  for (const word of tag.name.split(/\s+/)) {
    const longer = `${lines[lines.length - 1]} ${word}`.trim();
    if (x.measureText(longer).width <= W - 48) lines[lines.length - 1] = longer;
    else if (lines.length < 2) lines.push(word);
    else {
      lines[1] = `${lines[1]}…`;
      break;
    }
  }
  lines.forEach((line, i) => x.fillText(line, 24, 260 + i * 28, W - 48));
  x.font = '800 40px "Schibsted Grotesk", system-ui, sans-serif';
  x.fillStyle = look.accent;
  x.fillText(`₹${Math.round(tag.paise / 100).toLocaleString('en-IN')}`, 24, 342, W - 48);
  x.fillStyle = look.ink;
  x.globalAlpha = 0.65;
  x.font = '500 20px "Instrument Sans", system-ui, sans-serif';
  x.fillText(tag.store, 24, 374, W - 48);
  x.globalAlpha = 1;
}

export function RingHero({
  theme = 'light',
  tags = [],
  onOpen,
}: {
  theme?: 'light' | 'dark';
  tags?: HeroTag[];
  /** A tap on a tag opens the product on it. */
  onOpen?: (slug: string) => void;
}) {
  const open = useRef(onOpen);
  open.current = onOpen;
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [word, setWord] = useState(0);
  const [ready, setReady] = useState(false);
  const [paused, setPaused] = useState(false);
  const [available, setAvailable] = useState(true);

  useEffect(() => {
    if (reducedMotion() || paused) return;
    const iv = setInterval(() => setWord((w) => (w + 1) % WORDS.length), 1800);
    return () => clearInterval(iv);
  }, [paused]);

  useEffect(() => {
    const F = frame.current;
    const cv = canvas.current;
    if (!F || !cv) return;
    if (!canWebGL()) {
      setReady(true);
      setAvailable(false);
      return;
    }
    let stop = () => {};
    let cancelled = false;
    loadThree()
      .then((T: any) => {
        if (cancelled) return;
        const reduce = reducedMotion() || paused;
        const r = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
        r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        r.outputEncoding = T.sRGBEncoding;
        r.setClearColor(0x000000, 0);
        const scene = new T.Scene();
        // The rings lie a little back in space and follow the pointer, so the circle has depth.
        const world = new T.Group();
        scene.add(world);
        const lean = { x: -0.3, y: 0.12 };
        const want = { ...lean };
        world.rotation.set(lean.x, lean.y, 0);
        const cam = new T.PerspectiveCamera(50, 1, 0.1, 400);
        // Far enough to see the first ring whole.
        cam.position.set(0, 0, 18.6);
        // The tags are paper in both themes: they hang in the same water.
        const look = { ink: '#0b2a3c', accent: '#0b6b83', surface: '#ffffff' };
        const boards = Array.from({ length: UNIQUE }, (_, i) => {
          const board = document.createElement('canvas');
          board.width = W;
          board.height = H;
          const x = board.getContext('2d') as CanvasRenderingContext2D;
          const tag = tags.length ? tags[i % tags.length] : undefined;
          const texture = new T.CanvasTexture(board);
          texture.encoding = T.sRGBEncoding;
          texture.anisotropy = 4;
          paint(x, tag, null, look);
          return { x, tag, texture, picture: null as HTMLImageElement | null };
        });
        const textures = boards.map((b) => b.texture);
        let redraw = () => {};
        const again = (b: (typeof boards)[number]) => {
          if (cancelled) return;
          paint(b.x, b.tag, b.picture, look);
          b.texture.needsUpdate = true;
          redraw();
        };
        for (const b of boards) {
          if (!b.tag?.picture?.startsWith('/')) continue;
          const picture = new Image();
          picture.onload = () => {
            b.picture = picture;
            again(b);
          };
          picture.src = b.tag.picture;
        }
        void Promise.all([
          document.fonts.load('800 40px "Schibsted Grotesk"', '₹1'),
          document.fonts.load('600 23px "Schibsted Grotesk"', 'a'),
          document.fonts.load('500 19px "DM Mono"', 'a'),
        ])
          .then(() => boards.forEach(again))
          .catch(() => {});

        const sum = (n: number) => (n * (n + 1)) / 2;
        const RINGS = 3;
        const UNIT = 12;
        const R = 6.4;
        const rings: any[] = [];
        const lines: any[] = [];
        const geos: any[] = [];
        const mats: any[] = [];
        const meshes: any[] = [];
        for (let i = 0; i < RINGS; i++) {
          const n = (sum(i + 1) - sum(i)) * UNIT;
          const ring = new T.Group();
          world.add(ring);
          rings.push(ring);
          const s = 0.004 * 0.8 * (i * 0.36 + 1);
          const geo = new T.PlaneGeometry(256 * s * 2.75, 320 * s * 2.75);
          geos.push(geo);
          for (let j = 0; j < n; j++) {
            const line = new T.Group();
            ring.add(line);
            lines.push(line);
            const which = (j + i * 7) % UNIQUE;
            const mat = new T.MeshBasicMaterial({ map: textures[which], transparent: true });
            mats.push(mat);
            const mesh = new T.Mesh(geo, mat);
            mesh.userData.slug = boards[which].tag?.slug;
            meshes.push(mesh);
            mesh.position.x = R * (i + 1);
            mesh.rotation.z = -Math.PI / 2;
            line.rotation.z = (j / n) * Math.PI * 2;
            line.add(mesh);
          }
        }

        // render to a target, then grade it in one full-screen pass
        const target = new T.WebGLRenderTarget(1, 1, { samples: 4 });
        target.texture.encoding = T.sRGBEncoding;
        const postScene = new T.Scene();
        const postCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
        const U = {
          tDiffuse: { value: target.texture },
          iResolution: { value: new T.Vector2(1, 1) },
          iTime: { value: 0 },
          uShift: { value: 0.0014 },
          uGrain: { value: 0.02 },
          uVig: { value: 1 },
          uReveal: { value: reduce ? 1 : 0 },
        };
        const quad = new T.Mesh(
          new T.PlaneGeometry(2, 2),
          new T.ShaderMaterial({
            uniforms: U,
            transparent: true,
            blending: T.NoBlending,
            vertexShader:
              'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
            fragmentShader: post,
          }),
        );
        postScene.add(quad);

        const resize = () => {
          const b = F.getBoundingClientRect();
          r.setSize(b.width, b.height, false);
          const pr = r.getPixelRatio();
          target.setSize(b.width * pr, b.height * pr);
          U.iResolution.value.set(b.width, b.height);
          cam.aspect = b.width / Math.max(1, b.height);
          cam.updateProjectionMatrix();
        };
        const ro = new ResizeObserver(resize);
        ro.observe(F);
        resize();

        // wheel over the hero and drags both add spin; the page still scrolls normally
        let target2 = 0;
        let cur = 0;
        let delta = 0;
        const wheel = (e: WheelEvent) => (target2 += e.deltaY);
        let drag: { x: number; y: number } | null = null;
        let start = { x: 0, y: 0 };
        const down = (e: PointerEvent) => {
          drag = { x: e.clientX, y: e.clientY };
          start = drag;
        };
        const ray = new T.Raycaster();
        // A tap without a drag opens the product on the tag under it.
        const tap = (e: MouseEvent) => {
          if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) return;
          const box = cv.getBoundingClientRect();
          ray.setFromCamera(
            new T.Vector2(
              ((e.clientX - box.left) / box.width) * 2 - 1,
              1 - ((e.clientY - box.top) / box.height) * 2,
            ),
            cam,
          );
          const slug = ray.intersectObjects(meshes)[0]?.object.userData.slug;
          if (slug) open.current?.(slug);
        };
        const move = (e: PointerEvent) => {
          const box = F.getBoundingClientRect();
          want.y = 0.12 + Math.max(-1, Math.min(1, ((e.clientX - box.left) / box.width) * 2 - 1)) * 0.2;
          want.x = -0.3 + Math.max(-1, Math.min(1, ((e.clientY - box.top) / box.height) * 2 - 1)) * 0.14;
          if (!drag) return;
          const dx = e.clientX - drag.x;
          const dy = e.clientY - drag.y;
          target2 -= (dx || dy) * 2;
          drag = { x: e.clientX, y: e.clientY };
        };
        const up = () => (drag = null);
        F.addEventListener('wheel', wheel, { passive: true });
        cv.addEventListener('pointerdown', down);
        cv.addEventListener('click', tap);
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);

        const p = { reveal: U.uReveal.value, enter: reduce ? 1 : 0, speed: reduce ? 0 : 10 };
        const t0 = performance.now();
        const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
        let visible = true;
        let raf = 0;
        const draw = (now: number) => {
          const el = (now - t0) / 1000;
          if (!reduce) {
            p.reveal = ease(Math.min(1, el / 1.0));
            const k = ease(Math.min(1, el / 1.5));
            p.enter = k;
            p.speed = 10 + (1 - 10) * k;
          }
          const prev = cur;
          cur += (target2 - cur) * 0.1;
          delta = cur - prev;
          rings.forEach((ring, i) => {
            ring.rotation.z += 0.0025 * (i % 2 === 1 ? -1 : 1) * (1 + delta) * p.speed;
          });
          lean.x += (want.x - lean.x) * 0.05;
          lean.y += (want.y - lean.y) * 0.05;
          world.rotation.set(lean.x, lean.y, 0);
          const z = -100 * Math.min(1, Math.max(-1, delta / 1000)) + 10 * (1 - p.enter);
          lines.forEach((l) => (l.position.z = z));
          U.uReveal.value = p.reveal;
          U.iTime.value = el;
          r.setRenderTarget(target);
          r.render(scene, cam);
          r.setRenderTarget(null);
          r.render(postScene, postCam);
        };
        const loop = () => {
          cancelAnimationFrame(raf);
          const f = (n: number) => {
            if (!visible) return;
            draw(n);
            raf = requestAnimationFrame(f);
          };
          raf = requestAnimationFrame(f);
        };
        const io = new IntersectionObserver(
          (es) => {
            visible = es[0].isIntersecting && document.visibilityState !== 'hidden';
            if (visible && !reduce) loop();
          },
          { threshold: 0.01 },
        );
        const visibility = () => {
          visible =
            document.visibilityState !== 'hidden' &&
            F.getBoundingClientRect().bottom > 0 &&
            F.getBoundingClientRect().top < window.innerHeight;
          if (visible && !reduce) loop();
        };
        document.addEventListener('visibilitychange', visibility);
        io.observe(F);
        if (reduce) {
          draw(t0);
          redraw = () => draw(performance.now());
        }
        else loop();
        setReady(true);
        stop = () => {
          cancelAnimationFrame(raf);
          io.disconnect();
          document.removeEventListener('visibilitychange', visibility);
          ro.disconnect();
          F.removeEventListener('wheel', wheel);
          cv.removeEventListener('pointerdown', down);
          cv.removeEventListener('click', tap);
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          textures.forEach((t) => t.dispose());
          geos.forEach((g) => g.dispose());
          mats.forEach((m) => m.dispose());
          target.dispose();
          quad.geometry.dispose();
          quad.material.dispose();
          r.dispose();
        };
      })
      .catch(() => {
        if (!cancelled) {
          setReady(true);
          setAvailable(false);
        }
      });
    return () => {
      cancelled = true;
      stop();
    };
  }, [paused, theme, tags]);

  const w = WORDS[word];
  return (
    <div className={`v2-ring${ready ? ' ready' : ''}${paused ? ' paused' : ''}`} ref={frame}>
      <canvas
        ref={canvas}
        role="img"
        aria-label="Three rings of real price tags turning around the words search, compare, track, save"
      />
      <div className="v2-ring-load" aria-hidden="true">
        {'LOADING'.split('').map((ch, i) => (
          <span key={i} style={{ '--i': i } as CSSProperties}>
            {ch}
          </span>
        ))}
      </div>
      <div className="v2-ring-copy">
        <p className="v2-ring-word" aria-live="off">
          <span className="sr-only">Search. Compare. Track. Save.</span>
          <span key={word} aria-hidden="true">
            {w.split('').map((ch, i) => (
              <span key={i} style={{ '--i': i } as CSSProperties}>
                {ch}
              </span>
            ))}
          </span>
        </p>
        <p className="v2-ring-hint">
          {available
            ? paused
              ? 'Animation paused'
              : 'Drag to spin, tap a tag to open it'
            : 'Compare real prices across shops'}
        </p>
      </div>
      {available && (
        <button
          type="button"
          className="v2-ring-pause"
          aria-pressed={paused}
          onClick={() => setPaused((value) => !value)}
        >
          {paused ? 'Play animation' : 'Pause animation'}
        </button>
      )}
    </div>
  );
}
