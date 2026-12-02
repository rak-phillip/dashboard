import type { JsonPatchOperation } from '../replay/readiness-patch';
import { parseQuantity } from '../host/usage-metrics';
import { RESOURCE_TYPES, reviewCopy } from './cluster-tools';
import { ownedBy, REVISION_ANNOTATION, revisionOf } from './workload-history';

type Json = Record<string, any>;

/**
 * The changes an agent may ask Dashboard to review. The agent names a change
 * and a value; Dashboard builds the RFC 6902 operations from the live object,
 * so no path or value the model writes reaches the patch unvalidated.
 */
export const CHANGE_KINDS = ['image', 'readinessProbePort', 'replicas', 'targetPort', 'strategy', 'mountVolume', 'resources'] as const;
export type ChangeKind = typeof CHANGE_KINDS[number];

export type ChangeRejection =
  | 'notObject' | 'wrongKind' | 'wrongTarget' | 'unknownChange' | 'unknownContainer'
  | 'noHttpProbe' | 'invalidPort' | 'invalidImage' | 'invalidReplicas' | 'notScalable' | 'unchanged'
  | 'unsupportedChange' | 'unknownPort' | 'invalidRevision' | 'revisionNotFound'
  | 'invalidStrategy' | 'unknownVolume' | 'invalidMountPath' | 'mountPathInUse'
  | 'unknownResource' | 'invalidQuantity' | 'requestAboveLimit';

export interface ChangeTarget {
  kind: string;
  namespace: string;
  name: string;
  container?: string;
  /** Service port name or number, for targetPort. */
  port?: string;
  /** The pod volume, for mountVolume. */
  volume?: string;
  /** requests.cpu, requests.memory, limits.cpu or limits.memory, for resources. */
  resource?: string;
}

export type ChangePlan =
  | {
      ok: true;
      /** A built-in change, or an extension action's name (see host/extensions.ts). */
      change: ChangeKind | string;
      target: ChangeTarget;
      /** Steve type, for kinds outside RESOURCE_TYPES (extension data sources). */
      type?: string;
      /** The review's one-line description, when an extension provides it. */
      summary?: string;
      from: unknown;
      to: string | number;
      /** The replace operation, without guards. */
      operations: JsonPatchOperation[];
      /** `test` operations that make the PATCH fail if the workload changed since review. */
      guards: JsonPatchOperation[];
      resourceVersion?: string;
      before: Json;
      /** Kubernetes' dry-run result, once validated. */
      after?: Json;
    }
  | { ok: false; reason: ChangeRejection; /** An extension check's reason, shown with the rejection. */ detail?: string };

const MAX_REPLICAS = 50;
// A Kubernetes named port (IANA_SVC_NAME): lowercase, digits and hyphens, with a letter.
const PORT_NAME = /^(?=.*[a-z])[a-z0-9]([a-z0-9-]{0,13}[a-z0-9])?$/;
// registry[:port]/path[:tag][@sha256:digest], lowercase path as Kubernetes requires.
const IMAGE = /^(?:[a-zA-Z0-9.-]+(?::\d+)?\/)?[a-z0-9]+(?:[._-][a-z0-9]+)*(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)*(?::[\w][\w.-]{0,127})?(?:@sha256:[a-f0-9]{64})?$/;

function integer(value: unknown): number | undefined {
  const text = String(value ?? '').trim();

  return /^\d+$/.test(text) ? Number(text) : undefined;
}

/** Accepts the generic context and the original `review_patch` readiness context. */
function normalize(context: Json): { change?: unknown; container?: unknown; value?: unknown; port?: unknown; volume?: unknown; resource?: unknown } {
  if (context.change === undefined && context.readinessProbePort !== undefined) {
    return {
      change: 'readinessProbePort', container: context.container, value: context.readinessProbePort
    };
  }

  return {
    change: context.change, container: context.container, value: context.value, port: context.port, volume: context.volume, resource: context.resource
  };
}

/** Plans a Service targetPort change; the port is chosen by Service port name or number. */
function serviceTargetPort(live: Json, port: unknown, value: unknown): { path: string; from: unknown; to: string | number; portLabel: string } | { reason: ChangeRejection } {
  const ports: Json[] = live.spec?.ports ?? [];
  const wanted = port === undefined || port === '' ? undefined : String(port);
  const index = wanted === undefined ? (ports.length === 1 ? 0 : -1) : ports.findIndex((p) => p.name === wanted || String(p.port) === wanted);

  if (index < 0) {
    return { reason: 'unknownPort' };
  }

  const number = integer(value);
  const name = String(value ?? '').trim();
  let to: string | number;

  if (number !== undefined) {
    if (number < 1 || number > 65535) {
      return { reason: 'invalidPort' };
    }
    to = number;
  } else if (PORT_NAME.test(name)) {
    to = name;
  } else {
    return { reason: 'invalidPort' };
  }

  return {
    path: `/spec/ports/${ index }/targetPort`, from: ports[index].targetPort ?? ports[index].port, to, portLabel: String(ports[index].name ?? ports[index].port)
  };
}

