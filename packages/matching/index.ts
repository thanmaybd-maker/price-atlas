import { exactMatch, type Category } from '../domain/index';
import { tidyProduct } from '../domain/tidy';
import { compareVariants, variantSignature } from '../domain/variant-guard';
import { isIsbn13 } from '../domain/isbn';
export const categoryRegistry: Record<Category, string[]> = {
  phones: ['Brand', 'Model Number', 'RAM', 'Storage', 'Color', 'Connectivity'],
  laptops: ['Brand', 'Model Number', 'Processor', 'RAM', 'Storage', 'Graphics', 'Display', 'Color'],
  tablets: ['Brand', 'Model Number', 'RAM', 'Storage', 'Connectivity', 'Color'],
  audio: ['Brand', 'Model Number', 'Color', 'Connectivity'],
  monitors: ['Brand', 'Model Number', 'Display', 'Resolution', 'Refresh Rate'],
  tvs: ['Brand', 'Model Number', 'Display', 'Resolution', 'Condition'],
  other: ['Brand', 'GTIN', 'Condition', 'Pack', 'Size', 'Color'],
  beauty: ['Brand', 'GTIN', 'Shade', 'Size', 'Condition'],
  'personal-care': ['Brand', 'GTIN', 'Size', 'Pack', 'Condition'],
  'home-kitchen': ['Brand', 'GTIN', 'Size', 'Pack', 'Color', 'Condition'],
  furniture: ['Brand', 'GTIN', 'Size', 'Color', 'Material', 'Condition'],
  appliances: ['Brand', 'Model Number', 'Color', 'Condition'],
  computers: ['Brand', 'Model Number', 'Processor', 'RAM', 'Storage', 'Graphics', 'Condition'],
  accessories: ['Brand', 'Model Number', 'Color', 'Connectivity', 'Condition'],
  fashion: ['Brand', 'GTIN', 'Color', 'Size', 'Pack', 'Condition'],
  books: ['GTIN', 'Edition', 'Language', 'Binding', 'Condition'],
  stationery: ['Brand', 'Model Number', 'Pack', 'Color', 'Condition'],
  services: ['Brand', 'GTIN', 'Condition'],
  wearables: ['Brand', 'Model Number', 'Color', 'Size', 'Connectivity'],
};
const aliases: Record<string, string> = {
  'brand name': 'Brand',
  brand: 'Brand',
  manufacturer: 'Brand',
  'model number': 'Model Number',
  'model id': 'Model Number',
  'item model number': 'Model Number',
  model: 'Model Number',
  'model name': 'Model Name',
  colour: 'Color',
  color: 'Color',
  'ram memory installed size': 'RAM',
  'memory storage capacity': 'Storage',
  'internal storage': 'Storage',
  'storage capacity': 'Storage',
  'ram capacity': 'RAM',
  ram: 'RAM',
  'ssd capacity': 'Storage',
  'hard disk size': 'Storage',
  'processor name': 'Processor',
  'processor type': 'Processor',
  'cpu model': 'Processor',
  'graphic processor': 'Graphics',
  'graphics card description': 'Graphics',
  'screen resolution': 'Resolution',
  'connectivity technology': 'Connectivity',
  'screen size': 'Display',
  'display size': 'Display',
  'refresh rate': 'Refresh Rate',
  resolution: 'Resolution',
  isbn: 'ISBN',
  'isbn-13': 'ISBN',
  'isbn 13': 'ISBN',
  isbn13: 'ISBN',
  gtin: 'GTIN',
  gtin13: 'GTIN',
};
export function normalizedAttributes(input: Record<string, string>) {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(input))
    out[aliases[key.toLowerCase().trim()] || key] = value.replace(/[‎‏]/g, '').trim();
  return out;
}
export function compareAttributes(
  category: Category,
  a: Record<string, string>,
  b: Record<string, string>,
) {
  const first = normalizedAttributes(a),
    second = normalizedAttributes(b);
  if (category === 'books') {
    const identities = [first, second].map((attributes) => {
      const values = [attributes.ISBN, attributes.GTIN]
        .filter(Boolean)
        .map((value) => value.replace(/[\s-]/g, ''))
        .filter(isIsbn13);
      return [...new Set(values)];
    });
    if (identities.some((values) => values.length > 1))
      return { decision: 'rejected' as const, conflicts: ['ISBN'], unknown: [] };
    if (identities.some((values) => !values.length))
      return { decision: 'review' as const, conflicts: [], unknown: ['ISBN'] };
    first.GTIN = identities[0][0];
    second.GTIN = identities[1][0];
  }
  const variants = compareVariants(variantSignature('', first), variantSignature('', second));
  if (variants.decision !== 'accepted') return variants;
  // Apple retail part numbers encode the exact storage/color/regional SKU.
  // RAM is not consistently disclosed on Apple's iPhone retailer pages.
  const applePart =
    category === 'phones' &&
    /^apple$/i.test(first.Brand || '') &&
    /^apple$/i.test(second.Brand || '') &&
    /^[A-Z0-9]{5}[A-Z]{2}\/A$/i.test(first['Model Number'] || '') &&
    /^[A-Z0-9]{5}[A-Z]{2}\/A$/i.test(second['Model Number'] || '');
  return exactMatch(
    first,
    second,
    applePart ? ['Brand', 'Model Number', 'Storage', 'Color'] : categoryRegistry[category],
  );
}
/** Paper about a thing: "Mastering Sony Bravia 9 Smart TV User Guide", "Air Fryer Cookbook". */
export const PAPER =
  /\b(?:user(?:'?s)?\s+(?:guide|manual)|instruction\s+manual|hand\s?book|for\s+dummies|cook\s?books?|kochbuch|recipe\s+books?|recetas|receitas|recettes|ricett[ae]|rezepte?|benutzerhandbuch|gu[ií]a\s+(?:de\s+|del\s+)?usuario)\b/i;
export function categoryFor(listed: string, attributes: Record<string, string>): Category {
  // Some stores drop the family name: "Samsung S25 Ultra" is the Galaxy S25 Ultra.
  const title = listed.replace(/\bsamsung\s+(?=[szamf]\d{2}\b)/i, 'Samsung Galaxy ');
  // Compatibility and bundle text describes secondary products. Classify the
  // main item first: an iPhone that works with AirPods is still a phone, and a
  // tablet bundled with a keyboard is still a tablet.
  const primary = title.split(/\b(?:with|for|compatible|works|in box|including)\b|[|;]/i)[0];
  // A cookbook for an air fryer stands on the shelf with the books.
  if (PAPER.test(primary) && !/\b(?:stands?|holders?|printed)\b/i.test(primary)) return 'books';
  // Toys named after real devices ("Kids Laptop Learning Toy") are not devices.
  if (/\btoys?\b/i.test(title)) return 'other';
  // A computer with an SSD named a laptop anywhere in the title is a laptop, even when the
  // brand also makes phones (Motorola Motobook) or the noun sits after "with".
  // Exclude standalone M.2 / SATA / NVMe internal SSD drives ("Desktop, Laptop, All in One PC's").
  if (
    /\b(?:laptop|notebook|chromebook)\b/i.test(title) &&
    /\b(?:ssd|emmc|windows 11|chrome os|macos)\b/i.test(title) &&
    !/\b(?:m\.?2\s*(?:2280|2242|2230)|sata\s*(?:iii|3)?\s*(?:internal\s*)?ssd|internal\s*ssd|solid\s*state\s*drive|pcie\s*nvme\s*m\.?2|screen\s*guard|screen\s*protector|tempered\s*glass|sleeve|bag|stand|cooling\s*pad)\b/i.test(
      primary,
    )
  )
    return 'laptops';
  // Flipkart laptop titles often drop the noun: "Lenovo Intel Core Ultra 9 - (32 GB/1 TB SSD/...)".
  if (
    /\b(?:intel core|core ultra|ryzen|athlon|celeron)\b/i.test(title) &&
    /\b\d+\s?(?:gb|tb)\b[^)]*\bssd\b|\bssd\b/i.test(title) &&
    !/\b(?:graphics? card|video card)\b/i.test(title)
  )
    return 'laptops';
  // A warranty plan names the warranty first. A printer that comes "| with 1+1 year extended
  // warranty" is still a printer, so only the main part of the title decides.
  if (
    /\b(?:extended warranty|additional warranty|warranty plan|care pack|insurance|protection plan)\b/i.test(
      primary,
    ) ||
    /^\d+\s*years?\s*warranty\b/i.test(primary.trim())
  )
    return 'services';
  // Standalone memory modules, internal/portable SSDs, sensor boards, rocker/network switches, and enclosure racks are accessories, never computers or laptops.
  if (
    /\b(?:desktop ram|laptop ram|server ram|dimm|so-?dimm|udimm|rdimm|ddr[345](?:\s*ram|\s*memory)?|m\.?2\s+(?:2280|2242|2230|sata|nvme|pcie)|sata\s*(?:iii|3)?\s*ssd|internal\s*(?:ssd|hdd)|solid\s*state\s*drive|sensor\s*module|obstacle\s*avoidance|microcontroller\s*board|breadboard|jumper\s*wire)\b/i.test(
      primary,
    ) &&
    !/\b(?:laptop|notebook|chromebook|desktop pc|gaming pc|workstation|server|mini pc)\b/i.test(
      primary.replace(/\b(?:desktop,?\s*laptop,?\s*all\s*in\s*one)\b/gi, ''),
    )
  )
    return 'accessories';
  if (
    /\b(?:rocker switch|toggle switch|snap-?in switch|spst|dpdt|wall switch|modular switch)\b/i.test(
      primary,
    )
  )
    return 'other';
  if (
    /\b(?:mouse|keyboard|webcam|printer|mfp|router|power bank|mouse ?pad|cable|charger|adapt[eo]r|power cord|ac power|laptop battery|cooling pad|laptop stand|laptop bag|backpack|case|cover|screen protector|tempered glass|earpads|sleeve|phone holder|(?:phone|mobile|tablet|desk|car)\s+(?:stands?|holders?)|(?:smart\s?watch|watch)\s+(?:straps?|bands?)|(?:tv\s+)?wall\s+mounts?|monitor stands?|(?:tv |smart |ac |universal )?remote(?: control)?s?|usb hubs?|docking stations?|rack cabinet|server rack cabinet|dvr (?:rack|cabinet|box)|nvr (?:rack|cabinet|box)|cctv (?:rack|cabinet)|network (?:rack|cabinet)|wall mount rack|server enclosure|patch panel|table cover|table cloth|table mat|table runner)\b/i.test(
      primary,
    )
  )
    return 'accessories';
  // Lip balms / cosmetics named "Phone Pod" or similar are beauty/personal-care, never phones.
  if (/\b(?:gloss balm|lip balm|lip care|peptide|lip tint)\b/i.test(title))
    return /\b(?:lip balm|lip care|peptide)\b/i.test(title) && !/\bgloss\b/i.test(title)
      ? 'personal-care'
      : 'beauty';
  // Explicit table/pedestal/ceiling fans belong under appliances, never furniture.
  if (/\b(?:table|pedestal|ceiling|wall|exhaust|stand)\s+fan\b/i.test(primary)) return 'appliances';
  // Televisions (excluding TV stands, units, remotes, cables, sticks, boxes, wall mounts).
  if (
    /\b(?:smart\s*tv|led\s*tv|oled\s*tv|qled\s*tv|qned\s*tv|nano\s*cell\s*tv|mini[- ]?led\s*tv|android\s*tv|google\s*tv|fire\s*tv|hd\s+ready.*\btv|ultra\s+hd.*\btv|4k.*\btv|television|\btv\b)\b/i.test(
      primary,
    ) &&
    !/\b(?:unit|stand|cabinet|table|mount|stick|box|tuner|remote|cable|cover|guard|tray)\b/i.test(
      primary,
    )
  )
    return 'tvs';
  const devices: [Category, RegExp][] = [
    [
      'laptops',
      /\b(?:laptop|notebook|macbook|chromebook|expertbook|vivobook|zenbook|ideapad|thinkpad|thinkbook|motobook|inspiron|vostro|latitude|pavilion|omnibook|probook|elitebook|galaxy book\d*)\b/i,
    ],
    [
      'computers',
      /\b(?:rack server|tower server|blade server|ai server|gpu server|poweredge|proliant|thinksystem|thinkstation|precision workstation|gpu workstation|workstation pc|mini pc|desktop pc|desktop computer|gaming desktop|all-in-one pc|mac\s*mini|mac\s*studio|mac\s*pro|imac|raspberry\s*pi(?:\s*\d+\w*)?|intel\s*nuc|jetson|dgx)\b/i,
    ],
    [
      'tablets',
      /\b(?:tablet|ipad|galaxy tab|(?:motorola|redmi|oneplus|xiaomi) pad|lenovo tab|pad\s+\d+)\b/i,
    ],
    // Watches come before monitors: "Heart Rate Monitor" in a watch title is a feature.
    [
      'wearables',
      /\b(?:smart\s?watch(?:es)?|apple watch|galaxy watch|fitness (?:band|tracker)|smart\s?band|smart ring)\b/i,
    ],
    [
      'audio',
      /\b(?:headphones?|earbuds?|ear\s?buds?|buds|earphones?|headset|neckband|tws|airpods|airdopes|rockerz|galaxy buds|(?:wh|wf|wi)-[a-z0-9-]+|(?:zx(?:110|310|770)[a-z]*|mdr-?[a-z0-9-]+)|(?:on-?ear|over-?ear|in-?ear)\s*(?:wired|wireless)?|\d+mm\s*driver|(?:bluetooth|portable|party|smart) speakers?|soundbar|(?:cd|music|mp3|record) players?|turntable|music streamer|amplifier)\b/i,
    ],
    ['monitors', /\b(?<!heart rate |baby |bp |blood pressure )monitor\b/i],
    [
      'phones',
      /\b(?:smartphone|iphone|xperia|pixel\s?\d+\w*|nothing phone|cmf phone|mobile phone|feature phone|keypad phone|keypad mobile|dual sim (?:phone|mobile)|4g (?:feature |keypad )?phone|jiophone\w*|jio\s?bharat\w*|nokia\s+(?!tv|buds|earbuds|headphone|tablet|tab|laptop|book|watch)\d{3,4}|lava\s+(?:a\d+|hero\w*|gem\w*|yuva\w*|blaze\w*|agni\w*|storm\w*|bold\w*|o\d+|pro\w*)|itel\s+(?:ace|it\d+|a\d+|s\d+|p\d+|power\s*\d+|magic\w*)|karbonn\s+(?:k\d+|jumbo|kx\d+)|micromax\s+(?:x\d+|j\d+)|samsung\s+(?:guru|metro)|samsung\s+galaxy\s+(?!tab|buds|watch|book)|galaxy\s+(?:[asmfz]\d+|fold|flip|note)\w*|oneplus\s+(?!pad|buds|nord buds|watch)|redmi\s+(?!pad|buds|watch)|motorola\s+(?!pad)|moto\s+(?!buds|watch|pad|360)[a-z]*\d+|(?:xiaomi|vivo|oppo|realme|iqoo|poco|infinix|tecno|honor)\s+(?!buds|watch|band|pad|tab|techlife|smart|air)(?:[a-z]+\s+)?[a-z]*\d+)\b/i,
    ],
  ];
  const matches = devices
    .map(([category, pattern]) => ({ category, index: primary.search(pattern) }))
    .filter((m) => m.index >= 0)
    .sort((a, b) => a.index - b.index);
  if (matches[0]) return matches[0].category;
  // Some retailer titles put the noun after a bundle description.
  if (/\b(?:gaming tablet|tablet)\b/i.test(title) && /\b(?:ram|rom|wi-fi)\b/i.test(title))
    return 'tablets';
  if (/\b(?:smart\s?watch|smartwatch)\b/i.test(title)) return 'wearables';
  // Flipkart often drops the noun: "Ninja Calling Pro 46.5mm (1.83) Display Bluetooth".
  if (/\bcalling\b/i.test(title) && /\bdisplay\b/i.test(title) && /\d\s?mm\b|\d"|\d″/i.test(title))
    return 'wearables';
  if (/\b(?:earbuds?|buds|tws|headphones?|airdopes|music streamer|cd player)\b/i.test(title))
    return 'audio';
  if (/\bboat\s+(?:nirvana|rockerz|airdopes|immortal|bassheads|stone)\b/i.test(title))
    return 'audio';
  if (/\bmonitor\b/i.test(title) && /\b(?:ips|panel|inch|resolution|hz)\b/i.test(title))
    return 'monitors';
  if (
    /\b(?:ips|va) panel\b/i.test(title) &&
    /\b(?:quad hd|qhd|fhd|full hd|uhd|4k|\d+\s?hz)\b/i.test(title)
  )
    return 'monitors';
  // Analog watches are fashion; smartwatches were handled above.
  if (/\b(?:analog|analogue|quartz|wrist ?watch)\b/i.test(title) && /\bwatch\b/i.test(title))
    return 'fashion';
  // Computer parts and networking gear, checked only after laptops so a laptop with a
  // GeForce GPU stays a laptop.
  if (
    /\b(?:graphics? card|video card|gpu|gddr\d\w*|dvd[- ]?(?:rw|rom|drive|writer)|cd\/dvd|\d{3,5} dpi|external (?:hdd|ssd|hard drive)|(?:ethernet|gigabit|network|desktop) switch|\d+[- ]port (?:gigabit |ethernet )?switch)\b/i.test(
      title,
    )
  )
    return 'accessories';
  const sourceCategory = attributes['Source category'] || '';
  if (/\b(?:makeup|lips|lipstick|cosmetics|nails|eye makeup)\b/i.test(sourceCategory))
    return 'beauty';
  if (/\b(?:skin|skin care|skincare|hair|hair care|bath|body|fragrance)\b/i.test(sourceCategory))
    return 'personal-care';
  // Lip care is skin care; lip colour is make-up.
  if (/\blips? (?:balms?|treatment|sleeping mask|care|scrub|mask)\b/i.test(title))
    return 'personal-care';
  if (
    /\b(?:lipsticks?|lips? ?(?:gloss|tint|liner|oil|crayon|colou?r|mousse|stain|plumper|palette|stick)|foundation|concealer|mascara|eyeliner|eye liner|eyeshadow|kohl|kajal|blush(?:er)?|bronzer|highlighter|primer|setting powder|compact powder|(?:matte|stay|powder) compact|makeup|make-up|cosmetics|gloss|nail polish|nail lacquer|brush set|makeup brush|smudger brush|clickstick)\b/i.test(
      title,
    ) ||
    // Shade names in parentheses after "matte": "Matte Revolution - Pillow Talk Medium(3.5g)".
    (/\bmatte\b/i.test(title) && /\(\s?\d+(?:\.\d+)?\s?(?:g|gm|ml)\s?\)/i.test(title))
  )
    return 'beauty';
  if (
    /\b(?:cream|cr\u00e8me|creme|moisturi[sz]e(?:r)?|sunscreen|sun (?:gel|protection|stick|spray)|spf\s?\d+|cleanser|cleansing|face ?wash|facial (?:wash|kit)|serum|toner|essence|sheet mask|face mask|clay mask|glow mask|collagen mask|hair mask|face pack|balm|hyaluronic|ceramides?|scrub|acne|pimple|retinol|niacinamide|salicylic|shampoo|conditioner|hair oil|body (?:wash|oil|lotion)|shower (?:gel|oil)|underarm|lotion|skin care|skincare|hair care|perfume|fragrance|deodorant|toothpaste)\b/i.test(
      title,
    )
  )
    return 'personal-care';
  if (
    /\b(?:kettle|cooktop|cook top|induction|dry iron|steam iron|iron press|mixer|grinder|blender|toaster|refrigerator|washing machine|air conditioner|air fryer|microwave|vacuum cleaner|pressure washer|car washer|airfryer|water purifier|geyser|room heater|table fan)\b/i.test(
      title,
    )
  )
    return 'appliances';
  if (
    /\b(?:dining table|study table|office table|computer table|conference table|coffee table|center table|folding table|wooden table|writing desk|office desk|study desk|standing desk|ergonomic chair|office chair|gaming chair|dining chair|bookshelf|wardrobe|almirah|wooden bed|king bed|queen bed|double bed|single bed|spring bed|bunk bed|cot bed|bed frame|mattress(?!\s+(?:protector|cover|pad|topper|sheet))|recliner|bean bag|shoe rack|tv unit|tv stand|tv cabinet|sofa|furniture)\b/i.test(
      title,
    ) ||
    (/\btable\b/i.test(primary) &&
      !/\b(?:fan|tablet|lamp|spoon|cover|cloth|mat|runner|periodic|time)\b/i.test(primary))
  )
    return 'furniture';
  if (
    /\b(?:water bottle|flask|cookware|cooker|tandoor|barbeque|griller|dinner set|pan|utensil|kitchen|bed\s*sheets?|mattress\s+(?:protector|cover|pad|topper|sheet)|pillows?(?! talk)|curtain|showpiece|figurine|art frame|wall art|home decor|night\s*light|projector\s*lamp|led\s*projector)\b/i.test(
      title,
    )
  )
    return 'home-kitchen';
  if (
    /\b(?:t[ -]?shirt|shirt|kurta|saree|sari|dress|jeans|trousers|shoes|sneakers|sandals|handbag|clothing|apparel)\b/i.test(
      title,
    )
  )
    return 'fashion';
  if (
    /\b(?:calculator|fx-?\d{3}[a-z]+|notebook paper|ball ?pen|roller ?ball pen|gel (?:ink )?pens?|fountain pen|pens?(?! drive)|pencil|stationery|marker pen)\b/i.test(
      title,
    )
  )
    return 'stationery';
  if (
    /\b(?:books?|novel|paperback|moral stories|stories for kids|edition by|hardcover|hardback|bestselling author|\d+(?:st|nd|rd|th) edition)\b/i.test(
      title,
    ) ||
    /\S #\d+$/.test(title) ||
    Object.keys(attributes).some((k) => /^(?:ISBN(?:[- ]?1[03])?|Author|Publisher)$/i.test(k)) ||
    /^97[89]\d{10}$/.test(attributes.GTIN || '')
  )
    return 'books';
  return 'other';
}

export type ComputerSubType =
  'rack-server' | 'tower-server' | 'gpu-server' | 'workstation' | 'mini-pc' | 'desktop' | null;

export function computerSubType(title: string): ComputerSubType {
  const t = title.toLowerCase();
  if (
    /\b(?:rack\s*cabinet|server\s*cabinet|network\s*rack|dvr\s*(?:rack|cabinet)|nvr\s*(?:rack|cabinet)|enclosure|patch\s*panel|desktop\s*ram|ddr[345]|dimm|so-?dimm)\b/i.test(
      t,
    )
  )
    return null;
  if (/\b(?:gpu\s*server|ai\s*server|dgx|hgx|multi-?gpu.*server)\b/i.test(t)) return 'gpu-server';
  if (
    /\b(?:rack\s*server|rackmount\s*server|blade\s*server|1u\s*server|2u\s*server|4u\s*server|poweredge\s*r\d+|proliant\s*dl\d+|thinksystem\s*sr\d+)\b/i.test(
      t,
    )
  )
    return 'rack-server';
  if (/\b(?:tower\s*server|poweredge\s*t\d+|proliant\s*ml\d+|thinksystem\s*st\d+)\b/i.test(t))
    return 'tower-server';
  if (
    /\b(?:workstation|thinkstation|precision\s*\d+|z\d+\s*workstation|proart\s*station)\b/i.test(t)
  )
    return 'workstation';
  if (/\b(?:mini\s*pc|nuc|jetson|raspberry\s*pi|mac\s*mini|mac\s*studio)\b/i.test(t))
    return 'mini-pc';
  if (
    /\b(?:desktop\s*pc|desktop\s*computer|gaming\s*desktop|all-?in-?one\s*pc|imac|mac\s*pro)\b/i.test(
      t,
    )
  )
    return 'desktop';
  return null;
}

/** A stored product as shoppers should see it: tidy name and brand, and a real shelf. */
export function readProduct<
  T extends { name: string; brand: string; category: Category; attributes: Record<string, string> },
>(stored: T): T {
  const p = tidyProduct(stored);
  return p.category === 'other' ? { ...p, category: categoryFor(p.name, p.attributes) } : p;
}

const POSITIVE_CATEGORY_PATTERNS: Partial<Record<Category, RegExp>> = {
  phones:
    /\b(?:smartphone|mobile\s*phone|feature\s*phone|keypad\s*(?:phone|mobile)|cell\s*phone|iphone|xperia|pixel\s*\d|samsung\s+galaxy\s+(?!tab|buds|watch|book)|galaxy\s+(?:[asmfz]\d+|fold|flip|note)\w*|oneplus\s+(?!pad|buds|watch)|redmi\s+(?!pad|buds|watch)|poco|realme|iqoo|vivo|oppo|motorola|moto\s+[a-z]*\d+|nokia\s+\d{3,4}|itel\s+(?:ace|it|a|s|p|magic)|lava\s+(?:a\d+|hero|gem|yuva|blaze|agni|storm)|jiobharat|jiophone|\bphone\b(?!(?:\s*(?:case|cover|holder|stand|mount|pod|strap|charm|cable|charger|earphone|headphone))))\b/i,
  laptops:
    /\b(?:laptop|notebook|chromebook|ultrabook|macbook|ideapad|thinkpad|thinkbook|vivobook|zenbook|expertbook|inspiron|vostro|latitude|pavilion|victus|omen|elitebook|probook|aspire|nitro|predator|motobook|galaxy\s*book)\b/i,
  tablets: /\b(?:tablet|ipad|galaxy\s*tab|lenovo\s*tab|redmi\s*pad|oneplus\s*pad|xiaomi\s*pad)\b/i,
  computers:
    /\b(?:rack\s*server|tower\s*server|blade\s*server|gpu\s*server|ai\s*server|poweredge|proliant|thinksystem|thinkstation|workstation|mini\s*pc|desktop\s*pc|desktop\s*computer|gaming\s*desktop|all-in-one\s*pc|mac\s*mini|mac\s*studio|mac\s*pro|imac|jetson|dgx|intel\s*nuc|raspberry\s*pi)\b/i,
  furniture:
    /\b(?:dining\s*table|study\s*table|office\s*table|computer\s*table|conference\s*table|coffee\s*table|center\s*table|console\s*table|folding\s*table|wooden\s*table|side\s*table|writing\s*desk|office\s*desk|study\s*desk|standing\s*desk|table|desk|chair|sofa|couch|bed|mattress|wardrobe|almirah|bookshelf|recliner|rug|carpet|furniture)\b/i,
  monitors: /\b(?:monitor|gaming\s*display|ips\s*panel|va\s*panel)\b/i,
  tvs: /\b(?:smart\s*tv|led\s*tv|oled\s*tv|qled\s*tv|television|\btv\b)\b/i,
  audio:
    /\b(?:headphone|headphones|earphone|earphones|earbud|earbuds|headset|neckband|tws|airpods|airdopes|speaker|soundbar|zx\d+|mdr-?\d+|wh-?\d+|wf-?\d+)\b/i,
  wearables:
    /\b(?:smartwatch|smart\s*watch|apple\s*watch|galaxy\s*watch|fitness\s*band|smart\s*band|smart\s*ring)\b/i,
};

const NEGATIVE_CATEGORY_EXCLUSIONS: Partial<Record<Category, RegExp>> = {
  phones:
    /\b(?:headphone|earphone|earbud|headset|phone\s*case|phone\s*cover|phone\s*holder|phone\s*stand|phone\s*pod|gloss\s*balm|lip\s*balm|warranty|care\s*pack|charger|cable|tempered\s*glass|screen\s*(?:guard|protector)|anti\s*glare|wired\s*on-?ear|moto\s*pad|tablet|ipad|astronaut|night\s*light|projector\s*lamp|led\s*projector|(?:wireless|collar|lavalier|lapel|condenser)\s*mic(?:rophone)?s?|mic(?:rophone)?\s*(?:set|kit|system)|microphones?|tripods?|gimbals?|selfie\s*(?:stick|light)|ring\s*light|power\s*bank|memory\s*card|stylus|phone\s*(?:cooler|grip|lanyard|mount)|pop\s*socket)\b/i,
  computers:
    /\b(?:rack\s*cabinet|server\s*cabinet|network\s*rack|dvr\s*(?:rack|cabinet)|nvr\s*(?:rack|cabinet)|cctv\s*(?:rack|cabinet)|enclosure|patch\s*panel|desktop\s*ram|laptop\s*ram|ddr[345]|dimm|so-?dimm|rocker\s*switch|toggle\s*switch|water\s*bottle|track\s*pant|foot\s*roll-?on|shoe\s*rack|sensor\s*module|obstacle\s*avoidance|arduino|esp32|jumper\s*wire|bitmain\s+apw|power\s+supply\s+unit|\bpsu\b)\b/i,
  furniture:
    /\b(?:table\s*fan|table\s*cover|table\s*cloth|table\s*mat|table\s*runner|table\s*lamp|tablet|face\s*wash|vitamin|b12\s*tablet|pressure\s*washer|baby\s*bed|cardboard.*box)\b/i,
  laptops:
    /\b(?:laptop\s*bag|laptop\s*sleeve|laptop\s*stand|laptop\s*table|cooling\s*pad|laptop\s*charger|laptop\s*battery|keyboard\s*cover|skin|decal|m\.?2[\s(]*(?:2280|2242|2230)|sata(?:\s+[^\s,;|]+){0,3}\s*ssd|internal\s*ssd|solid\s*state\s*drive|so-?dimm|desktop\s*ram|laptop\s*(?:ram|memory|ddr[345]|hard\s*(?:disk|drive))|(?:educational|learning|toy|kids?)\s+(?:\S+\s+){0,2}laptop|thinkcentre|optiplex|(?:mini|micro|tiny)\s*pc|all[\s-]in[\s-]one)\b/i,
};

/**
 * Require explicit positive evidence that a product belongs to `targetCategory`,
 * even if stored under `other` in the catalog, and reject category-poisoning items.
 */
export function hasPositiveCategoryEvidence(
  product: {
    name: string;
    category?: Category;
    subtitle?: string;
    attributes?: Record<string, string>;
  },
  targetCategory: Category,
): boolean {
  const primary = product.name.split(/\b(?:with|for|compatible|works|in box|including)\b|[|;]/i)[0];
  const inferred = categoryFor(product.name, product.attributes || {});
  const neg = NEGATIVE_CATEGORY_EXCLUSIONS[targetCategory];
  if (neg && neg.test(product.name)) return false;

  if (product.category && product.category !== 'other') {
    if (product.category === targetCategory) {
      if (inferred !== 'other' && inferred !== targetCategory) return false;
      return true;
    }
    return inferred === targetCategory;
  }

  if (inferred === targetCategory) return true;
  if (inferred !== 'other') return false;

  // For items stored as 'other', test ONLY the primary title (before "for/compatible/with")
  // so an accessory or sensor "compatible with Moto Pad / Raspberry Pi" never masquerades as a phone or server!
  const pos = POSITIVE_CATEGORY_PATTERNS[targetCategory];
  return pos ? pos.test(`${primary} ${product.attributes?.['Model Name'] || ''}`) : false;
}
