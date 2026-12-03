import { importTypes } from '@rancher/auto-import';
import { IPlugin, TabLocation } from '@shell/core/types';

export default function(plugin: IPlugin) {
  importTypes(plugin);
  plugin.metadata = require('./package.json');

  plugin.addTab(TabLocation.RESOURCE_DETAIL, { resource: ['apps.deployment'] }, {
    name:       'a2ui-export-spike',
    labelKey:   'a2uiExportSpike.tab',
    weight:     -20,
    showHeader: false,
    component:  () => import('./View.vue'),
  });
}
