// Optional Gemini search assist: corrects spelling and states intent for a shopper's query.
//
// The model never supplies prices, products or facts. It may only rewrite the words a
// shopper typed. Every model number, size, storage figure, ISBN or other token containing
// a digit must survive the rewrite unchanged, otherwise the suggestion is discarded and
// the ordinary search runs on the original text. Without GEMINI_API_KEY this module
// reports "unavailable" and search behaves exactly as before.
import { categoryLabels } from '../domain/categories';
import type { Near } from '../domain/nearness';

export type AssistResult = {
  provider: 'gemini';
  available: boolean;
  original: string;
  /** Present only when Gemini proposed a different, validated query. */
  refined?: string;
  category?: keyof typeof categoryLabels;
  /** What to look for instead when nobody sells exactly this. Only words, never a price. */
  near?: Near & { real: boolean };
  /** What was probably meant when the words only sound right: "half wheels" is "Hot Wheels". */
  guess?: string;
  /** Short searches for things people look at next. */
  also?: string[];
  /** Why no refinement is offered, when none is. */
  reason?:
    'unconfigured' | 'unchanged' | 'rejected' | 'timeout' | 'error' | 'limited' | 'not_applicable';
  cached?: boolean;
  /** Upstream status and message when Gemini refused the request. Never contains the key. */
  detail?: string;
};

// Lite first: it answers these one-line rewrites fastest and is the least congested.
const MODELS = () =>
  (process.env.GEMINI_MODEL || 'gemini-flash-lite-latest,gemini-flash-latest')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
const ENDPOINT = (model: string) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
// Leave time for the response before the browser's nine-second deadline.
const TIMEOUT_MS = 7000;
const MAX_QUERY = 120;
const CACHE_TTL = 24 * 3600000;
const CACHE_MAX = 500;
const DAILY_CAP = () => Math.max(1, Number(process.env.GEMINI_DAILY_LIMIT) || 400);

const cache = new Map<string, { at: number; value: AssistResult }>();
/** The page and the search ask the same question at the same moment. One answer serves both. */
const asking = new Map<string, Promise<AssistResult>>();
let day = '';
let used = 0;

/** One more question to Gemini today, if the day still has one. */
function takeTurn() {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== day) {
    day = today;
    used = 0;
  }
  if (used >= DAILY_CAP()) return false;
  used++;
  return true;
}

export const geminiConfigured = () => Boolean(process.env.GEMINI_API_KEY);

const fold = (s: string) => s.toLowerCase().replace(/[\s\-_./]+/g, '');
const words = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g, ' ');

/** Tokens that identify an exact variant. They must appear, unchanged, in any rewrite. */
export function protectedTokens(query: string) {
  return words(query)
    .split(' ')
    .map((t) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}″"]+$/gu, ''))
    .filter((t) => /\d/.test(t));
}

const SMALL =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' ',
  );
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const TIMES: Record<string, number> = { hundred: 100, thousand: 1000, lakh: 100000, lakhs: 100000 };

/** "under two thousand" says the same as "under 2000". Only amounts with a multiplier count. */
export function amountsInFigures(query: string) {
  const out: string[] = [];
  let run: string[] = [];
  const flush = () => {
    let total = 0;
    let part = 0;
    let big = false;
    for (const w of run) {
      const n = SMALL.indexOf(w);
      const t = TENS.indexOf(w);
      if (n >= 0) part += n;
      else if (t >= 0) part += (t + 2) * 10;
      else {
        big = true;
        if (TIMES[w] === 100) part = (part || 1) * 100;
        else {
          total += (part || 1) * TIMES[w];
          part = 0;
        }
      }
    }
    out.push(...(big ? [String(total + part)] : run));
    run = [];
  };
  for (const word of words(query).split(' ')) {
    const w = word.toLowerCase();
    if (SMALL.includes(w) || TENS.includes(w) || (TIMES[w] && run.length)) run.push(w);
    else {
      flush();
      out.push(word);
    }
  }
  flush();
  return out.join(' ');
}

