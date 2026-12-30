// The 3D objects of the categories, modelled in code. A browser renders each one from 24 sides
// into one picture (public/objects/*.webp), so the page shows real depth without loading 3D.
// Used by hand: load three.js r149 as THREE, add this file, call `atlasObjects.sheet(name, size)`.
(() => {
  const T = window.THREE;
  const C = { navy: 0x12344a, tide: 0x14708a, lagoon: 0x3bb8aa, mango: 0xffa53a, coral: 0xff7552, mist: 0xf4f8fa, steel: 0xb9c9d3, ink: 0x0a1e2b };
  const mat = (color, o = {}) =>
    new T.MeshPhysicalMaterial({ color: new T.Color(color).convertSRGBToLinear(), roughness: 0.34, metalness: 0.02, clearcoat: 0.6, clearcoatRoughness: 0.25, envMapIntensity: 0.62, ...o });
  const metal = (color) => mat(color, { metalness: 0.85, roughness: 0.24 });
  const mesh = (g, m, x = 0, y = 0, z = 0) => {
    const e = new T.Mesh(g, m.isMaterial ? m : mat(m));
    e.position.set(x, y, z);
    return e;
  };
  const roundRect = (w, h, r) => {
    const s = new T.Shape();
    const [x, y] = [-w / 2, -h / 2];
    s.moveTo(x + r, y);
    s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0);
    s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2);
    s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI);
    s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
    return s;
  };
  const extrude = (shape, d, b = 0.05, m, x = 0, y = 0, z = 0) => {
    const g = new T.ExtrudeGeometry(shape, { depth: Math.max(0.001, d - 2 * b), bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelOffset: -b, bevelSegments: 5, curveSegments: 20 });
    g.translate(0, 0, -Math.max(0.001, d - 2 * b) / 2);
    return mesh(g, m, x, y, z);
  };
  /** A box with soft edges. */
  const box = (w, h, d, r, m, x, y, z) => extrude(roundRect(w, h, r), d, Math.min(0.06, d / 2.4, r), m, x, y, z);
  /** The same lying flat. */
  const slab = (w, d, h, r, m, x = 0, y = 0, z = 0) => { const e = box(w, d, h, r, m, x, y, z); e.rotation.x = -Math.PI / 2; return e; };
  const cyl = (a, b, h, m, x, y, z, seg = 64) => mesh(new T.CylinderGeometry(a, b, h, seg), m, x, y, z);
  const ring = (R, r, m, x, y, z, arc = Math.PI * 2) => mesh(new T.TorusGeometry(R, r, 28, 72, arc), m, x, y, z);
  const ball = (r, m, x, y, z) => mesh(new T.SphereGeometry(r, 48, 32), m, x, y, z);
  const turn = (points, m, x, y, z) => mesh(new T.LatheGeometry((points[0][1] > points[points.length - 1][1] ? [...points].reverse() : points).map(([a, b]) => new T.Vector2(a, b)), 72), m, x, y, z);
  const group = (...parts) => { const g = new T.Group(); parts.forEach((p) => g.add(p)); return g; };

  /** Pictures on screens: hills of a price curve, never a real brand. */
  const screen = (w, h, kind = 'wave') => {
    const c = document.createElement('canvas'); c.width = 640; c.height = Math.round((640 * h) / w);
    const x = c.getContext('2d'); const [W, H] = [c.width, c.height];
    const g = x.createLinearGradient(0, 0, W * 0.4, H); g.addColorStop(0, '#0d3a52'); g.addColorStop(0.6, '#157a8e'); g.addColorStop(1, '#43c0ae');
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    const line = (base, amp, color, k) => { x.fillStyle = color; x.beginPath(); x.moveTo(0, H); for (let i = 0; i <= 40; i++) x.lineTo((W * i) / 40, H * base - Math.sin(i / 5 + k) * H * amp - Math.sin(i / 2.3 + k) * H * amp * 0.35); x.lineTo(W, H); x.fill(); };
    if (kind === 'wave') { x.fillStyle = '#ffb14d'; x.beginPath(); x.arc(W * 0.68, H * 0.34, Math.min(W, H) * 0.13, 0, 7); x.fill(); line(0.62, 0.05, 'rgba(255,255,255,.18)', 0); line(0.72, 0.06, 'rgba(9,42,61,.45)', 1.4); line(0.85, 0.05, '#0a2c3f', 2.6); }
    if (kind === 'chart') { x.strokeStyle = 'rgba(255,255,255,.16)'; x.lineWidth = 3; for (let i = 1; i < 5; i++) { x.beginPath(); x.moveTo(W * 0.08, (H * i) / 5); x.lineTo(W * 0.92, (H * i) / 5); x.stroke(); } x.strokeStyle = '#ffb14d'; x.lineWidth = 14; x.lineJoin = 'round'; x.lineCap = 'round'; x.beginPath(); [[0.1, 0.35], [0.26, 0.42], [0.4, 0.3], [0.55, 0.58], [0.72, 0.5], [0.9, 0.74]].forEach(([a, b], i) => (i ? x.lineTo(W * a, H * b) : x.moveTo(W * a, H * b))); x.stroke(); x.fillStyle = '#fff'; x.beginPath(); x.arc(W * 0.9, H * 0.74, 17, 0, 7); x.fill(); }
    if (kind === 'keys') { x.fillStyle = '#0b2331'; x.fillRect(0, 0, W, H); x.fillStyle = '#2c4f63'; for (let r = 0; r < 5; r++) for (let k = 0; k < 13; k++) x.fillRect(14 + (k * (W - 28)) / 13, 14 + (r * (H - 28)) / 5, (W - 28) / 13 - 7, (H - 28) / 5 - 7); }
    const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = 8; return t;
  };
  const pane = (w, h, kind, x = 0, y = 0, z = 0) => {
    const g = new T.ShapeGeometry(roundRect(w, h, Math.min(w, h) * 0.07), 16);
    const uv = g.attributes.uv; const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5);
    return mesh(g, new T.MeshPhysicalMaterial({ map: screen(w, h, kind), roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.08, emissiveMap: screen(w, h, kind), emissive: 0xffffff, emissiveIntensity: 0.2 }), x, y, z);
  };
  const lens = (x, y, z, r = 0.17) => { const a = cyl(r, r, 0.12, metal(C.steel), x, y, z); const b = cyl(r * 0.72, r * 0.72, 0.13, mat(C.ink, { roughness: 0.05 }), x, y, z); a.rotation.x = b.rotation.x = Math.PI / 2; return group(a, b); };

  const things = {
    phones: () => group(box(1.55, 3.1, 0.24, 0.26, C.tide), pane(1.4, 2.95, 'wave', 0, 0, 0.125), box(0.72, 0.98, 0.1, 0.2, C.navy, 0.3, 0.92, -0.15), lens(0.12, 1.16, -0.21), lens(0.48, 0.92, -0.21), lens(0.12, 0.68, -0.21), box(0.05, 0.42, 0.1, 0.02, C.mango, 0.79, 0.5, 0)),
    laptops: () => { const lid = group(box(3.1, 2.0, 0.1, 0.14, C.steel), pane(2.92, 1.82, 'chart', 0, 0, 0.056)); lid.position.set(0, 0.42, -0.98); lid.rotation.x = -0.28; const keys = pane(2.6, 0.95, 'keys', 0, -0.515, -0.22); keys.rotation.x = -Math.PI / 2; const pad = slab(0.9, 0.5, 0.02, 0.06, C.mist, 0, -0.51, 0.62); return group(slab(3.1, 2.05, 0.15, 0.16, C.steel, 0, -0.6, 0.05), keys, pad, lid); },
    audio: () => { const cup = (s) => { const g = group(cyl(0.72, 0.72, 0.34, C.tide), ring(0.56, 0.2, mat(C.navy, { roughness: 0.75, clearcoat: 0.1 })), cyl(0.42, 0.42, 0.37, C.mango)); g.children[1].rotation.x = Math.PI / 2; g.children[1].position.y = -0.24; g.children[2].position.y = 0.02; g.rotation.z = (s * -Math.PI) / 2; g.position.set(s * 1.16, -0.62, 0); g.scale.set(1, 1, 1.16); return g; }; return group(ring(1.24, 0.12, C.mist, 0, 0.02, 0, Math.PI), ring(1.16, 0.13, mat(C.navy, { roughness: 0.7 }), 0, 0.02, 0, Math.PI), cyl(0.07, 0.07, 0.7, metal(C.steel), 1.24, -0.2, 0), cyl(0.07, 0.07, 0.7, metal(C.steel), -1.24, -0.2, 0), cup(1), cup(-1)); },
    tablets: () => { const p = group(cyl(0.075, 0.075, 2.3, C.mist), cyl(0.075, 0.01, 0.28, C.coral, 0, -1.28, 0), cyl(0.077, 0.077, 0.22, C.mango, 0, 1.1, 0)); p.position.set(1.42, -0.1, 0.22); p.rotation.z = -0.2; return group(box(2.35, 3.05, 0.18, 0.2, C.steel, -0.2, 0, 0), pane(2.15, 2.85, 'wave', -0.2, 0, 0.095), lens(-0.98, 1.16, -0.1, 0.14), p); },
    wearables: () => { const s = new T.Shape(); s.absellipse(0, 0, 0.98, 1.4, 0, Math.PI * 2, false, 0); const h = new T.Path(); h.absellipse(0, 0, 0.85, 1.27, 0, Math.PI * 2, true, 0); s.holes.push(h); const strap = extrude(s, 1.08, 0.05, mat(C.coral, { roughness: 0.6, clearcoat: 0.15 })); strap.rotation.y = Math.PI / 2; strap.position.z = -0.86; const buckle = box(1.2, 0.3, 0.2, 0.06, metal(C.steel), 0, 0, -1.76); return group(box(1.5, 1.72, 0.42, 0.42, C.navy), pane(1.24, 1.46, 'chart', 0, 0, 0.216), box(0.14, 0.34, 0.2, 0.06, C.mango, 0.79, 0.24, 0), strap, buckle); },
    monitors: () => group(box(3.3, 2.0, 0.14, 0.12, C.navy, 0, 0.35, 0), pane(3.14, 1.84, 'chart', 0, 0.35, 0.075), box(0.36, 0.9, 0.14, 0.06, C.steel, 0, -0.85, -0.1), cyl(0.85, 0.92, 0.1, C.steel, 0, -1.3, 0)),
    tvs: () => group(box(3.7, 2.16, 0.12, 0.06, C.ink, 0, 0.25, 0), pane(3.58, 2.04, 'wave', 0, 0.25, 0.066), box(0.12, 0.42, 0.7, 0.05, C.steel, 1.15, -1.02, 0.02), box(0.12, 0.42, 0.7, 0.05, C.steel, -1.15, -1.02, 0.02), slab(1.7, 0.4, 0.2, 0.08, C.tide, 0, -1.13, 0.35)),
    beauty: () => { const tip = turn([[0, 0.95], [0.12, 0.93], [0.26, 0.8], [0.33, 0.6], [0.33, -0.5], [0, -0.5]], mat(C.coral, { roughness: 0.28 }), 0, 0.72, 0); const cap = turn([[0, 0.8], [0.46, 0.8], [0.5, 0.74], [0.5, -0.8], [0, -0.8]], C.navy, 1.12, -0.62, 0.1); return group(cyl(0.52, 0.52, 1.0, C.navy, -0.35, -0.92, 0), cyl(0.44, 0.44, 0.5, metal(C.mango), -0.35, -0.22, 0), (tip.position.set(-0.35, 0.42, 0), tip), cap, ring(0.5, 0.035, metal(C.mango), 1.12, -1.25, 0.1)).children.reduce((g, c) => (c.geometry?.type === 'TorusGeometry' && (c.rotation.x = Math.PI / 2), g.add(c.clone()), g), new T.Group()); },
    'personal-care': () => group(turn([[0, -1.5], [0.72, -1.5], [0.82, -1.4], [0.82, 0.2], [0.72, 0.48], [0.34, 0.66], [0.34, 0.8], [0, 0.8]], C.lagoon), cyl(0.832, 0.832, 0.95, C.mist, 0, -0.6, 0), cyl(0.38, 0.38, 0.3, C.navy, 0, 0.88, 0), cyl(0.1, 0.1, 0.5, C.navy, 0, 1.2, 0), box(1.0, 0.18, 0.34, 0.08, C.navy, 0.24, 1.46, 0), ball(0.16, C.mango, 0, -0.6, 0.76)),
    'home-kitchen': () => { const h = (s) => { const a = ring(0.26, 0.075, C.navy, s * 1.34, 0.1, 0); a.rotation.x = Math.PI / 2; return a; }; return group(turn([[0, -0.95], [1.12, -0.95], [1.28, -0.8], [1.3, 0.35], [1.2, 0.35], [1.18, -0.78], [0, -0.84]], C.coral), turn([[0, 0.72], [0.5, 0.68], [1.0, 0.52], [1.33, 0.36], [1.33, 0.3], [0, 0.3]], C.mist), ball(0.17, C.navy, 0, 0.86, 0), ring(1.31, 0.045, metal(C.steel), 0, 0.33, 0), h(1), h(-1)).children.reduce((g, c) => { if (c.geometry.type === 'TorusGeometry' && Math.abs(c.position.x) < 0.1) c.rotation.x = Math.PI / 2; g.add(c.clone()); return g; }, new T.Group()); },
    furniture: () => { const leg = (x, z) => cyl(0.09, 0.06, 0.5, 0xc98a4b, x, -1.25, z); return group(box(2.3, 0.62, 1.8, 0.24, C.tide, 0, -0.68, 0), box(1.62, 0.42, 1.5, 0.18, C.lagoon, 0, -0.24, 0.16), box(2.0, 1.75, 0.55, 0.3, C.tide, 0, 0.32, -0.7), box(0.46, 1.15, 1.75, 0.2, C.tide, 1.14, -0.3, 0), box(0.46, 1.15, 1.75, 0.2, C.tide, -1.14, -0.3, 0), (() => { const c = box(0.82, 0.82, 0.34, 0.2, C.mango, 0.36, 0.3, -0.26); c.rotation.set(-0.25, 0, 0.2); return c; })(), leg(0.9, 0.65), leg(-0.9, 0.65), leg(0.9, -0.65), leg(-0.9, -0.65)); },
    appliances: () => { const glass = mat(0x1b5b72, { roughness: 0.05, clearcoat: 1 }); const drum = ball(0.66, glass, 0, -0.3, 0.86); drum.scale.z = 0.35; return group(box(2.35, 2.85, 1.95, 0.16, C.mist), box(2.15, 0.44, 0.1, 0.08, C.navy, 0, 1.08, 0.98), ring(0.76, 0.13, metal(C.steel), 0, -0.3, 0.99), drum, (() => { const k = cyl(0.14, 0.14, 0.14, C.mango, 0.76, 1.08, 1.06); k.rotation.x = Math.PI / 2; return k; })(), box(0.7, 0.16, 0.04, 0.05, C.lagoon, -0.5, 1.08, 1.04)); },
    computers: () => { const fan = (y, c) => { const b = group(ring(0.4, 0.055, new T.MeshStandardMaterial({ color: new T.Color(c).convertSRGBToLinear(), emissive: new T.Color(c).convertSRGBToLinear(), emissiveIntensity: 0.9 })), cyl(0.12, 0.12, 0.08, C.steel)); b.children[1].rotation.x = Math.PI / 2; for (let i = 0; i < 7; i++) { const f = box(0.1, 0.3, 0.03, 0.04, 0x2b5164); f.position.set(Math.cos((i / 7) * 6.283) * 0.24, Math.sin((i / 7) * 6.283) * 0.24, 0); f.rotation.z = (i / 7) * 6.283 - 1.2; b.add(f); } b.position.set(0, y, 1.13); return b; }; const side = box(2.0, 2.7, 0.03, 0.1, mat(0x2a6f86, { roughness: 0.05, transparent: true, opacity: 0.75 }), 0.79, 0, 0); side.rotation.y = Math.PI / 2; return group(box(1.5, 3.05, 2.2, 0.12, C.ink), fan(0.92, C.lagoon), fan(0, C.mango), fan(-0.92, C.lagoon), side, box(0.9, 0.04, 0.05, 0.02, C.mango, 0, 1.42, 1.1)); },
    accessories: () => { const b = ball(1, C.mist); b.scale.set(0.92, 0.62, 1.45); const d = ball(1.003, C.navy); d.scale.set(0.925, 0.5, 1.452); d.position.y = -0.13; const w = cyl(0.17, 0.17, 0.16, C.mango, 0, 0.52, -0.72); w.rotation.z = Math.PI / 2; const l = box(0.03, 0.9, 0.05, 0.012, C.steel, 0, 0.6, -0.72); l.rotation.x = Math.PI / 2 - 0.33; const c = mesh(new T.TubeGeometry(new T.CatmullRomCurve3([[0, 0, -1.38], [0.02, -0.2, -1.56], [0.3, -0.42, -1.66], [0.72, -0.5, -1.5], [0.98, -0.52, -1.1]].map((p) => new T.Vector3(...p))), 60, 0.05, 14), C.tide); return group(b, d, w, l, c); },
    fashion: () => { const s = new T.Shape(); [[-0.42, 1.3], [-0.95, 1.12], [-1.62, 0.42], [-1.12, 0.02], [-0.86, 0.28], [-0.86, -1.4], [0.86, -1.4], [0.86, 0.28], [1.12, 0.02], [1.62, 0.42], [0.95, 1.12], [0.42, 1.3]].forEach(([a, b], i) => (i ? s.lineTo(a, b) : s.moveTo(a, b))); s.quadraticCurveTo(0, 0.78, -0.42, 1.3); const t = (z) => { const p = pane(0.62, 0.62, 'wave', 0, 0.02, z); if (z < 0) p.rotation.y = Math.PI; return p; }; return group(extrude(s, 0.5, 0.2, mat(C.lagoon, { roughness: 0.72, clearcoat: 0.08 })), t(0.256)); },
    books: () => { const book = (w, d, h, c, y, r) => { const g = group(slab(w, d, 0.07, 0.05, c, 0, h / 2, 0), slab(w, d, 0.07, 0.05, c, 0, -h / 2, 0), box(w - 0.12, h - 0.06, d - 0.14, 0.02, mat(0xfbf7ec, { roughness: 0.9, clearcoat: 0 }), 0.04, 0, 0), box(0.08, h + 0.06, d, 0.03, c, -w / 2 + 0.03, 0, 0)); g.position.y = y; g.rotation.y = r; return g; }; return group(book(2.6, 1.9, 0.5, C.tide, -0.85, 0.1), book(2.35, 1.75, 0.42, C.mango, -0.33, -0.16), book(2.45, 1.8, 0.56, C.navy, 0.22, 0.22), (() => { const m = slab(0.2, 1.1, 0.03, 0.02, C.coral, 0.5, 0.54, 0.5); m.rotation.z = 0.2; return m; })()); },
    stationery: () => { const pencil = (c, x, r) => { const g = group(cyl(0.2, 0.2, 2.3, c, 0, 0, 0, 6), cyl(0.2, 0.05, 0.42, 0xf0cf9c, 0, -1.36, 0, 24), cyl(0.05, 0.0, 0.14, C.ink, 0, -1.64, 0, 24), cyl(0.205, 0.205, 0.2, metal(C.steel), 0, 1.24, 0), cyl(0.2, 0.2, 0.22, C.coral, 0, 1.44, 0)); g.position.x = x; g.rotation.z = r; return g; }; const cup = turn([[0, -1.5], [0.78, -1.5], [0.84, -1.42], [0.84, 0.05], [0.74, 0.05], [0.74, -1.35], [0, -1.38]], C.tide); const a = pencil(C.mango, -0.28, 0.16); const b = pencil(C.lagoon, 0.32, -0.22); [a, b].forEach((p) => { p.rotation.x = Math.PI; p.position.y = 0.45; }); b.position.z = 0.22; const rul = box(0.4, 2.7, 0.07, 0.04, C.mist, 0.02, 0.28, -0.35); rul.rotation.z = 0.05; return group(cup, a, b, rul); },
    services: () => { const s = new T.Shape(); s.moveTo(0, 1.5); s.quadraticCurveTo(0.7, 1.18, 1.3, 1.1); s.quadraticCurveTo(1.42, -0.7, 0, -1.55); s.quadraticCurveTo(-1.42, -0.7, -1.3, 1.1); s.quadraticCurveTo(-0.7, 1.18, 0, 1.5); const k = new T.Shape(); [[-0.62, 0.02], [-0.4, 0.24], [-0.12, -0.04], [0.5, 0.6], [0.72, 0.38], [-0.12, -0.48]].forEach(([a, b], i) => (i ? k.lineTo(a, b) : k.moveTo(a, b))); const inner = extrude(s, 0.5, 0.12, C.tide); inner.scale.set(0.84, 0.84, 1.1); return group(extrude(s, 0.46, 0.14, C.mist), inner, extrude(k, 0.2, 0.05, C.mango, 0, 0, 0.32), (() => { const b = extrude(k, 0.2, 0.05, C.mango, 0, 0, -0.32); b.rotation.y = Math.PI; return b; })()); },
    other: () => group(box(2.2, 1.65, 2.2, 0.08, C.tide, 0, -0.5, 0), box(2.36, 0.5, 2.36, 0.08, C.lagoon, 0, 0.52, 0), box(0.42, 1.68, 2.24, 0.03, C.mango, 0, -0.5, 0), box(2.24, 1.68, 0.42, 0.03, C.mango, 0, -0.5, 0), box(0.42, 0.53, 2.4, 0.03, C.mango, 0, 0.52, 0), box(2.4, 0.53, 0.42, 0.03, C.mango, 0, 0.52, 0), (() => { const l = (s) => { const r = ring(0.36, 0.11, C.mango, s * 0.38, 1.02, 0); r.scale.set(1, 0.72, 1); r.rotation.z = s * 0.5; return r; }; return group(l(1), l(-1), ball(0.17, C.mango, 0, 0.88, 0)); })()),
    tag: () => { const s = new T.Shape(); s.moveTo(-1.0, -1.55); s.lineTo(1.0, -1.55); s.lineTo(1.0, 0.75); s.lineTo(0.38, 1.45); s.lineTo(-0.38, 1.45); s.lineTo(-1.0, 0.75); s.lineTo(-1.0, -1.55); const hole = new T.Path(); hole.absarc(0, 0.98, 0.17, 0, Math.PI * 2, true); s.holes.push(hole); const bar = (w, y, x = 0) => box(w, 0.17, 0.1, 0.05, C.mist, x, y, 0.16); const leg = box(0.17, 0.98, 0.1, 0.05, C.mist, 0.06, -0.86, 0.16); leg.rotation.z = 0.7; const rupee = group(bar(1.0, 0.34), bar(1.0, 0.0), (() => { const c = mesh(new T.TorusGeometry(0.34, 0.085, 18, 40, Math.PI), C.mist, 0.0, 0.0, 0.16); c.rotation.z = -Math.PI / 2; return c; })(), bar(0.42, -0.34, -0.2), leg); rupee.position.y = 0.05; const cord = mesh(new T.TubeGeometry(new T.CatmullRomCurve3([[0, 0.98, 0.1], [0.25, 1.5, 0.35], [0.75, 1.75, 0.1], [0.45, 1.55, -0.35], [0, 0.98, -0.1]].map((p) => new T.Vector3(...p))), 80, 0.045, 14), C.navy); return group(extrude(s, 0.26, 0.09, C.mango), rupee, cord); },
    bell: () => group(turn([[0, 1.15], [0.24, 1.12], [0.52, 0.95], [0.76, 0.5], [0.86, -0.3], [1.02, -0.72], [1.22, -0.96], [1.2, -1.06], [0, -1.06]], C.mango), ball(0.26, C.coral, 0, -1.18, 0), ball(0.17, C.navy, 0, 1.28, 0), (() => { const r = ring(1.03, 0.06, C.navy, 0, -0.72, 0); r.rotation.x = Math.PI / 2; return r; })()),
    lens: () => { const g = group(ring(0.98, 0.17, C.navy), cyl(0.95, 0.95, 0.09, mat(0x9fdfe2, { transparent: true, opacity: 0.5, roughness: 0.03, clearcoat: 1 })), cyl(0.17, 0.2, 0.36, metal(C.steel), 0, -1.26, 0), cyl(0.22, 0.24, 1.25, C.mango, 0, -2.02, 0)); g.children[1].rotation.x = Math.PI / 2; g.position.y = 0.72; g.rotation.z = 0.6; return group(g); },
  };

  let set = null;
  const stage = (size) => {
    if (set) return set;
    const r = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.setPixelRatio(2); r.setSize(size, size, false); r.outputEncoding = T.sRGBEncoding; r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 1.0; r.setClearColor(0, 0);
    // A soft studio: a bright ceiling, a warm window, a cool wall.
    const room = new T.Scene(); room.background = new T.Color(0x4a6576).convertSRGBToLinear();
    const lamp = (c, i, w, h, x, y, z) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(i), side: T.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m); };
    lamp(0xffffff, 5, 7, 5, 0, 8, 3); lamp(0xffe3bd, 4, 3, 7, 8, 2, 4); lamp(0xcfeaff, 2.4, 4, 8, -8, 1, 3); lamp(0xffffff, 1, 10, 2, 0, -7, 5);
    const env = new T.PMREMGenerator(r).fromScene(room, 0.03).texture;
    const scene = new T.Scene(); scene.environment = env;
    const key = new T.DirectionalLight(0xfff1dd, 1.5); key.position.set(4, 7, 6); const rim = new T.DirectionalLight(0x9fd8ff, 0.9); rim.position.set(-6, 3, -5);
    scene.add(key, rim, new T.AmbientLight(0xdfeef6, 0.25));
    const cam = new T.PerspectiveCamera(26, 1, 0.1, 60); cam.position.set(0, 2.5, 9.6); cam.lookAt(0, 0, 0);
    return (set = { r, scene, cam });
  };
  window.atlasObjects = {
    names: Object.keys(things),
    /** 24 views, 6 by 4, on one transparent canvas. */
    sheet(name, size = 240, columns = 6, rows = 4, from = -0.52) {
      const { r, scene, cam } = stage(size);
      const inner = things[name]();
      const b = new T.Box3().setFromObject(inner); const mid = b.getCenter(new T.Vector3()); const dim = b.getSize(new T.Vector3());
      inner.position.sub(mid);
      const thing = group(inner); const wide = Math.hypot(dim.x, dim.z);
      thing.scale.setScalar(3.85 / Math.max(wide * 0.97, dim.y * 1.06));
      scene.add(thing);
      const out = document.createElement('canvas'); out.width = size * columns; out.height = size * rows; const x = out.getContext('2d');
      x.imageSmoothingQuality = 'high';
      const n = columns * rows;
      for (let i = 0; i < n; i++) {
        thing.rotation.y = from + (i / n) * Math.PI * 2;
        r.render(scene, cam);
        x.drawImage(r.domElement, (i % columns) * size, Math.floor(i / columns) * size, size, size);
      }
      scene.remove(thing);
      return out;
    },
  };
})();
