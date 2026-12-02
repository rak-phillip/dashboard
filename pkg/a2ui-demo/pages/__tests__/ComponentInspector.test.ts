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
