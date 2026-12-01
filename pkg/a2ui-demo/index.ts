import { importTypes } from '@rancher/auto-import';
import { IPlugin } from '@shell/core/types';
import { NAME as EXPLORER } from '@shell/config/product/explorer';
import { ProductChildCustomPage, ProductChildGroup } from '@shell/core/plugin-products-external';
import { SAVED_VIEW_ROUTE } from './host/nav-views';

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
    path:      'c/:cluster/explorer/a2ui-views/:namespace/:viewId',
    params:    { product: EXPLORER },
    meta:      { product: EXPLORER },
    component: () => import('./pages/ViewsPage.vue'),
  });
}
