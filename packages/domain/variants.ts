// "The same thing, in 256 GB, in green": shops list every version of a product on its own. This
// puts the versions of one model side by side, so a shopper can choose storage, colour or size.
import type { Offer, Product } from './index';
import { modelIds } from './compatibility';
import { shortName, variantFacts } from './display-name';
import { oddPrices } from './model-family';
import { figures, inWords } from './nearness';
import { COLOR_WORDS, detectBrand } from './nearest';
import { knownPrice, type KnownPrice } from './query-intent';
import { normalizeQuery } from './search';

export type VariantOption = {
  label: string;
  slug: string;
  price: (KnownPrice & { inStock: boolean }) | null;
  current: boolean;
};
export type VariantGroup = { name: 'Storage' | 'Colour' | 'Size'; options: VariantOption[] };

const WITH_MEMORY = new Set(['phones', 'tablets', 'laptops', 'computers']);
const SCREENS = new Set(['tablets', 'tvs', 'monitors']);
const NO_COLOUR = new Set(['personal-care', 'books', 'services', 'beauty']);
/** Words that say nothing about which model it is. */
const NOISE =
  /^(?:\d+(?:\.\d+)?(?:gb|tb|mb|kg|g|gm|gms|ml|l|ltr|litres?|liters?|inch|inches|cm|mm|ton|w|mah|pcs|pack|hz)|5g|4g|lte|gb|tb|kg|gm|gms|ml|ltr|litres?|liters?|inch|inches|cm|ton|ram|rom|ssd|storage|memory|smartphone|smart|phone|mobile|mobiles|new|latest|the|and|with|for|of|in|by|dual|sim|expandable|unlocked|colou?r|size|pack|men|mens|women|womens|unisex)$/;
/** Words that only make a colour more exact: "sky blue", "natural titanium". */
const SHADE =
  /^(?:sky|natural|desert|deep|light|dark|phantom|icy|ice|cosmic|jet|space|rose|sierra|alpine|pacific|mist|misty|navy|royal|pearl|metallic|matte|midnight|ocean|forest|olive|sage|mint|aqua|cloud|storm|steel|soft|pale|baby|hot|awesome|burgundy|maroon|platinum|velvet|electric|neon|pastel|ivory|charcoal|silverblue|jetblack|wintergreen|ultramarine|violet|magenta|cyan|indigo|khaki|tan|copper|bronze|champagne|sand|mocha|chocolate|coffee|smoky|smoke|classic)$/;
/** The same laptop with another processor is another laptop, not another memory. */
const chip = (name: string) =>
  name
    .match(/\b(?:i[3579]|ryzen\s*(?:ai\s*)?[3579]|core\s*(?:ultra\s*)?[3579]|m[1-6](?:\s+(?:pro|max))?|celeron|a1\d)\b/i)?.[0]
    .toLowerCase()
    .replace(/\s+/g, '') ?? '';
/** Three tubes, or a tube with a cream, is not another size of the tube. */
const packs = (name: string) =>
  name.match(/\b(?:pack|set|combo)\s*(?:of)?\s*:?\s*\(?([2-9]|1\d)\b/i)?.[1] ??
  (/\bcombo\b|\d\s*(?:ml|gm?|kg)\)?\s*[&+]\s*[a-z]|\s\+\s[a-z]{4}/i.test(name) ? 'combo' : '');

const colourWord = (w: string) => COLOR_WORDS.has(w) || SHADE.test(w);

/** "(Sky Blue, 128 GB)" or "... 128 GB Green": the colour as a person says it. */
export function colourOf(p: Product): string | null {
  const fact = variantFacts(p).find((f) => !/\d/.test(f) && f !== p.attributes.Condition);
  if (fact) return tidy(fact);
  const words = p.name.split(/[|]/)[0].split(/[\s,()[\]/-]+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    if (!COLOR_WORDS.has(words[i].toLowerCase())) continue;
    let from = i;
    while (from > 0 && SHADE.test(words[from - 1].toLowerCase())) from--;
    let to = i;
    while (to + 1 < words.length && colourWord(words[to + 1].toLowerCase())) to++;
    return tidy(words.slice(from, to + 1).join(' '));
  }
  return null;
}
/** "White And Blue", "Blue & White" and "Blue/White" are one colour. */
const tidy = (s: string) =>
  s
    .split(/\s*(?:\/|&|\+|,|\band\b)\s*/i)
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b))
    .join(' and ')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/\bgray\b/gi, 'Grey')
    .replace(/[-\s]*\bnew model\b/i, '')
    .toLowerCase()
    .replace(/(^|\s)([a-z])/g, (_, gap: string, c: string) => gap + c.toUpperCase())
    .replace(/ And /g, ' and ');

