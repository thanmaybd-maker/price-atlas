// In-memory rolling per-retailer latency and failure telemetry (B3 Product Metrics).
import type { AdapterMetricsSummary, AdapterTelemetry } from './types';

type MetricBucket = {
  id: string;
  store?: AdapterTelemetry['store'];
  sourceLabel: string;
  calls: number;
  ok: number;
  timeouts: number;
  errors: number;
  disabled: number;
  searchLinkOnly: number;
  latenciesMs: number[];
  lastStatus: AdapterTelemetry['status'];
  lastError?: string;
  lastCheckedAt: number;
};

const MAX_SAMPLES = 50;
const buckets = new Map<string, MetricBucket>();

export function recordAdapterMetric(entry: AdapterTelemetry): void {
  const existing = buckets.get(entry.id) || {
    id: entry.id,
    store: entry.store,
    sourceLabel: entry.sourceLabel,
    calls: 0,
    ok: 0,
    timeouts: 0,
    errors: 0,
    disabled: 0,
    searchLinkOnly: 0,
    latenciesMs: [],
    lastStatus: entry.status,
    lastCheckedAt: Date.now(),
  };

  existing.calls += 1;
  if (entry.status === 'ok') existing.ok += 1;
  else if (entry.status === 'timeout') existing.timeouts += 1;
  else if (entry.status === 'error') existing.errors += 1;
  else if (entry.status === 'disabled') existing.disabled += 1;
  else if (entry.status === 'search_link_only') existing.searchLinkOnly += 1;

  existing.latenciesMs.push(Math.max(0, entry.latencyMs));
  if (existing.latenciesMs.length > MAX_SAMPLES) existing.latenciesMs.shift();
  existing.lastStatus = entry.status;
  existing.lastError = entry.error;
  existing.lastCheckedAt = Date.now();
  buckets.set(entry.id, existing);
}

export function getAdapterMetricsSummary(): AdapterMetricsSummary[] {
  return [...buckets.values()]
    .map((b) => {
      const sorted = [...b.latenciesMs].sort((x, y) => x - y);
      const sum = sorted.reduce((acc, v) => acc + v, 0);
      const avgLatencyMs = sorted.length ? Math.round(sum / sorted.length) : 0;
      const p95Idx = sorted.length
        ? Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))
        : 0;
      const p95LatencyMs = sorted.length ? sorted[p95Idx] : 0;
      return {
        id: b.id,
        store: b.store,
        sourceLabel: b.sourceLabel,
        calls: b.calls,
        ok: b.ok,
        timeouts: b.timeouts,
        errors: b.errors,
        disabled: b.disabled,
        searchLinkOnly: b.searchLinkOnly,
        avgLatencyMs,
        p95LatencyMs,
        lastStatus: b.lastStatus,
        ...(b.lastError ? { lastError: b.lastError } : {}),
        lastCheckedAt: b.lastCheckedAt,
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function resetAdapterMetrics(): void {
  buckets.clear();
}
