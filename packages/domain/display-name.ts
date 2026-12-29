// Store titles are written for search engines: "Samsung Galaxy S25 Ultra 5G AI Smartphone
// (Titanium Silverblue, 12GB RAM, 256GB Storage), 200MP Camera, 5000mAh ...". People need the
// name; what sets the variant apart becomes chips. The full title stays available as evidence.
import type { Product } from './index';
import { tidyName } from './tidy';
import { extractPhysicalMemory } from './specs';

const MAX = 56;
const FILLER =
  /\s+(?:(?:AI\s+)?smart\s*phone|(?:5G\s+)?mobile\s+phone(?:\s+with.*)?|with\s+.*|best\b)\s*$/i;

export function shortName(name: string): string {
  let n = tidyName(name)
    .replace(/^["'“”]+|["'“”]+$/g, '')
    .replace(/\uFFFD+/g, '')
    .replace(/\bsamsung\s+(?=[szamf]\d{2}\b)/i, 'Samsung Galaxy ')
    // "Nothing Phone (4a)": here the bracket is the model.
    .replace(/\b(Phone|Buds|Watch|Pad)\s*\((\d\w{0,2})\)/i, '$1 $2');
  // The first bracket, bar, comma, " - " or " with " ends the name once it says something.
  const cut = n.slice(8).search(/\s*[|(;,[]|\s[-–:]\s|\s+with\s|:\s|\s+for\s/i);
  if (cut >= 0) n = n.slice(0, cut + 8);
  n = n.replace(/\bBest\s+(?=Active|Wireless|Noise)/i, '').replace(/\b(\w+)\s+\1\b/gi, '$1');
  for (let i = 0; i < 2; i++) n = n.replace(FILLER, '');
  n = n.replace(/\s+/g, ' ').trim();
  if (n.length > MAX) {
    const at = n.lastIndexOf(' ', MAX);
    n = n.slice(0, at > 20 ? at : MAX);
  }
  return n.replace(/[\s\-–,:&]+$/, '') || name;
}

/** 0.03125 GB is what a keypad phone calls 32 MB. */
function gb(n: number) {
  if (n >= 1024 && n % 1024 === 0) return `${n / 1024} TB`;
  if (n >= 1) return `${n} GB`;
  const mb = n * 1024;
  const round = 2 ** Math.round(Math.log2(mb));
  return `${Math.abs(mb - round) / round < 0.06 ? round : Math.round(mb)} MB`;
}
const COLOUR =
  /\b(?:black|white|silver|gr[ae]y|blue|navy|green|pink|gold|purple|violet|lavender|red|yellow|orange|beige|cream|mint|graphite|titanium|midnight|starlight|silverblue|jetblack|wintergreen|obsidian|coral|teal|ivory|brown|sage|ultramarine|charcoal)\b/i;

/** What sets this variant apart, in the order people ask for it. */
export function variantFacts(p: Pick<Product, 'name' | 'attributes' | 'category' | 'color'>) {
  const facts: string[] = [];
  const memory = extractPhysicalMemory(p as Product);
  if (['phones', 'tablets', 'laptops', 'computers'].includes(p.category)) {
    if (memory.storageGB) facts.push(gb(memory.storageGB));
    // Below 1 GB a store often repeats the storage figure as RAM: say it once.
    if (memory.ramGB && !(memory.ramGB < 1 && memory.ramGB === memory.storageGB))
      facts.push(`${gb(memory.ramGB)} RAM`);
  }
  const listed = p.attributes.Color || p.attributes.Colour || p.color;
  const inTitle = [...p.name.matchAll(/\(([^()]*)\)/g)]
    .flatMap((m) => m[1].split(','))
    .map((s) => s.trim())
    .find((s) => s.length < 24 && COLOUR.test(s) && !/\d/.test(s));
  const colour =
    listed && !/not supplied|unknown|as listed/i.test(listed) && listed.length < 24
      ? listed
      : inTitle;
  if (colour) facts.push(colour);
  if (p.attributes.Condition && !/^new$/i.test(p.attributes.Condition))
    facts.push(p.attributes.Condition);
  return facts;
}
