import { ref } from 'vue';
import { flushPromises, RouterLinkStub, shallowMount } from '@vue/test-utils';
import EmptyState from '../../rancher-catalog/EmptyState.vue';
import WorkloadCard from '../WorkloadCard.vue';
import PinnedView from '../PinnedView.vue';

const mockListCardsFor = jest.fn();

jest.mock('vuex', () => ({
  ...jest.requireActual('vuex'),
  useStore: () => ({ getters: { 'i18n/t': (key: string) => key }, dispatch: jest.fn() }),
}));
jest.mock('vue-router', () => ({ useRoute: () => ({ params: { cluster: 'local' } }) }));
jest.mock('../../host', () => ({
  A2uiHostDialogs:      { template: '<div />' },
  A2uiRolloutCard:      { template: '<div />' },
  DEMO_INGRESS_DOMAIN:  'example',
  useDashboardA2uiHost: () => ({ views: { listCardsFor: mockListCardsFor } }),
}));
jest.mock('../../host/saved-views', () => ({ savedViewsVersion: ref(0) }));
jest.mock('../../host/view-context', () => ({ contextForResource: () => ({}) }));
jest.mock('../../live/cluster-tools', () => ({ WORKLOAD_TYPES: { Deployment: 'apps.deployment', StatefulSet: 'apps.statefulset' } }));

const deployment = { type: 'apps.deployment', metadata: { name: 'checkout', namespace: 'a2ui-demo' } };

async function mountCard() {
  const wrapper = shallowMount(WorkloadCard, {
    props:  { resource: deployment },
    global: { stubs: { EmptyState: { template: '<div class="empty"><slot /></div>' }, 'router-link': RouterLinkStub } },
  });

  await flushPromises();

  return wrapper;
}

describe('workloadCard', () => {
  beforeEach(() => {
    mockListCardsFor.mockReset();
    mockListCardsFor.mockResolvedValue([]);
  });

  it('shows an empty state when no card has been composed for the kind', async() => {
    expect((await mountCard()).findComponent(EmptyState).exists()).toBe(true);
  });

  it('says which kind has no card', async() => {
    expect((await mountCard()).findComponent(EmptyState).text()).toContain('a2uiDemo.card.empty');
  });

  it('links to Compose with the card location for the kind', async() => {
    const link = (await mountCard()).findComponent(RouterLinkStub);

    expect(link.props('to')).toStrictEqual({
      name: 'c-cluster-explorer-a2ui-compose', params: { cluster: 'local' }, query: { location: 'workloadCard:Deployment' }
    });
  });

  it('draws composed cards instead of the empty state', async() => {
    mockListCardsFor.mockResolvedValue([{ id: 'a2ui-view-1', title: 'Glance' }]);
    const wrapper = await mountCard();

    expect({ empty: wrapper.findComponent(EmptyState).exists(), cards: wrapper.findAllComponents(PinnedView).length }).toStrictEqual({ empty: false, cards: 1 });
  });
});
