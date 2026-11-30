import {
  defineComponent, h, provide, shallowRef, watch, type PropType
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

    return () => h('div', { class: 'a2ui-surface', 'data-surface-id': props.surface.id }, [
      root.value ? h(A2uiNode, { key: root.value.id, node: root.value }) : null,
    ]);
  },
});
