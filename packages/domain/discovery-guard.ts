import { normalizeQuery, bundleMismatch } from './search';
import { variantSignature, compareVariants } from './variant-guard';
import { parseQueryIntent } from './query-intent';
import { categoryFor } from '../matching/index';
import { compareDimensions, extractProductDimensions, stripDimensionTokens } from './dimensions';

// Things that are bought for another thing. "Pillow covers" belong to the bed sheet itself.
const SPARE =
  /\b(?:replacements?|spares?|refills?|filters?|dust\s?(?:bins?|cups?)|cartridges?|ink\s+bottles?|toners?|gaskets?|sealing\s+rings?|earpads?|ear\s?(?:pads?|cushions?|tips)|cushions?|straps?|cases?|(?<!pillow )(?<!cushion )covers?|sleeves?|pouch(?:es)?|skins?|decals?|protectors?|tempered\s+glass|screen\s+guards?|chargers?|adapt[eo]rs?|cables?|stands?|mounts?|brackets?|holders?|brush\s?(?:heads?|rolls?|bars?)|rollers?|batter(?:y|ies)|grips?|strings?|lids?|handles?|knobs?|nozzles?|hoses?|blades?|liners?|remotes?(?:\s+controls?)?(?!\s+(?:control|car|toy|plane|helicopter|drone|boat|truck|robot))|propellers?|bags?|parts?|accessor(?:y|ies)|attachments?|mods?|(?:slip|felt|rubber|furniture|leg|vibration)\s+(?:pads?|feet|tips?|caps?)|cleaning\s+kits?|repair\s+kits?|bit\s+sets?|heatsinks?|keycaps?|organi[sz]ers?|hooks?|rain\s+covers?|workbooks?|summary|key\s?chains?|stickers?|posters?|figurines?|trolle?ys?|carts?|cabinets?|enclosures?|shel(?:f|ves))\b/gi;
/** Words a good product also carries in its own name: "HEPA filter", "long battery". */
const FEATURE =
  /^(?:filters?|batter(?:y|ies)|handles?|lids?|blades?|chargers?|straps?|stands?|bags?|cushions?|grips?|remotes?(?:\s+controls?)?|brush\s?(?:heads?|rolls?|bars?)|rollers?|parts?|holders?)$/i;
