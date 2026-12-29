// Explainable Price Atlas ranking and Top Picks selection.
// Separates product fit & value ("best") from pure lowest verified price ("cheapest"),
// keeps feature phones visibly distinct from smartphones, and promotes genuine 30-day lows
// while penalizing inflate-then-drop ("raisedBeforeDrop") fake sales.
import type { IntendedUse } from './query-interpreter';
import type { Offer, Product } from './index';
import { knownPrice, type KnownPrice, type QueryIntent } from './query-intent';
import { priceInsight, type PriceInsight } from './price-insight';
import { normalizeQuery } from './search';
import { doubtfulOffers, money, shownOffers, total } from './index';
import { extractPhysicalMemory } from './specs';
import { hasPositiveCategoryEvidence } from '../matching/index';
import { oddPrices } from './model-family';

export type PhoneFormFactor = 'smartphone' | 'feature-phone' | 'unknown';

export function classifyPhoneFormFactor(
  product: Pick<Product, 'name' | 'subtitle' | 'attributes'>,
): PhoneFormFactor {
  const text = `${product.name} ${product.subtitle} ${product.attributes?.Connectivity || ''} ${product.attributes?.Storage || ''}`;
  if (
    /\b(?:keypad|feature\s*phone|basic\s*phone|jiobharat|nokia\s*(?:105|106|110|130|150|215|2660)|itel\s*ace|lava\s*(?:a1|hero|gem)|4\s*mb|32\s*mb)\b/i.test(
      text,
    )
  )
    return 'feature-phone';
  if (
    /\b(?:smartphone|5g|4g\s*lte|android|ios|iphone|snapdragon|dimensity|amoled|oled|pixel|galaxy\s*[asmz]|oneplus|redmi|poco|realme|iqoo|xperia|motorola\s*(?:g|edge)|moto\s*g)\b/i.test(
      text,
    )
  )
    return 'smartphone';
  return 'unknown';
}

export type CompositeScoreInput = {
  textRelevance: number;
  constraintFit: number;
  categoryMatch: number;
  priceScore: number;
  phraseMatch?: boolean;
};

export type CompositeScoreBreakdown = {
  score: number;
  textComponent: number;
  constraintComponent: number;
  categoryComponent: number;
  priceComponent: number;
  phraseBonus: number;
};

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

/**
 * Explainable 4-component weighted ranking formula:
 * 0.40 * textRelevance + 0.25 * constraintFit + 0.20 * categoryMatch + 0.15 * priceScore
 * plus optional exact-phrase bonus (+0.08), clamped to [0, 1].
 */
export function computeCompositeScore(input: CompositeScoreInput): CompositeScoreBreakdown {
  const textComponent = 0.4 * clamp01(input.textRelevance);
  const constraintComponent = 0.25 * clamp01(input.constraintFit);
  const categoryComponent = 0.2 * clamp01(input.categoryMatch);
  const priceComponent = 0.15 * clamp01(input.priceScore);
  const phraseBonus = input.phraseMatch ? 0.08 : 0;
  const raw =
    textComponent + constraintComponent + categoryComponent + priceComponent + phraseBonus;
  return {
    score: Math.round(Math.min(1, raw) * 10000) / 10000,
    textComponent,
    constraintComponent,
    categoryComponent,
    priceComponent,
    phraseBonus,
  };
}

/** True when query has >= 2 normalized tokens that appear together in order in the title. */
export function hasPhraseMatch(title: string, query: string): boolean {
  const qTokens = normalizeQuery(query).split(' ').filter(Boolean);
  if (qTokens.length < 2) return false;
  const phrase = qTokens.join(' ');
  const tNorm = ` ${normalizeQuery(title)} `;
  return tNorm.includes(` ${phrase} `);
}

export const PHONE_TYPES = ['smartphone', 'feature-phone', '4g', 'dual-sim'] as const;
export type PhoneType = (typeof PHONE_TYPES)[number];
export const phoneTypeFrom = (raw: string | null | undefined): PhoneType | undefined =>
  PHONE_TYPES.find((t) => t === raw);

export function matchesPhoneType(p: Product, type: PhoneType | undefined): boolean {
  if (!type) return true;
  if (type === '4g')
    return /\b4g\b/i.test(`${p.name} ${p.subtitle} ${p.attributes?.Connectivity || ''}`);
  if (type === 'dual-sim')
    return /\bdual\s*sim\b/i.test(`${p.name} ${p.subtitle} ${p.description}`);
  return classifyPhoneFormFactor(p) === type;
}

