import { ref, shallowRef } from 'vue';
import { shallowMount } from '@vue/test-utils';
import ResourceMap from '../ResourceMap.vue';
import { RESOURCE_MAP_KEY, type ResourceMapResolver } from '../live-map';
import type { ResourceMapGraph } from '../../live/resource-map';

jest.mock('vue-router', () => ({ useRoute: () => ({ params: { cluster: 'local' } }) }));

const graph: ResourceMapGraph = {
  nodes: [
    {
      key: 'Deployment/notes', column: 'workload', kind: 'Deployment', name: 'notes', state: 'active', detail: '1/1 ready'
    },
    {
      key: 'Service/notes', column: 'service', kind: 'Service', name: 'notes', state: 'active'
    },
    {
      key: 'PersistentVolumeClaim/gone', column: 'storage', kind: 'PersistentVolumeClaim', name: 'gone', state: 'missing', error: true
    },
  ],
  edges: [{ from: 'Service/notes', to: 'Deployment/notes' }, { from: 'Deployment/notes', to: 'PersistentVolumeClaim/gone' }],
};

function mountMap(value?: ResourceMapGraph, error?: string) {
  const resolver = jest.fn(() => ({ graph: shallowRef(value), error: ref(error) }));
  const wrapper = shallowMount(ResourceMap, {
    props: {
      kind: 'Deployment', namespace: 'a2ui-demo', name: 'notes'
    },
    global: { provide: { [RESOURCE_MAP_KEY as symbol]: resolver as ResourceMapResolver }, stubs: { 'router-link': { template: '<a class="link"><slot /></a>' } } },
  });

  return { wrapper, resolver };
}

describe('resourceMap', () => {
  it('asks the host for the workload\'s map', () => {
    const { resolver } = mountMap(graph);

    expect(resolver).toHaveBeenCalledWith({
      kind: 'Deployment', namespace: 'a2ui-demo', name: 'notes'
    });
  });

  it('shows the non-empty columns in traffic order', () => {
    const { wrapper } = mountMap(graph);

    expect(wrapper.findAll('.column-title').map((h) => h.text())).toStrictEqual(['%a2uiDemo.map.column.service%', '%a2uiDemo.map.column.workload%', '%a2uiDemo.map.column.storage%']);
  });

  it('links existing parts to their pages but not missing ones', () => {
    const { wrapper } = mountMap(graph);

    expect(wrapper.findAll('.link').map((a) => a.text())).toStrictEqual(['notes', 'notes']);
  });

  it('marks a missing part as an error', () => {
    const { wrapper } = mountMap(graph);

    expect(wrapper.findAll('.node.error')).toHaveLength(1);
  });

  it('lists every connection for screen readers', () => {
    const { wrapper } = mountMap(graph);

    expect(wrapper.findAll('.sr-only li').map((li) => li.text())).toStrictEqual(['Service notes → Deployment notes', 'Deployment notes → PersistentVolumeClaim gone']);
  });

  it('shows the host\'s error instead of a map', () => {
    const { wrapper } = mountMap(undefined, 'forbidden');

    expect(wrapper.find('.note').text()).toBe('forbidden');
  });
});
