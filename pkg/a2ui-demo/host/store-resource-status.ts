import { reactive } from 'vue';
import type { Store } from 'vuex';
import { WORKLOAD_TYPES, POD } from '@shell/config/types';
import type { LiveResourceResolver, LiveResourceStatus, ResourceRef } from '../rancher-catalog/live-resource';
import { dataSourceFor } from './extensions';

const TYPES: Record<string, string> = {
  Deployment:  WORKLOAD_TYPES.DEPLOYMENT,
  StatefulSet: WORKLOAD_TYPES.STATEFUL_SET,
  DaemonSet:   WORKLOAD_TYPES.DAEMON_SET,
  Pod:         POD,
};

function counts(kind: string, resource: any): { ready: number; desired: number } {
  if (kind === 'Pod') {
    const statuses: any[] = resource.status?.containerStatuses || [];

    return {
      ready:   statuses.filter((s) => s.ready).length,
      desired: (resource.spec?.containers || statuses).length
    };
  }
  if (kind === 'DaemonSet') {
    return {
      ready:   resource.status?.numberReady ?? 0,
      desired: resource.status?.desiredNumberScheduled ?? 0
    };
  }

  return {
    ready:   resource.status?.readyReplicas ?? 0,
    desired: resource.spec?.replicas ?? 0
  };
}

/**
 * Live status for agent-rendered ResourceSummary components, read from the current cluster's
 * Steve store. The first time a resource is asked for, `cluster/find` loads it and keeps it
 * watched, so later reads follow rollouts. A resource that was found and is gone again
 * (an old pod after a rollout, or a 404) is reported as missing.
 */
export function createStoreResourceResolver(store: Store<any>): LiveResourceResolver {
  const requested = new Set<string>();
  const gone = reactive(new Set<string>());
  const found = new Set<string>();

  return (ref: ResourceRef): LiveResourceStatus | undefined => {
    // Core kinds first; an extension's data source covers the kinds it registers.
    const source = TYPES[ref.kind] ? undefined : dataSourceFor(ref.kind);
    const type = TYPES[ref.kind] ?? source?.type;

    if (!type || !store.getters['cluster/schemaFor']?.(type)) {
      return undefined;
    }

    const id = `${ ref.namespace }/${ ref.name }`;
    const key = `${ type }/${ id }`;
    const resource = store.getters['cluster/byId'](type, id);

    if (!requested.has(key)) {
      requested.add(key);
      // Called while a component computes its render state; load outside that.
      queueMicrotask(() => {
        store.dispatch('cluster/find', {
          type,
          id
        }).catch(() => gone.add(key));
      });
    }

    if (resource) {
      found.add(key);

      return source ? source.status(resource) : {
        ...counts(ref.kind, resource),
        stateLabel: resource.stateDisplay,
        stateColor: resource.stateBackground,
      };
    }

    return found.has(key) || gone.has(key) ? {
      ready:   0,
      desired: 0,
      missing: true
    } : undefined;
  };
}
