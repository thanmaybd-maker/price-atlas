// Specifications a shopper can read, taken from what the store page itself listed,
// plus physical memory extraction that strictly ignores expandable SD cards and virtual RAM.
const INTERNAL = new Set(
  [
    'Verification status',
    'Fetch method',
    'Source category',
    'Source price',
    'Source currency',
    'Price note',
    'Base product ID',
    'Product URL',
    'Retailer',
    // The seller describes a listing, not the product, and is shown with each offer instead.
    'Seller',
  ].map((k) => k.toLowerCase()),
);

export function publicSpecs(attributes: Record<string, string> = {}) {
  return Object.entries(attributes).filter(
    ([key, value]) =>
      !INTERNAL.has(key.toLowerCase()) &&
      typeof value === 'string' &&
      value.trim() !== '' &&
      value.length <= 200 &&
      key.length <= 60 &&
      !/^https?:\/\//i.test(value),
  );
}

const EXPANDABLE_CARD_RE =
  /(?:\+|\bwith\b)?\s*\d+(?:\.\d+)?\s*(?:gb|tb)\s*(?:sd|micro\s*sd|tf|memory)\s*card\b|\b(?:expandable(?:\s+(?:memory|storage|up\s*to|upto))?|micro\s*sd(?:\s+card)?(?:\s+slot)?(?:\s+support)?(?:\s+(?:up\s*to|upto))?)\s+\d+(?:\.\d+)?\s*(?:gb|tb)\b/gi;

// Matches "8GB+8GB Virtual RAM", "8 GB (+8GB Extended RAM)", "up to 16GB Dynamic RAM" -> strips virtual portion.
const VIRTUAL_RAM_TAIL_RE =
  /\s*(?:\+|plus|\(\s*\+?)\s*\d+(?:\.\d+)?\s*(?:gb|mb)?\s*(?:virtual|extended|dynamic|ram\s*plus|turbo)\s*(?:ram|memory)?\s*\)?/gi;
const VIRTUAL_RAM_PHRASE_RE =
  /\b(?:up\s*to|upto)\s+\d+(?:\.\d+)?\s*(?:gb|mb)\s*(?:virtual|extended|dynamic|turbo)\s*(?:ram|memory)\b/gi;

/** Remove expandable SD cards and virtual/extended RAM clauses so they never satisfy physical RAM/storage. */
export function stripNonPhysicalMemoryText(text: string): string {
  return text
    .replace(EXPANDABLE_CARD_RE, ' ')
    .replace(VIRTUAL_RAM_PHRASE_RE, ' ')
    .replace(VIRTUAL_RAM_TAIL_RE, (m) => (/\bram\b/i.test(m) ? ' RAM' : ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function parseSizeToGB(numStr: string, unitStr: string): number | null {
  const n = Number(numStr);
  if (!Number.isFinite(n) || n <= 0) return null;
  const u = unitStr.toLowerCase();
  if (u === 'tb') return n * 1024;
  if (u === 'mb') return n / 1024;
  return n;
}

export type PhysicalMemory = {
  ramGB: number | null;
  storageGB: number | null;
};

/**
 * Extract physical RAM and built-in storage in GB from product attributes and title,
 * ignoring microSD cards, expandable storage limits, and virtual/extended RAM.
 */
export function extractPhysicalMemory(product: {
  name: string;
  subtitle?: string;
  attributes?: Record<string, string>;
}): PhysicalMemory {
  const attrs = product.attributes || {};
  let ramGB: number | null = null;
  let storageGB: number | null = null;

  if (attrs.RAM) {
    const cleanAttr = stripNonPhysicalMemoryText(attrs.RAM);
    const m = cleanAttr.match(/(\d+(?:\.\d+)?)\s*(tb|gb|mb)\b/i);
    if (m) ramGB = parseSizeToGB(m[1], m[2]);
  }
  if (attrs.Storage) {
    const cleanAttr = stripNonPhysicalMemoryText(attrs.Storage);
    const m = cleanAttr.match(/(\d+(?:\.\d+)?)\s*(tb|gb|mb)\b/i);
    if (m) storageGB = parseSizeToGB(m[1], m[2]);
  }

  const cleanedTitle = stripNonPhysicalMemoryText(
    `${product.name} ${/listing\s*·\s*variant details/i.test(product.subtitle || '') ? '' : product.subtitle || ''}`,
  );

  if (ramGB == null) {
    // Pattern: "8/128 GB" or "8 GB / 128 GB"
    const slash = cleanedTitle.match(
      /\b(\d+(?:\.\d+)?)\s*(?:gb)?\s*\/\s*(\d+(?:\.\d+)?)\s*(tb|gb)\b/i,
    );
    if (slash) {
      const r = Number(slash[1]);
      const s = parseSizeToGB(slash[2], slash[3]);
      if (r > 0 && r <= 256) ramGB = r;
      if (storageGB == null && s != null) storageGB = s;
    }
  }

  if (ramGB == null) {
    const ramMatch =
      cleanedTitle.match(
        /\b(\d+(?:\.\d+)?)\s*(tb|gb|mb)\s*(?:lpddr\d\w*|ddr\d\w*|unified\s+memory|ram|memory)\b/i,
      ) || cleanedTitle.match(/\bram\s*[:\-]?\s*(\d+(?:\.\d+)?)\s*(tb|gb|mb)\b/i);
    if (ramMatch) ramGB = parseSizeToGB(ramMatch[1], ramMatch[2]);
  }

  if (storageGB == null) {
    const storMatch =
      cleanedTitle.match(
        /\b(\d+(?:\.\d+)?)\s*(tb|gb|mb)\s*(?:nvme|pcie|emmc|ufs|ssd|hdd|rom|internal\s+storage|storage)\b/i,
      ) ||
      cleanedTitle.match(/\b(?:ssd|hdd|storage|rom)\s*[:\-]?\s*(\d+(?:\.\d+)?)\s*(tb|gb|mb)\b/i);
    if (storMatch) storageGB = parseSizeToGB(storMatch[1], storMatch[2]);
  }

  // Fallback for "Name (Blue, 64 GB)" or "16GB / 256GB" when attributes omitted Storage or RAM
  if (ramGB == null || storageGB == null) {
    const matches = [...cleanedTitle.matchAll(/\b(\d+(?:\.\d+)?)\s*(tb|gb)\b/gi)]
      .map((m) => parseSizeToGB(m[1], m[2]))
      .filter((v): v is number => v !== null && v > 0);
    if (matches.length >= 2) {
      const sorted = [...matches].sort((a, b) => a - b);
      if (ramGB == null && sorted[0] <= 128) ramGB = sorted[0];
      if (storageGB == null && sorted[sorted.length - 1] >= 32)
        storageGB = sorted[sorted.length - 1];
    } else if (
      matches.length === 1 &&
      storageGB == null &&
      matches[0] >= 32 &&
      ramGB !== matches[0]
    ) {
      storageGB = matches[0];
    }
  }

  return { ramGB, storageGB };
}
