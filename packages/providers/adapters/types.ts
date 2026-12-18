// Core contracts for one-file-per-retailer search adapters and per-store telemetry.
import type { Offer, Store } from '../../domain/index';
import type { RetailerCapabilities } from '../../domain/retailer-registry';
import type { InterpretedQuery } from '../../domain/query-interpreter';
import type { SearchCandidate } from '../search';

export type AdapterSearchOptions = {
  sortByPrice?: boolean;
  timeoutMs?: number;
  fetcher?: typeof fetch;
  /** Override raw text (used for secondary category-only budget fallback retrieval). */
  queryOverride?: string;
};

export type AdapterSearchResult = {
  offers: Offer[];
  candidates: SearchCandidate[];
  /** True when the adapter stayed disabled to protect ₹0 quota / missing key. */
  disabled?: boolean;
};

export interface RetailerAdapter {
  id: string;
  store?: Store;
  sourceLabel: string;
  dedicatedFile: boolean;
  capabilities: RetailerCapabilities;
  search(q: InterpretedQuery, opts?: AdapterSearchOptions): Promise<AdapterSearchResult>;
}

export type AdapterStatus = 'ok' | 'timeout' | 'error' | 'disabled' | 'search_link_only';

export type AdapterTelemetry = {
  id: string;
  store?: Store;
  sourceLabel: string;
  latencyMs: number;
  status: AdapterStatus;
  count: number;
  queryText: string;
  error?: string;
};

export type AdapterMetricsSummary = {
  id: string;
  store?: Store;
  sourceLabel: string;
  calls: number;
  ok: number;
  timeouts: number;
  errors: number;
  disabled: number;
  searchLinkOnly: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  lastStatus: AdapterStatus;
  lastError?: string;
  lastCheckedAt: number;
};

export type DualQueryResult = {
  primary: SearchCandidate[];
  categoryFallback: SearchCandidate[];
  combined: SearchCandidate[];
  telemetry: AdapterTelemetry[];
};
