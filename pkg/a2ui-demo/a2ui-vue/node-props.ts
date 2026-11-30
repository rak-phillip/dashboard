import {
  isComponentNode, isWritable, ResolvedBinding, type ComponentNode, type NodeProps
} from '@a2ui/web_core/resolution';

export interface VueNodeProps {
  /** Values for the catalog component's declared props. */
  props: Record<string, unknown>;
  /** `onUpdate:<prop>` handlers for two-way bound props. */
  listeners: Record<string, (value: unknown) => void>;
  /** ARIA attributes from the component's `@accessibility` envelope. */
  aria: Record<string, string>;
}

const ARIA_ATTRIBUTES: Record<string, string> = {
  label:       'aria-label',
  description: 'aria-description',
  live:        'aria-live',
  hidden:      'aria-hidden',
};

function unwrap(value: unknown): unknown {
  return value instanceof ResolvedBinding ? value.value : value;
}

/**
 * Unwraps bindings nested in arrays and plain objects, such as `Tabs.tabs[].title`
 * or `ChoicePicker.options[].label`. Child nodes, functions and other class
 * instances are left as they are.
 */
function unwrapDeep(value: unknown): unknown {
  if (value instanceof ResolvedBinding) {
    return unwrapDeep(value.value);
  }
  if (Array.isArray(value)) {
    return value.map(unwrapDeep);
  }
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, unwrapDeep(item)]));
  }

  return value;
}

/**
 * Converts a node's resolved props into what a Vue catalog component receives:
 *
 * - bindings become plain values, also when nested in arrays or objects;
 *   top-level writable bindings also get an
 *   `onUpdate:<prop>` handler, so components can emit `update:<prop>`
 * - actions stay functions; components call them synchronously in the event
 *   handler so user-activation-gated functions keep working
 * - child nodes stay `ComponentNode`s for the component to render with
 *   `A2uiNode`
 * - accessibility is mapped here, once, to ARIA attributes
 */
export function toVueNodeProps(resolved: NodeProps): VueNodeProps {
  const out: VueNodeProps = {
    props: {}, listeners: {}, aria: {}
  };

  for (const [key, value] of Object.entries(resolved)) {
    if (key === '@accessibility') {
      continue;
    }

    if (key === 'accessibility') {
      for (const [field, binding] of Object.entries((value ?? {}) as Record<string, unknown>)) {
        const attribute = ARIA_ATTRIBUTES[field];
        const resolvedValue = unwrap(binding);

        if (attribute && resolvedValue !== undefined && resolvedValue !== null && resolvedValue !== false) {
          out.aria[attribute] = String(resolvedValue);
        }
      }
      continue;
    }

    if (value instanceof ResolvedBinding) {
      out.props[key] = unwrapDeep(value.value);

      if (isWritable(value)) {
        out.listeners[`onUpdate:${ key }`] = value.set as (value: unknown) => void;
      }
      continue;
    }

    out.props[key] = unwrapDeep(value);
  }

  return out;
}

/** Normalizes a `child` or `children` prop to the live child nodes it holds. */
export function childNodes(value: unknown): ComponentNode[] {
  const list = Array.isArray(value) ? value : [value];

  return list.filter(isComponentNode);
}
