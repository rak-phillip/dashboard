/**
 * Read-only tools the model may call, executed in the browser through the
 * Dashboard store with the user's own session and permissions. Every tool is
 * fixed to one namespace, and results are trimmed to what a diagnosis needs:
 * no environment variables, annotations (last-applied-configuration holds the
 * whole manifest), managed fields or secret references.
 */

type Json = Record<string, any>;

export const WORKLOAD_TYPES: Record<string, string> = {
  Deployment:  'apps.deployment',
  StatefulSet: 'apps.statefulset',
  DaemonSet:   'apps.daemonset',
};

const NAME = /^[a-z0-9]([-a-z0-9.]{0,251}[a-z0-9])?$/;
const SELECTOR = /^[A-Za-z0-9._/-]+\s*(=|==|!=)\s*[A-Za-z0-9._-]*(\s*,\s*[A-Za-z0-9._/-]+\s*(=|==|!=)\s*[A-Za-z0-9._-]*)*$/;
const MAX_PODS = 20;
const MAX_WORKLOADS = 30;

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

export function trimWorkloadSummary(raw: Json, fallbackKind?: string) {
  const desired = raw.spec?.replicas ?? raw.status?.desiredNumberScheduled ?? 0;
  const ready = raw.status?.readyReplicas ?? raw.status?.numberReady ?? 0;
  const updated = raw.status?.updatedReplicas ?? raw.status?.updatedNumberScheduled ?? 0;
  const available = raw.status?.availableReplicas ?? raw.status?.numberAvailable ?? 0;

  return {
    kind:      raw.kind ?? fallbackKind,
    name:      raw.metadata?.name,
    namespace: raw.metadata?.namespace,
    replicas:  {
      desired, ready, updated, available
    },
    healthy:    desired === 0 ? true : (ready >= desired && available >= desired),
    conditions: raw.status?.conditions?.map((c: Json) => ({
      type: c.type, status: c.status, reason: c.reason, message: c.message?.slice(0, MAX_MESSAGE)
    })),
  };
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

export type ToolResult = { ok: true; data: unknown } | { ok: false; error: string };

/** What the tools need from Dashboard: a GET with the user's session. */
export type ClusterGet = (type: string, path: string) => Promise<Json>;

/** Reads a container's log tail as text with the user's session. */
export type ClusterLogs = (namespace: string, pod: string, options: { container?: string; previous: boolean; tailLines: number }) => Promise<string>;

export function createClusterTools(get: ClusterGet, namespace: string, logs?: ClusterLogs) {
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
    run, getWorkloadRaw, names: Object.keys(tools)
  };
}
