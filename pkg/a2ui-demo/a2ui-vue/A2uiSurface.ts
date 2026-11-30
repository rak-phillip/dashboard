import {
  defineComponent, h, onBeforeUnmount, onMounted, provide, ref, shallowRef, watch, type PropType
} from 'vue';
import { NodeResolver } from '@a2ui/web_core/resolution';
import type { SurfaceModel } from '@a2ui/web_core/state';
import type { ComponentApi } from '@a2ui/web_core/catalog';
import { A2UI_REGISTRY, createRegistry, type VueCatalog } from './catalog';
import { useSignal } from './signals';
import A2uiNode from './A2uiNode';

/**
 * Renders one A2UI surface. Owns the surface's `NodeResolver` and disposes it
 * when the surface changes or the component unmounts.
 *
 * When an agent update moves or removes the element that had focus, focus is
 * restored: to the same element if it is still in the page, otherwise to the
 * surface itself. Nothing is restored once the user has moved focus or pointed
 * elsewhere.
 *
 * `catalogs` is read once at setup.
 */
export default defineComponent({
  name: 'A2uiSurface',

  props: {
    surface: {
      type:     Object as PropType<SurfaceModel<ComponentApi>>,
      required: true,
    },
    catalogs: {
      type:     Array as PropType<readonly VueCatalog[]>,
      required: true,
    },
  },

  setup(props) {
    provide(A2UI_REGISTRY, createRegistry(props.catalogs));

    const resolver = shallowRef<NodeResolver>();

    watch(() => props.surface, (surface, _previous, onCleanup) => {
      const current = new NodeResolver(surface);

      resolver.value = current;
      onCleanup(() => current.dispose());
    }, { immediate: true });

    const root = useSignal(() => resolver.value?.rootNode);
    const element = ref<HTMLElement>();
    let lastFocused: Element | undefined;
    let observer: MutationObserver | undefined;

    // Same test as RcModalDialog's focus parking.
    const canHoldFocus = (el: Element): el is HTMLElement => el instanceof HTMLElement && el.isConnected && !el.matches(':disabled') && !el.closest('[inert], [hidden]');

    const rememberFocus = (event: FocusEvent) => {
      const target = event.target instanceof Element ? event.target : undefined;

      lastFocused = target && element.value?.contains(target) ? target : undefined;
    };
    const forgetOnPointer = (event: PointerEvent) => {
      if (lastFocused && !(event.target instanceof Node && lastFocused.contains(event.target))) {
        lastFocused = undefined;
      }
    };

    onMounted(() => {
      document.addEventListener('focusin', rememberFocus);
      document.addEventListener('pointerdown', forgetOnPointer, true);
      observer = new MutationObserver(() => {
        const active = document.activeElement;
        const lost = !active || active === document.body;

        if (!lastFocused || !(lost || (active === lastFocused && !canHoldFocus(lastFocused)))) {
          return;
        }

        if (canHoldFocus(lastFocused)) {
          lastFocused.focus({ preventScroll: true });
        } else {
          // Removed, disabled or hidden: the surface holds focus instead.
          lastFocused = undefined;
          element.value?.focus({ preventScroll: true });
        }
      });
      if (element.value) {
        observer.observe(element.value, {
          childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'hidden', 'inert']
        });
      }
    });

    onBeforeUnmount(() => {
      document.removeEventListener('focusin', rememberFocus);
      document.removeEventListener('pointerdown', forgetOnPointer, true);
      observer?.disconnect();
    });

    return () => h('div', {
      ref: element, class: 'a2ui-surface', tabindex: -1, 'data-surface-id': props.surface.id
    }, [
      root.value ? h(A2uiNode, { key: root.value.id, node: root.value }) : null,
    ]);
  },
});
