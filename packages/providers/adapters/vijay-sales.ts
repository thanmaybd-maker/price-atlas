// Vijay Sales single-file RetailerAdapter (page-reading electronics & appliances source).
import { createPageReadingAdapter } from './base';
import type { RetailerAdapter } from './types';

export const vijaySalesAdapter: RetailerAdapter = createPageReadingAdapter('Vijay Sales', {
  dedicatedFile: true,
  sourceLabel: 'Vijay Sales',
});
