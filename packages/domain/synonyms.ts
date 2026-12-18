// Deterministic query disambiguation chips and negative-complement filters for ambiguous,
// jargon, bare-dimension, and multi-interpretation Indian shopping queries.
import type { Category } from './index';
import { formatDimension, parseDimensions, type DimUnit } from './dimensions';
import { interpretQuery } from './query-interpreter';

export type DisambiguationChip = {
  label: string;
  query: string;
  reason: string;
  category?: Category;
  unitOverride?: DimUnit;
  visualKind?:
    'table' | 'mattress' | 'frame' | 'rug' | 'box' | 'phone' | 'laptop' | 'workstation' | 'server';
};

export type DisambiguationPlan = {
  heading: string;
  note?: string;
  chips: DisambiguationChip[];
  excludePatterns: RegExp[];
  blockExactOnAmbiguity?: boolean;
};

const ENCLOSURE_PATTERNS: RegExp[] = [
  /\b(?:cctv|dvr|nvr|rack\s*cabinet|wall\s*mount\s*rack|server\s*cabinet|enclosure|patch\s*panel|cable\s*manager|network\s*rack|desktop\s*ram|laptop\s*ram|ddr[345]|dimm|so-?dimm|rocker\s*switch|toggle\s*switch|water\s*bottle|track\s*pant|foot\s*roll-?on|shoe\s*rack)\b/i,
];

const TABLE_ACCESSORY_PATTERNS: RegExp[] = [
  /\b(?:table\s*cover|table\s*cloth|table\s*mat|table\s*runner|table\s*fan|tablet|face\s*wash|vitamin|b12\s*tablet|baby\s*bed|cardboard.*box)\b/i,
];

