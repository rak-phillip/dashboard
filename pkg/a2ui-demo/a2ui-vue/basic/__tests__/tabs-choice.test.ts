import { nextTick } from 'vue';
import { createSurface, mountSession, updateComponents } from '../../__tests__/utils/host';

const COMPONENTS = [
  {
    id: 'root', component: 'Column', children: ['tabs', 'pick']
  },
  {
    id: 'tabs', component: 'Tabs', tabs: [{ title: 'Overview', child: 'a' }, { title: { '@path': '/second' }, child: 'b' }]
  },
  {
    id: 'a', component: 'Text', text: 'First panel'
  },
  {
    id: 'b', component: 'Text', text: 'Second panel'
  },
  {
    id:        'pick',
    component: 'ChoicePicker',
    label:     'Pod',
    options:   [{ label: 'Pod A', value: 'a' }, { label: 'Pod B', value: 'b' }],
    value:     { '@path': '/choice' },
  },
];

async function render() {
  const mounted = mountSession();

  mounted.session.process([...createSurface({ second: 'Logs', choice: ['a'] }), ...updateComponents(COMPONENTS)]);
  await nextTick();

  return mounted;
}

describe('basic Tabs and ChoicePicker', () => {
  it('renders tab titles from nested bindings', async() => {
    const { wrapper, session } = await render();

    expect({ errors: session.errors.value, titles: wrapper.findAll('[role="tab"]').map((tab) => tab.text()) }).toStrictEqual({ errors: [], titles: ['Overview', 'Logs'] });
  });

  it('shows one panel at a time and switches on click', async() => {
    const { wrapper } = await render();
    const visible = () => wrapper.findAll('[role="tabpanel"]').filter((panel) => panel.isVisible()).map((panel) => panel.text());

    const before = visible();

    await wrapper.findAll('[role="tab"]')[1].trigger('click');

    expect({ before, after: visible() }).toStrictEqual({ before: ['First panel'], after: ['Second panel'] });
  });

  it('moves between tabs with the arrow keys', async() => {
    const { wrapper } = await render();

    await wrapper.find('[role="tablist"]').trigger('keydown', { key: 'ArrowRight' });

    expect(wrapper.findAll('[role="tab"]').map((tab) => tab.attributes('aria-selected'))).toStrictEqual(['false', 'true']);
  });

  it('writes a mutually exclusive choice back as a one-item list', async() => {
    const { wrapper, session } = await render();

    await wrapper.findAll('input[type="radio"]')[1].setValue(true);

    expect(session.processor.getSurface('test-surface')?.dataModel.get('/choice')).toStrictEqual(['b']);
  });
});
