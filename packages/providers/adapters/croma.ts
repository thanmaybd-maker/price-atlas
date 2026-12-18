// Croma single-file RetailerAdapter (page-reading electronics & feature-phone source).
import { createPageReadingAdapter } from './base';
import type { RetailerAdapter } from './types';

export const cromaAdapter: RetailerAdapter = createPageReadingAdapter('Croma', {
  dedicatedFile: true,
  sourceLabel: 'Croma',
});