export type BuyAdvice = {
  action: 'buy_now' | 'wait' | 'check_carefully';
  label: string;
  reason: string;
};

export type RankedResultItem = {
  p: Product;
  price: (KnownPrice & { inStock: boolean }) | null;
  deliveredTotal: number | null;
  score: number;
  storeCount: number;
  insight?: PriceInsight;
  buyAdvice?: BuyAdvice;
  formFactor?: PhoneFormFactor;
  /** Far below every listing of the same model: shown, explained, never recommended. */
  odd?: boolean;
  reasons: string[];
};

export type TopPick = {
  slot: 'best-overall' | 'best-value' | 'lowest-price';
  label: string;
  product: Product;
  price: KnownPrice & { inStock: boolean };
  reason: string;
};

/** 0 below a tenth of the budget, full from 40% of it, then slightly less towards the limit. */
function budgetFit(paise: number, maxPaise: number) {
  const used = paise / maxPaise;
  if (used < 0.1) return 0;
  return used < 0.4 ? (used - 0.1) / 0.3 : 1 - (used - 0.4) * 0.25;
}

/** Rough capability per rupee for "cheapest and best": memory, storage and 5G against price. */
function valueForMoney(p: Product, paise: number) {
  if (!['phones', 'laptops', 'tablets'].includes(p.category)) return 0;
  const { ramGB: listed, storageGB } = extractPhysicalMemory(p);
  // iPhones do not list RAM and some pages repeat the storage there: count that as an ordinary 4.
  const ramGB = listed && listed !== storageGB && listed <= 64 ? listed : 4;
  const ram = Math.log2(Math.max(2, ramGB)) * 6; // 4 GB = 12, 8 GB = 18
  const storage = Math.log2(Math.max(32, storageGB ?? 32) / 16) * 4; // 128 GB = 12, 256 GB = 16
  const network = /\b5g\b/i.test(p.name) ? 5 : 0;
  const base = p.category === 'laptops' ? 2_500_000 : 800_000;
  return ram + storage + network - 9 * Math.log2(Math.max(paise, base) / base);
}

/** The shopper's own words, singular. A category word counts where the category is wider. */
function wantedWords(intent: QueryIntent): string[] {
  const wider = ['audio', 'wearables', 'furniture', 'accessories'].includes(intent.category || '');
  const text = [intent.text, ...(wider ? intent.categoryWords || [] : [])].join(' ');
  return [
    ...new Set(
      normalizeQuery(text)
        .split(' ')
        .filter((w) => w.length > 2 && !/^\d+$/.test(w))
        .map((w) => w.replace(/s$/, '')),
    ),
  ];
}

function effectiveSort(intent: QueryIntent, sort?: string): 'best' | 'cheapest' | 'price-desc' {
  if (sort === 'price-asc') return 'cheapest';
  if (sort === 'price-desc') return 'price-desc';
  if (intent.rankingMode === 'cheapest') return 'cheapest';
  return 'best';
}

export function buyNowOrWait(
  insight: PriceInsight | undefined,
  price: (KnownPrice & { inStock: boolean }) | null,
): BuyAdvice {
  if (!price) {
    return {
      action: 'check_carefully',
      label: 'Check store',
      reason: 'No current verified price recorded.',
    };
  }
  if (!price.fresh) {
    return {
      action: 'check_carefully',
      label: 'Refresh price',
      reason: 'Last price check is dated; verify live store page before buying.',
    };
  }
  if (!insight || insight.verdict === 'thin') {
    return {
      action: 'check_carefully',
      label: 'Limited history',
      reason: insight?.reason || 'Fewer than 7 days of verified price history recorded.',
    };
  }
  if (insight.raisedBeforeDrop) {
    return {
      action: 'wait',
      label: 'Back at an earlier price',
      reason: `It rose ${insight.raisedBeforeDrop.risePercent}% to ${money(insight.raisedBeforeDrop.peak)} and came back to its usual ${money(insight.raisedBeforeDrop.usual)}. We cannot see why.`,
    };
  }
  if (insight.verdict === 'good') {
    return {
      action: 'buy_now',
      label: 'Buy now',
      reason: insight.reason,
    };
  }
  if (insight.verdict === 'high') {
    return {
      action: 'wait',
      label: 'Wait for drop',
      reason: insight.reason,
    };
  }
  return {
    action: 'buy_now',
    label: 'Fair price',
    reason: insight.reason,
  };
}

