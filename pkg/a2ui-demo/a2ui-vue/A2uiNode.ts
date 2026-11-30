import {
  defineComponent, h, inject, type Component, type PropType, type VNode
} from 'vue';
import type { ComponentNode } from '@a2ui/web_core/resolution';
import { A2UI_REGISTRY } from './catalog';
import { toVueNodeProps } from './node-props';
import { useSignal } from './signals';

function declaredPropNames(component: Component): Set<string> | undefined {
  const props = (component as { props?: string[] | Record<string, unknown> }).props;

  if (!props) {
    return undefined;
  }

  return new Set(Array.isArray(props) ? props : Object.keys(props));
}

function problem(node: ComponentNode, message: string): VNode {
  return h('div', {
    class: 'a2ui-node-problem', role: 'note', 'data-a2ui-id': node.componentId
  }, message);
}

/**
 * Renders one resolved node with the Vue component registered for its catalog
 * entry. Parents must key each `A2uiNode` by `node.id`: the id changes exactly
 * when core replaces the node, so Vue keeps component instances (and focus and
 * in-progress input) for every node that survives an update.
 */
export default defineComponent({
  name: 'A2uiNode',

  props: {
    node: {
      type:     Object as PropType<ComponentNode>,
      required: true,
    },
  },

  setup(props) {
    const registry = inject(A2UI_REGISTRY);
    const resolved = useSignal(() => props.node.props);

    if (!registry) {
      throw new Error('A2uiNode must be rendered inside A2uiSurface');
    }

    return () => {
      const node = props.node;

      if (node.state === 'pending') {
        return null;
      }

      if (node.state === 'unknown-type') {
        return problem(node, `Unknown component type "${ node.type }" (${ node.componentId })`);
      }

      if (node.state === 'cyclic') {
        return problem(node, `Component "${ node.componentId }" references itself`);
      }

      const component = node.impl && registry.get(node.impl);

      if (!component) {
        return problem(node, `No Vue component registered for "${ node.type }" (${ node.componentId })`);
      }

      const { props: values, listeners, aria } = toVueNodeProps(resolved.value ?? {});
      const declared = declaredPropNames(component);
      const passed = declared ? Object.fromEntries(Object.entries(values).filter(([key]) => declared.has(key))) : values;

      return h(component, {
        ...passed,
        ...listeners,
        ...aria,
        'data-a2ui-id': node.componentId,
      });
    };
  },
});
