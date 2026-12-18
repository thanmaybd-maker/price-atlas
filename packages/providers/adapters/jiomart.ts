// JioMart single-file RetailerAdapter (budget phones, groceries & electronics source).
import { createPageReadingAdapter } from './base';
import type { RetailerAdapter } from './types';

export const jiomartAdapter: RetailerAdapter = createPageReadingAdapter('JioMart', {
  dedicatedFile: true,
  sourceLabel: 'JioMart',
});