function rupeeStr(paise: number): string {
  return `₹${Math.round(paise / 100).toLocaleString('en-IN')}`;
}

const ACCESSORY_QUERY_OR_TITLE_RE =
  /\b(?:case|cases|cover|covers|back ?cover|flip ?cover|tempered\s*glass|screen\s*(?:guard|protector)|strap|straps|watch\s*band|charger|chargers|cable|cables|adapt[eo]r|wall\s*mount|tv\s*mount|mount|stand|holder|bag|bags|backpack|sleeve|skin|decal|pad|mouse\s*pad|earpads|rack|cabinet|enclosure|mouse|mice|keyboard|keyboards|webcam|printer|router|power\s*bank|ink|toner|remote)\b/i;

const SECONDARY_ACCESSORY_HEADS = new Set([
  'pad',
  'pads',
  'mat',
  'mats',
  'case',
  'cases',
  'cover',
  'covers',
  'stand',
  'stands',
  'mount',
  'mounts',
  'holder',
  'holders',
  'strap',
  'straps',
  'band',
  'bands',
  'bag',
  'bags',
  'sleeve',
  'sleeves',
  'protector',
  'protectors',
  'glass',
  'cable',
  'cables',
  'charger',
  'chargers',
  'adapter',
  'adapters',
  'adaptor',
  'adaptors',
  'bungee',
  'skates',
  'feet',
  'grip',
  'dock',
  'remote',
  'remotes',
]);

function isModifierOnlyMatch(title: string, queryTokens: string[]): boolean {
  if (!queryTokens.length || queryTokens.some((t) => SECONDARY_ACCESSORY_HEADS.has(t))) {
    return false;
  }
  const titleTokens = normalizeQuery(title).split(' ').filter(Boolean);
  for (const qTok of queryTokens) {
    if (qTok.length < 2) continue;
    let sawStandalone = false;
    let sawBeforeHead = false;
    for (let i = 0; i < titleTokens.length; i++) {
      const t = titleTokens[i];
      const matches =
        t === qTok ||
        t === `${qTok}s` ||
        t === `${qTok}es` ||
        (qTok.endsWith('s') && qTok.length > 3 && t === qTok.slice(0, -1));
      if (!matches) continue;
      const next = titleTokens[i + 1];
      if (next && SECONDARY_ACCESSORY_HEADS.has(next)) sawBeforeHead = true;
      else sawStandalone = true;
    }
    if (sawBeforeHead && !sawStandalone) return true;
  }
  return false;
}