/** Plans one allow-listed change to a workload or Service from its live object. */
export function planWorkloadChange(context: unknown, live: Json): ChangePlan {
  if (!context || typeof context !== 'object') {
    return { ok: false, reason: 'notObject' };
  }

  const ctx = context as Json;
  const {
    change, container, value, port, volume, resource
  } = normalize(ctx);

  if (!RESOURCE_TYPES[live.kind] || ctx.kind !== live.kind) {
    return { ok: false, reason: 'wrongKind' };
  }
  if (ctx.namespace !== live.metadata?.namespace || ctx.name !== live.metadata?.name) {
    return { ok: false, reason: 'wrongTarget' };
  }
  if (!CHANGE_KINDS.includes(change as ChangeKind)) {
    return { ok: false, reason: 'unknownChange' };
  }

  const target: ChangeTarget = {
    kind: live.kind, namespace: live.metadata.namespace, name: live.metadata.name
  };
  let path: string;
  let from: unknown;
  let to: string | number;

  // Services take only targetPort; workloads take everything else.
  if ((live.kind === 'Service') !== (change === 'targetPort')) {
    return { ok: false, reason: 'unsupportedChange' };
  }
  if (change === 'strategy') {
    return planStrategy(live, value);
  }
  if (change === 'mountVolume') {
    return planMount(live, container, volume, value);
  }
  if (change === 'resources') {
    return planResources(live, container, resource, value);
  }

  if (change === 'targetPort') {
    const planned = serviceTargetPort(live, port, value);

    if ('reason' in planned) {
      return { ok: false, reason: planned.reason };
    }
    ({ path, from, to } = planned);
    target.port = planned.portLabel;
  } else if (change === 'replicas') {
    if (live.kind === 'DaemonSet') {
      return { ok: false, reason: 'notScalable' };
    }
    const replicas = integer(value);

    if (replicas === undefined || replicas > MAX_REPLICAS) {
      return { ok: false, reason: 'invalidReplicas' };
    }
    path = '/spec/replicas';
    from = live.spec?.replicas;
    to = replicas;
  } else {
    const containers: Json[] = live.spec?.template?.spec?.containers ?? [];
    const index = container === undefined || container === '' ? (containers.length === 1 ? 0 : -1) : containers.findIndex((c) => c.name === container);

    if (index < 0) {
      return { ok: false, reason: 'unknownContainer' };
    }
    target.container = containers[index].name;

    if (change === 'image') {
      const image = String(value ?? '').trim();

      if (!image || image.length > 255 || !IMAGE.test(image)) {
        return { ok: false, reason: 'invalidImage' };
      }
      path = `/spec/template/spec/containers/${ index }/image`;
      from = containers[index].image;
      to = image;
    } else {
      const port = integer(value);

      if (containers[index].readinessProbe?.httpGet?.port === undefined) {
        return { ok: false, reason: 'noHttpProbe' };
      }
      if (port === undefined || port < 1 || port > 65535) {
        return { ok: false, reason: 'invalidPort' };
      }
      path = `/spec/template/spec/containers/${ index }/readinessProbe/httpGet/port`;
      from = containers[index].readinessProbe.httpGet.port;
      to = port;
    }
  }

  if (from === to) {
    return { ok: false, reason: 'unchanged' };
  }

  const resourceVersion = live.metadata?.resourceVersion;
  const guards: JsonPatchOperation[] = [
    ...(resourceVersion ? [{
      op: 'test' as const, path: '/metadata/resourceVersion', value: resourceVersion
    }] : []),
    ...(from === undefined ? [] : [{
      op: 'test' as const, path, value: from as string | number
    }]),
  ];

  return {
    ok:         true,
    change:     change as ChangeKind,
    target,
    from,
    to,
    operations: [{
      op: 'replace', path, value: to
    }],
    guards,
    resourceVersion,
    before: reviewCopy(live),
  };
}

const withoutHash = (template: Json) => {
  const copy: Json = JSON.parse(JSON.stringify(template ?? {}));

  delete copy.metadata?.labels?.['pod-template-hash'];

  return copy;
};

