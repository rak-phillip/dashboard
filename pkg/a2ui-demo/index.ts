import { importTypes } from '@rancher/auto-import';
import { CardLocation, IPlugin, TabLocation } from '@shell/core/types';
import { NAME as EXPLORER } from '@shell/config/product/explorer';
import { ProductChildCustomPage, ProductChildGroup } from '@shell/core/plugin-products-external';
import { SAVED_VIEW_ROUTE } from './host/nav-views';
import { WORKLOAD_TYPES } from './live/cluster-tools';

const viewsPage: ProductChildCustomPage = {
  name:      'a2ui-views',
  labelKey:  'a2uiDemo.nav.views',
  component: () => import('./pages/ViewsPage.vue'),
  sideMenu:  { weight: 100 },
};

const demoGroup: ProductChildGroup = {
  name:      'a2ui-demo',
  labelKey:  'a2uiDemo.nav.label',
  component: () => import('./pages/index.vue'),
  sideMenu:  {
    weight:   1,
    children: [viewsPage],
  },
};

export default function(extension: IPlugin) {
  importTypes(extension);
  extension.metadata = require('./package.json');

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

  // The agent's diagnosis on the workload's own detail page; the model runs only on Diagnose.
  extension.addTab(TabLocation.RESOURCE_DETAIL, { product: [EXPLORER], resource: Object.values(WORKLOAD_TYPES) }, {
    name:       'a2ui-investigate',
    labelKey:   'a2uiDemo.investigate.tab',
    weight:     -10,
    showHeader: true,
    component:  () => import('./pages/InvestigateTab.vue'),
  });
}
