import type { Component, InjectionKey } from 'vue';
import type { Catalog, ComponentApi, FunctionApi } from '@a2ui/web_core/catalog';

/**
 * An A2UI catalog paired with the Vue components that render its component
 * types. The catalog may be schema-only (from `Catalog.fromJson`); functions
 * are only needed when its components call them.
 *
 * Several Vue catalogs can share one A2UI catalog, which is how a design
 * system renders the Basic Catalog with its own components.
 */
export interface VueCatalog {
  readonly catalog: Catalog<ComponentApi, FunctionApi>;
  /** Vue component per catalog component name. */
  readonly components: Readonly<Record<string, Component>>;
}

/** Vue component lookup keyed by the resolved node's catalog entry. */
export type VueComponentRegistry = ReadonlyMap<ComponentApi, Component>;

export const A2UI_REGISTRY: InjectionKey<VueComponentRegistry> = Symbol('a2ui-registry');

/**
 * Pairs a catalog with Vue components. Names that the catalog does not define
 * throw, because a typo would otherwise only show up as an unrendered node.
 */
export function defineVueCatalog(
  catalog: Catalog<ComponentApi, FunctionApi>,
  components: Record<string, Component>
): VueCatalog {
  const unknown = Object.keys(components).filter((name) => !catalog.components.has(name));

  if (unknown.length) {
    throw new Error(`Catalog ${ catalog.id } has no component named ${ unknown.join(', ') }`);
  }

  return { catalog, components };
}

/**
 * Builds the node lookup. Nodes carry their catalog entry (`node.impl`), so
 * keying by entry rather than by name keeps same-named components from
 * different catalogs apart.
 */
export function createRegistry(catalogs: readonly VueCatalog[]): VueComponentRegistry {
  const registry = new Map<ComponentApi, Component>();

  for (const { catalog, components } of catalogs) {
    for (const [name, component] of Object.entries(components)) {
      const api = catalog.components.get(name);

      if (api) {
        registry.set(api, component);
      }
    }
  }

  return registry;
}
