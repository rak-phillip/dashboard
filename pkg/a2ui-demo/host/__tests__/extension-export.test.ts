import jsyaml from 'js-yaml';
import { exportExtension, suggestExtensionName } from '../extension-export';
import type { SavedView, ViewPins } from '../saved-views';

const messages = [{ version: '1.0', createSurface: { surfaceId: 's', catalogId: 'basic' } }];

function savedView(pins: ViewPins, overrides: Partial<SavedView> = {}): SavedView {
  return {
    id:             'a2ui-view-abc12',
    namespace:      'a2ui-views',
    aboutNamespace: 'a2ui-demo',
    title:          'Is this Deployment sized right?',
    prompt:         'Is this Deployment\nsized right?',
    createdAt:      '2026-12-02T20:00:00.000Z',
    source:         'Compose',
    messages,
    pins,
    draft:          true,
    ...overrides,
  };
}

const now = new Date('2026-12-03T15:00:00.000Z');
const tab = savedView({ template: { type: 'apps.deployment' } });

function filesOf(view: SavedView, name = 'right-sizing') {
  const result = exportExtension(view, { name, now });

  if (!result.ok) {
    throw new Error(result.reason);
  }

  return result.files;
}

describe('exportExtension', () => {
  it('writes the files of a UI package', () => {
    expect(Object.keys(filesOf(tab)).sort()).toStrictEqual([
      'README.md', 'View.vue', 'babel.config.js', 'index.ts', 'l10n/en-us.yaml', 'package.json', 'tsconfig.json', 'types/view.d.ts', 'view.json', 'vue.config.js'
    ]);
  });

  it('names the package and shows the view\'s title in the extension catalog', () => {
    const pkg = JSON.parse(filesOf(tab)['package.json']);

    expect({
      name: pkg.name, version: pkg.version, displayName: pkg.rancher.annotations['catalog.cattle.io/display-name']
    }).toStrictEqual({
      name: 'right-sizing', version: '0.1.0', displayName: 'Is this Deployment sized right?'
    });
  });

  it('keeps the document and where it came from, not drafts, pins or ConfigMap names', () => {
    expect(JSON.parse(filesOf(tab)['view.json'])).toStrictEqual({
      title:      'Is this Deployment sized right?',
      prompt:     'Is this Deployment\nsized right?',
      createdAt:  '2026-12-02T20:00:00.000Z',
      exportedAt: '2026-12-03T15:00:00.000Z',
      source:     'Compose',
      messages,
    });
  });

  it.each([
    [{ template: { type: 'apps.deployment' } }, 'plugin.addTab(TabLocation.RESOURCE_DETAIL, { product: [\'explorer\'], resource: [\'apps.deployment\'] }'],
    [{ template: { type: 'apps.statefulset' } }, 'plugin.addTab(TabLocation.RESOURCE_DETAIL, { product: [\'explorer\'], resource: [\'apps.statefulset\'] }'],
    [{ card: { type: 'apps.daemonset' } }, 'plugin.addCard(CardLocation.RESOURCE_DETAIL_CARD, { product: [\'explorer\'], resource: [\'apps.daemonset\'] }'],
    [{ panel: { list: 'workload' } }, 'plugin.addPanel(PanelLocation.RESOURCE_LIST, { product: [\'explorer\'], resource: [\'workload\', \'apps.deployment\', \'apps.statefulset\', \'apps.daemonset\'] }'],
    [{ clusterDashboard: true }, 'plugin.addCard(CardLocation.CLUSTER_DASHBOARD_CARD, { product: [\'explorer\'] }'],
  ])('registers a view placed at %p where Compose placed it', (pins, registration) => {
    expect(filesOf(savedView(pins))['index.ts']).toContain(registration);
  });

  it.each([
    [{ template: { type: 'apps.deployment' } }, 'TabLocation'],
    [{ card: { type: 'apps.deployment' } }, 'CardLocation'],
    [{ panel: { list: 'workload' } }, 'PanelLocation'],
    [{ clusterDashboard: true }, 'CardLocation'],
  ])('imports only the location type a view placed at %p uses', (pins, locationType) => {
    expect(filesOf(savedView(pins))['index.ts']).toContain(`import { ${ locationType }, IPlugin } from '@shell/core/types';`);
  });

  it.each([
    [{ template: { type: 'apps.deployment' } }, ':resource="resource"'],
    [{ card: { type: 'apps.deployment' } }, ':resource="resource"'],
    [{ panel: { list: 'workload' } }, ':list="list"'],
  ])('binds a view placed at %p to its page', (pins, binding) => {
    expect(filesOf(savedView(pins))['View.vue']).toContain(binding);
  });

  it('binds nothing on the cluster dashboard', () => {
    const view = filesOf(savedView({ clusterDashboard: true }))['View.vue'];

    expect({ resource: view.includes(':resource'), list: view.includes(':list') }).toStrictEqual({ resource: false, list: false });
  });

  it('imports the runtime from the A2UI Demo package next to it', () => {
    expect(filesOf(tab)['View.vue']).toContain('import { A2uiExportedView } from \'../a2ui-demo/host\';');
  });

  it('labels the tab with the view\'s title from its own translations', () => {
    const files = filesOf(tab, 'right-sizing');

    expect({ yaml: jsyaml.load(files['l10n/en-us.yaml']), labelKey: files['index.ts'].includes('labelKey:   \'rightSizing.label\'') }).toStrictEqual({ yaml: { rightSizing: { label: 'Is this Deployment sized right?' } }, labelKey: true });
  });

  it('keeps a title with quotes and colons intact in the translations', () => {
    const title = 'Pods: "unhealthy" ones \'now\'';

    expect(jsyaml.load(filesOf(savedView({ clusterDashboard: true }, { title }))['l10n/en-us.yaml'])).toStrictEqual({ rightSizing: { label: title } });
  });

  it('keeps a title with quotes intact in package.json', () => {
    const title = 'Say "hi"';

    expect(JSON.parse(filesOf(savedView({ clusterDashboard: true }, { title }))['package.json']).rancher.annotations['catalog.cattle.io/display-name']).toBe(title);
  });

  it('copies the runtime\'s strings into a2ui-strings.json', () => {
    const strings = { review: { title: 'Review patch', summary: '{kind} {namespace}/{name}: "{from}" → {to}' } };
    const result = exportExtension(tab, {
      name: 'right-sizing', now, strings
    });

    expect(result.ok && JSON.parse(result.files['a2ui-strings.json'])).toStrictEqual(strings);
  });

  it('keeps the runtime\'s strings out of its translations, where they would replace A2UI Demo\'s', () => {
    const result = exportExtension(tab, {
      name: 'right-sizing', now, strings: { review: { title: 'Review patch' } }
    });

    expect(result.ok && jsyaml.load(result.files['l10n/en-us.yaml'])).toStrictEqual({ rightSizing: { label: 'Is this Deployment sized right?' } });
  });

  it.each([
    ['a workload tab', { template: { type: 'apps.deployment' } }],
    ['the Workloads list', { panel: { list: 'workload' } }],
  ])('passes the runtime\'s strings to the view on %s', (_place, pins: ViewPins) => {
    const result = exportExtension(savedView(pins), {
      name: 'right-sizing', now, strings: { a: 'b' }
    });
    const vue = result.ok ? result.files['View.vue'] : '';

    expect({ imports: vue.includes("import strings from './a2ui-strings.json';"), passes: vue.includes(':strings="strings"') }).toStrictEqual({ imports: true, passes: true });
  });

  it('writes no strings file without the runtime\'s strings', () => {
    expect({ file: 'a2ui-strings.json' in filesOf(tab), passes: filesOf(tab)['View.vue'].includes(':strings') }).toStrictEqual({ file: false, passes: false });
  });

  it('writes only its own label without the runtime\'s strings', () => {
    expect(jsyaml.load(filesOf(tab)['l10n/en-us.yaml'])).toStrictEqual({ rightSizing: { label: 'Is this Deployment sized right?' } });
  });

  it('says in the README that it carries the runtime\'s strings', () => {
    const result = exportExtension(tab, {
      name: 'right-sizing', now, strings: { a: 'b' }
    });

    expect(result.ok && result.files['README.md'].includes('so it runs without the A2UI Demo extension')).toBe(true);
  });

  it('says in the README that A2UI Demo must be installed without them', () => {
    expect(filesOf(tab)['README.md']).toContain('which must also be installed');
  });

  it('writes the prompt on one line in the README', () => {
    expect(filesOf(tab)['README.md']).toContain('- Prompt: Is this Deployment sized right?\n');
  });

  it('says where the view shows in the README', () => {
    expect(filesOf(savedView({ card: { type: 'apps.statefulset' } }))['README.md']).toContain('a card on every StatefulSet\'s detail page');
  });

  it('refuses a view pinned to one resource', () => {
    const result = exportExtension(savedView({ resource: { type: 'apps.deployment', name: 'orders' } }), { name: 'orders-view', now });

    expect(result.ok).toBe(false);
  });

  it('refuses a view with no messages', () => {
    expect(exportExtension(savedView({ clusterDashboard: true }, { messages: [] }), { name: 'empty', now }).ok).toBe(false);
  });

  it.each(['', 'Right-Sizing', '1sizing', 'right--sizing', 'right_sizing', '-sizing', 'sizing-', '../a2ui-demo', 'a'.repeat(51)])('refuses the package name %p', (name) => {
    expect(exportExtension(tab, { name, now }).ok).toBe(false);
  });

  it.each(['a2ui-demo', 'a2ui-certs', 'rancher-components'])('refuses the existing package name %p', (name) => {
    expect(exportExtension(tab, { name, now }).ok).toBe(false);
  });

  it.each(['right-sizing', 'sizing', 'view2', 'a1-b2'])('accepts the package name %p', (name) => {
    expect(exportExtension(tab, { name, now }).ok).toBe(true);
  });
});

describe('suggestExtensionName', () => {
  it.each([
    ['Is this Deployment sized right?', 'is-this-deployment-sized-right'],
    ['Unhealthy pods', 'unhealthy-pods'],
    ['  CPU & memory  ', 'cpu-memory'],
    ['2 things', 'things'],
    ['???', 'composed-view'],
    ['', 'composed-view'],
  ])('suggests a package name for %p', (title, name) => {
    expect(suggestExtensionName(title)).toBe(name);
  });

  it('keeps a long title within 50 characters', () => {
    expect(suggestExtensionName('word '.repeat(30)).length).toBeLessThanOrEqual(50);
  });

  it('suggests a name exportExtension accepts', () => {
    expect(exportExtension(tab, { name: suggestExtensionName('word '.repeat(30)), now }).ok).toBe(true);
  });
});
