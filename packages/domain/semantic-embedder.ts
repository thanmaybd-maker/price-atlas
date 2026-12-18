// Lightweight deterministic local semantic embedder (128-dim normalized vectors).
// Combines curated e-commerce concept clusters, Hinglish/Indian shopping intent terms,
// and hashed character n-grams. Runs in <1ms with zero external dependencies or API costs,
// and formats pgvector literals when PostgreSQL pgvector is available.

export const EMBEDDING_DIM = 128;

const CONCEPT_CLUSTERS: [number, RegExp][] = [
  [
    0,
    /\b(?:phone|mobile|smartphone|cellphone|iphone|xperia|galaxy\s+[asmz]|oneplus|redmi|poco|vivo|oppo|realme|iqoo|nokia|itel|lava|jiobharat|5g|4g|dual\s*sim)\b/i,
  ],
  [
    1,
    /\b(?:feature\s*phone|keypad\s*phone|keypad\s*mobile|basic\s*phone|nokia\s*105|nokia\s*106|nokia\s*110|itel\s*ace|lava\s*a1|jiobharat|jio\s*phone)\b/i,
  ],
  [
    2,
    /\b(?:laptop|notebook|ultrabook|macbook|chromebook|ideapad|thinkpad|vivobook|zenbook|inspiron|pavilion|victus|omen|aspire)\b/i,
  ],
  [
    3,
    /\b(?:server|rack\s*server|tower\s*server|blade\s*server|poweredge|proliant|thinksystem|xeon|epyc|compute|datacenter)\b/i,
  ],
  [
    4,
    /\b(?:ai|ml|deep\s*learning|llm|gpu\s*server|dgx|jetson|workstation|thinkstation|precision|cuda|tensor|rtx\s*40\d\d|rtx\s*50\d\d|quadro)\b/i,
  ],
  [
    5,
    /\b(?:table|desk|dining\s*table|study\s*table|office\s*table|conference\s*table|coffee\s*table|console\s*table|wooden\s*table|furniture)\b/i,
  ],
  [6, /\b(?:mattress|bed|sofa|chair|wardrobe|almirah|bookshelf|recliner|rug|carpet|curtain)\b/i],
  [7, /\b(?:photo\s*frame|picture\s*frame|wall\s*frame|canvas|poster)\b/i],
  [
    8,
    /\b(?:headphone|earphone|earbuds|headset|neckband|tws|airpods|airdopes|wh-?\d+|zx\d+|mdr-?\d+|speaker|soundbar|audio)\b/i,
  ],
  [9, /\b(?:tablet|ipad|galaxy\s*tab|lenovo\s*tab|oneplus\s*pad|xiaomi\s*pad)\b/i],
  [10, /\b(?:smartwatch|watch|fitness\s*band|smart\s*band|wearable)\b/i],
  [11, /\b(?:monitor|display|ips|oled|qhd|144hz|165hz|240hz|4k\s*monitor)\b/i],
  [12, /\b(?:tv|television|smart\s*tv|qled|oled\s*tv|led\s*tv)\b/i],
  [
    13,
    /\b(?:cabinet|enclosure|patch\s*panel|dvr\s*rack|nvr\s*rack|cctv\s*rack|case|cover|sleeve|holder|stand|mount|charger|cable|adapter)\b/i,
  ],
  [14, /\b(?:coding|programming|developer|software|engineering|compile|ide|docker|vscode)\b/i],
  [15, /\b(?:gaming|light\s*gaming|esports|fps|rtx|gtx|graphics|refresh\s*rate)\b/i],
  [16, /\b(?:student|college|study|school|notes|office|work|excel|word|business)\b/i],
  [17, /\b(?:video\s*editing|editing|creator|premiere|davinci|4k\s*render|blender|3d)\b/i],
  [18, /\b(?:budget|cheap|cheapest|affordable|sasta|kam\s*daam|value|under|economy)\b/i],
  [19, /\b(?:premium|flagship|best|top|pro|ultra|accha|badhiya|high\s*end)\b/i],
  [
    20,
    /\b(?:skincare|face\s*wash|cleanser|serum|sunscreen|moisturizer|lip\s*balm|makeup|lipstick|gloss|cosmetics)\b/i,
  ],
  [
    21,
    /\b(?:kitchen|cooktop|kettle|mixer|blender|induction|air\s*fryer|refrigerator|washing\s*machine|appliance)\b/i,
  ],
  [22, /\b(?:book|novel|paperback|hardcover|edition|isbn|author|textbook)\b/i],
  [23, /\b(?:ram|memory|ddr4|ddr5|dimm|sodimm|ssd|hdd|nvme|storage|rom)\b/i],
];

function fnv1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Generate a normalized 128-dim semantic embedding for a product or search query. */
export function embedText(input: string): number[] {
  const vec = new Float64Array(EMBEDDING_DIM);
  const text = input.toLowerCase().replace(/\s+/g, ' ').trim();
  if (!text) return Array.from(vec);

  // 1. High-weight semantic concept clusters (dims 0..23, duplicated into 24..47 for stability)
  for (const [idx, re] of CONCEPT_CLUSTERS) {
    if (re.test(text)) {
      vec[idx] += 3.0;
      vec[idx + 24] += 1.5;
    }
  }

  // 2. Hashed word tokens & char trigrams across dims 48..127
  const words = text
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  for (const w of words) {
    if (w.length < 2) continue;
    const bucket = 48 + (fnv1a(w) % 80);
    const sign = (fnv1a(`s:${w}`) & 1) === 0 ? 1 : -1;
    vec[bucket] += sign * 1.4;
    if (w.length >= 4) {
      for (let i = 0; i <= w.length - 3; i++) {
        const tri = w.slice(i, i + 3);
        const tb = 48 + (fnv1a(`t:${tri}`) % 80);
        const ts = (fnv1a(`ts:${tri}`) & 1) === 0 ? 1 : -1;
        vec[tb] += ts * 0.35;
      }
    }
  }

  let norm = 0;
  for (let i = 0; i < EMBEDDING_DIM; i++) norm += vec[i] * vec[i];
  const mag = Math.sqrt(norm);
  if (mag === 0) return Array.from(vec);
  const out = new Array<number>(EMBEDDING_DIM);
  for (let i = 0; i < EMBEDDING_DIM; i++) {
    out[i] = Math.round((vec[i] / mag) * 10000) / 10000;
  }
  return out;
}

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  for (let i = 0; i < len; i++) dot += a[i] * b[i];
  return Math.max(-1, Math.min(1, dot));
}

export function toPgVector(vec: readonly number[]): string {
  return `[${vec.map((v) => (Number.isFinite(v) ? v : 0)).join(',')}]`;
}
