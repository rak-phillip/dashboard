import { shallowMount } from '@vue/test-utils';
import { RadioGroup } from '@components/Form/Radio';
import { Checkbox } from '@components/Form/Checkbox';
import { RcCodeMirror } from '@components/RcCodeMirror';
import Tabbed from '@shell/components/Tabbed/index.vue';
import Tab from '@shell/components/Tabbed/Tab.vue';
import Tabs from '../Tabs.vue';
import ChoicePicker from '../ChoicePicker.vue';
import CodeBlock from '../CodeBlock.vue';

const OPTIONS = [{ label: 'Pod A', value: 'a' }, { label: 'Pod B', value: 'b' }];

describe('rancher Tabs', () => {
  it('renders shell Tabbed without URL-hash or extension tabs, one Tab per item', () => {
    const wrapper = shallowMount(Tabs, { props: { tabs: [{ title: 'Overview' }, { title: 'Logs' }] }, global: { renderStubDefaultSlot: true } });
    const tabbed = wrapper.findComponent(Tabbed);

    expect({
      useHash:           tabbed.props('useHash'),
      showExtensionTabs: tabbed.props('showExtensionTabs'),
      defaultTab:        tabbed.props('defaultTab'),
      labels:            wrapper.findAllComponents(Tab).map((tab) => tab.props('label')),
    }).toStrictEqual({
      useHash: false, showExtensionTabs: false, defaultTab: 'tab-0', labels: ['Overview', 'Logs']
    });
  });

  it('keeps the agent order by giving earlier tabs higher weights', () => {
    const wrapper = shallowMount(Tabs, { props: { tabs: [{ title: 'A' }, { title: 'B' }, { title: 'C' }] }, global: { renderStubDefaultSlot: true } });

    expect(wrapper.findAllComponents(Tab).map((tab) => tab.props('weight'))).toStrictEqual([3, 2, 1]);
  });
});

describe('rancher ChoicePicker', () => {
  it('uses RadioGroup for a mutually exclusive choice and emits a one-item list', () => {
    const wrapper = shallowMount(ChoicePicker, { props: { options: OPTIONS, value: ['b'] } });
    const radio = wrapper.findComponent(RadioGroup);

    radio.vm.$emit('update:value', 'a');

    expect({ value: radio.props('value'), emitted: wrapper.emitted('update:value') }).toStrictEqual({ value: 'b', emitted: [[['a']]] });
  });

  it('uses one Checkbox per option for multiple selection', () => {
    const wrapper = shallowMount(ChoicePicker, {
      props: {
        options: OPTIONS, value: ['a'], variant: 'multipleSelection'
      }
    });
    const boxes = wrapper.findAllComponents(Checkbox);

    boxes[1].vm.$emit('update:value', true);
    boxes[0].vm.$emit('update:value', false);

    expect({ checked: boxes.map((box) => box.props('value')), emitted: wrapper.emitted('update:value') }).toStrictEqual({ checked: [true, false], emitted: [[['a', 'b']], [[]]] });
  });
});

describe('codeBlock', () => {
  it.each([
    ['yaml', 'yaml'],
    ['json', 'json'],
    ['text', undefined],
    [undefined, undefined],
  ])('maps language %p to RcCodeMirror language %p, read-only', (language, expected) => {
    const editor = shallowMount(CodeBlock, { props: { content: 'line 1\nline 2', language } }).findComponent(RcCodeMirror);

    expect({
      language: editor.props('language'), readOnly: editor.props('readOnly'), value: editor.props('modelValue')
    }).toStrictEqual({
      language: expected, readOnly: true, value: 'line 1\nline 2'
    });
  });
});