/** Paper about a device: "Mastering Sony Bravia 9 Smart TV User Guide". */
const PAPER =
  /\b(?:user(?:'?s)?\s+(?:guide|manual)|instruction\s+manual|hand\s?book|for\s+dummies|cook\s?books?|kochbuch|recipe\s+books?|recetas|receitas|recettes|ricett[ae]|rezepte?|benutzerhandbuch|gu[ií]a\s+(?:de\s+|del\s+)?usuario)\b/i;
/** Is a book asked for? */
const ASKS_PAPER =
  /\b(?:books?|novels?|textbooks?|guides?|manuals?|cook\s?books?|recipes?|hand\s?books?|dummies|author|isbn)\b/i;
/** A remote for a television names the television, but no size of a screen. */
const REMOTE = /\bremote(?:\s+control(?:ler)?)?\b(?!\s*(?:car|toy|plane|helicopter|drone|boat))/i;
const SCREEN =
  /\d\s*(?:cm|inch|inches|")|\bwith\b[^,|]*\bremote\b|\bcar\b|\btoy\b|\bdrone\b|\bfan\b|\blight\b|\bac\b/i;
const JOINS = /\s(?:with|and|plus|includes?|including|comes)\s|[+&,|([{;:]|\s[-–—]\s/i;
const stem = (word: string) => word.toLowerCase().replace(/(?:es|s)$/, '');

/**
 * Something that goes with the thing asked for instead of being it: the filter for the vacuum
 * cleaner, the case for the phone. Asking for the filter itself still finds the filter.
 */
export function isExtraFor(title: string, question: string): boolean {
  if (PAPER.test(title) && !ASKS_PAPER.test(question)) return true;
  if (REMOTE.test(title) && !/remote/i.test(question) && !SCREEN.test(title)) return true;
  const asked = normalizeQuery(question);
  const words = asked
    .split(' ')
    .filter((w) => w.length > 1 && !/^(?:for|the|and|with|under|men|women|kids|in|of)$/.test(w));
  if (!words.length) return false;
  const name = ` ${title} `;
  const has = (text: string, word: string) => {
    const t = ` ${normalizeQuery(text)} `;
    const root = stem(word);
    if (t.includes(` ${word} `)) return true;
    // "pro" is not in "props".
    return root.length > 3
      ? t.includes(` ${root}`)
      : ['', 'e', 's', 'es'].some((end) => t.includes(` ${root}${end} `));
  };
  const spares = (text: string) =>
    (text.match(SPARE) || []).filter(
      (w) => !w.split(/\s+/).some((part) => words.some((asking) => stem(asking) === stem(part))),
    );
  // "Filter for Dyson V12", "Case compatible with iPhone 16"
  const split = name.split(
    /\b(?:compatible(?:\s+(?:with|for))?|suitable\s+for|designed\s+for|made\s+for|fits|for)\b/i,
  );
  if (split.length > 1) {
    const [own, ...others] = split;
    const target = others.join(' ');
    const inOwn = words.filter((w) => has(own, w)).length;
    const inTarget = words.filter((w) => has(target, w)).length;
    if (!inOwn && inTarget >= Math.ceil(words.length / 2)) return true;
    const model = words.filter((w) => /\d/.test(w) && w.length > 1);
    if (spares(own).length && model.some((w) => !has(own, w) && has(target, w))) return true;
    // "Neoprene Reversible for 15.6-inches Laptop Sleeve" ends on what it is.
    const end = normalizeQuery(target.split(/[([{,|]|\s[-–—]\s/)[0])
      .split(' ')
      .filter(Boolean);
    if (spares(end.at(-1) || '').length && words.some((w) => stem(end.at(-2) || '') === stem(w)))
      return true;
  }
  const primary = (split[0].split(JOINS)[0] || split[0]).trim();
  const own = spares(primary);
  if (!own.length) return false;
  const last = own[own.length - 1];
  const closes = new RegExp(`${last.replace(/\s+/g, '\\s+')}$`, 'i').test(primary);
  const kind = categoryFor(primary, {});
  const wanted = categoryFor(question, {});
  if (kind === 'accessories' && wanted !== 'accessories') return true;
  // No sign of the thing itself in the name: "Dyson V12 Filter", "2 Pack Filter Replacement".
  if (kind === 'other' && (closes || !FEATURE.test(last))) return true;
  // The thing itself is named, and the name ends on what it is really about: "Office Chair Cushion".
  if (!closes) return false;
  // "Laptop Riser Stand Holder" ends on two of them.
  let before = primary;
  const run: string[] = [];
  for (const w of [...own].reverse()) {
    if (!before.toLowerCase().endsWith(w.toLowerCase())) break;
    run.push(w);
    before = before.slice(0, before.length - w.length).trimEnd();
  }
  if (!run.some((w) => !FEATURE.test(w) || /^(?:cushion|bag|stand|strap|remote)/i.test(w)))
    return false;
  const near = normalizeQuery(before).split(' ').slice(-3);
  return words.some((w) => near.some((b) => stem(b) === stem(w)));
}

/** Names that only devices carry. "Noise" or "Titan" could be a novel, so they are not here. */
const DEVICE =
  /\b(?:kindle|kobo|dji|gopro|insta360|nikon|canon|fujifilm|sony|samsung|galaxy|iphone|ipad|macbook|airpods|lenovo|thinkpad|dell|asus|acer|hp|msi|oneplus|xiaomi|redmi|realme|oppo|vivo|iqoo|jbl|bose|sennheiser|logitech|fitbit|garmin|dyson|philips|bosch|nintendo|playstation|ps5|xbox|raspberry\s?pi|nvidia|rtx|tp\s?-?link|netgear)\b/i;
/** Is a device asked for? A model code such as "Z50" or "WH-1000XM5" says so too. */
export const asksForDevice = (question: string) =>
  DEVICE.test(question) ||
  question
    .toLowerCase()
    .split(/[\s/]+/)
    .some((w) => /^(?=.*[a-z])(?=.*\d)[a-z\d-]{3,}$/.test(w) && !MEASURE.test(w));

/**
 * A book about the camera is not the camera. A book is the answer when its own title is what was
 * typed ("Atomic Habits: Tiny Changes"), or the start of it ("Harry Potter and the ...").
 */
export function isBookAbout(title: string, question: string): boolean {
  if (ASKS_PAPER.test(question)) return false;
  const GUIDE_RE =
    /guide|gu[ií]a|usuario|manual|manuel|hand\s?book|handbuch|leitfaden|praxisbuch|ratgeber|photography|cook\s?book|kochbuch|recipes?|rece(?:tas|itas|ttes)|ricett[ae]|rezepte?|note\s?book|journal|log\s?book|colou?ring|work\s?book|summary|planner|dummies|beginners?|einsteiger|mastering|\buser\b|for\s+seniors|tips\s+and\s+tricks/i;
  if (GUIDE_RE.test(title)) return true;
  const asked = normalizeQuery(question);
  const own = normalizeQuery(title.split(/[:([|]|\s[-–—]\s/)[0]);
  const bare = (text: string) => text.replace(/^(?:the|a|an)\s/, '');
  if (bare(own) === bare(asked)) return false;
  return !bare(own).startsWith(`${bare(asked)} `);
}

/** For a device every book is one about it, also the book that carries nothing but its name. */
export const isWrongBook = (title: string, question: string) =>
  isBookAbout(title, question) || (asksForDevice(question) && !ASKS_PAPER.test(question));

/** It goes with what was asked for, but it is not it: a case for the phone, a guide to the drone. */
export const goesWith = (p: { name: string; category: string }, question: string) =>
  Boolean(question.trim()) &&
  (p.category === 'books' ? isWrongBook(p.name, question) : isExtraFor(p.name, question));

/** Kinds whose names often leave the word out: "REDMI Note 14 5G", "HP 15s Core i5". */
const UNSAID = new Set<string>([
  'phones',
  'laptops',
  'tablets',
  'wearables',
  'computers',
  'monitors',
  'books',
]);

/** Small words that may stand after the thing in a name: "Guitar Set", "Bottle Black 1 L". */
const AFTER =
  /^(?:.*\d.*|sets?|packs?|combos?|kits?|pcs|pieces?|new|latest|original|online|men|mens|women|womens|boys|girls|kids|adults|beginners?|unisex|large|small|medium|mini|big|black|white|blue|red|green|pink|grey|gray|silver|gold|golden|brown|beige|yellow|purple|orange|multicolou?r|natural|ml|l|kg|g|gm|litres?|liters?|inch|cm|mm|gb|tb)$/;
const VAGUE =
  /^(?:the|and|best|good|cheap|cheapest|new|latest|top|buy|price|under|below|above|online|india|men|women|boys|girls|kids|black|white|blue|red|green|large|small|mini|big)$/;

/**
 * Is this name about the thing itself? "Acoustic Guitar, Rosewood" is a guitar, "Rock Zone Guitar
 * Music Theme Wall Sign" is not. A phone is a phone without the word, so a known kind counts too.
 * It only decides who stands in front: nothing disappears because of it.
 */
export function namesItself(title: string, question: string): boolean {
  const kind = parseQueryIntent(question).category || categoryFor(question, {});
  if (UNSAID.has(kind) && categoryFor(title, {}) === kind) return true;
  const asked = parseQueryIntent(question).text || question;
  const words = normalizeQuery(asked.split(/\b(?:for|with|from|by|to)\b/i)[0])
    .split(' ')
    .filter((w) => /^[a-z]{3,}$/.test(w) && !VAGUE.test(w));
  if (!words.length || /\d/.test(asked)) return true;
  const whole = normalizeQuery(title).replace(/ /g, '');
  const phrase = words.map((w) => w.replace(/(?<=[a-z]{3})s$/, '')).join('');
  // "Hot Wheels Tornado Track Set": a name of two words that opens the title is the maker's own.
  if (words.length > 1 && whole.startsWith(phrase) && !isExtraFor(title, question)) return true;
  return title
    .split(/\b(?:for|with|compatible|featuring)\b/i)[0]
    .split(/[,(|:;[\]/•]|\s[-–—]\s/)
    .slice(0, 4)
    .some((part) => {
      const own = normalizeQuery(part).split(' ').filter(Boolean);
      while (own.length > 1 && AFTER.test(own[own.length - 1])) own.pop();
      const one = (w: string) => w.replace(/(?<=[a-z]{3})s$/, '');
      const end = one(own.slice(-2).join(''));
      const head = one(words[words.length - 1]);
      // "Ball Pen" ends on a word of "pen drive", but the drive itself is nowhere in it.
      return (
        end.endsWith(head) || (whole.includes(head) && words.some((w) => end.endsWith(one(w))))
      );
    });
}

/** A toy, a print or a wall decoration of the thing. */
export const isImageOf = (title: string, question: string) => {
  const image =
    /\b(?:toys?|show\s?pieces?|miniatures?|wall\s+(?:decor|d.cor|art|clock|sign|sticker|hanging)|wall|clocks?|posters?|stickers?|key\s?chains?|figurines?|t-?shirts?|printed|frozen|battery\s+operated|dolls?|puzzles?)\b/i;
  return image.test(title) && !image.test(question);
};

/** The thing in a bundle with other things. It is right, but the thing alone comes first. */
export const isKit = (title: string, question: string) => {
  const kit = /\b(?:kit|combo|bundle|pack\s+of\s+\d|set\s+of\s+\d)\b/i;
  return kit.test(title) && !kit.test(question);
};

/** Words that make another model out of a name. */
const SIBLING =
  /^(?:pro|plus|max|ultra|lite|mini|fe|neo|air|edge|fold|flip|turbo|prime|ace|se|xl|promax|go|play|power|elite|anc|ii|iii|iv|mark|mk)$/;
const MEASURE =
  /^(?:\d+(?:\.\d+)?(?:gb|tb|mb|mah|wh|w|kg|g|gm|l|ml|cm|mm|m|in|inch|hz|v|mp|th|nd|st|rd|pcs?|star|ton|yrs?|x)|[48]k|[45]g|\d+p)$/;

/** "iPhone 16 Plus" for "iPhone 16": a sister of the thing asked for, shown after the thing itself. */
export function anotherModel(title: string, question: string): boolean {
  const plus = (text: string) => text.replace(/([\da-z])\+(?=\s|$|[(),])/gi, '$1 plus ');
  const asked = normalizeQuery(plus(question)).split(' ');
  const name = normalizeQuery(plus(title)).split(' ');
  return asked.some((word) => {
    if (!/\d/.test(word) || MEASURE.test(word)) return false;
    const at = name.indexOf(word);
    if (at < 0) return false;
    // The first word after the number that the visitor did not type decides.
    const next = name
      .slice(at + 1, at + 5)
      .filter((w) => !/^(?:[45]g|lte|20\d\d)$/.test(w) && !asked.includes(w));
    return Boolean(next[0]) && SIBLING.test(next[0]) && !(next[0] === 'ultra' && next[1] === 'hd');
  });
}

// Discovery is a lead, not an offer; explicit identity conflicts still disqualify it.
export function discoveryConflict(title: string, query: string) {
  const intent = parseQueryIntent(query);
  const { residual, dimension } = stripDimensionTokens(query);
  const targetQuery = dimension
    ? residual || intent.text || intent.category || query
    : intent.text || intent.category || query;
  const name = normalizeQuery(title);
  const requested = normalizeQuery(targetQuery);
  const tokens = new Set(name.split(' '));
  if (bundleMismatch(title, query)) return true;
  if (dimension) {
    const candDim = extractProductDimensions({ name: title });
    if (candDim && !compareDimensions(dimension, candDim).exact) return true;
  }
  const dimTokenSet = new Set(dimension?.rawTokens || []);
  if (
    requested
      .split(' ')
      .some((token) => /\d/.test(token) && !dimTokenSet.has(token) && !tokens.has(token))
  )
    return true;
  const accessory =
    /\b(?:case|cover|sleeve|protector|replacement|earpads|adapter|charger|cable|stand|rack cabinet|dvr cabinet|nvr cabinet|cctv rack|wall mount rack|enclosure|table cover|table cloth|table mat)\b/i;
  if (accessory.test(name) && !accessory.test(normalizeQuery(query))) return true;
  if (/\bkobo\b/.test(requested)) {
    const models = ['libra', 'clara', 'sage', 'forma', 'elipsa', 'nia', 'aura', 'glo'];
    const selected = models.filter((model) => requested.split(' ').includes(model));
    if (selected.length && models.some((model) => tokens.has(model) && !selected.includes(model)))
      return true;
  }
  return (
    compareVariants(variantSignature(title), variantSignature(targetQuery)).decision === 'rejected'
  );
}
