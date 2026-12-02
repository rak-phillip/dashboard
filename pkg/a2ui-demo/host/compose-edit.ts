import { WORKLOAD_TYPES } from '../live/cluster-tools';
import type { SavedView, ViewPins } from './saved-views';
import type { ViewContext } from './view-context';

export const COMPOSE_ROUTE = 'c-cluster-explorer-a2ui-compose';

/**
 * The Compose location ("<location>:<kind>") a view was composed for, from its placement, or
 * undefined for a placement Compose doesn't build, such as a view pinned to one resource.
 */
export function composeLocationOf(pins: ViewPins | undefined): string | undefined {
  const kindOf = (type: string) => Object.keys(WORKLOAD_TYPES).find((k) => WORKLOAD_TYPES[k] === type);

  if (pins?.clusterDashboard) {
    return 'clusterDashboard:Cluster';
  }
  if (pins?.panel?.list === 'workload') {
    return 'workloadsPanel:Workload';
  }
  const card = pins?.card ? kindOf(pins.card.type) : undefined;

  if (card) {
    return `workloadCard:${ card }`;
  }
  const template = pins?.template ? kindOf(pins.template.type) : undefined;

  return template ? `workloadTab:${ template }` : undefined;
}

/** Opens a draft in Compose, previewed on the resource it was shown for when there is one. */
export function composeEditRoute(view: SavedView, cluster: string, context?: ViewContext) {
  if (!view.draft || !composeLocationOf(view.pins)) {
    return undefined;
  }
  const sample = context?.name && context.namespace ? `${ context.namespace }/${ context.name }` : undefined;

  return {
    name:   COMPOSE_ROUTE,
    params: { cluster },
    query:  { draft: view.id, ...(sample ? { sample } : {}) },
  };
}
