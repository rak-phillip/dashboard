/**
 * The public API for Rancher extensions that make their resources composable by the agent. An
 * extension imports only from here: it registers catalog components, data sources, write actions
 * and observers, and every A2UI host (Live mode, saved and pinned views, the Investigate tab)
 * picks them up. In Dashboard this would become methods on IPlugin, described by the extension
 * point catalog (see the 2026-11-18 RFD draft).
 */
export {
  registerA2uiCatalog, registerA2uiDataSource, registerA2uiAction, registerA2uiObserver
} from './extensions';
export type {
  A2uiDescriptor, A2uiCatalogExtension, A2uiDataSource, A2uiActionExtension, A2uiFieldChange, A2uiCreate, A2uiLookup, A2uiObserver, A2uiWriteEvent
} from './extensions';
export { defineVueCatalog } from '../a2ui-vue';
export { Catalog } from '@a2ui/web_core/catalog';
export type { VueCatalog } from '../a2ui-vue';
export type { LiveResourceStatus } from '../rancher-catalog/live-resource';
