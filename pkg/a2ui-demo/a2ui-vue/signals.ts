import {
  shallowRef, watch, toValue, type MaybeRefOrGetter, type ShallowRef
} from 'vue';
import { effect, getValue, type Signal } from '@a2ui/web_core/reactivity';

/**
 * Mirrors an A2UI core signal into a Vue shallow ref for the lifetime of the
 * current effect scope (usually a component's setup).
 *
 * The source may change (for example a node prop replaced in place); the
 * previous subscription is disposed before the new one starts.
 */
export function useSignal<T>(source: MaybeRefOrGetter<Signal<T> | undefined>): Readonly<ShallowRef<T | undefined>> {
  const out = shallowRef<T>();

  watch(() => toValue(source), (signal, _previous, onCleanup) => {
    if (!signal) {
      out.value = undefined;

      return;
    }

    onCleanup(effect(() => {
      out.value = getValue(signal);
    }));
  }, { immediate: true });

  return out;
}