/**
 * Plans a rollback like `kubectl rollout undo --to-revision`: the Deployment's pod template is
 * replaced with the one its ReplicaSet for that revision kept. Guards make the PATCH fail if the
 * Deployment, or the revision it's on, changed since review.
 */
export function planRollback(context: unknown, live: Json, replicaSets: Json[]): ChangePlan {
  if (!context || typeof context !== 'object') {
    return { ok: false, reason: 'notObject' };
  }

  const ctx = context as Json;

  if (live.kind !== 'Deployment' || (ctx.kind !== undefined && ctx.kind !== 'Deployment')) {
    return { ok: false, reason: 'wrongKind' };
  }
  if (ctx.name !== live.metadata?.name || (ctx.namespace !== undefined && ctx.namespace !== live.metadata?.namespace)) {
    return { ok: false, reason: 'wrongTarget' };
  }

  const revision = Number(String(ctx.revision ?? '').trim());

  if (!Number.isInteger(revision) || revision < 1) {
    return { ok: false, reason: 'invalidRevision' };
  }

  const rs = replicaSets.find((r) => ownedBy(r, live) && revisionOf(r) === revision);

  if (!rs?.spec?.template) {
    return { ok: false, reason: 'revisionNotFound' };
  }

  const current = live.metadata?.annotations?.[REVISION_ANNOTATION];
  const template = withoutHash(rs.spec.template);

  if (String(revision) === current || JSON.stringify(withoutHash(live.spec?.template)) === JSON.stringify(template)) {
    return { ok: false, reason: 'unchanged' };
  }

  const resourceVersion = live.metadata?.resourceVersion;

  return {
    ok:     true,
    change: 'rollback',
    target: {
      kind: 'Deployment', namespace: live.metadata.namespace, name: live.metadata.name
    },
    from:       current === undefined ? undefined : Number(current),
    to:         revision,
    operations: [{
      op: 'replace', path: '/spec/template', value: template
    }],
    guards: [
      ...(resourceVersion ? [{
        op: 'test' as const, path: '/metadata/resourceVersion', value: resourceVersion
      }] : []),
      ...(current === undefined ? [] : [{
        op: 'test' as const, path: `/metadata/annotations/${ REVISION_ANNOTATION.replace(/~/g, '~0').replace(/\//g, '~1') }`, value: current
      }]),
    ],
    resourceVersion,
    before: reviewCopy(live),
  };
}

const guardsFor = (live: Json, extra: JsonPatchOperation[] = []): JsonPatchOperation[] => [
  ...(live.metadata?.resourceVersion ? [{
    op: 'test' as const, path: '/metadata/resourceVersion', value: live.metadata.resourceVersion
  }] : []),
  ...extra,
];

const targetOf = (live: Json): ChangeTarget => ({
  kind: live.kind, namespace: live.metadata.namespace, name: live.metadata.name
});

/** A Deployment's update strategy: Recreate stops the old pod before starting the new one (WKLD-7). */
function planStrategy(live: Json, value: unknown): ChangePlan {
  if (live.kind !== 'Deployment') {
    return { ok: false, reason: 'unsupportedChange' };
  }

  const to = String(value ?? '').trim();
  const from = live.spec?.strategy?.type ?? 'RollingUpdate';

  if (to !== 'Recreate' && to !== 'RollingUpdate') {
    return { ok: false, reason: 'invalidStrategy' };
  }
  if (from === to) {
    return { ok: false, reason: 'unchanged' };
  }

  // Replacing the whole strategy drops rollingUpdate settings, which Recreate rejects.
  return {
    ok:         true,
    change:     'strategy',
    target:     targetOf(live),
    from,
    to,
    operations: [{
      op: live.spec?.strategy ? 'replace' : 'add', path: '/spec/strategy', value: { type: to }
    }],
    guards: guardsFor(live, live.spec?.strategy?.type ? [{
      op: 'test', path: '/spec/strategy/type', value: from
    }] : []),
    resourceVersion: live.metadata?.resourceVersion,
    before:          reviewCopy(live),
  };
}

const MOUNT_PATH = /^\/[A-Za-z0-9._\-/]{1,200}$/;

