import { getCurrentScope, onScopeDispose, ref, shallowRef } from 'vue';
import { WORKLOAD_TYPES, type ClusterGet } from '../live/cluster-tools';
import { buildResourceMap, type ResourceMapGraph } from '../live/resource-map';
import type { ResourceMapResolver } from '../rancher-catalog/live-map';

const NAME = /^[a-z0-9]([-a-z0-9.]{0,251}[a-z0-9])?$/;

/** Reads the workload and its namespace's Services, Ingresses, Pods and PVCs every interval. */
export function createResourceMapResolver(get: ClusterGet, intervalMs = 10_000): ResourceMapResolver {
  return ({ kind, namespace, name }) => {
    const graph = shallowRef<ResourceMapGraph>();
    const error = ref<string>();
    const type = WORKLOAD_TYPES[kind];

    if (!type || !NAME.test(namespace) || !NAME.test(name)) {
      error.value = 'kind must be Deployment, StatefulSet or DaemonSet, with a valid namespace and name';

      return { graph, error };
    }

    async function load() {
      try {
        const [workload, services, ingresses, pods, claims] = await Promise.all([
          get(type, `${ namespace }/${ name }`),
          ...['service', 'networking.k8s.io.ingress', 'pod', 'persistentvolumeclaim'].map(async(t) => (await get(t, namespace)).data ?? []),
        ]);

        graph.value = buildResourceMap({
          workload, services, ingresses, pods, claims
        });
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

    return { graph, error };
  };
}
