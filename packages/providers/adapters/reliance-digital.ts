// Reliance Digital single-file RetailerAdapter (page-reading electronics source).
import { createPageReadingAdapter } from './base';
import type { RetailerAdapter } from './types';

export const relianceDigitalAdapter: RetailerAdapter = createPageReadingAdapter(
  'Reliance Digital',
  {
    dedicatedFile: true,
    sourceLabel: 'Reliance Digital',
  },
);
