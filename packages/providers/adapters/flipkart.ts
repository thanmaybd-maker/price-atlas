// Flipkart single-file RetailerAdapter (Affiliate API / product-page reader + affid tag hook).
import { createPageReadingAdapter } from './base';
import type { RetailerAdapter } from './types';

export const flipkartAdapter: RetailerAdapter = createPageReadingAdapter('Flipkart', {
  dedicatedFile: true,
  sourceLabel: 'Flipkart',
  sortParam: { key: 'sort', priceAscValue: 'price_asc' },
});
