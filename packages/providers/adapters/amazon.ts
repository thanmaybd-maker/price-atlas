// Amazon India single-file RetailerAdapter (Creators API / page-reading + affiliate tag hook).
import { createPageReadingAdapter } from './base';
import type { RetailerAdapter } from './types';

export const amazonAdapter: RetailerAdapter = createPageReadingAdapter('Amazon', {
  dedicatedFile: true,
  sourceLabel: 'Amazon India',
  sortParam: { key: 's', priceAscValue: 'price-asc-rank' },
});
