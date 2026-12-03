import { nextTick } from 'vue';
import { shallowMount } from '@vue/test-utils';
import WorkloadCard from '../WorkloadCard.vue';
import WorkloadsPanel from '../WorkloadsPanel.vue';
import PinnedView from '../PinnedView.vue';

const mockCards = jest.fn();
const mockPanels = jest.fn();

const mockRouteResource = { value: 'workload' };

jest.mock('vue-router', () => ({ useRoute: () => ({ params: { cluster: 'local', resource: mockRouteResource.value } }) }));
jest.mock('../../host', () => ({
  A2uiHostDialogs:      { template: '<div />' },
  A2uiRolloutCard:      { template: '<div />' },
  DEMO_INGRESS_DOMAIN:  'example',
  useDashboardA2uiHost: () => ({ views: { listCardsFor: mockCards, listPanelsFor: mockPanels } }),
}));

const flush = async() => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await nextTick();
};
const view = {
  id: 'v1', title: 'Glance', namespace: 'a2ui-views', aboutNamespace: 'a2ui-demo', createdAt: '', source: 'Compose', messages: [], pins: {}
};
const orders = {
  type: 'apps.deployment', metadata: { name: 'orders', namespace: 'a2ui-demo' }, spec: { selector: { matchLabels: { app: 'orders' } } }
};
const stubs = { 'router-link': { template: '<a class="compose-link"><slot /></a>' } };

describe('workloadCard', () => {
  beforeEach(() => mockCards.mockReset());

  it('lists the card views for the workload\'s type', async() => {
    mockCards.mockResolvedValue([]);
    shallowMount(WorkloadCard, { props: { resource: orders }, global: { stubs } });
    await flush();

    expect(mockCards).toHaveBeenCalledWith('apps.deployment');
  });

  it('draws each card view compactly with this workload as its context', async() => {
    mockCards.mockResolvedValue([view]);
    const wrapper = shallowMount(WorkloadCard, { props: { resource: orders }, global: { stubs } });

    await flush();
    const pinned = wrapper.findComponent(PinnedView);

    expect({
      compact: pinned.props('compact'), name: pinned.props('context')?.name, selector: pinned.props('context')?.podSelector
    }).toStrictEqual({
      compact: true, name: 'orders', selector: 'app=orders'
    });
  });

  it('links to Compose when no card has been composed', async() => {
    mockCards.mockResolvedValue([]);
    // The link sits inside EmptyState, so its stub renders its slot.
    const wrapper = shallowMount(WorkloadCard, { props: { resource: orders }, global: { stubs, renderStubDefaultSlot: true } });

    await flush();

    expect(wrapper.find('.compose-link').exists()).toBe(true);
  });
});

describe('workloadsPanel', () => {
  beforeEach(() => {
    mockRouteResource.value = 'workload';
    mockPanels.mockReset();
  });

  it('renders nothing when no panel has been composed', async() => {
    mockPanels.mockResolvedValue([]);
    const wrapper = shallowMount(WorkloadsPanel);

    await flush();

    expect(wrapper.find('[data-testid="a2ui-workloads-panel"]').exists()).toBe(false);
  });

  it('draws the panels for the list it is above', async() => {
    mockPanels.mockResolvedValue([view]);
    const wrapper = shallowMount(WorkloadsPanel);

    await flush();

    expect({ list: mockPanels.mock.calls[0], context: wrapper.findComponent(PinnedView).props('context')?.type }).toStrictEqual({ list: ['workload'], context: 'workload' });
  });

  it('also draws Workloads panels above a specific workload kind list', async() => {
    mockRouteResource.value = 'apps.deployment';
    mockPanels.mockImplementation((list: string) => Promise.resolve(list === 'workload' ? [view] : []));
    const wrapper = shallowMount(WorkloadsPanel);

    await flush();

    expect({ calls: mockPanels.mock.calls, count: wrapper.findAllComponents(PinnedView).length }).toStrictEqual({ calls: [['workload'], ['apps.deployment']], count: 1 });
  });
});
