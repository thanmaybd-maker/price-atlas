// What a shopper meant to type. A question whose words are all known goes out as it is and waits
// for nothing. Only an unknown word or a whole sentence is read by Gemini first, for at most four
// and a half seconds; without Gemini the nearest known word is taken.
import { postgres } from '../database/postgres';
import { editDistance } from '../domain/search';
import { amountsInFigures, assistQuery, geminiConfigured } from '../providers/gemini';

const PATIENCE = 4500;
const HOUR = 3600000;
let known: { at: number; words: Promise<Map<string, number>> } | null = null;

/** Every word of the catalogue's names with how often it stands there. */
export function knownWords(): Promise<Map<string, number>> {
  if (!known || Date.now() - known.at > HOUR) {
    const words = postgres()
      .query("SELECT data->>'name' AS name FROM atlas.products LIMIT 40000")
      .then(({ rows }) => {
        const count = new Map<string, number>();
        for (const { name } of rows)
          // The words as they are written, not as the search folds them: "fryer", "litre".
          for (const w of new Set(String(name || '').toLowerCase().split(/[^a-z]+/)))
            if (w.length > 2) count.set(w, (count.get(w) || 0) + 1);
        return count;
      });
    known = { at: Date.now(), words };
    words.catch(() => (known = null));
  }
  return known.words;
}

const EVERYDAY = new Set(
  'under below above over between around upto within less more than with without from into for the and best good cheap cheapest latest price rupees offer deal need want looking gift show find near like about'.split(
    ' ',
  ),
);
const SENTENCE = /\b(?:i|my|me|need|want|looking|which|who|gift|suggest|something|someone)\b/i;

const isKnown = (word: string, words: Map<string, number>) =>
  EVERYDAY.has(word) ||
  words.has(word) ||
  words.has(word.replace(/s$/, '')) ||
  words.has(word.replace(/es$/, '')) ||
  (!word.endsWith('s') && words.has(`${word}s`));

/** The known word one slip away from this one, the most common first. */
function nearestWord(word: string, words: Map<string, number>) {
  let best = '';
  for (const [w, n] of words)
    if (
      n >= 12 &&
      w.slice(0, 2) === word.slice(0, 2) &&
      Math.abs(w.length - word.length) <= 1 &&
      n > (words.get(best) || 0) &&
      editDistance(word, w) <= 1
    )
      best = w;
  return best;
}

export async function meantWords(
  question: string,
  using: {
    words?: () => Promise<Map<string, number>>;
    ask?: (q: string) => Promise<{ refined?: string; reason?: string }>;
  } = {},
): Promise<string> {
  const said = amountsInFigures(question);
  const words = await (using.words || knownWords)().catch(() => null);
  if (!words?.size) return said;
  const typed = said.split(' ');
  const odd = typed.filter((w) => /^[a-z]{4,}$/i.test(w) && !isKnown(w.toLowerCase(), words));
  const sentence = typed.length >= 6 && SENTENCE.test(said);
  if (!odd.length && !sentence) return said;
  const ask = using.ask || (geminiConfigured() ? assistQuery : null);
  if (ask) {
    let clock: ReturnType<typeof setTimeout> | undefined;
    const answer = await Promise.race([
      ask(said).catch(() => null),
      new Promise<null>((done) => (clock = setTimeout(() => done(null), PATIENCE))),
    ]);
    clearTimeout(clock);
    // Gemini has read it, so its word stands, also when it changes nothing.
    if (answer && !['error', 'timeout', 'limited'].includes(answer.reason || ''))
      return answer.refined || said;
  }
  return typed
    .map((w) => (odd.includes(w) && w.length >= 5 && nearestWord(w.toLowerCase(), words)) || w)
    .join(' ');
}
