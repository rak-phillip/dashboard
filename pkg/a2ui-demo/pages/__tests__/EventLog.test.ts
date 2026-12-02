import { shallowMount } from '@vue/test-utils';
import EventLog from '../EventLog.vue';
import type { LogEntry } from '../types';

function mountLog(entries: LogEntry[]) {
  return shallowMount(EventLog, { props: { entries } });
}

describe('eventLog', () => {
  it('renders nothing before there are entries', () => {
    const wrapper = mountLog([]);

    expect(wrapper.find('.event-log').exists()).toBe(false);
  });

  it('shows the heading once there is an entry', () => {
    const wrapper = mountLog([{ kind: 'tool', summary: 'list_pods' }]);

    expect(wrapper.find('h2').text()).toBe('%a2uiDemo.page.log%');
  });

  it('renders one row per entry', () => {
    const wrapper = mountLog([{ kind: 'tool', summary: 'list_pods' }, { kind: 'error', summary: 'relay failed' }]);

    expect(wrapper.findAll('[data-testid="a2ui-demo-log"] li')).toHaveLength(2);
  });
});
