/**
 * Read-only tools the model may call, executed in the browser through the
 * Dashboard store with the user's own session and permissions. Every tool is
 * fixed to one namespace, and results are trimmed to what a diagnosis needs:
 * no environment variables, annotations (last-applied-configuration holds the
 * whole manifest), managed fields or secret references.
 */
import { dataSourceFor } from '../host/extensions';
import { buildWorkloadHistory, ownedBy, referencedConfig } from './workload-history';
import { buildAppStorage } from './app-storage';

type Json = Record<string, any>;

export const WORKLOAD_TYPES: Record<string, string> = {
  Deployment:  'apps.deployment',
  StatefulSet: 'apps.statefulset',
  DaemonSet:   'apps.daemonset',
};

/** Kinds the change gate can read and patch: workloads plus Services. */
export const RESOURCE_TYPES: Record<string, string> = { ...WORKLOAD_TYPES, Service: 'service' };

const NAME = /^[a-z0-9]([-a-z0-9.]{0,251}[a-z0-9])?$/;
const SELECTOR = /^[A-Za-z0-9._/-]+\s*(=|==|!=)\s*[A-Za-z0-9._-]*(\s*,\s*[A-Za-z0-9._/-]+\s*(=|==|!=)\s*[A-Za-z0-9._-]*)*$/;
const MAX_PODS = 20;
const MAX_WORKLOADS = 30;
const MAX_CLUSTER_UNHEALTHY = 50;

/**
 * Matches pods against an equality-based label selector in the browser. Steve
 * ignores `labelSelector` and returns every pod in the namespace, which once
 * made the model report label overlaps that did not exist.
 */
export function matchesSelector(labels: Record<string, string> | undefined, selector: string): boolean {
  return selector.split(',').map((term) => term.trim()).filter(Boolean).every((term) => {
    const [, key, op, value = ''] = /^([^!=\s]+)\s*(!=|==|=)\s*(.*)$/.exec(term) ?? [];

    if (!key) {
      return false;
    }

    return op === '!=' ? labels?.[key] !== value : labels?.[key] === value;
  });
}
const MAX_EVENTS = 30;
const MAX_MESSAGE = 300;

function container(c: Json) {
  return {
    name:  c.name,
    image: c.image,
    ports: c.ports?.map((p: Json) => ({
      name: p.name, containerPort: p.containerPort, protocol: p.protocol
    })),
    readinessProbe: c.readinessProbe,
    livenessProbe:  c.livenessProbe,
    startupProbe:   c.startupProbe,
    resources:      c.resources,
  };
}

export function trimWorkload(raw: Json) {
  return {
    kind:      raw.kind,
    name:      raw.metadata?.name,
    namespace: raw.metadata?.namespace,
    replicas:  {
      desired:   raw.spec?.replicas,
      ready:     raw.status?.readyReplicas ?? 0,
      updated:   raw.status?.updatedReplicas ?? 0,
      available: raw.status?.availableReplicas ?? 0,
    },
    selector:   raw.spec?.selector?.matchLabels,
    conditions: raw.status?.conditions?.map((c: Json) => ({
      type: c.type, status: c.status, reason: c.reason, message: c.message
    })),
    containers: (raw.spec?.template?.spec?.containers ?? []).map(container),
  };
}

// A rollout that hasn't finished and hasn't moved for this long is stuck, well before Kubernetes'
// own progress deadline (10 minutes by default) marks it Progressing=False (gap log A56).
export const ROLLOUT_STALL_SECONDS = 90;

export type RolloutState = 'complete' | 'progressing' | 'paused' | 'stalled';

/**
 * Whether a Deployment's rollout is done, moving, paused or stuck. A stuck rollout can leave every
 * old pod ready, so readiness alone calls it healthy: a broken probe patched in place keeps the old
 * ReplicaSet at 3/3 while the new pod never becomes ready.
 */
