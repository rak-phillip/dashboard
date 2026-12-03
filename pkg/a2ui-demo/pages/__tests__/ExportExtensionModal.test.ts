import { nextTick } from 'vue';
import jsyaml from 'js-yaml';
import { shallowMount } from '@vue/test-utils';
import { Banner } from '@components/Banner';
import { RcButton } from '@components/RcButton';
import { LabeledInput } from '@components/Form/LabeledInput';
import { downloadFile, generateZip } from '@shell/utils/download';
import Tabbed from '@shell/components/Tabbed/index.vue';
import Tab from '@shell/components/Tabbed/Tab.vue';
import { RcCodeMirror } from '@components/RcCodeMirror';
import ExportExtensionModal from '../ExportExtensionModal.vue';
import type { SavedView, ViewPins } from '../../host/saved-views';

const mockStrings = { review: { title: 'Review patch' } };

jest.mock('vuex', () => ({
  useStore: () => ({
    getters: {}, state: { i18n: { translations: { 'en-us': { a2uiDemo: mockStrings } } } }, dispatch: jest.fn()
  })
}));
jest.mock('@shell/utils/download', () => ({ generateZip: jest.fn(), downloadFile: jest.fn() }));

const mockZip = generateZip as jest.Mock;
const mockDownload = downloadFile as jest.Mock;

function savedView(pins: ViewPins = { template: { type: 'apps.deployment' } }): SavedView {
  return {
    id:             'a2ui-view-abc12',
    namespace:      'a2ui-views',
    aboutNamespace: 'a2ui-demo',
    title:          'Is this Deployment sized right?',
    createdAt:      '2026-12-02T20:00:00.000Z',
    source:         'Compose',
    messages:       [{ version: '1.0', createSurface: { surfaceId: 's', catalogId: 'basic' } }],
    pins,
  };
}

function mountModal(view = savedView()) {
  return shallowMount(ExportExtensionModal, {
    props:  { show: true, view },
    global: { stubs: { RcModal: { template: '<div><slot /><slot name="actions" /></div>' } }, renderStubDefaultSlot: true },
  });
}

// The editor showing one file's preview.
const editorFor = (wrapper: ReturnType<typeof mountModal>, path: string) => wrapper.find(`[data-testid="a2ui-export-preview-${ path }"]`).findComponent(RcCodeMirror);
const button = (wrapper: ReturnType<typeof mountModal>, testId: string) => wrapper.findAllComponents(RcButton).find((b) => b.attributes('data-testid') === testId);
const setName = async(wrapper: ReturnType<typeof mountModal>, name: string) => {
  wrapper.findComponent(LabeledInput).vm.$emit('update:value', name);
  await nextTick();
};

