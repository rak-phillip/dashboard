import { getCurrentScope, onScopeDispose, ref, shallowRef } from 'vue';
import { WORKLOAD_TYPES, trimWorkloadSummary, type ClusterGet } from '../live/cluster-tools';
import type { QueryResolver, QueryRow } from '../rancher-catalog/live-query';
import { isUnhealthy, listResources, listSpecProblem } from './resource-list';
import { dataSourceFor } from './extensions';

type Json = Record<string, any>;

const MAX_ROWS = 50;
const MIN_EVERY_SECONDS = 10;

/** "45s", "12m", "3h" or "2d" since a timestamp. */
export function age(timestamp: unknown, now = Date.now()): string {
  const then = Date.parse(String(timestamp ?? ''));

  if (Number.isNaN(then)) {
    return '';
  }
  const seconds = Math.max(0, Math.round((now - then) / 1000));

  if (seconds < 120) {
    return `${ seconds }s`;
  }
  if (seconds < 7200) {
    return `${ Math.round(seconds / 60) }m`;
  }

  return seconds < 172800 ? `${ Math.round(seconds / 3600) }h` : `${ Math.round(seconds / 86400) }d`;
}

const scalar = (value: unknown): value is string | number | boolean => typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';

/**
 * A resource as one flat row of fields that are safe to show and to send back with an action: names,
 * readiness, restarts, images, ports and ages. Never environment, annotations or Secret contents; an
 * extension's kind is projected by its own data source.
 */
export function projectRow(kind: string, resource: Json, now = Date.now()): QueryRow {
  const name = String(resource.metadata?.name ?? '');
  const namespace = String(resource.metadata?.namespace ?? '');
  const unhealthy = isUnhealthy(resource, kind);
  const base: QueryRow = {
    id: `${ kind }/${ namespace }/${ name }`, kind, name, namespace, age: age(resource.metadata?.creationTimestamp, now), unhealthy, health: unhealthy ? 'Unhealthy' : 'Healthy'
  };

  if (kind in WORKLOAD_TYPES) {
    const summary = trimWorkloadSummary(resource, kind);

    return {
      ...base, ready: `${ summary.replicas.ready }/${ summary.replicas.desired }`, desired: summary.replicas.desired, available: summary.replicas.available, image: String(resource.spec?.template?.spec?.containers?.[0]?.image ?? '')
    };
  }
  if (kind === 'Pod') {
    const statuses: Json[] = resource.status?.containerStatuses ?? [];

    return {
      ...base,
      phase:    String(resource.status?.phase ?? ''),
      ready:    `${ statuses.filter((s) => s.ready).length }/${ (resource.spec?.containers ?? statuses).length }`,
      restarts: statuses.reduce((sum, s) => sum + (s.restartCount ?? 0), 0),
      node:     String(resource.spec?.nodeName ?? ''),
      image:    String(resource.spec?.containers?.[0]?.image ?? ''),
      reason:   String(statuses.map((s) => s.state?.waiting?.reason ?? s.state?.terminated?.reason).find(Boolean) ?? ''),
    };
  }
  if (kind === 'Service') {
    return {
      ...base, unhealthy: false, health: 'Healthy', type: String(resource.spec?.type ?? ''), ports: (resource.spec?.ports ?? []).map((p: Json) => `${ p.port }→${ p.targetPort ?? p.port }`).join(', ')
    };
  }

  const projected = dataSourceFor(kind)?.project(resource) ?? {};

  return { ...Object.fromEntries(Object.entries(projected).filter(([, v]) => scalar(v))), ...base };
}

/** Runs a Query with the user's session every `every` seconds while its component is mounted. */
export function createQueryResolver(get: ClusterGet): QueryResolver {
  return ({
    kind, namespace, labelSelector, onlyUnhealthy, every
  }) => {
    const rows = shallowRef<QueryRow[]>();
    const error = ref<string | undefined>(listSpecProblem({ kind, labelSelector }));

    if (error.value) {
      return { rows, error };
    }

    async function run() {
      try {
        const listed = await listResources(get, {
          kind, namespace: namespace || undefined, labelSelector
        });
        const now = Date.now();

        rows.value = listed
          .map(({ kind: itemKind, resource }) => projectRow(itemKind, resource, now))
          .filter((row) => !onlyUnhealthy || row.unhealthy)
          .sort((a, b) => String(a.namespace).localeCompare(String(b.namespace)) || String(a.kind).localeCompare(String(b.kind)) || String(a.name).localeCompare(String(b.name)))
          .slice(0, MAX_ROWS);
        error.value = undefined;
      } catch (e) {
        error.value = (e as { message?: string })?.message ?? String(e);
      }
    }

    run();
    const timer = setInterval(run, Math.max(MIN_EVERY_SECONDS, Number(every) || 15) * 1000);

    if (getCurrentScope()) {
      onScopeDispose(() => clearInterval(timer));
    }

    return { rows, error };
  };
}
