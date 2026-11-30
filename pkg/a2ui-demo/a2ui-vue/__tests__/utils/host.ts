import { defineComponent, h } from 'vue';
import { mount } from '@vue/test-utils';
import type { ActionPayload } from '@a2ui/web_core/state';
import A2uiSurface from '../../A2uiSurface';
import { useA2uiSession, type A2uiSession } from '../../session';
import type { VueCatalog } from '../../catalog';
import { basicVueCatalog, BASIC_CATALOG_ID } from '../../basic';

export const SURFACE_ID = 'test-surface';

export function createSurface(dataModel: Record<string, unknown> = {}) {
  return [
    {
      version:       '1.0',
      createSurface: {
        surfaceId: SURFACE_ID, catalogId: BASIC_CATALOG_ID, sendDataModel: true
      }
    },
    {
      version:         '1.0',
      updateDataModel: {
        surfaceId: SURFACE_ID, path: '/', value: dataModel
      }
    },
  ];
}

export function updateComponents(components: Record<string, unknown>[]) {
  return [{ version: '1.0', updateComponents: { surfaceId: SURFACE_ID, components } }];
}

export function updateData(path: string, value: unknown) {
  return [{
    version:         '1.0',
    updateDataModel: {
      surfaceId: SURFACE_ID, path, value
    }
  }];
}

/**
 * Mounts a session (Basic Vue catalog by default) and renders every surface it
 * creates. `provide` passes injections such as a Vuex `store` through to
 * catalog components that need one.
 */
export function mountSession(options: {
  attachTo?: HTMLElement;
  catalogs?: readonly VueCatalog[];
  provide?: Record<string, unknown>;
} = {}) {
  const actions: ActionPayload[] = [];
  let session!: A2uiSession;

  const Host = defineComponent({
    setup() {
      session = useA2uiSession({ catalogs: options.catalogs ?? [basicVueCatalog], onAction: (action) => actions.push(action) });

      return () => h('div', session.surfaces.value.map((surface) => h(A2uiSurface, {
        key: surface.id, surface, catalogs: session.catalogs
      })));
    },
  });

  const wrapper = mount(Host, { attachTo: options.attachTo, global: { provide: options.provide ?? {} } });

  return {
    wrapper, session, actions
  };
}
