import { nextTick } from 'vue';
import { shallowMount } from '@vue/test-utils';
import ComposePage from '../ComposePage.vue';
import ComposeRun from '../ComposeRun.vue';

jest.mock('vue-router', () => ({ useRoute: () => ({ query: {} }) }));

const heading = (wrapper: ReturnType<typeof shallowMount>) => wrapper.find('[data-testid="a2ui-compose-heading"]').text();
const subtitle = (wrapper: ReturnType<typeof shallowMount>) => wrapper.find('.subtitle').text();

describe('composePage', () => {
  it('is headed for composing a new view', () => {
    expect(heading(shallowMount(ComposePage))).toBe('%a2uiDemo.compose.title%');
  });

  it('explains composing in its subtitle', () => {
    expect(subtitle(shallowMount(ComposePage))).toBe('%a2uiDemo.compose.intro%');
  });

  it('names the draft being edited in its heading', async() => {
    const wrapper = shallowMount(ComposePage);

    wrapper.findComponent(ComposeRun).vm.$emit('editing', 'Troubleshooting');
    await nextTick();

    expect(heading(wrapper)).toBe('%a2uiDemo.compose.editingTitle%');
  });

  it('explains editing in its subtitle', async() => {
    const wrapper = shallowMount(ComposePage);

    wrapper.findComponent(ComposeRun).vm.$emit('editing', 'Troubleshooting');
    await nextTick();

    expect(subtitle(wrapper)).toBe('%a2uiDemo.compose.editingSubtitle%');
  });

  it('goes back to the new-view heading when editing ends', async() => {
    const wrapper = shallowMount(ComposePage);

    wrapper.findComponent(ComposeRun).vm.$emit('editing', 'Troubleshooting');
    await nextTick();
    wrapper.findComponent(ComposeRun).vm.$emit('editing', undefined);
    await nextTick();

    expect(heading(wrapper)).toBe('%a2uiDemo.compose.title%');
  });

  it('shows no banners', () => {
    expect(shallowMount(ComposePage).find('banner-stub').exists()).toBe(false);
  });
});
