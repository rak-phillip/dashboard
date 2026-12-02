import { ref, shallowRef } from 'vue';
import { shallowMount } from '@vue/test-utils';
import UsageSparkline from '../UsageSparkline.vue';
import { USAGE_KEY, type UsageResolver, type UsageSample } from '../live-usage';

const MiB = 1024 ** 2;

function mountTile(samples: UsageSample[], options: { limit?: number; request?: number; error?: string; metric?: string } = {}) {
  const resolver = jest.fn(() => ({
    samples: shallowRef(samples), request: ref(options.request), limit: ref(options.limit), pods: ref(2), error: ref(options.error)
  }));
  const wrapper = shallowMount(UsageSparkline, {
    props: {
      kind: 'Deployment', namespace: 'a2ui-demo', name: 'orders', metric: options.metric ?? 'memory'
    },
    global: { provide: { [USAGE_KEY as symbol]: resolver as UsageResolver } },
  });

  return { wrapper, resolver };
}

const samples = [{ time: 1, value: 7 * MiB }, { time: 2, value: 8 * MiB }, { time: 3, value: 14 * MiB }];

describe('usageSparkline', () => {
  it('asks the host for the workload\'s usage', () => {
    const { resolver } = mountTile(samples);

    expect(resolver).toHaveBeenCalledWith({
      kind: 'Deployment', namespace: 'a2ui-demo', name: 'orders', metric: 'memory'
    });
  });

  it('shows the latest sample as the value', () => {
    const { wrapper } = mountTile(samples);

    expect(wrapper.find('.value').text()).toBe('14.0 MiB');
  });

  it('names the limit it is measured against', () => {
    const { wrapper } = mountTile(samples, { limit: 128 * MiB });

    expect(wrapper.find('.of').text()).toBe('%a2uiDemo.usage.of.limit%');
  });

  it('draws the limit as a reference line', () => {
    const { wrapper } = mountTile(samples, { limit: 128 * MiB });

    expect(wrapper.find('line.reference').exists()).toBe(true);
  });

  it('draws one line point per sample', () => {
    const { wrapper } = mountTile(samples);

    expect(wrapper.find('path.line').attributes('d')?.split(/[ML]/).filter(Boolean)).toHaveLength(3);
  });

  it('formats CPU in millicores', () => {
    const { wrapper } = mountTile([{ time: 1, value: 0.0002 }, { time: 2, value: 0.25 }], { metric: 'cpu' });

    expect(wrapper.find('.value').text()).toBe('250m');
  });

  it('waits for a second sample before drawing', () => {
    const { wrapper } = mountTile([samples[0]]);

    expect(wrapper.find('svg').exists()).toBe(false);
  });

  it('shows the host\'s error instead of a chart', () => {
    const { wrapper } = mountTile([], { error: 'forbidden' });

    expect(wrapper.find('.note').text()).toBe('forbidden');
  });

  it('says so in a host without usage', () => {
    const wrapper = shallowMount(UsageSparkline, {
      props: {
        kind: 'Deployment', namespace: 'a2ui-demo', name: 'orders', metric: 'cpu'
      }
    });

    expect(wrapper.find('.note').text()).toBe('%a2uiDemo.usage.unavailable%');
  });

  it('lists every sample in a table for screen readers', () => {
    const { wrapper } = mountTile(samples);

    expect(wrapper.findAll('table tr')).toHaveLength(3);
  });

  it('shows a sample on keyboard focus with the arrow keys', async() => {
    const { wrapper } = mountTile(samples);

    await wrapper.find('svg').trigger('keydown', { key: 'ArrowLeft' });

    expect(wrapper.find('.tooltip').text()).toContain('8.0 MiB');
  });
});
