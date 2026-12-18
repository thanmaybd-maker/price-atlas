// Tata CLiQ single-file RetailerAdapter (electronics & lifestyle search-link / page adapter).
import { createPageReadingAdapter } from './base';
import type { RetailerAdapter } from './types';

export const tataCliqAdapter: RetailerAdapter = createPageReadingAdapter('Tata CLiQ', {
  dedicatedFile: true,
  sourceLabel: 'Tata CLiQ',
});
