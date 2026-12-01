import { inject, provide, type InjectionKey, type Ref } from 'vue';

export interface ResourceListQuery {
  kind: string;
  /** Omit for a cluster-wide list. */
  namespace?: string;
  /** Equality terms only, for example "app=checkout,tier=web". */
  labelSelector?: string;
  /** Keep only resources that are not ready/healthy. */
  onlyUnhealthy?: boolean;
}

export interface ResourceListItem {
  kind: string;
  namespace: string;
  name: string;
}

export interface LiveResourceList {
  items: Readonly<Ref<readonly ResourceListItem[] | undefined>>;
  error: Readonly<Ref<string | undefined>>;
}

/**
 * Called once in a ResourceList's setup; the host keeps the returned list current (and stops
 * when the component unmounts). Store-free like live status (live-resource.ts), so the
 * component works in any host that provides it.
 */
export type ResourceListResolver = (query: ResourceListQuery) => LiveResourceList;

export const RESOURCE_LIST_KEY: InjectionKey<ResourceListResolver> = Symbol('a2ui-resource-list');

export function provideResourceList(resolver: ResourceListResolver) {
  provide(RESOURCE_LIST_KEY, resolver);
}

export function useResourceList(): ResourceListResolver | undefined {
  return inject(RESOURCE_LIST_KEY, undefined);
}
