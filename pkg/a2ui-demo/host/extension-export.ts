import jsyaml from 'js-yaml';
import { WORKLOAD_TYPES } from '../live/cluster-tools';
import { composeLocationOf } from './compose-edit';
import type { SavedView } from './saved-views';

/** A UI extension's folder name under pkg/: also its npm and Helm chart name. */
export const EXTENSION_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const RESERVED_NAMES = ['a2ui-demo', 'a2ui-certs', 'rancher-components'];

export interface ExportOptions {
  /** The package name, for example "right-sizing". */
  name: string;
  /** When it was exported, for the README; defaults to now. */
  now?: Date;
  /**
   * The A2UI runtime's own strings (A2UI Demo's `a2uiDemo` translations). Copied into the package
   * as a2ui-strings.json, which fills in only the strings Dashboard doesn't have, so it runs without
   * A2UI Demo installed and never replaces A2UI Demo's own; without them, A2UI Demo must provide them.
   */
  strings?: Record<string, unknown>;
}

export type ExportResult = { ok: true; files: Record<string, string> } | { ok: false; reason: string };

/** The view's name as a package name: "Is this Deployment sized right?" → "is-this-deployment-sized-right". */
export function suggestExtensionName(title: string): string {
  const name = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 50)
    .replace(/-+$/, '');

  return name || 'composed-view';
}

/**
 * The files of a UI extension that shows a composed view where Compose placed it, by package path
 * ("index.ts", "l10n/en-us.yaml", …). The view stays an A2UI document (view.json) drawn by the A2UI
 * runtime, imported from the A2UI Demo package next to it in pkg/.
 */
export function exportExtension(view: SavedView, options: ExportOptions): ExportResult {
  const { name } = options;

  if (!EXTENSION_NAME.test(name) || name.length > 50) {
    return { ok: false, reason: `"${ name }" is not a package name: use lowercase letters, digits and single dashes, starting with a letter` };
  }
  if (RESERVED_NAMES.includes(name)) {
    return { ok: false, reason: `"${ name }" is already a package in pkg/` };
  }
  if (!Array.isArray(view.messages) || !view.messages.length) {
    return { ok: false, reason: 'the view has no messages to draw' };
  }

  const location = composeLocationOf(view.pins);

  if (!location) {
    return { ok: false, reason: 'only views composed for a place (a workload tab or card, the Workloads list or the Cluster Dashboard) can be exported; this one is pinned to a single resource' };
  }

  const [where, kind] = location.split(':');
  const l10nRoot = name.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());
  const label = `${ l10nRoot }.label`;
  const isPanel = where === 'workloadsPanel';
  const exportedAt = (options.now ?? new Date()).toISOString();
  const ownStrings = !!options.strings;

  const files: Record<string, string> = {
    'package.json':    packageJson(name, view.title),
    'index.ts':        indexTs(name, where, kind, label),
    'View.vue':        isPanel ? panelViewVue(ownStrings) : viewVue(where !== 'clusterDashboard', ownStrings),
    'view.json':       `${ JSON.stringify(viewDocument(view, exportedAt), null, 2) }\n`,
    'l10n/en-us.yaml': jsyaml.dump({ [l10nRoot]: { label: view.title } }, { lineWidth: -1 }),
    ...(options.strings ? { 'a2ui-strings.json': `${ JSON.stringify(options.strings, null, 2) }\n` } : {}),
    'README.md':       readme(name, view, location, exportedAt, ownStrings),
    'types/view.d.ts': VIEW_TYPES,
    'babel.config.js': "module.exports = require('./.shell/pkg/babel.config.js');\n",
    'vue.config.js':   "module.exports = require('./.shell/pkg/vue.config')(__dirname);\n",
    'tsconfig.json':   TSCONFIG,
  };

  return { ok: true, files };
}

/** What the export keeps: the document and where it came from, not drafts, pins or ConfigMap names. */
function viewDocument(view: SavedView, exportedAt: string) {
  return {
    title:     view.title,
    ...(view.prompt ? { prompt: view.prompt } : {}),
    createdAt: view.createdAt,
    exportedAt,
    source:    view.source,
    messages:  view.messages,
  };
}

