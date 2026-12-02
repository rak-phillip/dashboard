import { nextTick } from 'vue';
import { DASHBOARD_CATALOG_ID, dashboardVueCatalog, rancherVueCatalog } from '..';
import { createSurface, mountSession, updateComponents } from '../../a2ui-vue/__tests__/utils/host';

const store = {
  getters:  { 'i18n/t': (key: string) => key, 'i18n/exists': () => true },
  dispatch: jest.fn(),
  commit:   jest.fn(),
};

const ENTRIES = [
  {
    time: '16:09:53', title: 'Revision 3', detail: 'probe port 8080 → 8081', revision: 3, suspect: true
  },
  {
    time: '16:07:40', title: 'Revision 2', detail: 'env ORDERS_BATCH_SIZE changed', revision: 2, suspect: false
  },
];

const COMPONENTS = [
  {
    id: 'root', component: 'DataTable', '@catalogId': DASHBOARD_CATALOG_ID, title: 'What changed', columns: ['Time', 'Change', 'Detail'], emptyText: 'No changes', children: { componentId: 'row', path: '/entries' }
  },
  {
    id: 'row', component: 'TableRow', '@catalogId': DASHBOARD_CATALOG_ID, cells: [{ '@path': 'time' }, { '@path': 'title' }, { '@path': 'detail' }], highlight: { '@path': 'suspect' }, actions: ['diff']
  },
  {
    id: 'diff', component: 'Button', child: 'diffLabel', action: { event: { name: 'view_revision_diff', context: { revision: { '@path': 'revision' } } } }
  },
  {
    id: 'diffLabel', component: 'Text', text: 'View diff'
  },
];

async function render(entries: unknown[] = ENTRIES) {
  const mounted = mountSession({ catalogs: [rancherVueCatalog, dashboardVueCatalog], provide: { store } });

  mounted.session.process([...createSurface({ entries }), ...updateComponents(COMPONENTS)]);
  await nextTick();

  return mounted;
}

describe('dataTable in an agent surface', () => {
  it('renders without validation errors', async() => {
    const { session } = await render();

    expect(session.errors.value).toStrictEqual([]);
  });

  it('renders the column headings', async() => {
    const { wrapper } = await render();

    expect(wrapper.findAll('thead th[scope="col"]').map((th) => th.text())).toStrictEqual(['Time', 'Change', 'Detail']);
  });

  it('renders one row per data model item with its own cells', async() => {
    const { wrapper } = await render();

    expect(wrapper.findAll('tbody tr').map((tr) => tr.findAll('td').slice(0, 3).map((td) => td.text()))).toStrictEqual([
      ['16:09:53', 'Revision 3', 'probe port 8080 → 8081'],
      ['16:07:40', 'Revision 2', 'env ORDERS_BATCH_SIZE changed'],
    ]);
  });

  it('highlights the rows the data marks', async() => {
    const { wrapper } = await render();

    expect(wrapper.findAll('tbody tr').map((tr) => tr.classes('highlight'))).toStrictEqual([true, false]);
  });

  it('sends each row\'s own context from its button', async() => {
    const { wrapper, actions } = await render();

    await wrapper.findAll('tbody tr')[1].find('button').trigger('click');

    expect(actions.map((a) => ({ name: a.name, context: a.context }))).toStrictEqual([{ name: 'view_revision_diff', context: { revision: 2 } }]);
  });

  it('hides the buttons of rows whose data says so', async() => {
    const mounted = mountSession({ catalogs: [rancherVueCatalog, dashboardVueCatalog], provide: { store } });
    const rows = COMPONENTS.map((c) => (c.id === 'row' ? { ...c, showActions: { '@path': 'suspect' } } : c));

    mounted.session.process([...createSurface({ entries: ENTRIES }), ...updateComponents(rows)]);
    await nextTick();

    expect(mounted.wrapper.findAll('tbody tr').map((tr) => tr.find('button').exists())).toStrictEqual([true, false]);
  });

  it('shows the empty text when the list is empty', async() => {
    const { wrapper } = await render([]);

    expect({ table: wrapper.find('table').exists(), text: wrapper.find('.empty').text() }).toStrictEqual({ table: false, text: 'No changes' });
  });
});