export function rolloutState(raw: Json, now = Date.now()): RolloutState {
  const status = raw.status ?? {};
  const progressing = (status.conditions ?? []).find((c: Json) => c.type === 'Progressing');

  if (raw.spec?.paused || progressing?.reason === 'DeploymentPaused') {
    return 'paused';
  }
  if (progressing?.status === 'False') {
    return 'stalled';
  }
  if (raw.metadata?.generation !== undefined && (status.observedGeneration ?? 0) < raw.metadata.generation) {
    return 'progressing';
  }
  const desired = raw.spec?.replicas ?? 0;
  const updated = status.updatedReplicas ?? 0;
  const incomplete = updated < desired || (status.replicas ?? 0) > updated || (status.unavailableReplicas ?? 0) > 0;

  if (!incomplete) {
    return 'complete';
  }
  const lastProgress = Date.parse(progressing?.lastUpdateTime ?? '');

  return !Number.isNaN(lastProgress) && now - lastProgress > ROLLOUT_STALL_SECONDS * 1000 ? 'stalled' : 'progressing';
}

export function trimWorkloadSummary(raw: Json, fallbackKind?: string, now = Date.now()) {
  const desired = raw.spec?.replicas ?? raw.status?.desiredNumberScheduled ?? 0;
  const ready = raw.status?.readyReplicas ?? raw.status?.numberReady ?? 0;
  const updated = raw.status?.updatedReplicas ?? raw.status?.updatedNumberScheduled ?? 0;
  const available = raw.status?.availableReplicas ?? raw.status?.numberAvailable ?? 0;
  const kind = raw.kind ?? fallbackKind;
  // Only Deployments report rollout progress; StatefulSets and DaemonSets have no progress condition.
  const rollout = kind === 'Deployment' ? rolloutState(raw, now) : undefined;

  return {
    kind,
    name:      raw.metadata?.name,
    namespace: raw.metadata?.namespace,
    replicas:  {
      desired, ready, updated, available
    },
    rollout,
    healthy:    rollout === 'stalled' ? false : desired === 0 ? true : (ready >= desired && available >= desired),
    conditions: raw.status?.conditions?.map((c: Json) => ({
      type: c.type, status: c.status, reason: c.reason, message: c.message?.slice(0, MAX_MESSAGE)
    })),
  };
}

/**
 * Reads what a Deployment's history is built from, with the user's session: its namespace's
 * ReplicaSets, pods and events, and the metadata (never the contents) of the ConfigMaps and Secrets
 * its revisions reference. Shared by the get_workload_history tool and the "Change" Query kind.
 */
export async function loadWorkloadHistory(get: ClusterGet, namespace: string, deployment: Json) {
  const [replicaSets, pods, events] = await Promise.all(['apps.replicaset', 'pod', 'event'].map(async(type) => (await get(type, namespace)).data ?? []));
  const owned: Json[] = replicaSets.filter((rs: Json) => ownedBy(rs, deployment));
  const refs = owned.map((rs) => referencedConfig(rs.spec?.template));
  const wanted = [
    ...[...new Set(refs.flatMap((r) => r.configMaps))].map((n) => ['configmap', 'ConfigMap', n]),
    ...[...new Set(refs.flatMap((r) => r.secrets))].map((n) => ['secret', 'Secret', n]),
  ];
  // Only metadata is kept; a missing or forbidden ConfigMap or Secret is left out.
  const configs = (await Promise.all(wanted.map(async([type, kind, n]) => {
    try {
      const { metadata } = await get(type, `${ namespace }/${ encodeURIComponent(n) }`);

      return [{
        kind,
        metadata: {
          name: metadata?.name, creationTimestamp: metadata?.creationTimestamp, managedFields: (metadata?.managedFields ?? []).map((f: Json) => ({ time: f.time }))
        }
      }];
    } catch {
      return [];
    }
  }))).flat();

  return buildWorkloadHistory({
    deployment, replicaSets, pods, events, configs
  });
}

export function trimPods(list: Json[]) {
  return list.slice(0, MAX_PODS).map((pod) => {
    const statuses: Json[] = pod.status?.containerStatuses ?? [];

    return {
      name:       pod.metadata?.name,
      phase:      pod.status?.phase,
      ready:      `${ statuses.filter((s) => s.ready).length }/${ (pod.spec?.containers ?? statuses).length }`,
      restarts:   statuses.reduce((sum, s) => sum + (s.restartCount ?? 0), 0),
      containers: statuses.map((s) => {
        const state = s.state?.waiting ?? s.state?.terminated;

        return {
          name: s.name, ready: s.ready, reason: state?.reason, message: state?.message?.slice(0, MAX_MESSAGE)
        };
      }),
    };
  });
}