function packageJson(name: string, title: string) {
  return `${ JSON.stringify({
    name,
    description:     `${ title } (a composed A2UI view, exported from Rancher Dashboard)`,
    version:         '0.1.0',
    private:         false,
    rancher:         { annotations: { 'catalog.cattle.io/display-name': title } },
    engines:         { node: '>=24.0.0' },
    devDependencies: {
      '@vue/cli-plugin-babel':      '~5.0.0',
      '@vue/cli-service':           '~5.0.0',
      '@vue/cli-plugin-typescript': '~5.0.0'
    },
    browserslist: ['> 1%', 'last 2 versions', 'not dead'],
  }, null, 2) }\n`;
}

/** A TypeScript string literal in the house style (single quotes). */
const quote = (text: string) => `'${ text.replace(/\\/g, '\\\\').replace(/'/g, '\\\'') }'`;
const quoteAll = (texts: string[]) => `[${ texts.map(quote).join(', ') }]`;

function indexTs(name: string, where: string, kind: string, label: string) {
  // Only workload tabs and cards have a kind ("Cluster" and "Workload" don't).
  const type = WORKLOAD_TYPES[kind] ?? '';
  const registration: Record<string, string> = {
    workloadTab: `  plugin.addTab(TabLocation.RESOURCE_DETAIL, { product: ['explorer'], resource: [${ quote(type) }] }, {
    name:       ${ quote(name) },
    labelKey:   ${ quote(label) },
    showHeader: false,
    component:  () => import('./View.vue'),
  });`,
    workloadCard: `  plugin.addCard(CardLocation.RESOURCE_DETAIL_CARD, { product: ['explorer'], resource: [${ quote(type) }] }, {
    labelKey:  ${ quote(label) },
    component: () => import('./View.vue'),
  });`,
    workloadsPanel:   `  plugin.addPanel(PanelLocation.RESOURCE_LIST, { product: ['explorer'], resource: ${ quoteAll(['workload', ...Object.values(WORKLOAD_TYPES)]) } }, { component: () => import('./View.vue') });`,
    clusterDashboard: `  plugin.addCard(CardLocation.CLUSTER_DASHBOARD_CARD, { product: ['explorer'] }, {
    labelKey:  ${ quote(label) },
    component: () => import('./View.vue'),
  });`,
  };
  const locationType = { workloadTab: 'TabLocation', workloadsPanel: 'PanelLocation' }[where] ?? 'CardLocation';

  return `import { importTypes } from '@rancher/auto-import';
import { ${ locationType }, IPlugin } from '@shell/core/types';

// Generated by A2UI Compose's "Export as extension". The view itself is in view.json.
export default function(plugin: IPlugin) {
  importTypes(plugin);
  plugin.metadata = require('./package.json');

${ registration[where] }
}
`;
}

function viewVue(hasResource: boolean, ownStrings: boolean) {
  return `<script setup lang="ts">
// The A2UI runtime comes from the A2UI Demo package; shell rewrites @pkg/ to the importing package.
import { A2uiExportedView } from '../a2ui-demo/host';
import view from './view.json';${ ownStrings ? STRINGS_IMPORT : '' }

${ hasResource ? 'defineProps<{ resource?: Record<string, any> }>();' : '// The cluster dashboard: the view binds no resource.' }
</script>

<template>
  <A2uiExportedView
    :messages="view.messages"${ hasResource ? '\n    :resource="resource"' : '' }${ ownStrings ? STRINGS_PROP : '' }
  />
</template>
`;
}

function panelViewVue(ownStrings: boolean) {
  return `<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
// The A2UI runtime comes from the A2UI Demo package; shell rewrites @pkg/ to the importing package.
import { A2uiExportedView } from '../a2ui-demo/host';
import view from './view.json';${ ownStrings ? STRINGS_IMPORT : '' }

// Above the Workloads list and each workload kind's list.
const route = useRoute();
const list = computed(() => String(route?.params?.resource ?? 'workload'));
</script>

<template>
  <A2uiExportedView
    :messages="view.messages"
    :list="list"${ ownStrings ? STRINGS_PROP : '' }
  />
</template>
`;
}

