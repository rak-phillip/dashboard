import { importTypes } from '@rancher/auto-import';
import { CardLocation, IPlugin, PanelLocation, TabLocation } from '@shell/core/types';
import { NAME as EXPLORER } from '@shell/config/product/explorer';
import { ProductChildCustomPage, ProductChildGroup } from '@shell/core/plugin-products-external';
import { SAVED_VIEW_ROUTE, startSavedViewsNav } from './host/nav-views';
import { createClusterClient } from './host/cluster-client';
import { createSavedViews } from './host/saved-views';
import { WORKLOAD_TYPES } from './live/cluster-tools';
import { startViewWatcher } from './host/view-watcher';

const viewsPage: ProductChildCustomPage = {
  name:      'a2ui-views',
  labelKey:  'a2uiDemo.nav.views',
  component: () => import('./pages/ViewsPage.vue'),
  sideMenu:  { weight: 100 },
};

const composePage: ProductChildCustomPage = {
  name:      'a2ui-compose',
  labelKey:  'a2uiDemo.nav.compose',
  component: () => import('./pages/ComposePage.vue'),
  sideMenu:  { weight: 90 },
};

const demoGroup: ProductChildGroup = {
  name:      'a2ui-demo',
  labelKey:  'a2uiDemo.nav.label',
  component: () => import('./pages/index.vue'),
  sideMenu:  {
    weight:   1,
    children: [viewsPage, composePage],
  },
};

export default function(extension: IPlugin) {
  importTypes(extension);
  extension.metadata = require('./package.json');

  // Watched views are checked on every page while Dashboard is open, not only on A2UI pages.
  let stopWatcher: (() => void) | undefined;
  // Saved views are listed in the side menu whichever page Dashboard opens on.
  let stopNav: (() => void) | undefined;

  extension.addNavHooks({
    onLogin: async(store) => {
      stopWatcher?.();
      stopWatcher = startViewWatcher(store);
      stopNav?.();
      stopNav = startSavedViewsNav(store, () => createSavedViews(createClusterClient(store)));
    },
    onLogout: async() => {
      stopWatcher?.();
      stopWatcher = undefined;
      stopNav?.();
      stopNav = undefined;
    },
  });

  extension.extendProduct(EXPLORER, [demoGroup]);
  extension.addRoute({
    name:      SAVED_VIEW_ROUTE,
    path:      'c/:cluster/explorer/a2ui-view/:namespace/:viewId',
    params:    { product: EXPLORER },
    meta:      { product: EXPLORER },
    component: () => import('./pages/ViewsPage.vue'),
  });

  // Views pinned to the cluster dashboard, drawn live without a model call.
  extension.addCard(CardLocation.CLUSTER_DASHBOARD_CARD, { product: [EXPLORER] }, {
    labelKey:  'a2uiDemo.views.pinnedCardTitle',
    component: () => import('./pages/PinnedViewsCard.vue'),
  });

  // Composed card views, in the row of cards on every workload's detail page (Rancher v2.17+).
  extension.addCard(CardLocation.RESOURCE_DETAIL_CARD, { product: [EXPLORER], resource: Object.values(WORKLOAD_TYPES) }, {
    labelKey:  'a2uiDemo.card.title',
    component: () => import('./pages/WorkloadCard.vue'),
  });

  // Composed panels above the Workloads list and each workload kind's list; nothing when there are none.
  extension.addPanel(PanelLocation.RESOURCE_LIST, { product: [EXPLORER], resource: ['workload', ...Object.values(WORKLOAD_TYPES)] }, { component: () => import('./pages/WorkloadsPanel.vue') });

  // The agent's diagnosis on the workload's own detail page; the model runs only on Diagnose.
  extension.addTab(TabLocation.RESOURCE_DETAIL, { product: [EXPLORER], resource: Object.values(WORKLOAD_TYPES) }, {
    name:       'a2ui-investigate',
    labelKey:   'a2uiDemo.investigate.tab',
    weight:     -10,
    showHeader: true,
    component:  () => import('./pages/InvestigateTab.vue'),
  });
}