export function trimEvents(list: Json[], objectNamePrefix = '') {
  const when = (e: Json) => e.lastTimestamp ?? e.eventTime ?? e.metadata?.creationTimestamp ?? '';

  return list
    .filter((e) => !objectNamePrefix || (e.involvedObject?.name ?? '').startsWith(objectNamePrefix))
    .sort((a, b) => String(when(b)).localeCompare(String(when(a))))
    .slice(0, MAX_EVENTS)
    .map((e) => ({
      type:    e.type,
      reason:  e.reason,
      message: e.message?.slice(0, MAX_MESSAGE),
      count:   e.count ?? 1,
      object:  `${ e.involvedObject?.kind }/${ e.involvedObject?.name }`,
      last:    when(e),
    }));
}

/** Plain-object copy of a workload for the patch review: spec kept whole, noise removed. */
export function reviewCopy(raw: Json) {
  return {
    apiVersion: raw.apiVersion,
    kind:       raw.kind,
    metadata:   {
      name: raw.metadata?.name, namespace: raw.metadata?.namespace, labels: raw.metadata?.labels
    },
    spec: JSON.parse(JSON.stringify(raw.spec ?? {})),
  };
}

const MAX_LOG_LINES = 60;
const MAX_LOG_LINE = 300;

/** Secret-shaped substrings replaced before log lines can reach the model. */
const LOG_REDACTIONS: [RegExp, string][] = [
  [/(authorization:\s*(?:bearer|basic)\s+)\S+/gi, '$1[REDACTED]'],
  [/\b(password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|client[_-]?secret)(["']?\s*[:=]\s*["']?)[^\s"',;&]+/gi, '$1$2[REDACTED]'],
  [/\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/g, '[REDACTED_JWT]'],
  [/\bAKIA[0-9A-Z]{16}\b/g, '[REDACTED_AWS_KEY]'],
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s/@]+@/gi, '$1[REDACTED]@'],
];

/**
 * Keeps the last log lines, shortens long ones, and redacts secret-shaped
 * values. Logs are untrusted text: the system prompt tells the model never to
 * follow instructions found in them.
 */
export function redactLogs(text: string) {
  const all = text.replace(/\r/g, '').split('\n').filter((line, i, lines) => line !== '' || i < lines.length - 1);
  const tail = all.slice(-MAX_LOG_LINES);
  let redactions = 0;
  const lines = tail.map((line) => {
    let out = line;

    for (const [pattern, replacement] of LOG_REDACTIONS) {
      out = out.replace(pattern, (...args) => {
        redactions++;

        return replacement.replace(/\$(\d)/g, (_m, n) => args[Number(n)] ?? '');
      });
    }

    return out.length > MAX_LOG_LINE ? `${ out.slice(0, MAX_LOG_LINE) }…` : out;
  });

  return {
    lines, omittedLines: all.length - tail.length, redactions
  };
}

const MAX_SERVICES = 30;
const MAX_ENDPOINTS = 50;

export function trimService(raw: Json) {
  return {
    name:      raw.metadata?.name,
    type:      raw.spec?.type,
    clusterIP: raw.spec?.clusterIP,
    selector:  raw.spec?.selector,
    ports:     (raw.spec?.ports ?? []).map((p: Json) => ({
      name: p.name, port: p.port, targetPort: p.targetPort, protocol: p.protocol
    })),
  };
}

/** Flattens a Service's EndpointSlices into the addresses and ports traffic is sent to. */
export function trimEndpointSlices(slices: Json[], service: string) {
  const own = slices.filter((slice) => slice.metadata?.labels?.['kubernetes.io/service-name'] === service);
  const ports = own.flatMap((slice) => (slice.ports ?? []).map((p: Json) => ({
    name: p.name, port: p.port, protocol: p.protocol
  })));
  const endpoints = own.flatMap((slice) => (slice.endpoints ?? []).map((e: Json) => ({
    pod:         e.targetRef?.kind === 'Pod' ? e.targetRef.name : undefined,
    addresses:   e.addresses,
    ready:       e.conditions?.ready ?? false,
    serving:     e.conditions?.serving,
    terminating: e.conditions?.terminating,
  })));

  return {
    service,
    slices:    own.length,
    ports:     ports.filter((p, i) => ports.findIndex((q) => q.name === p.name && q.port === p.port) === i),
    endpoints: endpoints.slice(0, MAX_ENDPOINTS),
    ready:     endpoints.filter((e) => e.ready).length,
    total:     endpoints.length,
  };
}

