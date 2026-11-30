import { importTypes } from '@rancher/auto-import';
import { IPlugin } from '@shell/core/types';
import { NAME as EXPLORER } from '@shell/config/product/explorer';
import { ProductChildCustomPage } from '@shell/core/plugin-products-external';

const demoPage: ProductChildCustomPage = {
  name:      'a2ui-demo',
  labelKey:  'a2uiDemo.nav.label',
  component: () => import('./pages/index.vue'),
  sideMenu:  { weight: 1 },
};

export default function(extension: IPlugin) {
  importTypes(extension);
  extension.metadata = require('./package.json');

  extension.extendProduct(EXPLORER, [demoPage]);
}
