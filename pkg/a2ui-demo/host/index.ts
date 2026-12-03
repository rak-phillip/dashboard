// What a Dashboard page or extension needs to host agent-generated UI: catalogs, live status
// and the browser-side write gate. Used by the demo page and by rancher-ai-ui (Liz).
export { useDashboardA2uiHost, GATE_ACTION_NAMES } from './use-dashboard-a2ui-host';
export type { DashboardA2uiHost, DashboardA2uiHostOptions } from './use-dashboard-a2ui-host';
export { createStoreResourceResolver } from './store-resource-status';
export { createClusterClient } from './cluster-client';
export type { ClusterClient } from './cluster-client';
export { default as A2uiHostDialogs } from './A2uiHostDialogs.vue';
export { default as A2uiChildViewFrame } from './A2uiChildViewFrame.vue';
export { default as A2uiExportedView } from './A2uiExportedView.vue';
export { default as A2uiRolloutCard } from './A2uiRolloutCard.vue';
export { DEMO_INGRESS_DOMAIN } from './demo-config';
export { default as A2uiSaveView } from './A2uiSaveView.vue';
export { createSavedViews } from './saved-views';
export type { SavedView, SavedViews } from './saved-views';
export {
  A2UI_NAV_GROUP, SAVED_VIEW_ROUTE, refreshSavedViewsNav, syncSavedViewsNav
} from './nav-views';
export {
  applyViewContext, checkTemplate, contextForResource, CONTEXT_PATH, type TemplateCheck, type ViewContext
} from './view-context';
