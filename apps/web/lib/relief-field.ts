// Turns recorded price histories into land. Every row is one product, every column one day,
// and the height is where that day's price sits between the product's own lowest and highest.
import type { ReliefRow } from '../../../packages/domain/price-story';

export type Field = { cols: number; rows: number; at: (u: number, v: number) => number };

/** The day's price, or the last one before it: between two checks a price is taken to stand. */
export function priceOn(row: ReliefRow, day: number): { day: number; paise: number } {
  let found = row.days[0];
  for (const entry of row.days) {
    if (entry[0] > day) break;
    found = entry;
  }
  return { day: found[0], paise: found[1] };
}

function blur(src: Float32Array, cols: number, rows: number, sigma: number, along: 'x' | 'y') {
  const radius = Math.max(1, Math.ceil(sigma * 2.5));
  const kernel = Array.from({ length: radius * 2 + 1 }, (_, i) =>
    Math.exp(-((i - radius) ** 2) / (2 * sigma * sigma)),
  );
  const out = new Float32Array(src.length);
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      let sum = 0;
      let weight = 0;
      for (let k = -radius; k <= radius; k++) {
        const nx = along === 'x' ? x + k : x;
        const ny = along === 'y' ? y + k : y;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        sum += src[ny * cols + nx] * kernel[k + radius];
        weight += kernel[k + radius];
      }
      out[y * cols + x] = sum / weight;
    }
  return out;
}

const cubic = (a: number, b: number, c: number, d: number, t: number) =>
  b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));

/** A smooth surface over the recorded prices. 0.04 is a product's lowest day, 0.95 its highest. */
export function reliefField(relief: ReliefRow[], dayCount: number): Field {
  const rows = relief.length;
  const cols = dayCount;
  let raw: Float32Array = new Float32Array(rows * cols);
  relief.forEach((row, y) => {
    for (let x = 0; x < cols; x++)
      raw[y * cols + x] = (priceOn(row, x).paise - row.low) / Math.max(1, row.high - row.low);
  });
  raw = blur(raw, cols, rows, 1.05, 'x');
  raw = blur(raw, cols, rows, 0.95, 'y');
  let min = Infinity;
  let max = -Infinity;
  for (const v of raw) {
    min = Math.min(min, v);
    max = Math.max(max, v);
  }
  const get = (x: number, y: number) =>
    raw[Math.min(rows - 1, Math.max(0, y)) * cols + Math.min(cols - 1, Math.max(0, x))];
  return {
    cols,
    rows,
    at(u, v) {
      const x = u * (cols - 1);
      const y = v * (rows - 1);
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      const line = (j: number) =>
        cubic(get(x0 - 1, j), get(x0, j), get(x0 + 1, j), get(x0 + 2, j), x - x0);
      const value = cubic(line(y0 - 1), line(y0), line(y0 + 1), line(y0 + 2), y - y0);
      const h = (value - min) / Math.max(1e-6, max - min);
      return 0.04 + 0.91 * Math.min(1, Math.max(0, h));
    },
  };
}

/** School-atlas tints, from the valley floor to the bare peak. */
export const TINTS = ['#17604a', '#4f9468', '#9cc284', '#dfe0a6', '#e9c987', '#cf9257', '#a35a35'];
export const RIVER = '#1b5fc4';
export const MAP_INK = '#16332b';

export const rgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];
export function tint(h: number): [number, number, number] {
  const at = Math.min(0.9999, Math.max(0, h)) * (TINTS.length - 1);
  const i = Math.floor(at);
  const a = rgb(TINTS[i]);
  const b = rgb(TINTS[i + 1]);
  return [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * (at - i)) as [number, number, number];
}
export const BANDS = 10;

/** The day each product was cheapest, smoothed so the river bends instead of jumping. */
export function river(relief: ReliefRow[], dayCount: number): number[] {
  const low = relief.map((r) => r.lowDay / Math.max(1, dayCount - 1));
  return low.map((_, i) => {
    let sum = 0;
    let weight = 0;
    for (let k = -3; k <= 3; k++) {
      const v = low[i + k];
      if (v === undefined) continue;
      const w = Math.exp(-(k * k) / 5);
      sum += v * w;
      weight += w;
    }
    return sum / weight;
  });
}

/** The same land as a flat printed sheet: tints, contour lines, the river. */
export function paintFlat(canvas: HTMLCanvasElement, relief: ReliefRow[], dayCount: number) {
  const field = reliefField(relief, dayCount);
  const w = 480;
  const h = 340;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const heights = new Float32Array((w + 1) * (h + 1));
  for (let y = 0; y <= h; y++)
    for (let x = 0; x <= w; x++) heights[y * (w + 1) + x] = field.at(x / w, y / h);
  const image = ctx.createImageData(w, h);
  const ink = rgb(MAP_INK);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const here = heights[y * (w + 1) + x];
      const right = heights[y * (w + 1) + x + 1];
      const below = heights[(y + 1) * (w + 1) + x];
      const band = Math.floor(here * BANDS);
      const line = band !== Math.floor(right * BANDS) || band !== Math.floor(below * BANDS);
      const shade = 1 + Math.max(-0.22, Math.min(0.16, (here - right + here - below) * 5));
      const c = tint((band + 0.5) / BANDS);
      const i = (y * w + x) * 4;
      for (let k = 0; k < 3; k++)
        image.data[i + k] = Math.min(255, line ? c[k] * 0.55 + ink[k] * 0.45 : c[k] * shade);
      image.data[i + 3] = 255;
    }
  ctx.putImageData(image, 0, 0);
  const course = river(relief, dayCount);
  ctx.strokeStyle = RIVER;
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  course.forEach((u, i) => ctx.lineTo(u * w, (i / Math.max(1, course.length - 1)) * h));
  ctx.stroke();
}
