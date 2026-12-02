import type { Store } from 'vuex';
import type { ClusterGet, ClusterLogs, ClusterNodeStats } from '../live/cluster-tools';
import type { ClusterPatch } from '../live/apply-patch';
import type { ClusterPost } from '../live/apply-create';

export interface ClusterClient {
  get: ClusterGet;
  patch: ClusterPatch;
  post: ClusterPost;
  logs: ClusterLogs;
  /** Pod metrics for a namespace, fresh from metrics.k8s.io; Steve's cache never refreshes them (gap log P24). */
  podMetrics: (namespace: string) => Promise<Record<string, any>[]>;
  nodeStats: ClusterNodeStats;
  /** Deletes one resource; used only for saved views the user removes. */
  delete: (type: string, path: string) => Promise<unknown>;
}

/**
 * Requests to the current cluster with the user's own Dashboard session. Nothing here is
 * exposed to a model: reads feed redacted tools, and writes only follow a confirmed review.
 */
export function createClusterClient(store: Store<any>): ClusterClient {
  const base = (type: string) => String(store.getters['cluster/urlFor'](type)).split('?')[0];

  return {
    get: (type, path) => store.dispatch('cluster/request', { url: path ? `${ base(type) }/${ path }` : base(type) }),

    patch: (type, path, operations) => store.dispatch('cluster/request', {
      url:     `${ base(type) }/${ path }`,
      method:  'patch',
      headers: { 'content-type': 'application/json-patch+json' },
      data:    operations,
    }),

    post: (type, manifest, { dryRun }) => store.dispatch('cluster/request', {
      url:    dryRun ? `${ base(type) }?dryRun=All` : base(type),
      method: 'post',
      data:   manifest,
    }),

    delete: (type, path) => store.dispatch('cluster/request', { url: `${ base(type) }/${ path }`, method: 'delete' }),

    // Through the Kubernetes API proxy: the metrics API has no watch, so Steve keeps its first list.
    podMetrics: async(ns) => {
      const res = await store.dispatch('cluster/request', { url: `/k8s/clusters/${ store.getters['clusterId'] }/apis/metrics.k8s.io/v1beta1/namespaces/${ encodeURIComponent(ns) }/pods` });

      return res?.items ?? res?.data?.items ?? [];
    },

    // The kubelet summary (node and volume usage); needs nodes/proxy, which admins have.
    nodeStats: (node) => store.dispatch('cluster/request', { url: `/k8s/clusters/${ store.getters['clusterId'] }/api/v1/nodes/${ encodeURIComponent(node) }/proxy/stats/summary` }),

    // Container log tail as text through the Kubernetes API proxy.
    logs: async(ns, pod, { container, previous, tailLines }) => {
      const query = new URLSearchParams({ tailLines: String(tailLines), previous: String(previous) });

      if (container) {
        query.set('container', container);
      }
      try {
        const res = await store.dispatch('cluster/request', {
          url:          `/k8s/clusters/${ store.getters['clusterId'] }/api/v1/namespaces/${ ns }/pods/${ pod }/log?${ query }`,
          responseType: 'text',
        });

        return String(res?.data ?? '');
      } catch (e) {
        // With responseType text the store wraps the Kubernetes Status JSON as a string in `data`.
        const failure = e as { data?: unknown; _status?: number; _statusText?: string };
        let message: string | undefined;

        try {
          message = typeof failure?.data === 'string' ? JSON.parse(failure.data)?.message : undefined;
        } catch {
          message = typeof failure?.data === 'string' ? failure.data.slice(0, 300) : undefined;
        }

        throw new Error(message ?? `${ failure?._status ?? '' } ${ failure?._statusText ?? 'log request failed' }`.trim());
      }
    },
  };
}
