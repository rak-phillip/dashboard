import { inject, provide, type InjectionKey, type Ref } from 'vue';

export type UsageMetric = 'cpu' | 'memory';

export interface UsageQuery {
  kind: string;
  namespace: string;
  name: string;
  metric: UsageMetric;
}

/** One reading: when metrics-server measured it, and the total across the resource's pods (cores or bytes). */
export interface UsageSample {
  time: number;
  value: number;
}

export interface LiveUsage {
  /** Oldest first, collected since the component mounted; metrics-server keeps no history. */
  samples: Readonly<Ref<readonly UsageSample[]>>;
  /** Totals across the pods measured, from their containers' requests and limits. */
  request: Readonly<Ref<number | undefined>>;
  limit: Readonly<Ref<number | undefined>>;
  pods: Readonly<Ref<number>>;
  error: Readonly<Ref<string | undefined>>;
}

/**
 * Called once in a UsageSparkline's setup; the host samples metrics.k8s.io with the user's session
 * and stops when the component unmounts. The model never supplies the numbers.
 */
export type UsageResolver = (query: UsageQuery) => LiveUsage;

export const USAGE_KEY: InjectionKey<UsageResolver> = Symbol('a2ui-usage');

export function provideUsage(resolver: UsageResolver) {
  provide(USAGE_KEY, resolver);
}

export function useUsage(): UsageResolver | undefined {
  return inject(USAGE_KEY, undefined);
}
