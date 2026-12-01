import { getCurrentScope, onScopeDispose, ref, shallowRef } from 'vue';
import {
  matchesSelector, RESOURCE_TYPES, trimWorkloadSummary, WORKLOAD_TYPES, type ClusterGet
} from '../live/cluster-tools';
import type { ResourceListItem, ResourceListResolver } from '../rancher-catalog/live-list';
import { dataSourceFor } from './extensions';

const SELECTOR_TERM = /^([A-Za-z0-9][-A-Za-z0-9_./]{0,252})=([-A-Za-z0-9_.]{0,63})$/;
const LISTABLE_TYPES: Record<string, string> = { ...RESOURCE_TYPES, Pod: 'pod' };

// Core kinds, or a kind an extension registered a data source for.
const listableType = (kind: string) => LISTABLE_TYPES[kind] ?? dataSourceFor(kind)?.type;

function isUnhealthy(resource: Record<string, any>, kind: string): boolean {
  if (kind in WORKLOAD_TYPES) {
    return !trimWorkloadSummary(resource, kind).healthy;
  }
  const source = dataSourceFor(kind);

  if (source) {
    const status = source.status(resource);

    return !!status.missing || status.ready < status.desired;
  }
  if (kind === 'Pod') {
    const phase = resource.status?.phase;
    const statuses: { ready?: boolean }[] = resource.status?.containerStatuses ?? [];

    return phase !== 'Succeeded' && (phase !== 'Running' || !statuses.length || statuses.some((s) => !s.ready));
  }

  return false;
}

/**
 * Lists resources for ResourceList with the user's session and refreshes them while the
 * component is mounted. Steve ignores `labelSelector` (gap log P9), so the query uses
 * `filter=metadata.labels[<key>]=<value>` (bracket notation for dotted keys) and the match is
 * checked again in the browser. Only the read-only kinds in LISTABLE_TYPES (plus "Workload")
 * can be listed, never Secrets.
 */
export function createResourceListResolver(get: ClusterGet, intervalMs = 10_000): ResourceListResolver {
  return ({
    kind, namespace, labelSelector, onlyUnhealthy
  }) => {
    const items = shallowRef<ResourceListItem[]>();
    const error = ref<string>();
    const listed = listableType(kind);
    const targets: [string, string][] = kind === 'Workload' ? Object.entries(WORKLOAD_TYPES) : (listed ? [[kind, listed]] : []);
    const terms = (labelSelector ?? '').split(',').map((term) => term.trim()).filter(Boolean);
    const parsed = terms.map((term) => term.match(SELECTOR_TERM));

    if (!targets.length || parsed.some((match) => !match)) {
      error.value = !targets.length ? `unsupported kind ${ kind }` : `invalid label selector "${ labelSelector }"`;

      return { items, error };
    }

    const query = parsed.map((match) => `filter=${ encodeURIComponent(`metadata.labels[${ match?.[1] }]=${ match?.[2] }`) }`).join('&');
    const nsPrefix = namespace ? encodeURIComponent(namespace) : '';
    const path = `${ nsPrefix }${ query ? `?${ query }` : '' }`;

    async function load() {
      try {
        const fetched = await Promise.all(
          targets.map(async([targetKind, type]) => {
            const res = await get(type, path);
            const found: Record<string, any>[] = res?.data ?? [];

            return found
              .filter((r) => (!namespace || r?.metadata?.namespace === namespace) &&
                (!terms.length || matchesSelector(r.metadata?.labels, terms.join(','))) &&
                (!onlyUnhealthy || isUnhealthy(r, targetKind)))
              .map((r) => ({
                kind:      targetKind,
                namespace: String(r.metadata?.namespace ?? namespace ?? ''),
                name:      String(r.metadata?.name ?? ''),
              }));
          })
        );

        items.value = fetched
          .flat()
          .sort((a, b) => a.namespace.localeCompare(b.namespace) || a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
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

    return { items, error };
  };
}
