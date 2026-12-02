export interface JsonPatchOperation {
  /** `add` sets a field that's unset (extension field changes); the built-in changes replace. */
  op: 'replace' | 'test' | 'add';
  path: string;
  /** A rollback replaces the whole pod template, so a value may be an object. */
  value: number | string | Record<string, unknown> | Record<string, unknown>[];
}

interface Container {
  name: string;
  readinessProbe?: { httpGet?: { port?: number | string } };
}

export interface DeploymentLike {
  kind: string;
  metadata: { name: string; namespace: string; resourceVersion?: string };
  spec: { template: { spec: { containers: Container[] } } };
}

export type PatchRejection = 'notObject' | 'wrongKind' | 'wrongTarget' | 'unknownContainer' | 'noHttpProbe' | 'invalidPort' | 'unchanged';

export type ReadinessPatchPlan =
  | {
      ok: true;
      target: { kind: string; namespace: string; name: string; container: string };
      resourceVersion?: string;
      from: number | string;
      to: number;
      operations: JsonPatchOperation[];
      before: DeploymentLike;
      after: DeploymentLike;
    }
  | { ok: false; reason: PatchRejection };

/**
 * Turns the `review_patch` action context into a JSON patch against the given
 * Deployment. The context only selects the resource and the new port; the
 * patch and both sides of the diff come from the Deployment itself, so agent
 * text never becomes the description of what will change.
 */
export function planReadinessPatch(context: unknown, live: DeploymentLike, resourceVersion?: string): ReadinessPatchPlan {
  if (!context || typeof context !== 'object') {
    return { ok: false, reason: 'notObject' };
  }

  const {
    kind, namespace, name, container, readinessProbePort
  } = context as Record<string, unknown>;

  if (kind !== live.kind) {
    return { ok: false, reason: 'wrongKind' };
  }

  if (namespace !== live.metadata.namespace || name !== live.metadata.name) {
    return { ok: false, reason: 'wrongTarget' };
  }

  const containers = live.spec.template.spec.containers;
  const index = containers.findIndex((c) => c.name === container);

  if (index < 0) {
    return { ok: false, reason: 'unknownContainer' };
  }

  const current = containers[index].readinessProbe?.httpGet?.port;

  if (current === undefined) {
    return { ok: false, reason: 'noHttpProbe' };
  }

  const text = String(readinessProbePort ?? '').trim();
  const port = Number(text);

  if (!/^\d+$/.test(text) || port < 1 || port > 65535) {
    return { ok: false, reason: 'invalidPort' };
  }

  if (port === current) {
    return { ok: false, reason: 'unchanged' };
  }

  const after: DeploymentLike = JSON.parse(JSON.stringify(live));

  after.spec.template.spec.containers[index].readinessProbe!.httpGet!.port = port;

  const version = resourceVersion ?? live.metadata.resourceVersion;

  return {
    ok:     true,
    target: {
      kind: live.kind, namespace: live.metadata.namespace, name: live.metadata.name, container: containers[index].name
    },
    ...(version ? { resourceVersion: version } : {}),
    from:       current,
    to:         port,
    operations: [{
      op: 'replace', path: `/spec/template/spec/containers/${ index }/readinessProbe/httpGet/port`, value: port
    }],
    before: live,
    after,
  };
}
