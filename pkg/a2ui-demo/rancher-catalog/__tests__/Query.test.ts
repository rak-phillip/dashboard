import { nextTick, ref, shallowRef } from 'vue';
import { DASHBOARD_CATALOG_ID, dashboardVueCatalog, rancherVueCatalog } from '..';
import { QUERY_KEY, type QueryResolver, type QueryRow } from '../live-query';
import { createSurface, mountSession, updateComponents } from '../../a2ui-vue/__tests__/utils/host';

const store = {
  getters:  { 'i18n/t': (key: string) => key, 'i18n/exists': () => true },
  dispatch: jest.fn(),
  commit:   jest.fn(),
};

const COMPONENTS = [
  {
    id: 'root', component: 'Column', children: ['pods', 'table']
  },
  {
    id: 'pods', component: 'Query', '@catalogId': DASHBOARD_CATALOG_ID, kind: 'Pod', namespace: 'a2ui-demo', labelSelector: 'app=orders', rows: { '@path': '/data/pods' }
  },
  {
    id: 'table', component: 'DataTable', '@catalogId': DASHBOARD_CATALOG_ID, columns: ['Pod', 'Ready', 'Restarts'], emptyText: 'No pods', children: { componentId: 'row', path: '/data/pods' }
  },
  {
    id: 'row', component: 'TableRow', '@catalogId': DASHBOARD_CATALOG_ID, cells: [{ '@path': 'name' }, { '@path': 'ready' }, { '@path': 'restarts' }], highlight: { '@path': 'unhealthy' }
  },
];

const pod = (name: string, ready: string, restarts: number, unhealthy: boolean): QueryRow => ({
  id: `Pod/a2ui-demo/${ name }`, kind: 'Pod', name, namespace: 'a2ui-demo', ready, restarts, unhealthy, health: unhealthy ? 'Unhealthy' : 'Healthy', age: '1m'
});

async function render(initial: QueryRow[]) {
  const rows = shallowRef<QueryRow[] | undefined>(initial);
  const resolver = jest.fn(() => ({ rows, error: ref<string>() }));
  const mounted = mountSession({ catalogs: [rancherVueCatalog, dashboardVueCatalog], provide: { store, [QUERY_KEY as symbol]: resolver as QueryResolver } });

  mounted.session.process([...createSurface({}), ...updateComponents(COMPONENTS)]);
  await nextTick();
  await nextTick();

  return {
    ...mounted, rows, resolver
  };
}

const cells = (wrapper: Awaited<ReturnType<typeof render>>['wrapper']) => wrapper.findAll('tbody tr').map((tr) => tr.findAll('td').slice(0, 3).map((td) => td.text()));

describe('query in an agent surface', () => {
  it('renders without validation errors', async() => {
    const { session } = await render([]);

    expect(session.errors.value).toStrictEqual([]);
  });

  it('asks the host to run the declared query', async() => {
    const { resolver } = await render([]);

    expect(resolver).toHaveBeenCalledWith({
      kind: 'Pod', namespace: 'a2ui-demo', labelSelector: 'app=orders', onlyUnhealthy: false, every: undefined
    });
  });

  it('writes the host\'s rows to the bound path, where a DataTable template renders them', async() => {
    const { wrapper } = await render([pod('orders-a', '1/1', 0, false), pod('orders-b', '0/1', 21, true)]);

    expect(cells(wrapper)).toStrictEqual([['orders-a', '1/1', '0'], ['orders-b', '0/1', '21']]);
  });

  it('highlights rows the host marks unhealthy', async() => {
    const { wrapper } = await render([pod('orders-a', '1/1', 0, false), pod('orders-b', '0/1', 21, true)]);

    expect(wrapper.findAll('tbody tr').map((tr) => tr.classes('highlight'))).toStrictEqual([false, true]);
  });

  it('updates the table when the host\'s rows change, with no agent message', async() => {
    const { wrapper, rows } = await render([pod('orders-a', '1/1', 0, false)]);

    rows.value = [pod('orders-a', '1/1', 0, false), pod('orders-c', '1/1', 0, false)];
    await nextTick();
    await nextTick();

    expect(cells(wrapper).map((r) => r[0])).toStrictEqual(['orders-a', 'orders-c']);
  });
});

describe('query by relationship', () => {
  it('asks the host for what one workload uses', async() => {
    const resolver = jest.fn(() => ({ rows: shallowRef<QueryRow[] | undefined>([]), error: ref<string>() }));
    const { session } = mountSession({ catalogs: [rancherVueCatalog, dashboardVueCatalog], provide: { store, [QUERY_KEY as symbol]: resolver as QueryResolver } });

    session.process([...createSurface({}), ...updateComponents([
      {
        id: 'root', component: 'Column', children: ['claims']
      },
      {
        id: 'claims', component: 'Query', '@catalogId': DASHBOARD_CATALOG_ID, kind: 'PersistentVolumeClaim,ConfigMap,Secret', namespace: 'a2ui-demo', relatedKind: 'Deployment', relatedName: 'navidrome', rows: { '@path': '/data/claims' }
      },
    ])]);
    await nextTick();

    expect(resolver).toHaveBeenCalledWith({
      kind: 'PersistentVolumeClaim,ConfigMap,Secret', namespace: 'a2ui-demo', labelSelector: undefined, onlyUnhealthy: false, every: undefined, relatedKind: 'Deployment', relatedName: 'navidrome'
    });
  });
});