describe('exportExtensionModal', () => {
  beforeEach(() => {
    mockZip.mockReset();
    mockDownload.mockReset();
    mockZip.mockResolvedValue('zip-blob');
  });

  it('suggests a package name from the view\'s title', () => {
    expect(mountModal().findComponent(LabeledInput).props('value')).toBe('is-this-deployment-sized-right');
  });

  it('shows each of the package\'s files in its own tab', () => {
    expect(mountModal().findAllComponents(Tab).map((tab) => tab.props('label'))).toStrictEqual([
      'package.json', 'index.ts', 'View.vue', 'view.json', 'l10n/en-us.yaml', 'a2ui-strings.json', 'README.md', 'types/view.d.ts', 'babel.config.js', 'vue.config.js', 'tsconfig.json'
    ]);
  });

  it('keeps the files in order in the side tabs', () => {
    const weights = mountModal().findAllComponents(Tab).map((tab) => tab.props('weight'));

    expect(weights).toStrictEqual([...weights].sort((a, b) => b - a));
  });

  it('opens on view.json', () => {
    expect(mountModal().findComponent(Tabbed).props('defaultTab')).toBe('file-view-json');
  });

  it('gives tabs id-safe names', () => {
    expect(mountModal().findAllComponents(Tab).map((tab) => tab.props('name')).every((name) => /^[a-z0-9-]+$/i.test(name))).toBe(true);
  });

  it('previews view.json in its tab', () => {
    expect(JSON.parse(editorFor(mountModal(), 'view.json').props('modelValue')).title).toBe('Is this Deployment sized right?');
  });

  it('shows the previews read-only with long lines wrapped', () => {
    const editor = editorFor(mountModal(), 'view.json');

    expect({ readOnly: editor.props('readOnly'), lineWrapping: editor.props('lineWrapping') }).toStrictEqual({ readOnly: true, lineWrapping: true });
  });

  it.each([
    ['view.json', 'json'],
    ['l10n/en-us.yaml', 'yaml'],
    ['index.ts', 'javascript'],
    ['vue.config.js', 'javascript'],
    ['View.vue', undefined],
    ['README.md', undefined],
  ])('highlights %p as %p', (path, language) => {
    expect(editorFor(mountModal(), path).props('language')).toBe(language);
  });

  it('previews index.ts in its tab', () => {
    expect(editorFor(mountModal(), 'index.ts').props('modelValue')).toContain('plugin.addTab(TabLocation.RESOURCE_DETAIL');
  });

  it('says why a package name is refused', async() => {
    const wrapper = mountModal();

    await setName(wrapper, 'Right Sizing');

    expect(wrapper.findComponent(Banner).attributes('label')).toBe('%a2uiDemo.exportView.failed%');
  });

  it('can\'t download with a refused name', async() => {
    const wrapper = mountModal();

    await setName(wrapper, 'a2ui-demo');

    expect(button(wrapper, 'a2ui-export-download')?.attributes('disabled')).toBe('true');
  });

  it('refuses a view pinned to one resource', () => {
    const wrapper = mountModal(savedView({ resource: { type: 'apps.deployment', name: 'orders' } }));

    expect(wrapper.find('[data-testid="a2ui-export-failed"]').exists()).toBe(true);
  });

  it('zips the files in a folder named after the package', async() => {
    const wrapper = mountModal();

    await setName(wrapper, 'right-sizing');
    await button(wrapper, 'a2ui-export-download')?.trigger('click');

    expect(Object.keys(mockZip.mock.calls[0][0]).sort()[0]).toBe('right-sizing/README.md');
  });

  it('puts every file under that folder', async() => {
    const wrapper = mountModal();

    await setName(wrapper, 'right-sizing');
    await button(wrapper, 'a2ui-export-download')?.trigger('click');

    expect(Object.keys(mockZip.mock.calls[0][0]).every((path) => path.startsWith('right-sizing/'))).toBe(true);
  });

  it('downloads the zip as <name>.zip', async() => {
    const wrapper = mountModal();

    await setName(wrapper, 'right-sizing');
    await button(wrapper, 'a2ui-export-download')?.trigger('click');
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(mockDownload).toHaveBeenCalledWith('right-sizing.zip', 'zip-blob', 'application/zip');
  });

  it('says when the download fails', async() => {
    mockZip.mockRejectedValue(new Error('no space'));
    const wrapper = mountModal();

    await button(wrapper, 'a2ui-export-download')?.trigger('click');
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(wrapper.findComponent(Banner).attributes('label')).toBe('%a2uiDemo.exportView.downloadFailed%');
  });

  it('copies the A2UI strings Dashboard loaded into the package', async() => {
    expect(JSON.parse(editorFor(mountModal(), 'a2ui-strings.json').props('modelValue'))).toStrictEqual(mockStrings);
  });

  it('keeps the A2UI strings out of the package\'s translations', async() => {
    expect(jsyaml.load(editorFor(mountModal(), 'l10n/en-us.yaml').props('modelValue'))).toStrictEqual({ isThisDeploymentSizedRight: { label: 'Is this Deployment sized right?' } });
  });

  it('closes from its Close button', async() => {
    const wrapper = mountModal();

    await button(wrapper, 'a2ui-export-close')?.trigger('click');

    expect(wrapper.emitted('close')).toStrictEqual([[]]);
  });
});