export function rankSearchResults(
  rows: { p: Product; price: (KnownPrice & { inStock: boolean }) | null }[],
  context: {
    intent: QueryIntent;
    offersByProduct: Map<string, Offer[]>;
    historyByProduct?: Map<string, Offer[]>;
    sort?: string;
    now?: number;
    rawQuery?: string;
    intendedUse?: IntendedUse;
    /** Judged against every match, before a budget hides the siblings that prove it. */
    odd?: ReturnType<typeof oddPrices>;
  },
): RankedResultItem[] {
  const now = context.now ?? Date.now();
  const mode = effectiveSort(context.intent, context.sort);
  const queryText = context.rawQuery ?? context.intent.text;
  const queryTokens = normalizeQuery(queryText).split(' ').filter(Boolean);
  const queryWantsAccessory =
    context.intent.category === 'accessories' || ACCESSORY_QUERY_OR_TITLE_RE.test(queryText);

  const pricedValues = rows
    .map((r) => r.price?.paise)
    .filter((v): v is number => typeof v === 'number' && v > 0);
  const minP = pricedValues.length ? Math.min(...pricedValues) : 0;
  const maxP = pricedValues.length ? Math.max(...pricedValues) : 0;
  const span = Math.max(1, maxP - minP);

  const words = wantedWords(context.intent);
  const odd = context.odd ?? oddPrices(rows.map((r) => ({ p: r.p, paise: r.price?.paise })));

  const enriched: RankedResultItem[] = rows.map(({ p, price }) => {
    const productOffers = context.offersByProduct.get(p.id) || [];
    const doubtful = doubtfulOffers(productOffers);
    const activeOffers = shownOffers(productOffers).filter(
      (o) => o.stock && o.validUntil > now && !doubtful.has(o.id),
    );
    const storeCount = new Set(activeOffers.map((o) => o.store)).size;

    const cheapestDelivered =
      activeOffers
        .map((o) => total(o, 'delivered'))
        .filter((v): v is number => v !== null)
        .sort((a, b) => a - b)[0] ?? null;

    const hist = context.historyByProduct?.get(p.id);
    const insight =
      hist && hist.length && price ? priceInsight(hist, 'item', price.paise, 30, now) : undefined;

    const formFactor = p.category === 'phones' ? classifyPhoneFormFactor(p) : undefined;
    const reasons: string[] = [];

    let score = 50;
    if (hasPhraseMatch(p.name, queryText)) {
      score += 8;
    }
    // "wireless headphones" puts headphones before earbuds that only share the category.
    const title = ` ${normalizeQuery(p.name)}`;
    if (words.length)
      score += (words.filter((w) => title.includes(` ${w}`)).length / words.length) * 14;
    if (price) {
      if (price.fresh && price.inStock) {
        score += 15;
      } else if (price.inStock) {
        score += 4;
        reasons.push('Dated check');
      } else {
        score -= 25;
        reasons.push('Out of stock');
      }

      if (pricedValues.length > 1) {
        // 1 = the best price for this search. Without a budget that is the cheapest; with one it
        // is a good use of the budget, not the cheapest thing that exists.
        const priceFit = context.intent.maxPaise
          ? budgetFit(price.paise, context.intent.maxPaise)
          : 1 - (price.paise - minP) / span;
        if (p.category === 'phones') {
          // Prefer capable smartphones over ultra-low-spec keypad phones in "best" / "cheapest and best"
          // ranking while still rewarding lower price inside the same class.
          if (formFactor === 'smartphone') score += 20;
          else if (formFactor === 'feature-phone') score -= 8;
          score += priceFit * 14;
        } else if (p.category === 'laptops' && mode === 'best') {
          // Reward capable RAM, processor, and discrete GPU instead of ranking ultra-cheap Celeron/eBook models #1.
          score += priceFit * 8;
        } else {
          score += priceFit * 18;
        }
      }
      if (context.intent.rankingMode === 'cheapest-and-best' && formFactor !== 'feature-phone')
        score += valueForMoney(p, price.paise);
      if (p.category === 'laptops' && mode === 'best') {
        const mem = extractPhysicalMemory(p);
        const specText = `${p.name} ${p.subtitle} ${p.attributes?.Processor || ''} ${p.attributes?.Graphics || ''}`;
        const demandingUse =
          context.intendedUse === 'coding' ||
          context.intendedUse === 'light-gaming' ||
          context.intendedUse === 'gaming' ||
          context.intendedUse === 'video-editing' ||
          context.intendedUse === 'ai-ml';
        if (mem.ramGB != null && mem.ramGB >= 16) {
          score += demandingUse ? 24 : 14;
          reasons.push(`${mem.ramGB} GB RAM`);
        } else if (mem.ramGB != null && mem.ramGB >= 8) {
          score += 6;
        } else if (mem.ramGB != null && mem.ramGB <= 4) {
          score -= demandingUse ? 18 : 10;
        }
        if (
          /\b(?:ryzen\s*[579]|core\s*i[579]|core\s*(?:ultra|5|7|9)|apple\s*m[1-5])\b/i.test(
            specText,
          )
        ) {
          score += demandingUse ? 16 : 10;
        }
        if (
          (context.intendedUse === 'gaming' ||
            context.intendedUse === 'light-gaming' ||
            context.intendedUse === 'video-editing' ||
            context.intendedUse === 'ai-ml') &&
          /\b(?:rtx|gtx|radeon\s*rx)\b/i.test(specText)
        ) {
          score += 12;
          reasons.push('Dedicated GPU');
        }
        if (/\b(?:chromebook|celeron|kompanio|primeos|primebook|\bebook\b)\b/i.test(specText)) {
          score -= demandingUse ? 24 : 12;
        }
      }
    } else {
      score -= 35;
    }

    if (insight) {
      if (insight.raisedBeforeDrop) {
        score -= 18;
        reasons.push(`Rose ${insight.raisedBeforeDrop.risePercent}% and came back`);
      } else if (insight.verdict === 'good') {
        score += 14;
        reasons.push(`At/near ${insight.days}-day low`);
      } else if (insight.verdict === 'fair') {
        score += 6;
        reasons.push(`Below ${insight.days}-day avg`);
      } else if (insight.verdict === 'high') {
        score -= 6;
      }
    }

    if (storeCount >= 2 && price) {
      const storePrices = activeOffers.map((o) => o.itemPrice).sort((a, b) => a - b);
      const spread = storePrices[storePrices.length - 1] - storePrices[0];
      if (spread >= 10000) {
        reasons.push(`Save ${rupeeStr(spread)} across ${storeCount} stores`);
      } else {
        reasons.push(`Priced at ${storeCount} stores`);
      }
    }

    if (odd.has(p.id)) {
      score -= 60;
      reasons.unshift(`Price looks wrong: others about ${rupeeStr(odd.get(p.id)!.usualPaise)}`);
    }

    if (formFactor === 'feature-phone') reasons.push('Feature phone');
    else if (formFactor === 'smartphone') reasons.push('Smartphone');

    return {
      p,
      price,
      deliveredTotal: cheapestDelivered,
      score: Math.round(score * 100) / 100,
      storeCount,
      insight,
      buyAdvice: buyNowOrWait(insight, price),
      ...(odd.has(p.id) ? { odd: true } : {}),
      formFactor,
      reasons,
    };
  });

  enriched.sort((a, b) => {
    if (context.sort === 'price-asc') {
      const aVal = a.price?.paise ?? (a.p.basePrice > 0 ? a.p.basePrice : Infinity);
      const bVal = b.price?.paise ?? (b.p.basePrice > 0 ? b.p.basePrice : Infinity);
      if (aVal !== bVal) return aVal - bVal;
      return b.storeCount - a.storeCount || a.p.name.localeCompare(b.p.name);
    }

    if (context.sort === 'price-desc' || mode === 'price-desc') {
      const aVal = a.price?.paise ?? (a.p.basePrice > 0 ? a.p.basePrice : -Infinity);
      const bVal = b.price?.paise ?? (b.p.basePrice > 0 ? b.p.basePrice : -Infinity);
      if (aVal !== bVal) return bVal - aVal;
      return a.p.name.localeCompare(b.p.name);
    }

    // In stock first. How recent the check is belongs to the score: a better match checked on
    // Friday beats a poor one checked this morning, and both show their date.
    const aLive = a.price?.inStock ? 0 : 1;
    const bLive = b.price?.inStock ? 0 : 1;

    if (!queryWantsAccessory) {
      const aAcc = a.p.category === 'accessories' || a.p.category === 'services' ? 1 : 0;
      const bAcc = b.p.category === 'accessories' || b.p.category === 'services' ? 1 : 0;
      if (aAcc !== bAcc) return aAcc - bAcc;
    }

    if (context.sort !== 'price-asc' && context.sort !== 'price-desc') {
      const aMod = isModifierOnlyMatch(a.p.name, queryTokens) ? 1 : 0;
      const bMod = isModifierOnlyMatch(b.p.name, queryTokens) ? 1 : 0;
      if (aMod !== bMod) return aMod - bMod;
    }

    if (mode === 'cheapest') {
      if (aLive !== bLive) return aLive - bLive;
      const aVal = a.price?.paise ?? (a.p.basePrice > 0 ? a.p.basePrice : Infinity);
      const bVal = b.price?.paise ?? (b.p.basePrice > 0 ? b.p.basePrice : Infinity);
      if (aVal !== bVal) return aVal - bVal;
      return b.storeCount - a.storeCount || a.p.name.localeCompare(b.p.name);
    }

    // 'best' / default balanced ranking
    if (aLive !== bLive) return aLive - bLive;
    if (b.score !== a.score) return b.score - a.score;
    const aVal = a.price?.paise ?? Infinity;
    const bVal = b.price?.paise ?? Infinity;
    if (aVal !== bVal) return aVal - bVal;
    return a.p.name.localeCompare(b.p.name);
  });

  return enriched;
}