const STRINGS_IMPORT = "\n// The runtime's strings, filled in only where Dashboard doesn't have them.\nimport strings from './a2ui-strings.json';";
const STRINGS_PROP = '\n    :strings="strings"';

const PLACES: Record<string, string> = {
  workloadTab:      'its own tab on every %s\'s detail page',
  workloadCard:     'a card on every %s\'s detail page (Rancher v2.17+)',
  workloadsPanel:   'a panel above the Workloads list and each workload kind\'s list',
  clusterDashboard: 'a card on the Cluster Dashboard',
};

function readme(name: string, view: SavedView, location: string, exportedAt: string, ownStrings: boolean) {
  const [where, kind] = location.split(':');

  return `# ${ view.title }

A view composed in Rancher Dashboard with A2UI Compose and exported as a UI extension. It shows as
${ PLACES[where].replace('%s', kind) }, drawn live from the cluster with no model call.

- Exported: ${ exportedAt }
- Composed: ${ view.createdAt } (${ view.source })
${ view.prompt ? `- Prompt: ${ view.prompt.replace(/\s+/g, ' ') }\n` : '' }
## Files

- \`view.json\`: the view as an A2UI document. Review and diff it like any other source file.
- \`View.vue\`: draws \`view.json\` with the A2UI runtime.
- \`index.ts\`: registers the view with Dashboard.
${ ownStrings ? '- \`a2ui-strings.json\`: the A2UI runtime\'s strings (see Limits).\n' : '' }
## Build and run

1. Put this folder in a Dashboard checkout as \`pkg/${ name }\`, next to \`pkg/a2ui-demo\`.
2. Run \`yarn dev\` to try it (restart it if it is already running: it reads pkg/ only at start), or \`yarn build-pkg ${ name }\` to build the package that a Helm
   chart repository serves to the extension catalog.

## Limits

- The A2UI runtime is bundled into this package (about 2 MB) because UI extensions can't share code
  at runtime yet.
- ${ ownStrings ? 'It carries a copy of the A2UI runtime\'s strings in `a2ui-strings.json`, so it runs without the A2UI Demo extension. The view fills in only strings Dashboard doesn\'t have, so when A2UI Demo is installed its own strings win. They aren\'t in l10n because Shell merges package translations with the last package winning.' : 'Its strings come from the A2UI Demo extension, which must also be installed.' }
`;
}

const VIEW_TYPES = `// The type-check config doesn't resolve JSON modules.
declare module '*/view.json' {
  const view: { title: string; messages: unknown[] } & Record<string, unknown>;
  export default view;
}

declare module '*/a2ui-strings.json' {
  const strings: Record<string, unknown>;
  export default strings;
}
`;

const TSCONFIG = `${ JSON.stringify({
  compilerOptions: {
    allowJs:                      true,
    target:                       'esnext',
    module:                       'esnext',
    strict:                       true,
    jsx:                          'preserve',
    importHelpers:                true,
    moduleResolution:             'node',
    skipLibCheck:                 true,
    esModuleInterop:              true,
    allowSyntheticDefaultImports: true,
    sourceMap:                    true,
    baseUrl:                      '.',
    preserveSymlinks:             true,
    typeRoots:                    ['../../node_modules', '../../shell/types', './types'],
    types:                        ['node', 'webpack-env', '@types/node', '@types/jest', '@types/lodash', 'rancher', 'shell'],
    lib:                          ['esnext', 'dom', 'dom.iterable', 'scripthost'],
    paths:                        { '@shell/*': ['../../shell/*'], '@components/*': ['@rancher/components/*'] }
  },
  include: ['**/*.ts', '**/*.d.ts', '**/*.tsx', '**/*.vue', '../../shell/types/vue-shim.d.ts'],
  exclude: ['../../node_modules', 'server']
}, null, 2) }\n`;
