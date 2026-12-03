import type { Store } from 'vuex';
import { NAME as EXPLORER } from '@shell/config/product/explorer';
import { CLUSTER_VIEWS_NAMESPACE, type SavedView, type SavedViews } from './saved-views';

export const A2UI_NAV_GROUP = `${ EXPLORER }-a2ui-demo`;
export const SAVED_VIEW_ROUTE = 'c-cluster-explorer-a2ui-view';
const NAV_PREFIX = 'a2ui-saved-view:';

/**
 * Syncs saved views into Explorer's side navigation as dynamic sub-items under A2UI Demo.
 *
 * Dashboard's extendProduct API is static at load time and type-map has no removeVirtualType
 * mutation (logged in gap-log.md), so removals prune our own prefixed entries from type-map state
 * while additions go through the normal type-map/virtualType and type-map/basicType mutations.
 */
export function syncSavedViewsNav(store: Store<any>, listed: readonly SavedView[], namespace?: string) {
  const typeMap = store.state?.['type-map'];

  if (!typeMap) {
    return;
  }

  // A template or card needs a resource to render for, so it lives on resource pages, never in the nav.
  // A draft is private to its author's browser, so it isn't a shared nav entry either.
  const views = listed.filter((v) => !v.pins?.template && !v.pins?.card && !v.draft);
  const desired = new Set(views.map((v) => `${ NAV_PREFIX }${ v.namespace }/${ v.id }`));
  // Only entries from the namespace just listed can be stale; other namespaces' views stay.
  const prunable = (name: string) => name.startsWith(namespace ? `${ NAV_PREFIX }${ namespace }/` : NAV_PREFIX) && !desired.has(name);

  const virtuals: { name?: string }[] | undefined = typeMap.virtualTypes?.[EXPLORER];

  if (Array.isArray(virtuals)) {
    for (let i = virtuals.length - 1; i >= 0; i--) {
      const name = virtuals[i]?.name;

      if (typeof name === 'string' && prunable(name)) {
        virtuals.splice(i, 1);
      }
    }
  }

  const basics: Record<string, string> | undefined = typeMap.basicTypes?.[EXPLORER];

  if (basics) {
    for (const key of Object.keys(basics)) {
      if (prunable(key)) {
        delete basics[key];
      }
    }
  }

  views.forEach((view, index) => {
    const name = `${ NAV_PREFIX }${ view.namespace }/${ view.id }`;

    store.commit('type-map/virtualType', {
      product: EXPLORER,
      obj:     {
        name,
        label:  view.title,
        group:  A2UI_NAV_GROUP,
        weight: Math.max(1, 90 - index),
        exact:  true,
        route:  {
          name:   SAVED_VIEW_ROUTE,
          params: {
            product:   EXPLORER,
            namespace: view.namespace,
            viewId:    view.id,
          },
        },
      },
    });
    store.commit('type-map/basicType', {
      product: EXPLORER,
      group:   A2UI_NAV_GROUP,
      types:   [name],
    });
  });
}

/** Fetches saved views for a namespace and updates the side navigation; ignores errors quietly. */
export async function refreshSavedViewsNav(store: Store<any>, views: SavedViews, namespace: string) {
  const ns = namespace.trim();

  if (!ns) {
    return;
  }
  try {
    syncSavedViewsNav(store, await views.list(ns), ns);
  } catch {
    // Side-nav sync is best-effort; the Views page itself surfaces list errors.
  }
}

/** The namespaces whose saved views the side navigation lists: the demo's, and where Compose saves. */
export const NAV_NAMESPACES = ['a2ui-demo', CLUSTER_VIEWS_NAMESPACE];

/**
 * Keeps the side navigation's saved views in step with the current cluster, whichever page Dashboard
 * opened on. Another cluster's entries are dropped first. Returns a function that stops it.
 */
export function startSavedViewsNav(store: Store<any>, viewsFor: () => SavedViews): () => void {
  return store.watch(
    (_state: unknown, getters: any) => (getters['clusterReady'] ? getters['currentCluster']?.id : undefined),
    (cluster?: string) => {
      syncSavedViewsNav(store, []);
      if (cluster) {
        const views = viewsFor();

        NAV_NAMESPACES.forEach((ns) => refreshSavedViewsNav(store, views, ns));
      }
    },
    { immediate: true }
  );
}
