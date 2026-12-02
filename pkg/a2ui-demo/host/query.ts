import { getCurrentScope, onScopeDispose, ref, shallowRef } from 'vue';
import { loadWorkloadHistory, WORKLOAD_TYPES, trimWorkloadSummary, type ClusterGet } from '../live/cluster-tools';
import type { WorkloadHistory } from '../live/workload-history';
import type { QueryResolver, QueryRow } from '../rancher-catalog/live-query';
import { isUnhealthy, listResources, listSpecProblem, listType } from './resource-list';
import { dataSourceFor } from './extensions';
import { RELATED_KINDS, relatedResources, type RelatedResource } from '../live/related-resources';
import { sizingRows, type SizingPeak } from './right-sizing';

type Json = Record<string, any>;

const MAX_ROWS = 50;
const MIN_EVERY_SECONDS = 10;
const NAME = /^[a-z0-9]([-a-z0-9.]{0,251}[a-z0-9])?$/;

// Kinds only a Query lists (ResourceList draws ResourceSummary rows, which don't cover them). Never Secret.
const QUERY_TYPES: Record<string, string> = {
  Ingress: 'networking.k8s.io.ingress', PersistentVolumeClaim: 'persistentvolumeclaim', ConfigMap: 'configmap'
};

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
      ...base, ready: `${ summary.replicas.ready }/${ summary.replicas.desired }`, desired: summary.replicas.desired, available: summary.replicas.available, rollout: summary.rollout ?? '', image: String(resource.spec?.template?.spec?.containers?.[0]?.image ?? '')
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
  if (kind === 'PersistentVolumeClaim') {
    const phase = String(resource.status?.phase ?? '');
    const bad = phase !== 'Bound';

    return {
      ...base,
      unhealthy:    bad,
      health:       bad ? 'Unhealthy' : 'Healthy',
      status:       phase,
      capacity:     String(resource.status?.capacity?.storage ?? resource.spec?.resources?.requests?.storage ?? ''),
      storageClass: String(resource.spec?.storageClassName ?? ''),
      accessModes:  (resource.spec?.accessModes ?? []).join(', '),
      volume:       String(resource.spec?.volumeName ?? ''),
    };
  }
  if (kind === 'ConfigMap') {
    // Key names only, never values.
    const keys = [...Object.keys(resource.data ?? {}), ...Object.keys(resource.binaryData ?? {})];

    return {
      ...base, unhealthy: false, health: 'Healthy', status: 'Present', keys: keys.length, keyNames: keys.slice(0, 10).join(', ')
    };
  }
  if (kind === 'Ingress') {
    const hosts = (resource.spec?.rules ?? []).map((r: Json) => r.host).filter(Boolean);

    return {
      ...base, unhealthy: false, health: 'Healthy', hosts: hosts.join(', '), className: String(resource.spec?.ingressClassName ?? '')
    };
  }

  const projected = dataSourceFor(kind)?.project(resource) ?? {};

  return { ...Object.fromEntries(Object.entries(projected).filter(([, v]) => scalar(v))), ...base };
}

/** A resource the workload uses, as a row: its own fields when it was read, plus how it's used. */
export function projectRelatedRow(related: RelatedResource, namespace: string, now = Date.now()): QueryRow {
  const usedAs = related.usedAs.join('; ');

  if (related.missing) {
    return {
      id: `${ related.kind }/${ namespace }/${ related.name }`, kind: related.kind, name: related.name, namespace, age: '', unhealthy: true, health: 'Missing', status: 'Missing', usedAs
    };
  }
  if (!related.resource) {
    // A Secret: only the name the pod template gives; Dashboard never reads it.
    return {
      id: `${ related.kind }/${ namespace }/${ related.name }`, kind: related.kind, name: related.name, namespace, age: '', unhealthy: false, health: 'Healthy', status: 'Referenced', usedAs
    };
  }

  return { ...projectRow(related.kind, related.resource, now), usedAs };
}

/**
 * A Deployment's history as rows, newest first: rollouts, config edits, warnings and restarts. The
 * suspect change (a heuristic: the newest rollout or config edit with a problem after it) and every
 * warning or restart are highlighted. Revisions are numbers so a row's buttons can pass them on.
 */
export function projectHistoryRows(history: WorkloadHistory, now = Date.now()): QueryRow[] {
  return history.entries.map((entry, i) => {
    const suspect = !!history.suspect && entry.time === history.suspect.time && entry.object === history.suspect.object;
    const problem = entry.type === 'warning' || entry.type === 'restart';
    const row: QueryRow = {
      id:        `Change/${ history.namespace }/${ i }/${ entry.object }`,
      kind:      'Change',
      name:      entry.title,
      namespace: String(history.namespace ?? ''),
      time:      entry.time,
      age:       age(entry.time, now),
      type:      entry.type,
      title:     entry.title,
      detail:    entry.detail,
      object:    entry.object,
      isRollout: entry.type === 'rollout',
      isCurrent: entry.type === 'rollout' && entry.revision === history.currentRevision,
      suspect,
      unhealthy: suspect || problem,
      health:    suspect ? 'Suspect' : problem ? 'Unhealthy' : 'Healthy',
    };

    if (entry.revision !== undefined) {
      row.revision = entry.revision;
    }
    if (entry.previousRevision !== undefined) {
      row.previousRevision = entry.previousRevision;
    }
    if (entry.count !== undefined) {
      row.count = entry.count;
    }

    return row;
  });
}