/** Two listings with the same key are the same model, whatever its memory, colour or size. */
export function modelKey(p: Product): string | null {
  const brand = (detectBrand(p.name) || p.brand || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const [model] = modelIds(p.name);
  if (model && WITH_MEMORY.has(p.category)) return `${p.category}|${model}`;
  const known = brand && !brand.startsWith('unknown');
  const words = normalizeQuery(shortName(p.name).replace(/\([^)]*\)/g, ' '))
    .split(/[\s/+]+/)
    .filter((w) => w && !NOISE.test(w) && !colourWord(w) && w !== brand);
  // One bare word ("shirt") is a kind of thing, not a model.
  const telling = words.filter((w) => w.length > 1 || /\d/.test(w) || !known);
  const device = WITH_MEMORY.has(p.category) || SCREENS.has(p.category);
  if (telling.length < (telling.some((w) => /\d/.test(w)) ? 1 : known && device ? 2 : 3)) return null;
  return `${p.category}|${brand}|${[...new Set(telling)].sort().join(' ')}|${packs(p.name)}${device ? chip(p.name) : ''}`;
}

type Kind = VariantGroup['name'];
type Value = { label: string; order: number };

/** What can be chosen about a listing. Unknown things are left out, never guessed. */
export function choices(p: Product): Partial<Record<Kind, Value>> {
  const out: Partial<Record<Kind, Value>> = {};
  const read = figures(p);
  if (WITH_MEMORY.has(p.category)) {
    const storage = read.find((s) => s.role === 'storage');
    const ram = read.find((s) => s.role === 'ram');
    if (storage && storage.value >= 1) {
      const both = ram && ram.value >= 1 && ram.value !== storage.value;
      out.Storage = {
        label: both ? `${inWords(ram)} + ${inWords(storage)}` : inWords(storage),
        order: storage.value * 1000 + (both ? ram.value : 0),
      };
    }
  }
  if (SCREENS.has(p.category)) {
    const inch = Number(
      `${p.name} ${p.attributes['Screen Size'] ?? p.attributes['Display Size'] ?? ''}`.match(
        /(\d{1,3}(?:\.\d+)?)\s*-?\s*(?:inch(?:es)?\b|["″”])/i,
      )?.[1],
    );
    // 10.9 and 11 inches: one tablet in the words of two shops.
    if (inch >= 7 && inch <= 110)
      out.Size = { label: `${inch < 10 ? inch : Math.round(inch)} inches`, order: inch };
  } else if (!WITH_MEMORY.has(p.category)) {
    const size = read.find((s) => ['g', 'ml', 'ton', 'tr'].includes(s.unit));
    if (size) out.Size = { label: inWords(size), order: size.value };
  }
  // The "cream" and the "rose" of a face wash are no colours to choose from.
  const colour = NO_COLOUR.has(p.category) ? null : colourOf(p);
  if (colour) out.Colour = { label: colour, order: 0 };
  return out;
}

const KINDS: Kind[] = ['Storage', 'Size', 'Colour'];

/** Shops that leave out the RAM ("256 GB") mean the one version that has this storage. */
function fillMemory(rows: { has: Partial<Record<Kind, Value>> }[]) {
  const full = new Map<number, Set<string>>();
  for (const { has } of rows)
    if (has.Storage?.label.includes('+')) {
      const gb = Math.floor(has.Storage.order / 1000);
      full.set(gb, (full.get(gb) ?? new Set()).add(has.Storage.label));
    }
  for (const row of rows) {
    const s = row.has.Storage;
    if (!s || s.label.includes('+')) continue;
    const versions = full.get(Math.floor(s.order / 1000));
    if (versions?.size === 1) {
      const label = [...versions][0];
      const order = rows.find((r) => r.has.Storage?.label === label)!.has.Storage!.order;
      row.has = { ...row.has, Storage: { label, order } };
    }
  }
}

/** Every version of the target's model we know, as groups to choose from. */
export function variantGroups(
  target: Product,
  products: Product[],
  offers: Offer[],
  now = Date.now(),
): VariantGroup[] {
  const key = modelKey(target);
  if (!key) return [];
  const byProduct = new Map<string, Offer[]>();
  for (const o of offers) {
    const list = byProduct.get(o.productId);
    if (list) list.push(o);
    else byProduct.set(o.productId, [o]);
  }
  const used = (p: Product) =>
    Boolean(p.attributes.Condition && !/^new$/i.test(p.attributes.Condition)) ||
    /\b(?:refurbished|renewed|pre-?owned|used)\b/i.test(p.name);
  const rows = [...new Map([target, ...products].map((p) => [p.id, p])).values()]
    .filter((p) => p.id === target.id || (modelKey(p) === key && !used(p)))
    .map((p) => ({
      p,
      has: choices(p),
      price: knownPrice(p.id, byProduct.get(p.id) ?? [], undefined, now, true),
    }));
  if (rows.length < 2) return [];
  fillMemory(rows);
  const wrong = oddPrices(
    rows.map((r) => ({ p: r.p, paise: r.price?.inStock ? r.price.paise : null, seen: r.price?.paise })),
  );
  const mine = rows[0].has;

  return KINDS.flatMap((name): VariantGroup[] => {
    const values = new Map<string, { value: Value; rows: typeof rows }>();
    for (const row of rows) {
      const value = row.has[name];
      if (!value) continue;
      const id = value.label.toLowerCase();
      const known = values.get(id);
      if (known) known.rows.push(row);
      else values.set(id, { value, rows: [row] });
    }
    if (values.size < 2) return [];
    const options = [...values.values()]
      .map(({ value, rows: same }) => {
        const current = mine[name]?.label.toLowerCase() === value.label.toLowerCase();
        // Change only what was asked: the listing that keeps the most of the rest.
        const keeps = (r: (typeof rows)[number]) =>
          KINDS.filter((k) => k !== name && mine[k] && r.has[k]?.label === mine[k]!.label).length;
        const [best] = current
          ? [rows[0]]
          : [...same].sort(
              (a, b) =>
                Number(wrong.has(a.p.id)) - Number(wrong.has(b.p.id)) ||
                Number(Boolean(b.price?.inStock)) - Number(Boolean(a.price?.inStock)) ||
                keeps(b) - keeps(a) ||
                (a.price?.paise ?? Infinity) - (b.price?.paise ?? Infinity),
            );
        return {
          order: value.order,
          option: {
            label: value.label,
            slug: best.p.slug,
            price: best.price && !wrong.has(best.p.id) ? best.price : null,
            current,
          },
        };
      })
      .sort((a, b) => a.order - b.order || a.option.label.localeCompare(b.option.label))
      .map((o) => o.option);
    return [{ name, options: options.slice(0, 12) }];
  });
}

/** The model alone, as a question to every shop: "iPhone 15", without 128 GB and green. */
export function modelQuestion(p: Product): string {
  const words = shortName(p.name)
    .replace(/\([^)]*\)/g, ' ')
    .split(/[\s,]+/)
    .filter((w, i) => {
      const plain = w.toLowerCase().replace(/[^a-z0-9.]/g, '');
      return plain && (i === 0 || (!colourWord(plain) && !/^\d+(?:\.\d+)?(?:gb|tb|mb|kg|g|gm|ml|l)$/.test(plain)));
    });
  return words
    .join(' ')
    .replace(/\s*\b\d+(?:\.\d+)?\s+(?:gb|tb|mb|kg|gm?|ml|l|ltr|litres?)\b(?:\s+(?:ram|rom|storage))?/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** For a page of results: what can be narrowed down, as questions to ask next. */
export function narrowing(question: string, products: Product[]) {
  const keys = new Map<string, Product[]>();
  for (const p of products) {
    const key = modelKey(p);
    if (key) keys.set(key, [...(keys.get(key) ?? []), p]);
  }
  const same = [...keys.values()].sort((a, b) => b.length - a.length)[0] ?? [];
  // Only when the results are mostly one model: for "laptop" these chips would mean nothing.
  if (same.length < 3 || same.length < products.length * 0.4) return [];
  const rows = same.map((p) => ({ has: choices(p) }));
  fillMemory(rows);
  const asked = ` ${normalizeQuery(question)} `;
  return KINDS.flatMap((name) => {
    const seen = new Map<string, Value>();
    for (const { has } of rows) if (has[name]) seen.set(has[name]!.label, has[name]!);
    if (seen.size < 2) return [];
    const options = [...seen.values()]
      .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label))
      .slice(0, 8)
      .map(({ label }) => ({
        label,
        // Shops understand "256 GB" better than "8 GB + 256 GB".
        ask: `${question.trim()} ${label.replace(/^.*\+\s*/, '')}`.trim(),
      }))
      .filter((o, i, list) => list.findIndex((x) => x.ask === o.ask) === i)
      .filter((o) => !asked.includes(` ${normalizeQuery(o.label.replace(/^.*\+\s*/, ''))} `));
    return options.length > 1 ? [{ name, options }] : [];
  });
}
