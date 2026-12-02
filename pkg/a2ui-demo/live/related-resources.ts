import { buildResourceMap, type ResourceMapInput } from './resource-map';

type Json = Record<string, any>;

/** Kinds a Query can select by their relationship to a workload. */
export const RELATED_KINDS = ['Pod', 'Service', 'Ingress', 'PersistentVolumeClaim', 'ConfigMap', 'Secret'] as const;

export type RelatedKind = typeof RELATED_KINDS[number];

export interface RelatedResource {
  kind: RelatedKind;
  name: string;
  /** The object, when it was read. Secrets are never read, so a Secret has only its name. */
  resource?: Json;
  /** How the workload uses it, for example "volume data at /data" or "envFrom". */
  usedAs: string[];
  /** Referenced by the workload but not found. */
  missing: boolean;
}

export interface RelatedInput extends ResourceMapInput {
  /** ConfigMaps in the namespace, read for their key names only. */
  configMaps: Json[];
}

/**
 * The resources a workload is made of, by kind: the same walk as the resource map (pods and
 * Services by selector, Ingresses by backend, PVCs, ConfigMaps and Secrets from the pod template),
 * plus how the pod template uses each PVC, ConfigMap and Secret.
 */
export function relatedResources(input: RelatedInput, kinds: readonly string[]): RelatedResource[] {
  const graph = buildResourceMap(input);
  const spec = input.workload?.spec?.template?.spec ?? {};
  const containers: Json[] = [...(spec.initContainers ?? []), ...(spec.containers ?? [])];
  const usage = new Map<string, Set<string>>();
  const use = (kind: string, name: unknown, how: string) => {
    if (name) {
      const key = `${ kind }/${ name }`;

      usage.set(key, (usage.get(key) ?? new Set()).add(how));
    }
  };
  const mountsOf = (volume: string) => containers.flatMap((c) => (c.volumeMounts ?? []).filter((m: Json) => m.name === volume).map((m: Json) => m.mountPath));

  for (const v of spec.volumes ?? []) {
    const at = mountsOf(v.name);
    const how = `volume ${ v.name }${ at.length ? ` at ${ at.join(', ') }` : ' (not mounted)' }`;

    use('PersistentVolumeClaim', v.persistentVolumeClaim?.claimName, how);
    use('ConfigMap', v.configMap?.name, how);
    use('Secret', v.secret?.secretName, how);
  }
  for (const c of containers) {
    for (const e of c.envFrom ?? []) {
      use('ConfigMap', e.configMapRef?.name, 'envFrom');
      use('Secret', e.secretRef?.name, 'envFrom');
    }
    for (const e of c.env ?? []) {
      use('ConfigMap', e.valueFrom?.configMapKeyRef?.name, `env ${ e.name }`);
      use('Secret', e.valueFrom?.secretKeyRef?.name, `env ${ e.name }`);
    }
  }

  const objects: Record<string, Json[]> = {
    Pod: input.pods, Service: input.services, Ingress: input.ingresses, PersistentVolumeClaim: input.claims, ConfigMap: input.configMaps
  };

  return graph.nodes
    .filter((n) => kinds.includes(n.kind) && n.column !== 'workload')
    .map((n) => {
      const resource = n.kind === 'Secret' ? undefined : objects[n.kind]?.find((o) => o.metadata?.name === n.name);

      return {
        kind:    n.kind as RelatedKind,
        name:    n.name,
        resource,
        usedAs:  [...(usage.get(n.key) ?? [])],
        missing: n.state === 'missing' || (n.kind === 'ConfigMap' && !resource),
      };
    });
}
