import { shallowMount } from '@vue/test-utils';
import { Banner } from '@components/Banner';
import { A2uiSurface } from '../../a2ui-vue';
import A2uiExportedView from '../A2uiExportedView.vue';

const mockStore = {
  getters: {
    'cluster/urlFor':    (type: string) => `/v1/${ type }`,
    'cluster/schemaFor': () => undefined,
    'cluster/byId':      () => undefined,
    clusterId:           'local',
  } as Record<string, unknown>,
  dispatch: jest.fn(),
  commit:   jest.fn(),
  state:    { i18n: { translations: { 'en-us': {} as Record<string, unknown> } } },
};

jest.mock('vuex', () => ({ useStore: () => mockStore }));

const surfaceId = 'exported';
const messages = [
  { version: '1.0', createSurface: { surfaceId, catalogId: 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json' } },
  {
    version:          '1.0',
    updateComponents: {
      surfaceId,
      components: [{
        id: 'root', component: 'Column', children: ['title']
      }, {
        id: 'title', component: 'Text', text: { '@path': '/context/name' }
      }]
    }
  },
];

const deployment = {
  type: 'apps.deployment', metadata: { name: 'orders', namespace: 'a2ui-demo' }, spec: { selector: { matchLabels: { app: 'orders' } } }
};

type Props = InstanceType<typeof A2uiExportedView>['$props'];

const mountView = (props: Partial<Props> = {}) => shallowMount(A2uiExportedView, { props: { messages, ...props }, global: { stubs: { A2uiChildViewFrame: false } } });
const contextOf = (wrapper: ReturnType<typeof mountView>) => wrapper.findComponent(A2uiSurface).props('surface').dataModel.get('/context');

describe('a2uiExportedView', () => {
  const relay = jest.fn();

  beforeEach(() => {
    relay.mockReset();
    globalThis.fetch = relay as unknown as typeof fetch;
  });

  it('draws the view\'s surface', () => {
    const wrapper = mountView({ resource: deployment });

    expect(wrapper.findAllComponents(A2uiSurface)).toHaveLength(1);
  });

  it('calls no model when it opens', () => {
    mountView({ resource: deployment });

    expect(relay.mock.calls).toStrictEqual([]);
  });

  it('binds the detail page\'s workload as /context', () => {
    const wrapper = mountView({ resource: deployment });

    expect(contextOf(wrapper)).toStrictEqual({
      kind: 'Deployment', type: 'apps.deployment', name: 'orders', namespace: 'a2ui-demo', podSelector: 'app=orders'
    });
  });

  it.each([
    ['apps.statefulset', 'StatefulSet'],
    ['apps.daemonset', 'DaemonSet'],
  ])('names a %p workload\'s kind in /context', (type, kind) => {
    const wrapper = mountView({ resource: { ...deployment, type } });

    expect(contextOf(wrapper).kind).toBe(kind);
  });

  it('binds a resource list as /context for a panel', () => {
    const wrapper = mountView({ list: 'workload' });

    expect(contextOf(wrapper)).toStrictEqual({
      kind: 'List', type: 'workload', name: '', namespace: '', podSelector: ''
    });
  });

  it('writes no /context on the cluster dashboard', () => {
    const wrapper = mountView();

    expect(contextOf(wrapper)).toBeUndefined();
  });

  it('shows no error for a valid view', () => {
    const wrapper = mountView({ resource: deployment });

    expect(wrapper.findAllComponents(Banner)).toHaveLength(0);
  });

  it('shows the error when the messages are invalid', () => {
    const wrapper = mountView({ messages: [{ version: '1.0', updateComponents: { surfaceId: 'missing', components: [] } }] });

    expect(wrapper.findAllComponents(Banner)).toHaveLength(1);
  });

  describe('with its own strings', () => {
    const strings = { review: { title: 'Review patch (copy)', cancel: 'Cancel' } };

    beforeEach(() => {
      mockStore.commit.mockClear();
    });

    it('fills in the strings Dashboard has none of', () => {
      mockStore.state.i18n.translations['en-us'] = {};
      mountView({ strings });

      expect(mockStore.commit).toHaveBeenCalledWith('i18n/mergeLoadTranslations', { locale: 'en-us', translations: { a2uiDemo: strings } });
    });

    it('keeps the strings A2UI Demo already loaded', () => {
      mockStore.state.i18n.translations['en-us'] = { a2uiDemo: { review: { title: 'Review patch' } } };
      mountView({ strings });

      expect(mockStore.commit).toHaveBeenCalledWith('i18n/mergeLoadTranslations', { locale: 'en-us', translations: { a2uiDemo: { review: { title: 'Review patch', cancel: 'Cancel' } } } });
    });

    it('changes no translations without strings', () => {
      mountView();

      expect(mockStore.commit.mock.calls.filter(([mutation]) => mutation === 'i18n/mergeLoadTranslations')).toStrictEqual([]);
    });
  });
});