export function disambiguationChipsFor(
  rawQuery: string,
  options: { unitOverride?: DimUnit } = {},
): DisambiguationPlan | null {
  const q = rawQuery.trim();
  if (q.length < 2) return null;

  const interpreted = interpretQuery(q, { unitOverride: options.unitOverride });

  // 1. Ambiguous numbers alongside RAM/storage specs ("128 GB RAM, 120, 64 GB storage")
  if (interpreted.ambiguousNumbers.length > 0) {
    const amb = interpreted.ambiguousNumbers[0];
    return {
      heading: amb.heading,
      note: 'Choose what you are shopping for instead of guessing silently:',
      chips: amb.choices.map((c) => ({
        label: c.label,
        query: c.query,
        reason: c.meaning,
        category: c.category,
        visualKind:
          c.category === 'phones' ? 'phone' : c.category === 'laptops' ? 'laptop' : 'workstation',
      })),
      excludePatterns: ENCLOSURE_PATTERNS,
    };
  }

  // 2. Bare dimension query ("4 by 6", "4x6", "4 into 6") without a product noun
  if (interpreted.bareDimension && interpreted.dimension) {
    const { displayA, displayB } = interpreted.dimension;
    return {
      heading: `What kind of ${displayA} × ${displayB} product are you looking for?`,
      note: `"${q}" can mean ${displayA} × ${displayB} feet for furniture/rugs or ${displayA} × ${displayB} inches for frames/boxes. Pick a category:`,
      chips: [
        {
          label: `Table (${displayA} × ${displayB} ft)`,
          query: `table ${displayA} by ${displayB} ft`,
          reason: 'Dining, office, or study tables in feet',
          category: 'furniture',
          visualKind: 'table',
        },
        {
          label: `Mattress / Bed (${displayA} × ${displayB} ft)`,
          query: `mattress ${displayA} by ${displayB} ft`,
          reason: 'Mattresses and wooden beds in feet',
          category: 'furniture',
          visualKind: 'mattress',
        },
        {
          label: `Photo Frame (${displayA} × ${displayB} in)`,
          query: `photo frame ${displayA} by ${displayB} in`,
          reason: 'Standard photo and wall frames in inches',
          category: 'home-kitchen',
          visualKind: 'frame',
        },
        {
          label: `Rug / Carpet (${displayA} × ${displayB} ft)`,
          query: `rug ${displayA} by ${displayB} ft`,
          reason: 'Living room rugs and carpets in feet',
          category: 'furniture',
          visualKind: 'rug',
        },
        {
          label: `Storage / Packaging Box (${displayA} × ${displayB} in)`,
          query: `packaging box ${displayA} by ${displayB} in`,
          reason: 'Shipping and storage boxes in inches',
          category: 'other',
          visualKind: 'box',
        },
      ],
      excludePatterns: [],
      blockExactOnAmbiguity: true,
    };
  }

  // Explicit cabinet/enclosure query keeps cabinets visible.
  if (/\b(?:cabinet|enclosure|patch\s*panel)\b/i.test(q)) return null;

  if (/\b(?:ai|gpu|ml|deep\s*learning|llm)\s+servers?\b/i.test(q)) {
    return {
      heading: 'Are you looking for compute hardware?',
      note: 'Enterprise AI servers (DGX / PowerEdge) often ship via manufacturer quotes (Dell / HPE / Lenovo India). Showing available compute hardware and workstation routes:',
      chips: [
        {
          label: 'Rack Server',
          query: 'rack server',
          reason: 'Complete enterprise rackmount servers',
          category: 'computers',
          visualKind: 'server',
        },
        {
          label: 'GPU Workstation',
          query: 'gpu workstation',
          reason: 'Multi-GPU desktop workstations for AI/ML',
          category: 'computers',
          visualKind: 'workstation',
        },
        {
          label: 'Tower Server',
          query: 'tower server',
          reason: 'Office/lab tower servers',
          category: 'computers',
          visualKind: 'server',
        },
        {
          label: 'Mini AI PC',
          query: 'mini pc',
          reason: 'Compact AI NUC & edge compute PCs',
          category: 'computers',
          visualKind: 'workstation',
        },
        {
          label: 'NVIDIA Jetson Dev Kit',
          query: 'nvidia jetson',
          reason: 'Embedded AI developer kits',
          category: 'computers',
          visualKind: 'workstation',
        },
      ],
      excludePatterns: ENCLOSURE_PATTERNS,
    };
  }

  if (/\b(?:rack|tower|blade)\s+servers?\b/i.test(q)) {
    return {
      heading: 'Refine compute hardware type',
      chips: [
        {
          label: 'Tower Server',
          query: 'tower server',
          reason: 'Standalone office/lab servers',
          category: 'computers',
          visualKind: 'server',
        },
        {
          label: 'GPU Workstation',
          query: 'gpu workstation',
          reason: 'Workstations for compute workloads',
          category: 'computers',
          visualKind: 'workstation',
        },
        {
          label: 'Server Rack Cabinet (Enclosures)',
          query: 'server rack cabinet',
          reason: 'Empty metal racks & enclosures only',
          category: 'accessories',
        },
      ],
      excludePatterns: ENCLOSURE_PATTERNS,
    };
  }

  if (/\b(?:home\s+server|nas)\b/i.test(q)) {
    return {
      heading: 'Are you looking for home compute or storage?',
      chips: [
        {
          label: 'Mini PC',
          query: 'mini pc',
          reason: 'Low-power home server mini PCs',
          category: 'computers',
        },
        {
          label: 'Tower Server',
          query: 'tower server',
          reason: 'Expandable tower servers',
          category: 'computers',
        },
      ],
      excludePatterns: ENCLOSURE_PATTERNS,
    };
  }

  if (/\b(?:cover|cloth|mat|runner|fan)\b/i.test(q)) return null;
  const dim = parseDimensions(q, { defaultUnit: options.unitOverride });
  if (dim && /\b(?:table|desk)\b/i.test(q)) {
    const altUnit: DimUnit = dim.unit === 'ft' ? 'in' : 'ft';
    const currentLabel = formatDimension(dim, dim.unit);
    const chips: DisambiguationChip[] = [
      {
        label: `Dining Table (${currentLabel})`,
        query: `dining table ${currentLabel}`,
        reason: 'Dining tables matching this footprint',
        category: 'furniture',
        visualKind: 'table',
      },
      {
        label: `Office Table (${currentLabel})`,
        query: `office table ${currentLabel}`,
        reason: 'Office & conference tables',
        category: 'furniture',
        visualKind: 'table',
      },
      {
        label: `Study Table (${currentLabel})`,
        query: `study table ${currentLabel}`,
        reason: 'Study & computer desks',
        category: 'furniture',
        visualKind: 'table',
      },
    ];
    if (!dim.unitExplicit) {
      chips.push({
        label: `Switch to ${dim.displayA} × ${dim.displayB} ${altUnit}`,
        query: q,
        reason: `Interpret "${dim.displayA} by ${dim.displayB}" as ${altUnit === 'in' ? 'inches' : 'feet'}`,
        unitOverride: altUnit,
      });
    }
    return {
      heading: `Sized tables (${currentLabel})`,
      note: dim.unitExplicit
        ? undefined
        : `Assuming ${currentLabel} for furniture. Switch units if you meant ${altUnit === 'in' ? 'inches' : 'feet'}.`,
      chips,
      excludePatterns: TABLE_ACCESSORY_PATTERNS,
    };
  }

  return null;
}

/** Deterministic query rewrites for live discovery when an initial ambiguous query needs compute expansion. */
export function discoveryExpansionsFor(rawQuery: string): string[] {
  const plan = disambiguationChipsFor(rawQuery);
  if (!plan) return [];
  return plan.chips
    .filter((c) => !c.unitOverride && c.category === 'computers')
    .map((c) => c.query);
}