/** Why a Query can't run, checked before any request; undefined when it can. */
export function querySpecProblem({
  kind, labelSelector, namespace, relatedKind, relatedName
}: { kind: string; labelSelector?: string; namespace?: string; relatedKind?: string; relatedName?: string }): string | undefined {
  if (kind === 'Sizing') {
    return WORKLOAD_TYPES[relatedKind ?? ''] && NAME.test(relatedName ?? '') && NAME.test(namespace ?? '') ? undefined : 'kind Sizing needs relatedKind Deployment, StatefulSet or DaemonSet, relatedName and namespace';
  }
  if (kind === 'Change') {
    return relatedKind === 'Deployment' && NAME.test(relatedName ?? '') && NAME.test(namespace ?? '') ? undefined : 'kind Change needs relatedKind Deployment, relatedName and namespace';
  }
  if (relatedKind || relatedName) {
    const kinds = kind.split(',').map((k) => k.trim()).filter(Boolean);
    const unknown = kinds.filter((k) => !(RELATED_KINDS as readonly string[]).includes(k));

    if (!WORKLOAD_TYPES[relatedKind ?? ''] || !NAME.test(relatedName ?? '') || !NAME.test(namespace ?? '')) {
      return 'relatedKind must be Deployment, StatefulSet or DaemonSet, with relatedName and namespace';
    }

    return !kinds.length || unknown.length ? `kind must be one or more of ${ RELATED_KINDS.join(', ') } when relatedKind is set` : undefined;
  }
  if (kind === 'Secret') {
    return 'Secrets can only be listed by name through relatedKind, never read';
  }

  return QUERY_TYPES[kind] ? listSpecProblem({ kind: 'Pod', labelSelector }) : listSpecProblem({ kind, labelSelector });
}

async function listForQuery(get: ClusterGet, kind: string, namespace: string | undefined, labelSelector: string | undefined) {
  const type = QUERY_TYPES[kind];

  return type ? (await listType(get, type, namespace, labelSelector)).map((resource) => ({ kind, resource })) : listResources(get, {
    kind, namespace, labelSelector
  });
}

async function listRelated(get: ClusterGet, kinds: string[], namespace: string, relatedKind: string, relatedName: string) {
  const need = (k: string) => kinds.includes(k);
  const list = async(on: boolean, type: string) => (on ? (await get(type, namespace))?.data ?? [] : []);
  const [workload, pods, services, ingresses, claims, configMaps] = await Promise.all([
    get(WORKLOAD_TYPES[relatedKind], `${ namespace }/${ relatedName }`),
    list(need('Pod'), 'pod'),
    list(need('Service') || need('Ingress'), 'service'),
    list(need('Ingress'), 'networking.k8s.io.ingress'),
    list(need('PersistentVolumeClaim'), 'persistentvolumeclaim'),
    list(need('ConfigMap'), 'configmap'),
  ]);

  return relatedResources({
    workload, pods, services, ingresses, claims, configMaps
  }, kinds);
}

/** Runs a Query with the user's session every `every` seconds while its component is mounted. */
export function createQueryResolver(get: ClusterGet, podMetrics?: (namespace: string) => Promise<Json[]>): QueryResolver {
  return ({
    kind, namespace, labelSelector, onlyUnhealthy, every, relatedKind, relatedName
  }) => {
    const rows = shallowRef<QueryRow[]>();
    const error = ref<string | undefined>(querySpecProblem({
      kind, labelSelector, namespace, relatedKind, relatedName
    }));

    if (error.value) {
      return { rows, error };
    }
    const related = !!relatedKind;
    const peaks = new Map<string, SizingPeak>();
    const kinds = kind.split(',').map((k) => k.trim()).filter(Boolean);

    async function run() {
      try {
        const now = Date.now();

        if (kind === 'Sizing') {
          if (!podMetrics) {
            throw new Error('Usage metrics are not available here');
          }
          const [workload, metrics] = await Promise.all([get(WORKLOAD_TYPES[relatedKind as string], `${ namespace }/${ relatedName }`), podMetrics(namespace as string)]);

          rows.value = sizingRows(workload, metrics, peaks, now).filter((row) => !onlyUnhealthy || row.unhealthy);
          error.value = undefined;

          return;
        }
        if (kind === 'Change') {
          const deployment = await get(WORKLOAD_TYPES.Deployment, `${ namespace }/${ relatedName }`);
          const history = projectHistoryRows(await loadWorkloadHistory(get, namespace as string, deployment), now);

          // Newest first, as the timeline reads; a filter keeps only the problems and the suspect.
          rows.value = history.filter((row) => !onlyUnhealthy || row.unhealthy).slice(0, MAX_ROWS);
          error.value = undefined;

          return;
        }
        const projected = related ? (await listRelated(get, kinds, namespace as string, relatedKind as string, relatedName as string)).map((r) => projectRelatedRow(r, namespace as string, now)) : (await listForQuery(get, kind, namespace || undefined, labelSelector)).map(({ kind: itemKind, resource }) => projectRow(itemKind, resource, now));

        rows.value = projected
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
