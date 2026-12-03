import { nextTick } from 'vue';
import { shallowMount } from '@vue/test-utils';
import EmptyState from '../EmptyState.vue';
import { DASHBOARD_CATALOG_ID, dashboardVueCatalog, rancherVueCatalog } from '..';
import { createSurface, mountSession, updateComponents, updateData } from '../../a2ui-vue/__tests__/utils/host';

const store = {
  getters:  { 'i18n/t': (key: string) => key, 'i18n/exists': () => true },
  dispatch: jest.fn(),
  commit:   jest.fn(),
};

// A List template over /data/claims with an EmptyState watching the same path.
const COMPONENTS = [
  {
    id: 'root', component: 'Column', children: ['list', 'empty']
  },
  {
    id: 'list', component: 'List', children: { componentId: 'item', path: '/data/claims' }
  },
  {
    id: 'item', component: 'Text', text: { '@path': 'name' }
  },
  {
    id: 'empty', component: 'EmptyState', '@catalogId': DASHBOARD_CATALOG_ID, rows: { '@path': '/data/claims' }, text: 'No PersistentVolumeClaims'
  },
];

async function render(data?: Record<string, unknown>) {
  const mounted = mountSession({ catalogs: [rancherVueCatalog, dashboardVueCatalog], provide: { store } });

  mounted.session.process([...createSurface({}), ...updateComponents(COMPONENTS), ...(data ? updateData('/data', data) : [])]);
  await nextTick();
  await nextTick();

  return mounted;
}

const emptyState = (wrapper: Awaited<ReturnType<typeof render>>['wrapper']) => wrapper.find('[data-testid="a2ui-empty-state"]');

describe('emptyState', () => {
  it('renders without validation errors', async() => {
    const { session } = await render({ claims: [] });

    expect(session.errors.value).toStrictEqual([]);
  });

  it('says what is absent when the list is empty', async() => {
    const { wrapper } = await render({ claims: [] });

    expect(emptyState(wrapper).text()).toBe('No PersistentVolumeClaims');
  });

  it('shows a loading line until the list is written', async() => {
    const { wrapper } = await render();

    expect(emptyState(wrapper).text()).toBe('%a2uiDemo.emptyState.loading%');
  });

  it('shows nothing once the list has items', async() => {
    const { wrapper } = await render({ claims: [{ name: 'navidrome-data' }] });

    expect(emptyState(wrapper).exists()).toBe(false);
  });

  it('appears when the list empties', async() => {
    const { wrapper, session } = await render({ claims: [{ name: 'navidrome-data' }] });

    session.process(updateData('/data/claims', []));
    await nextTick();
    await nextTick();

    expect(emptyState(wrapper).exists()).toBe(true);
  });

  it('shows content a host passes in place of its text', () => {
    const wrapper = shallowMount(EmptyState, { props: { rows: [], text: 'unused' }, slots: { default: '<a href="#">Compose one</a>' } });

    expect(wrapper.find('a').text()).toBe('Compose one');
  });
});