/** Mounts a declared but unmounted pod volume into one container (WKLD-3). */
function planMount(live: Json, container: unknown, volume: unknown, value: unknown): ChangePlan {
  const spec = live.spec?.template?.spec ?? {};
  const containers: Json[] = spec.containers ?? [];
  const index = container === undefined || container === '' ? (containers.length === 1 ? 0 : -1) : containers.findIndex((c) => c.name === container);

  if (index < 0) {
    return { ok: false, reason: 'unknownContainer' };
  }

  const name = String(volume ?? '');

  if (!(spec.volumes ?? []).some((v: Json) => v.name === name)) {
    return { ok: false, reason: 'unknownVolume' };
  }

  const path = String(value ?? '').trim();
  const mounts: Json[] = containers[index].volumeMounts ?? [];

  if (mounts.some((m) => m.name === name)) {
    return { ok: false, reason: 'unchanged' };
  }
  if (!MOUNT_PATH.test(path) || path.split('/').includes('..')) {
    return { ok: false, reason: 'invalidMountPath' };
  }
  if (mounts.some((m) => m.mountPath === path || path.startsWith(`${ m.mountPath }/`) || String(m.mountPath).startsWith(`${ path }/`))) {
    return { ok: false, reason: 'mountPathInUse' };
  }

  const mount = { name, mountPath: path };
  const base = `/spec/template/spec/containers/${ index }/volumeMounts`;

  return {
    ok:     true,
    change: 'mountVolume',
    target: {
      ...targetOf(live), container: containers[index].name, volume: name
    },
    from:       undefined,
    to:         path,
    operations: [containers[index].volumeMounts ? {
      op: 'add', path: `${ base }/-`, value: mount
    } : {
      op: 'add', path: base, value: [mount]
    }],
    guards:          guardsFor(live),
    resourceVersion: live.metadata?.resourceVersion,
    before:          reviewCopy(live),
  };
}

const RESOURCE_KEYS = ['requests.cpu', 'requests.memory', 'limits.cpu', 'limits.memory'];
const CPU_QUANTITY = /^(\d{1,6}m|\d{1,3}(\.\d{1,3})?)$/;
const MEMORY_QUANTITY = /^\d{1,7}(Ki|Mi|Gi|k|M|G)?$/;
const MAX_CORES = 64;
const MAX_BYTES = 256 * 1024 ** 3;

/**
 * Sets one container's CPU or memory request or limit (right-sizing). A request may not exceed
 * the limit already set, nor a limit fall below the request, which Kubernetes would refuse anyway.
 */
function planResources(live: Json, container: unknown, resource: unknown, value: unknown): ChangePlan {
  const containers: Json[] = live.spec?.template?.spec?.containers ?? [];
  const index = container === undefined || container === '' ? (containers.length === 1 ? 0 : -1) : containers.findIndex((c) => c.name === container);

  if (index < 0) {
    return { ok: false, reason: 'unknownContainer' };
  }
  const key = String(resource ?? '');

  if (!RESOURCE_KEYS.includes(key)) {
    return { ok: false, reason: 'unknownResource' };
  }

  const [field, metric] = key.split('.') as ['requests' | 'limits', 'cpu' | 'memory'];
  const to = String(value ?? '').trim();
  const amount = parseQuantity(to, metric);

  if (!(metric === 'cpu' ? CPU_QUANTITY : MEMORY_QUANTITY).test(to) || !amount || amount > (metric === 'cpu' ? MAX_CORES : MAX_BYTES)) {
    return { ok: false, reason: 'invalidQuantity' };
  }

  const resources: Json | undefined = containers[index].resources;
  const from = resources?.[field]?.[metric];
  const other = parseQuantity(resources?.[field === 'requests' ? 'limits' : 'requests']?.[metric], metric);

  if (from !== undefined && parseQuantity(from, metric) === amount) {
    return { ok: false, reason: 'unchanged' };
  }
  if (other !== undefined && (field === 'requests' ? amount > other : amount < other)) {
    return { ok: false, reason: 'requestAboveLimit' };
  }

  const base = `/spec/template/spec/containers/${ index }/resources`;
  const operation: JsonPatchOperation = !resources ? {
    op: 'add', path: base, value: { [field]: { [metric]: to } }
  } : !resources[field] ? {
    op: 'add', path: `${ base }/${ field }`, value: { [metric]: to }
  } : {
    op: from === undefined ? 'add' : 'replace', path: `${ base }/${ field }/${ metric }`, value: to
  };

  return {
    ok:     true,
    change: 'resources',
    target: {
      ...targetOf(live), container: containers[index].name, resource: key
    },
    from:       from ?? 'not set',
    to,
    operations: [operation],
    guards:     guardsFor(live, from === undefined ? [] : [{
      op: 'test', path: `${ base }/${ field }/${ metric }`, value: from
    }]),
    resourceVersion: live.metadata?.resourceVersion,
    before:          reviewCopy(live),
  };
}
