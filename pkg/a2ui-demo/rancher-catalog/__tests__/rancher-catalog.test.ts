import { nextTick } from 'vue';
import { shallowMount } from '@vue/test-utils';
import { RcButton } from '@components/RcButton';
import { RcSeparator } from '@components/RcSeparator';
import { LabeledInput } from '@components/Form/LabeledInput';
import { RcSection } from '@components/RcSection';
import Button from '../Button.vue';
import Divider from '../Divider.vue';
import TextField from '../TextField.vue';
import Card from '../Card.vue';
import { rancherVueCatalog } from '..';
import { createSurface, mountSession, updateComponents } from '../../a2ui-vue/__tests__/utils/host';

// Rancher Components that call useI18n(useStore()) throw without an injected store.
const store = {
  getters:  { 'i18n/t': (key: string) => key, 'i18n/exists': () => true },
  dispatch: jest.fn(),
  commit:   jest.fn(),
};

describe('rancher catalog', () => {
  describe('button', () => {
    it.each([
      ['primary', 'primary'],
      ['default', 'secondary'],
      ['borderless', 'link'],
      [undefined, 'secondary'],
      ['unknown', 'secondary'],
    ])('maps variant %p to RcButton %p', (variant, expected) => {
      const wrapper = shallowMount(Button, { props: { variant } });

      expect(wrapper.findComponent(RcButton).props('variant')).toBe(expected);
    });

    it.each([
      [undefined, false],
      [true, false],
      [false, true],
    ])('with isValid %p sets disabled %p', (isValid, disabled) => {
      const wrapper = shallowMount(Button, { props: { isValid } });

      expect(wrapper.findComponent(RcButton).attributes('disabled')).toBe(String(disabled));
    });

    it('calls the action on click', () => {
      const action = jest.fn();
      const wrapper = shallowMount(Button, { props: { action } });

      wrapper.findComponent(RcButton).vm.$emit('click');

      expect(action).toHaveBeenCalledWith();
    });
  });

  it.each([
    ['vertical', 'vertical'],
    ['horizontal', 'horizontal'],
    [undefined, 'horizontal'],
  ])('divider maps axis %p to RcSeparator orientation %p', (axis, orientation) => {
    const wrapper = shallowMount(Divider, { props: { axis } });

    expect(wrapper.findComponent(RcSeparator).props('orientation')).toBe(orientation);
  });

  describe('textField', () => {
    it.each([
      ['shortText', 'text'],
      ['number', 'number'],
      ['obscured', 'password'],
      ['longText', 'multiline'],
      [undefined, 'text'],
    ])('maps variant %p to LabeledInput type %p', (variant, type) => {
      const wrapper = shallowMount(TextField, { props: { variant } });

      expect(wrapper.findComponent(LabeledInput).attributes('type')).toBe(type);
    });

    it('turns validation errors into LabeledInput rules', () => {
      const wrapper = shallowMount(TextField, { props: { validationErrors: ['Port is required', 'Too long'] } });
      const rules = (wrapper.findComponent(LabeledInput).vm.$attrs.rules ?? wrapper.findComponent(LabeledInput).props('rules')) as (() => string)[];

      expect(rules.map((rule) => rule())).toStrictEqual(['Port is required', 'Too long']);
    });

    it('re-emits value updates', () => {
      const wrapper = shallowMount(TextField, { props: { value: '8081' } });

      wrapper.findComponent(LabeledInput).vm.$emit('update:value', '8080');

      expect(wrapper.emitted('update:value')).toStrictEqual([['8080']]);
    });
  });

  it('card renders an RcSection without a header', () => {
    const wrapper = shallowMount(Card);
    const section = wrapper.findComponent(RcSection);

    expect({ mode: section.props('mode'), expandable: section.props('expandable') }).toStrictEqual({ mode: 'no-header', expandable: false });
  });

  it('renders agent messages with Rancher Components and writes input back through LabeledInput', async() => {
    const { wrapper, session, actions } = mountSession({ catalogs: [rancherVueCatalog], provide: { store } });

    session.process([
      ...createSurface({ port: '8081' }),
      ...updateComponents([
        {
          id: 'root', component: 'Card', child: 'column'
        },
        {
          id: 'column', component: 'Column', children: ['port', 'rule', 'go']
        },
        {
          id: 'port', component: 'TextField', label: 'Port', value: { '@path': '/port' }
        },
        { id: 'rule', component: 'Divider' },
        {
          id:        'go',
          component: 'Button',
          variant:   'primary',
          child:     'go_label',
          action:    { event: { name: 'go', context: { port: { '@path': '/port' } } } }
        },
        {
          id: 'go_label', component: 'Text', text: 'Go'
        },
      ]),
    ]);
    await nextTick();

    // LabeledInput forwards fallthrough attributes to its <input>, not its root.
    await wrapper.find('input[data-a2ui-id="port"]').setValue('8080');
    await wrapper.findComponent(RcButton).trigger('click');

    expect({
      errors:     session.errors.value,
      section:    wrapper.findComponent(RcSection).exists(),
      separator:  wrapper.findComponent(RcSeparator).exists(),
      context:    actions.map(({ context }) => context),
      buttonText: wrapper.findComponent(RcButton).text(),
    }).toStrictEqual({
      errors: [], section: true, separator: true, context: [{ port: '8080' }], buttonText: 'Go'
    });
  });
});
