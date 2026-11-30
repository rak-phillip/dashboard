import { inject, provide, type InjectionKey } from 'vue';

export interface ResourceRef {
  kind: string;
  namespace: string;
  name: string;
}

export interface LiveResourceStatus {
  ready: number;
  desired: number;
  /** Optional Dashboard-aligned state wording (for example "Active" or "Updating"). */
  stateLabel?: string;
  stateColor?: string;
  /** True when the resource was removed or replaced (for example an old pod after rollout). */
  missing?: boolean;
}

export type LiveResourceResolver = (ref: ResourceRef) => LiveResourceStatus | undefined;

export const LIVE_RESOURCE_KEY: InjectionKey<LiveResourceResolver> = Symbol('a2ui-live-resource');

/**
 * Store-free provider hook so host apps (Dashboard) can supply live cluster
 * status to catalog components like ResourceSummary without coupling the
 * component itself to Vuex or Steve.
 */
export function provideLiveResourceStatus(resolver: LiveResourceResolver) {
  provide(LIVE_RESOURCE_KEY, resolver);
}

export function useLiveResourceStatus(): LiveResourceResolver | undefined {
  return inject(LIVE_RESOURCE_KEY, undefined);
}

export function resourceRefKey(ref: ResourceRef): string {
  return `${ ref.kind }/${ ref.namespace }/${ ref.name }`;
}
