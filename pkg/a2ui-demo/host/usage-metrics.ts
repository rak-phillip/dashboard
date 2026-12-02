import { getCurrentScope, onScopeDispose, ref, shallowRef } from 'vue';
import type { ClusterGet } from '../live/cluster-tools';
import { WORKLOAD_TYPES } from '../live/cluster-tools';
import type { UsageMetric, UsageQuery, UsageResolver, UsageSample } from '../rancher-catalog/live-usage';

type Json = Record<string, any>;

const NAME = /^[a-z0-9]([-a-z0-9.]{0,251}[a-z0-9])?$/;
const MAX_SAMPLES = 60;

const CPU_SUFFIX: Record<string, number> = {
  n: 1e-9, u: 1e-6, m: 1e-3, '': 1
};
const MEMORY_SUFFIX: Record<string, number> = {
  '': 1, k: 1e3, M: 1e6, G: 1e9, T: 1e12, Ki: 1024, Mi: 1024 ** 2, Gi: 1024 ** 3, Ti: 1024 ** 4
};

/** Parses a Kubernetes quantity into cores (cpu) or bytes (memory); undefined when it can't. */
export function parseQuantity(quantity: unknown, metric: UsageMetric): number | undefined {
  const match = String(quantity ?? '').trim().match(/^([0-9.]+(?:e[0-9]+)?)([a-zA-Z]*)$/);
  const factor = match ? (metric === 'cpu' ? CPU_SUFFIX : MEMORY_SUFFIX)[match[2]] : undefined;

  return match && factor !== undefined ? Number(match[1]) * factor : undefined;
}

const matches = (labels: Json | undefined, selector: Json) => Object.entries(selector).every(([k, v]) => labels?.[k] === v);

const sum = (values: (number | undefined)[]) => (values.some((v) => v === undefined) ? undefined : values.reduce<number>((a, v) => a + (v ?? 0), 0));

/**
 * One reading for a workload or pod: total usage across its pods from metrics.k8s.io, the newest
 * measurement time, and the matching total of the pod template's requests and limits (undefined
 * when a container sets none).
 */
export function readUsage(podMetrics: Json[], workload: Json | undefined, query: UsageQuery): { sample?: UsageSample; request?: number; limit?: number; pods: number } {
  const selector = workload?.spec?.selector?.matchLabels;
  const measured = query.kind === 'Pod' ? podMetrics.filter((m) => m.metadata?.name === query.name) : podMetrics.filter((m) => selector && matches(m.metadata?.labels, selector));

  if (!measured.length) {
    return { pods: 0 };
  }

  const usage = measured.flatMap((m) => (m.containers ?? []).map((c: Json) => parseQuantity(c.usage?.[query.metric], query.metric) ?? 0));
  const times = measured.map((m) => Date.parse(m.timestamp)).filter((t) => !Number.isNaN(t));
  const containers: Json[] = (query.kind === 'Pod' ? workload?.spec?.containers : workload?.spec?.template?.spec?.containers) ?? [];
  const perPod = (field: 'requests' | 'limits') => (containers.length ? sum(containers.map((c) => parseQuantity(c.resources?.[field]?.[query.metric], query.metric))) : undefined);
  const request = perPod('requests');
  const limit = perPod('limits');

  return {
    sample:  { time: times.length ? Math.max(...times) : Date.now(), value: usage.reduce((a, v) => a + v, 0) },
    request: request === undefined ? undefined : request * measured.length,
    limit:   limit === undefined ? undefined : limit * measured.length,
    pods:    measured.length,
  };
}

/** Samples metrics.k8s.io every interval with the user's session while a UsageSparkline is mounted. */
export function createUsageResolver(get: ClusterGet, podMetrics: (namespace: string) => Promise<Json[]>, intervalMs = 10_000): UsageResolver {
  return (query) => {
    const samples = shallowRef<UsageSample[]>([]);
    const request = ref<number>();
    const limit = ref<number>();
    const pods = ref(0);
    const error = ref<string>();
    const type = query.kind === 'Pod' ? 'pod' : WORKLOAD_TYPES[query.kind];

    if (!type || !NAME.test(query.name) || !NAME.test(query.namespace) || !['cpu', 'memory'].includes(query.metric)) {
      error.value = 'kind must be Deployment, StatefulSet, DaemonSet or Pod, with a valid name, namespace and metric';

      return {
        samples, request, limit, pods, error
      };
    }

    async function load() {
      try {
        const [workload, metrics] = await Promise.all([
          get(type, `${ query.namespace }/${ query.name }`),
          podMetrics(query.namespace),
        ]);
        const reading = readUsage(metrics, workload, query);

        pods.value = reading.pods;
        request.value = reading.request;
        limit.value = reading.limit;
        // metrics-server measures every 15-30 s; keep one sample per measurement.
        if (reading.sample && reading.sample.time !== samples.value.at(-1)?.time) {
          samples.value = [...samples.value, reading.sample].slice(-MAX_SAMPLES);
        }
        error.value = undefined;
      } catch (e) {
        error.value = (e as { message?: string })?.message ?? String(e);
      }
    }

    load();
    const timer = setInterval(load, intervalMs);

    if (getCurrentScope()) {
      onScopeDispose(() => clearInterval(timer));
    }

    return {
      samples, request, limit, pods, error
    };
  };
}
