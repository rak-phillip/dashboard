import { inject, provide, type InjectionKey, type Ref } from 'vue';
import type { ResourceMapGraph } from '../live/resource-map';

export interface ResourceMapQuery {
  kind: string;
  namespace: string;
  name: string;
}

export interface LiveResourceMap {
  graph: Readonly<Ref<ResourceMapGraph | undefined>>;
  error: Readonly<Ref<string | undefined>>;
}

/** Called once in a ResourceMap's setup; the host reads the namespace and keeps the graph current. */
export type ResourceMapResolver = (query: ResourceMapQuery) => LiveResourceMap;

export const RESOURCE_MAP_KEY: InjectionKey<ResourceMapResolver> = Symbol('a2ui-resource-map');

export function provideResourceMap(resolver: ResourceMapResolver) {
  provide(RESOURCE_MAP_KEY, resolver);
}

export function useResourceMap(): ResourceMapResolver | undefined {
  return inject(RESOURCE_MAP_KEY, undefined);
}
