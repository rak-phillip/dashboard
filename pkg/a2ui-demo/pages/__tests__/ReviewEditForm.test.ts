import { shallowMount } from '@vue/test-utils';
import { LabeledInput } from '@components/Form/LabeledInput';
import { RcButton } from '@components/RcButton';
import ReviewEditForm from '../ReviewEditForm.vue';

function mountForm(values: Record<string, string | number>, labels?: Record<string, string>) {
  return shallowMount(ReviewEditForm, { props: { values, labels } });
}

describe('reviewEditForm', () => {
  it('shows one field per editable value', () => {
    const wrapper = mountForm({ name: 'web', replicas: 2 });

    expect(wrapper.findAllComponents(LabeledInput)).toHaveLength(2);
  });

  it('uses a provided label over the field name', () => {
    const wrapper = mountForm({ value: 8080 }, { value: 'New value' });

    expect(wrapper.findComponent(LabeledInput).props('label')).toBe('New value');
  });

  it('sends the edited values when the check is asked for', async() => {
    const wrapper = mountForm({ value: 8081 });

    wrapper.findComponent(LabeledInput).vm.$emit('update:value', '8080');
    await wrapper.findAllComponents(RcButton)[1].trigger('click');

    expect(wrapper.emitted('revise')).toStrictEqual([[{ value: '8080' }]]);
  });

  it('sends nothing before the check is asked for', () => {
    const wrapper = mountForm({ value: 8081 });

    wrapper.findComponent(LabeledInput).vm.$emit('update:value', '8080');

    expect(wrapper.emitted('revise')).toBeUndefined();
  });

  it('discards without sending values', async() => {
    const wrapper = mountForm({ value: 8081 });

    await wrapper.findAllComponents(RcButton)[0].trigger('click');

    expect({ cancel: wrapper.emitted('cancel'), revise: wrapper.emitted('revise') }).toStrictEqual({ cancel: [[]], revise: undefined });
  });
});