export function selectTopPicks(ranked: RankedResultItem[]): TopPick[] {
  // The same items the list ranks, so the first card is never a stranger to the first row.
  // An older check stays eligible and carries its date.
  const eligibleItems = ranked.filter(
    (r): r is RankedResultItem & { price: KnownPrice & { inStock: boolean } } =>
      Boolean(r.price && r.price.inStock && !r.odd),
  );
  if (!eligibleItems.length) return [];

  const picks: TopPick[] = [];
  const bestOverall = [...eligibleItems].sort((a, b) => b.score - a.score)[0];
  const lowestPrice = [...eligibleItems].sort(
    (a, b) => a.price.paise - b.price.paise || b.score - a.score,
  )[0];

  if (bestOverall && lowestPrice && bestOverall.p.id === lowestPrice.p.id) {
    picks.push({
      slot: 'best-overall',
      label: 'Best Fit & Lowest Price',
      product: bestOverall.p,
      price: bestOverall.price,
      reason:
        bestOverall.reasons[0] ||
        `Lowest verified price at ${rupeeStr(bestOverall.price.paise)} on ${bestOverall.price.store}`,
    });
  } else {
    if (bestOverall) {
      picks.push({
        slot: 'best-overall',
        label: 'Best Overall',
        product: bestOverall.p,
        price: bestOverall.price,
        reason:
          bestOverall.reasons.slice(0, 2).join(' · ') ||
          `Top ranked at ${rupeeStr(bestOverall.price.paise)} on ${bestOverall.price.store}`,
      });
    }
    if (lowestPrice && lowestPrice.p.id !== bestOverall?.p.id) {
      picks.push({
        slot: 'lowest-price',
        label: 'Lowest Price Found',
        product: lowestPrice.p,
        price: lowestPrice.price,
        reason: `Cheapest ${lowestPrice.price.fresh ? 'checked' : 'recorded'} offer at ${rupeeStr(lowestPrice.price.paise)} on ${lowestPrice.price.store}`,
      });
    }
  }

  // Optional 3rd card: Best Value (historical 30-day deal, or best mid-tier spec-per-rupee alternative)
  const bestDeal =
    eligibleItems.find(
      (r) =>
        r.p.id !== bestOverall?.p.id &&
        r.p.id !== lowestPrice?.p.id &&
        r.insight?.verdict === 'good' &&
        !r.insight.raisedBeforeDrop,
    ) ||
    eligibleItems.find(
      (r) =>
        r.p.id !== bestOverall?.p.id &&
        r.p.id !== lowestPrice?.p.id &&
        r.price.paise <= (bestOverall?.price.paise ?? Infinity),
    );
  if (bestDeal) {
    picks.push({
      slot: 'best-value',
      label: bestDeal.insight?.verdict === 'good' ? 'Best 30-Day Value' : 'Best Value',
      product: bestDeal.p,
      price: bestDeal.price,
      reason:
        bestDeal.insight?.verdict === 'good'
          ? bestDeal.insight.reason
          : `Strong value at ${rupeeStr(bestDeal.price.paise)} on ${bestDeal.price.store}`,
    });
  }

  return picks;
}

