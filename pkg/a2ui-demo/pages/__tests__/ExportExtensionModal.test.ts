import { nextTick } from 'vue';
import jsyaml from 'js-yaml';
import { shallowMount } from '@vue/test-utils';
import { Banner } from '@components/Banner';
import { RcButton } from '@components/RcButton';
import { LabeledInput } from '@components/Form/LabeledInput';
import { downloadFile, generateZip } from '@shell/utils/download';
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
    global: { stubs: { RcModal: { template: '<div><slot /><slot name="actions" /></div>' } } },
  });
}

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

  it('lists the package\'s files', () => {
    const files = mountModal().findAllComponents(RcButton).map((b) => b.attributes('data-testid')).filter((id) => id?.startsWith('a2ui-export-file-'));

    expect(files).toHaveLength(10);
  });

  it('previews view.json first', () => {
    expect(JSON.parse(mountModal().find('[data-testid="a2ui-export-preview"]').text()).title).toBe('Is this Deployment sized right?');
  });

  it('previews the file that is picked', async() => {
    const wrapper = mountModal();

    await button(wrapper, 'a2ui-export-file-index.ts')?.trigger('click');

    expect(wrapper.find('[data-testid="a2ui-export-preview"]').text()).toContain('plugin.addTab(TabLocation.RESOURCE_DETAIL');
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
    const wrapper = mountModal();

    await button(wrapper, 'a2ui-export-file-l10n/en-us.yaml')?.trigger('click');

    expect(jsyaml.load(wrapper.find('[data-testid="a2ui-export-preview"]').text())).toStrictEqual({ isThisDeploymentSizedRight: { label: 'Is this Deployment sized right?' }, a2uiDemo: mockStrings });
  });

  it('closes from its Close button', async() => {
    const wrapper = mountModal();

    await button(wrapper, 'a2ui-export-close')?.trigger('click');

    expect(wrapper.emitted('close')).toStrictEqual([[]]);
  });
});
