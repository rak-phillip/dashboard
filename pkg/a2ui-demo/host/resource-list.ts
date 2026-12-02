import { getCurrentScope, onScopeDispose, ref, shallowRef } from 'vue';
import {
  matchesSelector, RESOURCE_TYPES, trimWorkloadSummary, WORKLOAD_TYPES, type ClusterGet
} from '../live/cluster-tools';
import type { ResourceListItem, ResourceListResolver } from '../rancher-catalog/live-list';
import { dataSourceFor } from './extensions';

const SELECTOR_TERM = /^([A-Za-z0-9][-A-Za-z0-9_./]{0,252})=([-A-Za-z0-9_.]{0,63})$/;
const LISTABLE_TYPES: Record<string, string> = { ...RESOURCE_TYPES, Pod: 'pod' };

// Core kinds, or a kind an extension registered a data source for.
export const listableType = (kind: string) => LISTABLE_TYPES[kind] ?? dataSourceFor(kind)?.type;

export function isUnhealthy(resource: Record<string, any>, kind: string): boolean {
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

export interface ListSpec {
  kind: string;
  namespace?: string;
  labelSelector?: string;
}

/**
 * Lists the resources a ResourceList shows, unfiltered by health. Steve ignores `labelSelector`
 * (gap log P9), so the query uses `filter=metadata.labels[<key>]=<value>` (bracket notation for
 * dotted keys) and the match is checked again in the browser. Throws for an unsupported kind or
 * an invalid selector.
 */
/** Why a ResourceList query can't be run, checked before any request; undefined when it can. */
export function listSpecProblem({ kind, labelSelector }: ListSpec): string | undefined {
  if (kind !== 'Workload' && !listableType(kind)) {
    return `unsupported kind ${ kind }`;
  }
  const terms = (labelSelector ?? '').split(',').map((term) => term.trim()).filter(Boolean);

  return terms.some((term) => !SELECTOR_TERM.test(term)) ? `invalid label selector "${ labelSelector }"` : undefined;
}

export async function listResources(get: ClusterGet, { kind, namespace, labelSelector }: ListSpec): Promise<{ kind: string; resource: Record<string, any> }[]> {
  const listed = listableType(kind);
  const targets: [string, string][] = kind === 'Workload' ? Object.entries(WORKLOAD_TYPES) : (listed ? [[kind, listed]] : []);
  const problem = listSpecProblem({ kind, labelSelector });

  if (problem) {
    throw new Error(problem);
  }

  const path = listPath(namespace, labelSelector);
  const fetched = await Promise.all(targets.map(async([targetKind, type]) => {
    const found: Record<string, any>[] = (await get(type, path))?.data ?? [];

    return found.filter((r) => listMatches(r, namespace, labelSelector)).map((resource) => ({ kind: targetKind, resource }));
  }));

  return fetched.flat();
}

// Steve ignores labelSelector (gap log P9): filter on the server by label, then check again here.
function listPath(namespace: string | undefined, labelSelector: string | undefined): string {
  const terms = (labelSelector ?? '').split(',').map((term) => term.trim()).filter(Boolean);
  const query = terms.map((term) => term.match(SELECTOR_TERM)).map((match) => `filter=${ encodeURIComponent(`metadata.labels[${ match?.[1] }]=${ match?.[2] }`) }`).join('&');

  return `${ namespace ? encodeURIComponent(namespace) : '' }${ query ? `?${ query }` : '' }`;
}

function listMatches(resource: Record<string, any>, namespace: string | undefined, labelSelector: string | undefined): boolean {
  const terms = (labelSelector ?? '').split(',').map((term) => term.trim()).filter(Boolean);

  return (!namespace || resource?.metadata?.namespace === namespace) && (!terms.length || matchesSelector(resource.metadata?.labels, terms.join(',')));
}

/** One Steve type in a namespace (or all), filtered by equality label terms; for kinds only a Query lists. */
export async function listType(get: ClusterGet, type: string, namespace: string | undefined, labelSelector: string | undefined): Promise<Record<string, any>[]> {
  const found: Record<string, any>[] = (await get(type, listPath(namespace, labelSelector)))?.data ?? [];

  return found.filter((r) => listMatches(r, namespace, labelSelector));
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
    const error = ref<string | undefined>(listSpecProblem({ kind, labelSelector }));

    if (error.value) {
      return { items, error };
    }

    async function load() {
      try {
        const listed = await listResources(get, {
          kind, namespace, labelSelector
        });

        items.value = listed
          .filter(({ kind: itemKind, resource }) => !onlyUnhealthy || isUnhealthy(resource, itemKind))
          .map(({ kind: itemKind, resource }) => ({
            kind:      itemKind,
            namespace: String(resource.metadata?.namespace ?? namespace ?? ''),
            name:      String(resource.metadata?.name ?? ''),
          }))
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