/** Lower current prices in the same category with at least the target's RAM and storage. */
export function findCheaperEquivalents(
  target: Product,
  targetPaise: number,
  allProducts: Product[],
  offersByProduct: Map<string, Offer[]>,
  now = Date.now(),
  limit = 6,
): {
  product: Product;
  price: KnownPrice & { inStock: boolean };
  savingsPaise: number;
  note: string;
}[] {
  if (!(targetPaise > 0)) return [];
  const reqMem = extractPhysicalMemory(target);
  const out: {
    product: Product;
    price: KnownPrice & { inStock: boolean };
    savingsPaise: number;
    note: string;
  }[] = [];

  for (const p of allProducts) {
    if (p.id === target.id) continue;
    if (!hasPositiveCategoryEvidence(p, target.category)) continue;
    const price = knownPrice(p.id, offersByProduct.get(p.id) || [], 'all', now, false);
    if (!price || !price.inStock || !price.fresh || price.paise >= targetPaise) continue;
    // The same kind of machine at less than half the price is a wrong match, not an equivalent.
    if (price.paise < targetPaise * 0.5) continue;
    const mem = extractPhysicalMemory(p);
    if (reqMem.ramGB && (!mem.ramGB || mem.ramGB < reqMem.ramGB)) continue;
    if (reqMem.storageGB && (!mem.storageGB || mem.storageGB < reqMem.storageGB)) continue;
    const savingsPaise = targetPaise - price.paise;
    if (savingsPaise < 5000) continue;
    out.push({
      product: p,
      price,
      savingsPaise,
      note:
        reqMem.ramGB || reqMem.storageGB
          ? `Matches >= ${reqMem.ramGB ? `${reqMem.ramGB} GB RAM` : ''} ${reqMem.storageGB ? `${reqMem.storageGB} GB storage` : ''}`.trim()
          : `Save ${rupeeStr(savingsPaise)} in ${target.category}`,
    });
  }

  return out.sort((a, b) => b.savingsPaise - a.savingsPaise).slice(0, limit);
}