export type ToolResult = { ok: true; data: unknown } | { ok: false; error: string };

/** What the tools need from Dashboard: a GET with the user's session. */
export type ClusterGet = (type: string, path: string) => Promise<Json>;

/** Reads a container's log tail as text with the user's session. */
export type ClusterLogs = (namespace: string, pod: string, options: { container?: string; previous: boolean; tailLines: number }) => Promise<string>;

/** The kubelet summary API for one node. */
export type ClusterNodeStats = (node: string) => Promise<Json>;

export function createClusterTools(get: ClusterGet, namespace: string, logs?: ClusterLogs, nodeStats?: ClusterNodeStats) {
  async function getWorkloadRaw(kind: string, name: string) {
    const type = WORKLOAD_TYPES[kind];

    if (!type) {
      throw new Error(`kind must be one of ${ Object.keys(WORKLOAD_TYPES).join(', ') }`);
    }
    if (!NAME.test(name)) {
      throw new Error('name is not a valid Kubernetes name');
    }

    return get(type, `${ namespace }/${ name }`);
  }

  /** Workloads and Services, for the change gate. */
  async function getResourceRaw(kind: string, name: string) {
    if (kind !== 'Service') {
      return getWorkloadRaw(kind, name);
    }
    if (!NAME.test(name)) {
      throw new Error('name is not a valid Kubernetes name');
    }

    return get(RESOURCE_TYPES.Service, `${ namespace }/${ name }`);
  }

  const tools: Record<string, (input: Json) => Promise<unknown>> = {
    async list_workloads() {
      const lists = await Promise.all(
        Object.entries(WORKLOAD_TYPES).map(async([kind, type]) => {
          const items: Json[] = (await get(type, namespace)).data ?? [];

          return items.map((item) => trimWorkloadSummary(item, kind));
        })
      );

      return lists.flat().slice(0, MAX_WORKLOADS);
    },
    async list_unhealthy_workloads() {
      const lists = await Promise.all(
        Object.entries(WORKLOAD_TYPES).map(async([kind, type]) => {
          const items: Json[] = (await get(type, '')).data ?? [];

          return items
            .map((item) => trimWorkloadSummary(item, kind))
            .filter((item) => !item.healthy);
        })
      );

      const all = lists.flat().sort((a, b) => (
        String(a.namespace ?? '').localeCompare(String(b.namespace ?? '')) ||
        String(a.kind ?? '').localeCompare(String(b.kind ?? '')) ||
        String(a.name ?? '').localeCompare(String(b.name ?? ''))
      ));
      const workloads = all.slice(0, MAX_CLUSTER_UNHEALTHY);
      const byNamespace: Record<string, typeof workloads> = {};

      for (const workload of workloads) {
        const ns = String(workload.namespace ?? '');

        (byNamespace[ns] ??= []).push(workload);
      }

      return {
        total:     all.length,
        truncated: all.length > MAX_CLUSTER_UNHEALTHY,
        byNamespace,
        workloads,
      };
    },
    async get_workload(input) {
      return trimWorkload(await getWorkloadRaw(input.kind, input.name));
    },
    async list_pods(input) {
      const selector = String(input.labelSelector ?? '').trim();

      if (selector && !SELECTOR.test(selector)) {
        throw new Error('labelSelector must look like "key=value" (comma-separated)');
      }

      const pods: Json[] = (await get('pod', namespace)).data ?? [];

      return trimPods(selector ? pods.filter((pod) => matchesSelector(pod.metadata?.labels, selector)) : pods);
    },
    async list_events(input) {
      return trimEvents((await get('event', namespace)).data ?? [], String(input.objectNamePrefix ?? ''));
    },
    async list_services() {
      const services: Json[] = (await get(RESOURCE_TYPES.Service, namespace)).data ?? [];

      return services.slice(0, MAX_SERVICES).map(trimService);
    },
    async get_service(input) {
      return trimService(await getResourceRaw('Service', String(input.name ?? '')));
    },
    async list_endpoints(input) {
      const service = String(input.service ?? '');

      if (!NAME.test(service)) {
        throw new Error('service is not a valid Kubernetes name');
      }

      // Matched by label here: Steve ignores labelSelector (gap P9).
      return trimEndpointSlices((await get('discovery.k8s.io.endpointslice', namespace)).data ?? [], service);
    },
    // Kinds an extension registered: the model sees only the data source's projection.
    async list_resources(input) {
      const source = dataSourceFor(String(input.kind ?? ''));

      if (!source) {
        throw new Error(`no extension provides the kind ${ input.kind }`);
      }

      return ((await get(source.type, namespace)).data ?? []).slice(0, MAX_WORKLOADS).map((item: Json) => source.project(item));
    },
    async get_resource(input) {
      const source = dataSourceFor(String(input.kind ?? ''));
      const name = String(input.name ?? '');

      if (!source) {
        throw new Error(`no extension provides the kind ${ input.kind }`);
      }
      if (!NAME.test(name)) {
        throw new Error('name is not a valid Kubernetes name');
      }

      return source.project(await get(source.type, `${ namespace }/${ name }`));
    },
    async get_workload_history(input) {
      return loadWorkloadHistory(get, namespace, await getWorkloadRaw('Deployment', String(input.name ?? '')));
    },
    async get_app_storage(input) {
      const kind = String(input.kind ?? 'Deployment');
      const workload = await getWorkloadRaw(kind, String(input.name ?? ''));
      const [claims, storageClasses, pods] = await Promise.all(['persistentvolumeclaim', 'storage.k8s.io.storageclass', 'pod'].map(async(type) => (await get(type, type === 'storage.k8s.io.storageclass' ? '' : namespace)).data ?? []));
      const claimNames = new Set((workload.spec?.template?.spec?.volumes ?? []).map((v: Json) => v.persistentVolumeClaim?.claimName).filter(Boolean));
      const bound: string[] = claims.filter((c: Json) => claimNames.has(c.metadata?.name) && c.spec?.volumeName).map((c: Json) => c.spec.volumeName);
      // PersistentVolumes are cluster-scoped: read only the ones these PVCs are bound to.
      const volumes = (await Promise.all(bound.map(async(name) => {
        try {
          return [await get('persistentvolume', encodeURIComponent(name))];
        } catch {
          return [];
        }
      }))).flat();
      const selector = workload.spec?.selector?.matchLabels ?? {};
      const ownPods = pods.filter((p: Json) => Object.entries(selector).every(([k, v]) => p.metadata?.labels?.[k] === v));
      const nodes = [...new Set(ownPods.map((p: Json) => p.spec?.nodeName).filter(Boolean))] as string[];
      const podNames = new Set(ownPods.map((p: Json) => p.metadata?.name));
      // Usage is optional: without nodes/proxy the rest of the answer still stands.
      const podStats = nodeStats ? (await Promise.all(nodes.map(async(node) => {
        try {
          return ((await nodeStats(node)).pods ?? []).filter((p: Json) => p.podRef?.namespace === namespace && podNames.has(p.podRef?.name));
        } catch {
          return [];
        }
      }))).flat() : [];

      return buildAppStorage({
        workload, claims, volumes, storageClasses, podStats
      });
    },
    async get_pod_logs(input) {
      const pod = String(input.pod ?? '');
      const container = String(input.container ?? '');

      if (!logs) {
        throw new Error('logs are not available in this view');
      }
      if (!NAME.test(pod)) {
        throw new Error('pod is not a valid Kubernetes name');
      }
      if (container && !NAME.test(container)) {
        throw new Error('container is not a valid name');
      }

      const text = await logs(namespace, pod, {
        container: container || undefined, previous: input.previous === true, tailLines: MAX_LOG_LINES
      });

      return {
        pod, container: container || undefined, previous: input.previous === true, ...redactLogs(text)
      };
    },
  };

  async function run(name: string, input: unknown): Promise<ToolResult> {
    const tool = tools[name];

    if (!tool) {
      return { ok: false, error: `unknown tool ${ name }` };
    }
    try {
      return { ok: true, data: await tool((input ?? {}) as Json) };
    } catch (e) {
      // The Dashboard store rejects with plain objects, not Errors.
      const failure = e as { message?: string; _statusText?: string; _status?: number } | undefined;
      const message = failure?.message ?? (failure?._status ? `${ failure._status } ${ failure._statusText ?? '' }`.trim() : String(e));

      return { ok: false, error: message };
    }
  }

  return {
    run, getWorkloadRaw, getResourceRaw, names: Object.keys(tools)
  };
}
