import { nextTick } from 'vue';
import { shallowMount } from '@vue/test-utils';
import Tab from '@shell/components/Tabbed/Tab.vue';
import LabeledSelect from '@shell/components/form/LabeledSelect.vue';
import ViewsRun from '../ViewsRun.vue';
import NamespaceSelect from '../NamespaceSelect.vue';

const mockList = jest.fn();
const mockNamespaces = { value: [] as { id: string; metadata: { name: string } }[] };
const ns = (name: string) => ({ id: name, metadata: { name } });

jest.mock('vuex', () => ({
  ...jest.requireActual('vuex'),
  useStore: () => ({
    getters: {
      allNamespaces: mockNamespaces.value,
      'cluster/all': () => [],
      'i18n/t':      (key: string, args?: Record<string, unknown>) => (args ? `${ key }:${ JSON.stringify(args) }` : key),
    },
    dispatch: jest.fn(),
  }),
}));
jest.mock('vue-router', () => ({ useRoute: () => ({ params: { cluster: 'local' }, name: 'views' }), useRouter: () => ({ replace: jest.fn() }) }));
jest.mock('../../host', () => ({
  A2uiHostDialogs:      { template: '<div />' },
  A2uiRolloutCard:      { template: '<div />' },
  DEMO_INGRESS_DOMAIN:  'example',
  SAVED_VIEW_ROUTE:     'a2ui-saved-view',
  syncSavedViewsNav:    jest.fn(),
  useDashboardA2uiHost: () => ({ views: { list: mockList, remove: jest.fn() } }),
}));

const flush = async() => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await nextTick();
};

function savedView(id: string, title: string, createdAt: string, draft = false) {
  return {
    id, title, createdAt, draft, namespace: 'a2ui-views', aboutNamespace: 'a2ui-demo', source: 'Compose', messages: [], pins: {}
  };
}

describe('viewsRun', () => {
  beforeEach(() => {
    mockList.mockReset();
    mockList.mockResolvedValue([]);
    mockNamespaces.value = [ns('a2ui-demo'), ns('a2ui-views')];
  });

  it('opens on a2ui-views, where Compose saves views, when it exists', async() => {
    shallowMount(ViewsRun);
    await flush();

    expect(mockList).toHaveBeenCalledWith('a2ui-views');
  });

  it('opens on a2ui-demo when there is no a2ui-views namespace', async() => {
    mockNamespaces.value = [ns('a2ui-demo')];
    shallowMount(ViewsRun);
    await flush();

    expect(mockList).toHaveBeenCalledWith('a2ui-demo');
  });

  it('opens on the namespace the route asks for', async() => {
    shallowMount(ViewsRun, { props: { selectedNamespace: 'a2ui-shop' } });
    await flush();

    expect(mockList).toHaveBeenCalledWith('a2ui-shop');
  });

  it('lists another namespace\'s views when it is picked', async() => {
    const wrapper = shallowMount(ViewsRun);

    await flush();
    wrapper.findComponent(NamespaceSelect).vm.$emit('update:value', 'a2ui-demo');
    await flush();

    expect(mockList).toHaveBeenLastCalledWith('a2ui-demo');
  });

  it('says when views that share a title were made', async() => {
    mockList.mockResolvedValue([savedView('a', 'Troubleshooting', '2026-12-02T21:38:30Z', true), savedView('b', 'Troubleshooting', '2026-12-02T21:52:00Z', true)]);
    const wrapper = shallowMount(ViewsRun, { global: { renderStubDefaultSlot: true } });

    await flush();
    const labels = wrapper.findAllComponents(Tab).map((tab) => tab.props('label'));

    expect(labels.map((label) => label.includes('a2uiDemo.views.titleWithTime'))).toStrictEqual([true, true]);
  });

  it('gives views that share a title different labels', async() => {
    mockList.mockResolvedValue([savedView('a', 'Troubleshooting', '2026-12-02T21:38:30Z', true), savedView('b', 'Troubleshooting', '2026-12-02T21:52:00Z', true)]);
    const wrapper = shallowMount(ViewsRun, { global: { renderStubDefaultSlot: true } });

    await flush();
    const labels = wrapper.findAllComponents(Tab).map((tab) => tab.props('label'));

    expect(new Set(labels).size).toBe(2);
  });

  it('leaves the heading to the view, so its title shows once', async() => {
    mockList.mockResolvedValue([savedView('a', 'Sizing and Topology', '2026-12-03T19:17:00Z')]);
    const wrapper = shallowMount(ViewsRun, { global: { renderStubDefaultSlot: true } });

    await flush();

    expect(wrapper.findComponent(Tab).props('showHeader')).toBe(false);
  });

  it('keeps a unique title as it is', async() => {
    mockList.mockResolvedValue([savedView('a', 'Right-sizing', '2026-12-03T15:24:59Z'), savedView('b', 'Unhealthy pods', '2026-12-02T21:14:39Z')]);
    const wrapper = shallowMount(ViewsRun, { global: { renderStubDefaultSlot: true } });

    await flush();

    expect(wrapper.findAllComponents(Tab).map((tab) => tab.props('label'))).toStrictEqual(['Right-sizing', 'Unhealthy pods']);
  });
});

describe('namespaceSelect', () => {
  it('offers the namespaces Dashboard loaded, sorted and without repeats', () => {
    mockNamespaces.value = [ns('a2ui-views'), ns('a2ui-demo'), ns('a2ui-views')];
    const wrapper = shallowMount(NamespaceSelect, { props: { value: 'a2ui-demo', label: 'Namespace' } });

    expect(wrapper.findComponent(LabeledSelect).props('options')).toStrictEqual(['a2ui-demo', 'a2ui-views']);
  });

  it('reports the picked namespace', () => {
    const wrapper = shallowMount(NamespaceSelect, { props: { value: 'a2ui-demo', label: 'Namespace' } });

    wrapper.findComponent(LabeledSelect).vm.$emit('update:value', 'a2ui-views');

    expect(wrapper.emitted('update:value')).toStrictEqual([['a2ui-views']]);
  });
});
