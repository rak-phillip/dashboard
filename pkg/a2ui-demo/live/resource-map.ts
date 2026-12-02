type Json = Record<string, any>;

/**
 * What an app is made of: Ingress → Service → workload → Pods, and the PVCs, Secrets and
 * ConfigMaps its pod template uses, with each part's health. Built from the specs, because Steve's
 * `metadata.relationships` leave out PVCs and Ingress backends (gap log A68). Secret and ConfigMap
 * nodes are names from the pod template; they're never read.
 */
export type MapColumn = 'ingress' | 'service' | 'workload' | 'pod' | 'storage';

export interface MapNode {
  /** `<Kind>/<name>`, unique within the map. */
  key: string;
  column: MapColumn;
  kind: string;
  name: string;
  /** Steve's state name, or `missing` for a reference to something that doesn't exist. */
  state?: string;
  error?: boolean;
  transitioning?: boolean;
  /** A short fact, such as "1/1 ready", "Bound · 2Gi" or "/ → navidrome:80". */
  detail?: string;
}

export interface ResourceMapGraph {
  nodes: MapNode[];
  edges: { from: string; to: string }[];
}

export interface ResourceMapInput {
  workload: Json;
  services: Json[];
  ingresses: Json[];
  pods: Json[];
  claims: Json[];
}

const matches = (labels: Json | undefined, selector: Json | undefined) => !!selector && Object.keys(selector).length > 0 && Object.entries(selector).every(([k, v]) => labels?.[k] === v);

const stateOf = (object: Json) => ({
  state: object.metadata?.state?.name, error: !!object.metadata?.state?.error, transitioning: !!object.metadata?.state?.transitioning
});

function backends(ingress: Json): { service: string; port?: string | number; path?: string; host?: string }[] {
  const out: { service: string; port?: string | number; path?: string; host?: string }[] = [];
  const def = ingress.spec?.defaultBackend?.service;

  if (def?.name) {
    out.push({ service: def.name, port: def.port?.number ?? def.port?.name });
  }
  for (const rule of ingress.spec?.rules ?? []) {
    for (const p of rule.http?.paths ?? []) {
      if (p.backend?.service?.name) {
        out.push({
          service: p.backend.service.name, port: p.backend.service.port?.number ?? p.backend.service.port?.name, path: p.path, host: rule.host
        });
      }
    }
  }

  return out;
}

export function buildResourceMap({
  workload, services, ingresses, pods, claims
}: ResourceMapInput): ResourceMapGraph {
  const nodes: MapNode[] = [];
  const edges: { from: string; to: string }[] = [];
  const add = (node: MapNode) => {
    if (!nodes.some((n) => n.key === node.key)) {
      nodes.push(node);
    }

    return node.key;
  };

  const template = workload.spec?.template ?? {};
  const desired = workload.spec?.replicas ?? workload.status?.desiredNumberScheduled ?? 0;
  const ready = workload.status?.readyReplicas ?? workload.status?.numberReady ?? 0;
  const root = add({
    key: `${ workload.kind }/${ workload.metadata?.name }`, column: 'workload', kind: workload.kind, name: workload.metadata?.name, detail: `${ ready }/${ desired } ready`, ...stateOf(workload)
  });

  for (const pod of pods.filter((p) => matches(p.metadata?.labels, workload.spec?.selector?.matchLabels))) {
    const statuses: Json[] = pod.status?.containerStatuses ?? [];
    const restarts = statuses.reduce((sum, s) => sum + (s.restartCount ?? 0), 0);

    edges.push({
      from: root,
      to:   add({
        key: `Pod/${ pod.metadata?.name }`, column: 'pod', kind: 'Pod', name: pod.metadata?.name, detail: `${ statuses.filter((s) => s.ready).length }/${ statuses.length || (pod.spec?.containers ?? []).length } ready${ restarts ? ` · ${ restarts } restarts` : '' }`, ...stateOf(pod)
      })
    });
  }

  const serviceKeys: Record<string, string> = {};

  for (const service of services.filter((s) => matches(template.metadata?.labels, s.spec?.selector))) {
    const ports = (service.spec?.ports ?? []).map((p: Json) => `${ p.port }→${ p.targetPort ?? p.port }`).join(', ');
    const key = add({
      key: `Service/${ service.metadata?.name }`, column: 'service', kind: 'Service', name: service.metadata?.name, detail: ports, ...stateOf(service)
    });

    serviceKeys[service.metadata?.name] = key;
    edges.push({ from: key, to: root });
  }

  for (const ingress of ingresses) {
    const toOurs = backends(ingress).filter((b) => serviceKeys[b.service]);

    if (!toOurs.length) {
      continue;
    }
    const key = add({
      key: `Ingress/${ ingress.metadata?.name }`, column: 'ingress', kind: 'Ingress', name: ingress.metadata?.name, detail: toOurs.map((b) => `${ b.host ?? '*' }${ b.path ?? '' }`).join(', '), ...stateOf(ingress)
    });

    for (const b of toOurs) {
      edges.push({ from: key, to: serviceKeys[b.service] });
    }
  }

  const spec = template.spec ?? {};
  const containers: Json[] = [...(spec.initContainers ?? []), ...(spec.containers ?? [])];

  for (const volume of spec.volumes ?? []) {
    const claimName = volume.persistentVolumeClaim?.claimName;

    if (claimName) {
      const claim = claims.find((c) => c.metadata?.name === claimName);

      edges.push({
        from: root,
        to:   add(claim ? {
          key: `PersistentVolumeClaim/${ claimName }`, column: 'storage', kind: 'PersistentVolumeClaim', name: claimName, detail: [claim.status?.phase, claim.status?.capacity?.storage].filter(Boolean).join(' · '), ...stateOf(claim)
        } : {
          key: `PersistentVolumeClaim/${ claimName }`, column: 'storage', kind: 'PersistentVolumeClaim', name: claimName, state: 'missing', error: true
        })
      });
    }
  }

  const named = new Set<string>();
  const ref = (kind: string, name: unknown) => {
    if (name) {
      named.add(`${ kind }/${ name }`);
    }
  };

  for (const c of containers) {
    for (const e of c.envFrom ?? []) {
      ref('ConfigMap', e.configMapRef?.name);
      ref('Secret', e.secretRef?.name);
    }
    for (const e of c.env ?? []) {
      ref('ConfigMap', e.valueFrom?.configMapKeyRef?.name);
      ref('Secret', e.valueFrom?.secretKeyRef?.name);
    }
  }
  for (const v of spec.volumes ?? []) {
    ref('ConfigMap', v.configMap?.name);
    ref('Secret', v.secret?.secretName);
  }
  for (const key of [...named].sort()) {
    const [kind, name] = key.split('/');

    edges.push({
      from: root,
      to:   add({
        key, column: 'storage', kind, name
      })
    });
  }

  return { nodes, edges };
}
