import { getCurrentScope, onScopeDispose, ref, shallowRef } from 'vue';
import { matchesSelector, RESOURCE_TYPES, type ClusterGet } from '../live/cluster-tools';
import type { ResourceListItem, ResourceListResolver } from '../rancher-catalog/live-list';

const SELECTOR_TERM = /^([A-Za-z0-9][-A-Za-z0-9_./]{0,252})=([-A-Za-z0-9_.]{0,63})$/;
const LISTABLE_TYPES: Record<string, string> = { ...RESOURCE_TYPES, Pod: 'pod' };

/**
 * Lists resources for ResourceList with the user's session and refreshes them while the
 * component is mounted. Steve ignores `labelSelector` (gap log P9), so the query uses
 * `filter=metadata.labels[<key>]=<value>` (bracket notation for dotted keys) and the match is
 * checked again in the browser. Only the read-only kinds in LISTABLE_TYPES can be listed, never Secrets.
 */
export function createResourceListResolver(get: ClusterGet, intervalMs = 10_000): ResourceListResolver {
  return ({ kind, namespace, labelSelector }) => {
    const items = shallowRef<ResourceListItem[]>();
    const error = ref<string>();
    const type = LISTABLE_TYPES[kind];
    const terms = (labelSelector ?? '').split(',').map((term) => term.trim()).filter(Boolean);
    const parsed = terms.map((term) => term.match(SELECTOR_TERM));

    if (!type || !namespace || parsed.some((match) => !match)) {
      error.value = !type ? `unsupported kind ${ kind }` : `invalid label selector "${ labelSelector }"`;

      return { items, error };
    }

    const query = parsed.map((match) => `filter=${ encodeURIComponent(`metadata.labels[${ match?.[1] }]=${ match?.[2] }`) }`).join('&');
    const path = `${ encodeURIComponent(namespace) }${ query ? `?${ query }` : '' }`;

    async function load() {
      try {
        const res = await get(type, path);
        const found: Record<string, any>[] = res?.data ?? [];

        items.value = found
          .filter((r) => r?.metadata?.namespace === namespace && (!terms.length || matchesSelector(r.metadata?.labels, terms.join(','))))
          .map((r) => ({
            kind, namespace, name: String(r.metadata.name)
          }))
          .sort((a, b) => a.name.localeCompare(b.name));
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
