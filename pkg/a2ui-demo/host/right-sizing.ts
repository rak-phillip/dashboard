import { parseQuantity } from './usage-metrics';
import type { QueryRow } from '../rancher-catalog/live-query';
import type { UsageMetric } from '../rancher-catalog/live-usage';

type Json = Record<string, any>;

/** The highest per-pod use seen for one container and metric since the view opened. */
export interface SizingPeak {
  peak: number;
  samples: number;
  since: number;
  lastTime?: string;
}

const HEADROOM = 1.25;
const LIMIT_HEADROOM = 1.5;
const NEAR_LIMIT = 0.9;
const OVER_PROVISIONED = 0.4;
const MI = 1024 ** 2;
const METRICS: UsageMetric[] = ['cpu', 'memory'];

/** A quantity Kubernetes and the change review accept: whole millicores, or mebibytes. */
export function formatQuantity(value: number, metric: UsageMetric): string {
  return metric === 'cpu' ? `${ Math.round(value * 1000) }m` : `${ Math.round(value / MI) }Mi`;
}

/** Rounds a suggestion up: CPU to 5m (at least 10m), memory to 8Mi (at least 32Mi). */
export function roundUp(value: number, metric: UsageMetric): number {
  if (metric === 'cpu') {
    return Math.max(0.01, Math.ceil((value * 1000) / 5) * 5 / 1000);
  }

  return Math.max(32 * MI, Math.ceil(value / (8 * MI)) * 8 * MI);
}

const matches = (labels: Json | undefined, selector: Json) => Object.entries(selector).every(([k, v]) => labels?.[k] === v);

/**
 * Right-sizing hints for a workload's containers: one row per container and metric with the use
 * now (the busiest pod), the peak seen since the view opened, the request and limit, and a
 * suggestion with headroom. metrics-server keeps no history, so the peak is only what this view
 * has watched; `peaks` carries it between readings.
 */
export function sizingRows(workload: Json, podMetrics: Json[], peaks: Map<string, SizingPeak>, now = Date.now()): QueryRow[] {
  const selector = workload.spec?.selector?.matchLabels;
  const measured = selector ? podMetrics.filter((m) => matches(m.metadata?.labels, selector)) : [];
  const time = measured.map((m) => String(m.timestamp ?? '')).sort().at(-1);
  const namespace = String(workload.metadata?.namespace ?? '');
  const containers: Json[] = workload.spec?.template?.spec?.containers ?? [];

  return containers.flatMap((container) => METRICS.map((metric) => {
    const key = `${ container.name }/${ metric }`;
    const values = measured.flatMap((m) => (m.containers ?? []).filter((c: Json) => c.name === container.name).map((c: Json) => parseQuantity(c.usage?.[metric], metric) ?? 0));
    const current = values.length ? Math.max(...values) : undefined;
    const seen = peaks.get(key);

    if (current !== undefined && (!seen || seen.lastTime !== time)) {
      peaks.set(key, {
        peak: Math.max(seen?.peak ?? 0, current), samples: (seen?.samples ?? 0) + 1, since: seen?.since ?? now, lastTime: time
      });
    }
    const tracked = peaks.get(key);
    const request = parseQuantity(container.resources?.requests?.[metric], metric);
    const limit = parseQuantity(container.resources?.limits?.[metric], metric);
    const label = metric === 'cpu' ? 'CPU' : 'Memory';
    const show = (v: number | undefined) => (v === undefined ? '—' : formatQuantity(v, metric));
    let verdict = 'No metrics yet';
    let field: 'requests' | 'limits' = 'requests';
    let suggested: number | undefined;

    if (tracked) {
      const peak = tracked.peak;

      if (limit !== undefined && peak >= limit * NEAR_LIMIT) {
        verdict = metric === 'memory' ? 'Near its limit: risks an OOM kill' : 'Near its limit: throttled';
        field = 'limits';
        suggested = Math.max(roundUp(peak * LIMIT_HEADROOM, metric), request ?? 0);
      } else {
        const wanted = Math.min(roundUp(peak * HEADROOM, metric), limit ?? Infinity);

        if (request === undefined) {
          verdict = 'No request set';
          suggested = wanted;
        } else if (peak > request) {
          verdict = 'Uses more than it requests';
          suggested = wanted;
        } else if (peak < request * OVER_PROVISIONED && wanted < request) {
          verdict = 'Requests more than it uses';
          suggested = wanted;
        } else {
          verdict = 'About right';
        }
      }
    }
    const current_ = field === 'requests' ? request : limit;
    const canApply = suggested !== undefined && (current_ === undefined || formatQuantity(suggested, metric) !== formatQuantity(current_, metric));
    const minutes = tracked ? Math.max(0, Math.round((now - tracked.since) / 60000)) : 0;

    const row: QueryRow = {
      id:        `Sizing/${ namespace }/${ key }`,
      kind:      'Sizing',
      name:      `${ container.name } ${ label }`,
      namespace,
      container: String(container.name),
      metric,
      label:     `${ container.name } · ${ label }`,
      usage:     show(current),
      peak:      show(tracked?.peak),
      request:   show(request),
      limit:     show(limit),
      current:   `${ show(request) } / ${ show(limit) }`,
      verdict,
      resource:  `${ field }.${ metric }`,
      suggested: suggested === undefined ? '' : formatQuantity(suggested, metric),
      advice:    canApply ? `${ verdict }: ${ field === 'requests' ? 'request' : 'limit' } ${ formatQuantity(suggested as number, metric) }` : verdict,
      samples:   tracked?.samples ?? 0,
      observed:  tracked ? `${ tracked.samples } readings over ${ minutes }m` : 'no readings yet',
      canApply,
      unhealthy: canApply,
      health:    canApply ? 'Attention' : 'Healthy',
    };

    return row;
  }));
}
