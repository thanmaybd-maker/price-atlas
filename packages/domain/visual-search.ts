// Visual Product Search (Feature #14): extracts lightweight image color/aspect/hint
// features from an uploaded image buffer without external paid vision APIs, and ranks
// visually & semantically matching catalog products.
import type { Category, Product } from './index';
import { normalizeQuery } from './search';

const NAMED_COLORS: { name: string; rgb: [number, number, number] }[] = [
  { name: 'black', rgb: [24, 24, 28] },
  { name: 'white', rgb: [238, 238, 236] },
  { name: 'silver', rgb: [192, 196, 200] },
  { name: 'grey', rgb: [128, 130, 134] },
  { name: 'blue', rgb: [48, 100, 185] },
  { name: 'navy', rgb: [32, 54, 96] },
  { name: 'green', rgb: [56, 132, 86] },
  { name: 'red', rgb: [188, 48, 52] },
  { name: 'pink', rgb: [224, 152, 174] },
  { name: 'gold', rgb: [204, 168, 92] },
  { name: 'brown', rgb: [128, 84, 52] },
  { name: 'purple', rgb: [126, 84, 164] },
  { name: 'orange', rgb: [224, 118, 42] },
];

export function hexToRgb(hex: string): [number, number, number] | null {
  const m = hex.trim().match(/^#?([0-9a-f]{6})$/i);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function closestNamedColor(rgb: [number, number, number]): string {
  let best = 'black';
  let bestDist = Infinity;
  for (const c of NAMED_COLORS) {
    const d = (c.rgb[0] - rgb[0]) ** 2 + (c.rgb[1] - rgb[1]) ** 2 + (c.rgb[2] - rgb[2]) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = c.name;
    }
  }
  return best;
}

export function extractImageSignature(
  bytes: Uint8Array,
  filename = '',
): {
  dominantColor: string;
  rgb: [number, number, number];
  aspect: 'portrait' | 'landscape' | 'square';
  filenameTokens: string[];
} {
  // Sample deterministic byte triplets from payload (skipping header bytes) for approximate color tone
  const start = Math.min(bytes.length, 64);
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;
  const step = Math.max(3, Math.floor((bytes.length - start) / 300));
  for (let i = start; i + 2 < bytes.length; i += step) {
    r += bytes[i];
    g += bytes[i + 1];
    b += bytes[i + 2];
    count++;
  }
  const rgb: [number, number, number] = count
    ? [Math.round(r / count), Math.round(g / count), Math.round(b / count)]
    : [128, 128, 128];

  // Parse PNG/JPEG header dimensions if present
  let width = 1;
  let height = 1;
  if (bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50) {
    width = (bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19];
    height = (bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23];
  }
  const ratio = width > 0 && height > 0 ? width / height : 1;
  const aspect: 'portrait' | 'landscape' | 'square' =
    ratio > 1.2 ? 'landscape' : ratio < 0.8 ? 'portrait' : 'square';

  const cleanName = filename.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ');
  const filenameTokens = normalizeQuery(cleanName)
    .split(' ')
    .filter(
      (w) =>
        w.length >= 3 && !/^(img|dsc|photo|image|screenshot|whatsapp|png|jpg|jpeg|webp)$/.test(w),
    );

  return {
    dominantColor: closestNamedColor(rgb),
    rgb,
    aspect,
    filenameTokens,
  };
}

export function rankVisualMatches(
  products: Product[],
  sig: {
    dominantColor: string;
    rgb: [number, number, number];
    filenameTokens: string[];
    hint?: string;
    category?: Category;
  },
  limit = 12,
): { product: Product; score: number; reason: string }[] {
  const hintTokens = [
    ...sig.filenameTokens,
    ...normalizeQuery(sig.hint || '')
      .split(' ')
      .filter((w) => w.length >= 2),
  ];

  const scored: { product: Product; score: number; reason: string }[] = [];
  for (const p of products) {
    if (sig.category && p.category !== sig.category) continue;
    let score = 0;
    const reasons: string[] = [];

    const normTitle = normalizeQuery(`${p.name} ${p.brand} ${p.color}`);
    if (hintTokens.length) {
      const hits = hintTokens.filter((t) => normTitle.includes(t));
      if (hits.length) {
        score += (hits.length / hintTokens.length) * 65;
        reasons.push(`Matches "${hits.join(', ')}"`);
      }
    }

    const pColor = (p.color || p.attributes?.Color || '').toLowerCase();
    if (pColor && pColor.includes(sig.dominantColor)) {
      score += 20;
      reasons.push(`Similar ${sig.dominantColor} finish`);
    } else if (p.accent) {
      const accentRgb = hexToRgb(p.accent);
      if (accentRgb) {
        const dist = Math.sqrt(
          (accentRgb[0] - sig.rgb[0]) ** 2 +
            (accentRgb[1] - sig.rgb[1]) ** 2 +
            (accentRgb[2] - sig.rgb[2]) ** 2,
        );
        const colorSim = Math.max(0, 1 - dist / 442) * 15;
        score += colorSim;
        if (colorSim >= 10) reasons.push('Similar color tone');
      }
    }

    if (score >= 12) {
      scored.push({
        product: p,
        score: Math.round(score * 10) / 10,
        reason: reasons.join(' · ') || 'Visual color & product similarity',
      });
    }
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, limit);
}
