import { effectScope } from 'vue';
import { createResourceMapResolver } from '../resource-map';

describe('createResourceMapResolver', () => {
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('reads the workload and the namespace\'s routing, pods and claims', async() => {
    const get = jest.fn((type: string) => Promise.resolve(type === 'apps.deployment' ? {
      kind: 'Deployment', metadata: { name: 'notes' }, spec: {}
    } : { data: [] }));
    const scope = effectScope();
    const map = scope.run(() => createResourceMapResolver(get, 60_000)({
      kind: 'Deployment', namespace: 'a2ui-demo', name: 'notes'
    }));

    await flush();
    scope.stop();

    expect({ calls: get.mock.calls.map(([type]) => type), nodes: map?.graph.value?.nodes.length }).toStrictEqual({ calls: ['apps.deployment', 'service', 'networking.k8s.io.ingress', 'pod', 'persistentvolumeclaim'], nodes: 1 });
  });

  it('rejects a kind it cannot map without reading', () => {
    const get = jest.fn();
    const map = createResourceMapResolver(get)({
      kind: 'Service', namespace: 'a2ui-demo', name: 'notes'
    });

    expect({ error: !!map.error.value, calls: get.mock.calls }).toStrictEqual({ error: true, calls: [] });
  });

  it('reports a read failure', async() => {
    const scope = effectScope();
    const map = scope.run(() => createResourceMapResolver(() => Promise.reject(new Error('forbidden')), 60_000)({
      kind: 'Deployment', namespace: 'a2ui-demo', name: 'notes'
    }));

    await flush();
    scope.stop();

    expect(map?.error.value).toBe('forbidden');
  });
});
