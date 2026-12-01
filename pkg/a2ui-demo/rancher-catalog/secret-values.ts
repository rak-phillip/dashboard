import { inject, provide, reactive, type InjectionKey } from 'vue';

/**
 * Values typed into SecretFields, kept in the browser by the host page. A SecretField writes here
 * instead of to the A2UI data model, so a secret never appears in an action context, a data
 * model the agent can read, or the relay's request log. The host reads the values when it builds
 * a Secret and clears them afterwards.
 */
export interface SecretValues {
  set(name: string, value: string): void;
  has(name: string): boolean;
  /** A snapshot by setting name, for building a Secret. */
  snapshot(): Record<string, string>;
  clear(): void;
}

export const SECRET_VALUES_KEY: InjectionKey<SecretValues> = Symbol('a2ui-secret-values');

export function createSecretValues(): SecretValues {
  const values = reactive(new Map<string, string>());

  return {
    set:      (name, value) => (value ? values.set(name, value) : values.delete(name)),
    has:      (name) => values.has(name),
    snapshot: () => Object.fromEntries(values),
    clear:    () => values.clear(),
  };
}

export function provideSecretValues(secretValues: SecretValues) {
  provide(SECRET_VALUES_KEY, secretValues);
}

export function useSecretValues(): SecretValues | undefined {
  return inject(SECRET_VALUES_KEY, undefined);
}
