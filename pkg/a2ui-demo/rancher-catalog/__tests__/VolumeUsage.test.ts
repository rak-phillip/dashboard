import { ref, shallowRef } from 'vue';
import { shallowMount } from '@vue/test-utils';
import VolumeUsage from '../VolumeUsage.vue';
import { VOLUME_KEY, type VolumeReading, type VolumeResolver } from '../live-volume';

function mountMeter(reading?: VolumeReading, error?: string) {
  const resolver = jest.fn(() => ({ reading: shallowRef(reading), error: ref(error) }));
  const wrapper = shallowMount(VolumeUsage, { props: { namespace: 'a2ui-demo', claim: 'notes-data' }, global: { provide: { [VOLUME_KEY as symbol]: resolver as VolumeResolver } } });

  return { wrapper, resolver };
}

const GiB = 1024 ** 3;

describe('volumeUsage', () => {
  it('asks the host for the claim', () => {
    const { resolver } = mountMeter();

    expect(resolver).toHaveBeenCalledWith({ namespace: 'a2ui-demo', claim: 'notes-data' });
  });

  it('fills the meter to the used share', () => {
    const { wrapper } = mountMeter({
      usedBytes: 18 * GiB, capacityBytes: 60 * GiB, scope: 'volume'
    });

    expect(wrapper.find('.fill').attributes('style')).toBe('width: 30%;');
  });

  it.each([
    [0.5, 'ok'],
    [0.85, 'warning'],
    [0.95, 'critical'],
  ])('at %p full uses the %p level', (share, level) => {
    const { wrapper } = mountMeter({
      usedBytes: share * 100, capacityBytes: 100, scope: 'volume'
    });

    expect(wrapper.find('.fill').classes()).toContain(level);
  });

  it('names the level in text, not only in color', () => {
    const { wrapper } = mountMeter({
      usedBytes: 95, capacityBytes: 100, scope: 'volume'
    });

    expect(wrapper.find('.status').text()).toBe('%a2uiDemo.volume.critical%');
  });

  it('says when the figures are the node\'s disk', () => {
    const { wrapper } = mountMeter({
      usedBytes: 18, capacityBytes: 60, scope: 'node'
    });

    expect(wrapper.find('.note').text()).toBe('%a2uiDemo.volume.nodeDisk%');
  });

  it('exposes the reading as a meter for assistive technology', () => {
    const { wrapper } = mountMeter({
      usedBytes: 18, capacityBytes: 60, scope: 'volume'
    });
    const meter = wrapper.find('[role="meter"]');

    expect({ now: meter.attributes('aria-valuenow'), max: meter.attributes('aria-valuemax') }).toStrictEqual({ now: '18', max: '60' });
  });

  it('explains an unmounted claim', () => {
    const { wrapper } = mountMeter(undefined, 'notMounted');

    expect(wrapper.find('.note').text()).toBe('%a2uiDemo.volume.notMounted%');
  });
});