/** Validate a model rewrite against the original. Returns the cleaned rewrite or null. */
export function acceptRewrite(original: string, proposal: unknown): string | null {
  if (typeof proposal !== 'string') return null;
  const next = words(proposal).replace(/^["'“”]+|["'“”]+$/g, '');
  if (next.length < 2 || next.length > MAX_QUERY) return null;
  if (/https?:\/\/|[<>{}]/i.test(next)) return null;
  const haystack = fold(next);
  for (const token of protectedTokens(original)) if (!haystack.includes(fold(token))) return null;
  // The rewrite must carry exactly the same numbers: adding one ("xm5" -> "WH-1000XM5")
  // or dropping one would point at a different variant.
  const digits = (s: string) => (s.match(/\d+/g) || []).sort().join(',');
  if (![digits(original), digits(amountsInFigures(original))].includes(digits(next))) return null;
  return fold(next) === fold(original) ? null : next;
}

function prompt(query: string) {
  const categories = Object.keys(categoryLabels).join(', ');
  return [
    'You fix shopping search queries for an Indian price-comparison site.',
    'Correct spelling, brand capitalisation and obvious word order. Expand common shorthand',
    '(e.g. "iph" -> "iPhone", "sammy" -> "Samsung"). Keep it a short search query, not a sentence.',
    'Never change, add or remove any number, model code, storage, size, pack count or ISBN.',
    'An amount in words becomes figures: "two thousand" -> "2000".',
    'Do not add words the shopper did not imply. If the query is already fine, return it unchanged.',
    'Then help the shopper who asks for something nobody sells. "thing": what it is, one to three',
    'words as Indian shops name it, without brand, size or price ("pen drive", "washing machine").',
    '"real": false when no such product is on sale: a model that does not exist, a size or a mix of',
    'figures nobody makes, a budget far below its price. Otherwise true.',
    '"tries": one to three short shop searches for the nearest products that really are on sale in',
    'India, the nearest first ("pen drive 10 TB" -> "2TB pen drive", "1TB pen drive"). No prices.',
    'Never empty: for a real product name its nearest rivals ("DJI Mini 4 Pro" -> "DJI Mini 3",',
    '"4K camera drone"), because the shops may not have it.',
    '"guess": many shoppers speak their search, and the words then only sound right. When the words',
    'make little sense as a product but sound like one, give the search that was meant ("half',
    'wheels" -> "Hot Wheels", "natties jacket" -> "90s jacket", "play station fife" ->',
    '"PlayStation 5"). Otherwise an empty string.',
    '"also": four to six short searches for what the same shopper may look at next: things that go',
    'with it and well-known alternatives. One to three words each, no prices.',
    `Pick the best category from: ${categories}. Use "other" if unsure.`,
    `Query: ${JSON.stringify(query)}`,
  ].join('\n');
}

type Fetch = typeof fetch;

/** Plain words and nothing else: no link, no markup, no price. */
const plain = (value: unknown, most: number) => {
  const text = typeof value === 'string' ? words(value) : '';
  return text.length > 1 && text.length <= most && !/https?:|www\.|[<>{}₹$]/i.test(text)
    ? text
    : '';
};
const plainList = (value: unknown, most: number, count: number) =>
  (Array.isArray(value) ? value : [])
    .map((t) => plain(t, most))
    .filter((t, i, list) => t && list.indexOf(t) === i)
    .slice(0, count);

/** The words for a nearest search, or nothing when they are not plain words. */
export function acceptNear(raw: {
  thing?: unknown;
  real?: unknown;
  tries?: unknown;
}): AssistResult['near'] {
  const thing = plain(raw.thing, 40).toLowerCase();
  // A price in the words would only narrow the search.
  const tries = plainList(raw.tries, 80, 3).map((t) =>
    t.replace(/\s+(?:under|below|within|upto|up to|less than)\s.*$/i, ''),
  );
  if (!thing || typeof raw.real !== 'boolean') return undefined;
  return { thing, tries: tries.length ? tries : [thing], real: raw.real };
}

async function callGemini(query: string, f: Fetch, withThinkingOff: boolean, model: string) {
  const body = {
    contents: [{ role: 'user', parts: [{ text: prompt(query) }] }],
    generationConfig: {
      temperature: 0,
      maxOutputTokens: 700,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          query: { type: 'STRING' },
          category: { type: 'STRING', enum: Object.keys(categoryLabels) },
          thing: { type: 'STRING' },
          real: { type: 'BOOLEAN' },
          tries: { type: 'ARRAY', items: { type: 'STRING' } },
          guess: { type: 'STRING' },
          also: { type: 'ARRAY', items: { type: 'STRING' } },
        },
        required: ['query', 'category', 'thing', 'real', 'tries', 'guess', 'also'],
      },
      ...(withThinkingOff ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    },
  };
  const res = await f(ENDPOINT(model), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': process.env.GEMINI_API_KEY as string,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await res.text();
  if (!res.ok) return { ok: false as const, status: res.status, text: text.slice(0, 4000) };
  return { ok: true as const, json: JSON.parse(text) };
}

/** Ask Gemini for a corrected query. Never throws; every failure falls back to the original. */
export function assistQuery(raw: string, f: Fetch = fetch): Promise<AssistResult> {
  const key = words(raw).toLowerCase();
  const open = asking.get(key);
  if (open) return open;
  const answer = askGemini(raw, f).finally(() => asking.delete(key));
  asking.set(key, answer);
  return answer;
}

async function askGemini(raw: string, f: Fetch): Promise<AssistResult> {
  const original = words(raw).slice(0, 2000);
  const base: AssistResult = { provider: 'gemini', available: geminiConfigured(), original };
  if (!base.available) return { ...base, reason: 'unconfigured' };
  if (original.length < 2 || original.length > MAX_QUERY || /^https?:\/\//i.test(original))
    return { ...base, reason: 'not_applicable' };
  const key = original.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL) return { ...hit.value, cached: true };
  if (!takeTurn()) return { ...base, reason: 'limited' };
  let value: AssistResult;
  try {
    const models = MODELS();
    // Lite models do not think and reject a thinking budget, so only full models get one.
    const thinkingOff = (m: string) => !/lite/i.test(m);
    let out = await callGemini(original, f, thinkingOff(models[0]), models[0]);
    // Some model versions reject a thinking budget; retry once without it.
    if (!out.ok && out.status === 400 && thinkingOff(models[0]))
      out = await callGemini(original, f, false, models[0]);
    // A busy, unknown or refusing model falls back once to the next one.
    if (!out.ok && [400, 404, 429, 500, 503].includes(out.status) && models[1])
      out = await callGemini(original, f, thinkingOff(models[1]), models[1]);
    if (!out.ok) {
      // Google's error text never contains the key; keep only its status and message.
      let message = '';
      try {
        message = String(JSON.parse(out.text)?.error?.message || '');
      } catch {
        message = out.text;
      }
      value = { ...base, reason: 'error', detail: `HTTP ${out.status}: ${message.slice(0, 160)}` };
    } else {
      const part = out.json?.candidates?.[0]?.content?.parts?.find(
        (p: { text?: string }) => typeof p.text === 'string',
      )?.text;
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(part || '{}');
      } catch {
        parsed = {};
      }
      const category =
        typeof parsed.category === 'string' && parsed.category in categoryLabels
          ? (parsed.category as keyof typeof categoryLabels)
          : undefined;
      const refined = acceptRewrite(original, parsed.query);
      const near = acceptNear(parsed);
      const heard = plain(parsed.guess, MAX_QUERY);
      // Only offered, never put in place of what was typed, so it may differ in its numbers.
      const guess =
        heard && ![original, refined || ''].some((q) => fold(q) === fold(heard))
          ? heard
          : undefined;
      const also = plainList(parsed.also, 40, 6).filter((t) => fold(t) !== fold(original));
      value = refined
        ? { ...base, refined, category, near, guess, also }
        : {
            ...base,
            category,
            near,
            guess,
            also,
            reason:
              typeof parsed.query === 'string' && fold(words(parsed.query)) === fold(original)
                ? 'unchanged'
                : 'rejected',
          };
    }
  } catch (error) {
    const name = (error as Error)?.name;
    value = {
      ...base,
      reason: name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'error',
    };
  }
  if (value.reason !== 'timeout' && value.reason !== 'error') {
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
    cache.set(key, { at: Date.now(), value });
  }
  return value;
}

/** Shows Gemini one picture. It counts against the same allowance for the day as the words. */
export async function askPhoto(
  question: string,
  mime: string,
  base64: string,
  f: Fetch = fetch,
): Promise<Record<string, unknown> | 'limited' | null> {
  if (!takeTurn()) return 'limited';
  for (const model of MODELS().slice(0, 2)) {
    try {
      const res = await f(ENDPOINT(model), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': process.env.GEMINI_API_KEY as string,
        },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [{ text: question }, { inline_data: { mime_type: mime, data: base64 } }],
            },
          ],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 300,
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: {
                words: { type: 'STRING' },
                others: { type: 'ARRAY', items: { type: 'STRING' } },
              },
              required: ['words', 'others'],
            },
          },
        }),
        signal: AbortSignal.timeout(9000),
      });
      if (!res.ok) continue;
      const part = (await res.json())?.candidates?.[0]?.content?.parts?.find(
        (p: { text?: string }) => typeof p.text === 'string',
      )?.text;
      return JSON.parse(part || '{}');
    } catch {
      // The next model may answer.
    }
  }
  return null;
}

export function resetGeminiForTests() {
  cache.clear();
  asking.clear();
  day = '';
  used = 0;
}
