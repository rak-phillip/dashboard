import { inject, provide, type InjectionKey, type Ref } from 'vue';

export interface QueryRequest {
  /** Deployment, StatefulSet, DaemonSet, Workload (all three), Pod, Service, Ingress, PersistentVolumeClaim, ConfigMap, an extension's kind, or (with relatedKind) a comma-separated list that may include Secret. */
  kind: string;
  /** Omit for every namespace the user can read. */
  namespace?: string;
  /** Equality terms, comma-separated, for example "app=orders". */
  labelSelector?: string;
  onlyUnhealthy?: boolean;
  /** Seconds between runs; at least 10. */
  every?: number;
  /** With relatedName: select what this workload kind uses or is reached through, instead of by label. */
  relatedKind?: string;
  relatedName?: string;
}

/** One flat row of allow-listed fields, so a TableRow template can bind cells with relative paths. */
export type QueryRow = Record<string, string | number | boolean>;

export interface LiveQuery {
  rows: Readonly<Ref<readonly QueryRow[] | undefined>>;
  error: Readonly<Ref<string | undefined>>;
}

/** Called once in a Query's setup; the host runs it with the user's session until the component unmounts. */
export type QueryResolver = (request: QueryRequest) => LiveQuery;

export const QUERY_KEY: InjectionKey<QueryResolver> = Symbol('a2ui-query');

export function provideQuery(resolver: QueryResolver) {
  provide(QUERY_KEY, resolver);
}

export function useQuery(): QueryResolver | undefined {
  return inject(QUERY_KEY, undefined);
}
