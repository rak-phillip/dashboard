import { nextTick } from 'vue';
import { shallowMount } from '@vue/test-utils';
import { RcButton } from '@components/RcButton';
import { LabeledInput } from '@components/Form/LabeledInput';
import { BadgeState } from '@components/BadgeState';
import ComponentInspector from '../ComponentInspector.vue';

const mockValidate = jest.fn(() => [] as string[]);

jest.mock('../../host/compose-inspector', () => ({
  ...jest.requireActual('../../host/compose-inspector'),
  validateEditedMessages: (...args: unknown[]) => mockValidate(...args),
}));

const messages = [
  { version: '1.0', createSurface: { surfaceId: 's', catalogId: 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json' } },
  {
    version:          '1.0',
    updateComponents: {
      surfaceId:  's',
      components: [
        {
          id: 'root', component: 'Section', title: 'Health', children: ['sum', 'tbl']
        },
        {
          id: 'sum', component: 'ResourceSummary', kind: { '@path': '/context/kind' }, name: { '@path': '/context/name' }, namespace: { '@path': '/context/namespace' }
        },
        {
          id: 'tbl', component: 'DataTable', title: 'Pods', columns: ['Name', 'Status'], children: { componentId: 'row', path: '/data/pods' }
        },
        {
          id: 'row', component: 'TableRow', cells: [{ '@path': 'name' }, { '@path': 'phase' }]
        },
      ],
    },
  },
];

describe('componentInspector', () => {
  beforeEach(() => {
    mockValidate.mockReset();
    mockValidate.mockReturnValue([]);
  });

  it('lists components in the outline and edits a title without calling the model', async() => {
    const wrapper = shallowMount(ComponentInspector, {
      props: {
        messages, catalogs: [], canUndo: false
      }
    });
    const titleInput = wrapper.findAllComponents(LabeledInput).find((i) => i.attributes('data-testid') === 'a2ui-inspector-field-title');

    titleInput?.vm.$emit('update:value', 'Deployment overview');
    await nextTick();

    const emitted = wrapper.emitted('update')?.[0]?.[0] as any[];

    expect(emitted?.[1]?.updateComponents?.components?.[0]?.title).toBe('Deployment overview');
  });

  it('renames a DataTable column heading when the table is selected', async() => {
    const wrapper = shallowMount(ComponentInspector, {
      props: {
        messages, catalogs: [], canUndo: false
      }
    });

    await wrapper.find('[data-testid="a2ui-inspector-node-tbl"]').trigger('click');
    const colInput = wrapper.findAllComponents(LabeledInput).find((i) => i.attributes('data-testid') === 'a2ui-inspector-field-columns-0');

    colInput?.vm.$emit('update:value', 'Pod');
    await nextTick();

    const emitted = wrapper.emitted('update')?.[0]?.[0] as any[];

    expect(emitted?.[1]?.updateComponents?.components?.[2]?.columns).toStrictEqual(['Pod', 'Status']);
  });

  it('shows bound properties as read-only binding chips', async() => {
    const wrapper = shallowMount(ComponentInspector, {
      props: {
        messages, catalogs: [], canUndo: false
      }
    });

    await wrapper.find('[data-testid="a2ui-inspector-node-sum"]').trigger('click');
    const chip = wrapper.findAllComponents(BadgeState).find((b) => b.attributes('data-testid') === 'a2ui-inspector-binding-name');

    expect(chip?.props('label')).toBe('/context/name');
  });

  it('blocks an invalid edit and shows the web_core validation error', async() => {
    mockValidate.mockReturnValue(['SCHEMA: invalid value']);
    const wrapper = shallowMount(ComponentInspector, {
      props: {
        messages, catalogs: [], canUndo: false
      }
    });
    const titleInput = wrapper.findAllComponents(LabeledInput).find((i) => i.attributes('data-testid') === 'a2ui-inspector-field-title');

    titleInput?.vm.$emit('update:value', 'Bad');
    await nextTick();

    expect({ emitted: wrapper.emitted('update'), hasError: wrapper.find('[data-testid="a2ui-inspector-error"]').exists() }).toStrictEqual({
      emitted:  undefined,
      hasError: true,
    });
  });

  it('emits undo when Undo is clicked', async() => {
    const wrapper = shallowMount(ComponentInspector, {
      props: {
        messages, catalogs: [], canUndo: true
      }
    });
    const undoBtn = wrapper.findAllComponents(RcButton).find((b) => b.attributes('data-testid') === 'a2ui-inspector-undo');

    await undoBtn?.trigger('click');

    expect(wrapper.emitted('undo')).toStrictEqual([[]]);
  });
});

describe('componentInspector drag and drop', () => {
  // A row of two texts under the root, so components can move between containers.
  const layout = [
    messages[0],
    {
      version:          '1.0',
      updateComponents: {
        surfaceId:  's',
        components: [
          {
            id: 'root', component: 'Column', children: ['intro', 'row']
          },
          {
            id: 'intro', component: 'Text', text: 'Intro'
          },
          {
            id: 'row', component: 'Row', children: ['a', 'b']
          },
          {
            id: 'a', component: 'Text', text: 'A'
          },
          {
            id: 'b', component: 'Text', text: 'B'
          },
        ],
      },
    },
  ];

  const mountInspector = (scope = { kind: 'Deployment', clusterWide: false }) => shallowMount(ComponentInspector, {
    props: {
      messages: layout, catalogs: [], canUndo: false, scope
    }
  });
  const childrenIn = (emitted: unknown, id: string) => ((emitted as any[])?.[1]?.updateComponents?.components ?? []).find((c: { id: string }) => c.id === id)?.children;
  // Pretend each outline row is 20px tall at the top of the page, so clientY picks the drop zone.
  const dragOver = async(wrapper: ReturnType<typeof mountInspector>, id: string, clientY: number) => {
    const node = wrapper.find(`[data-testid="a2ui-inspector-node-${ id }"]`);

    (node.element as HTMLElement).getBoundingClientRect = () => ({
      top: 0, height: 20, bottom: 20, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON: () => ({})
    });
    await node.trigger('dragover', { clientY });

    return node;
  };

  beforeEach(() => {
    mockValidate.mockReset();
    mockValidate.mockReturnValue([]);
  });

  it('makes movable components draggable and the root not', () => {
    const wrapper = mountInspector();

    expect({ root: wrapper.find('[data-testid="a2ui-inspector-node-root"]').attributes('draggable'), intro: wrapper.find('[data-testid="a2ui-inspector-node-intro"]').attributes('draggable') }).toStrictEqual({ root: 'false', intro: 'true' });
  });

  it('moves a component into a row when dropped on the middle of the row', async() => {
    const wrapper = mountInspector();

    await wrapper.find('[data-testid="a2ui-inspector-node-intro"]').trigger('dragstart');
    const row = await dragOver(wrapper, 'row', 10);

    await row.trigger('drop');

    expect(childrenIn(wrapper.emitted('update')?.[0]?.[0], 'row')).toStrictEqual(['a', 'b', 'intro']);
  });

  it('moves a component before another when dropped on its top edge', async() => {
    const wrapper = mountInspector();

    await wrapper.find('[data-testid="a2ui-inspector-node-intro"]').trigger('dragstart');
    const b = await dragOver(wrapper, 'b', 2);

    await b.trigger('drop');

    expect(childrenIn(wrapper.emitted('update')?.[0]?.[0], 'row')).toStrictEqual(['a', 'intro', 'b']);
  });

  it('shows where a drop will land', async() => {
    const wrapper = mountInspector();

    await wrapper.find('[data-testid="a2ui-inspector-node-intro"]').trigger('dragstart');
    const b = await dragOver(wrapper, 'b', 18);

    expect(b.classes()).toContain('drop-after');
  });

  it('refuses to drop a row inside itself', async() => {
    const wrapper = mountInspector();

    await wrapper.find('[data-testid="a2ui-inspector-node-row"]').trigger('dragstart');
    const a = await dragOver(wrapper, 'a', 10);

    await a.trigger('drop');

    expect(wrapper.emitted('update')).toBeUndefined();
  });

  it('adds a palette component where it is dropped', async() => {
    const wrapper = mountInspector();

    await wrapper.find('[data-testid="a2ui-inspector-palette-text"]').trigger('dragstart');
    const a = await dragOver(wrapper, 'a', 18);

    await a.trigger('drop');

    expect(childrenIn(wrapper.emitted('update')?.[0]?.[0], 'row')).toStrictEqual(['a', 'text', 'b']);
  });

  it('adds a pressed palette component inside the selected container', async() => {
    const wrapper = mountInspector();

    await wrapper.find('[data-testid="a2ui-inspector-node-row"]').trigger('click');
    await wrapper.find('[data-testid="a2ui-inspector-palette-status"]').trigger('click');

    expect(childrenIn(wrapper.emitted('update')?.[0]?.[0], 'row')).toStrictEqual(['a', 'b', 'status']);
  });

  it('adds a pressed palette component after a selected leaf', async() => {
    const wrapper = mountInspector();

    await wrapper.find('[data-testid="a2ui-inspector-node-intro"]').trigger('click');
    await wrapper.find('[data-testid="a2ui-inspector-palette-text"]').trigger('click');

    expect(childrenIn(wrapper.emitted('update')?.[0]?.[0], 'root')).toStrictEqual(['intro', 'text', 'row']);
  });

  it('adds nothing when the result fails validation', async() => {
    mockValidate.mockReturnValue(['INVALID: nope']);
    const wrapper = mountInspector();

    await wrapper.find('[data-testid="a2ui-inspector-palette-text"]').trigger('click');

    expect({ updates: wrapper.emitted('update'), error: wrapper.find('[data-testid="a2ui-inspector-error"]').exists() }).toStrictEqual({ updates: undefined, error: true });
  });

  it('offers cluster-wide components for a cluster-wide view', () => {
    const wrapper = mountInspector({ clusterWide: true } as never);

    expect(wrapper.find('[data-testid="a2ui-inspector-palette-unhealthyWorkloads"]').exists()).toBe(true);
  });
});

