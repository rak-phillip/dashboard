import { createClusterTools, trimEndpointSlices, trimService } from '../cluster-tools';
import { planWorkloadChange } from '../change-plan';

const SERVICE = {
  kind:     'Service',
  metadata: {
    name: 'checkout', namespace: 'a2ui-demo', resourceVersion: '900', annotations: { secret: 'x' }
  },
  spec: {
    type:      'ClusterIP',
    clusterIP: '10.43.0.10',
    selector:  { app: 'checkout' },
    ports:     [{
      name: 'http', port: 80, targetPort: 80, protocol: 'TCP'
    }]
  },
};

const slice = (service: string, endpoints: Record<string, unknown>[], port = 80) => ({
  metadata: { labels: { 'kubernetes.io/service-name': service } },
  ports:    [{
    name: 'http', port, protocol: 'TCP'
  }],
  endpoints,
});
const endpoint = (pod: string, ready: boolean) => ({
  addresses:  ['10.42.0.1'],
  conditions: {
    ready, serving: ready, terminating: false
  },
  targetRef: { kind: 'Pod', name: pod }
});

describe('trimService', () => {
  it('keeps selector and ports, not annotations', () => {
    expect(trimService(SERVICE)).toStrictEqual({
      name:      'checkout',
      type:      'ClusterIP',
      clusterIP: '10.43.0.10',
      selector:  { app: 'checkout' },
      ports:     [{
        name: 'http', port: 80, targetPort: 80, protocol: 'TCP'
      }],
    });
  });
});

describe('trimEndpointSlices', () => {
  it('keeps only the slices of the named Service and counts ready endpoints', () => {
    const result = trimEndpointSlices([
      slice('checkout', [endpoint('checkout-a', false), endpoint('checkout-b', true)]),
      slice('inventory', [endpoint('inventory-a', true)]),
    ], 'checkout');

    expect({
      slices: result.slices, ports: result.ports, ready: result.ready, total: result.total, pods: result.endpoints.map((e) => e.pod)
    }).toStrictEqual({
      slices: 1,
      ports:  [{
        name: 'http', port: 80, protocol: 'TCP'
      }],
      ready: 1,
      total: 2,
      pods:  ['checkout-a', 'checkout-b']
    });
  });

  it('reports no endpoints for a Service without slices', () => {
    expect(trimEndpointSlices([], 'checkout')).toStrictEqual({
      service: 'checkout', slices: 0, ports: [], endpoints: [], ready: 0, total: 0
    });
  });
});

describe('Service tools', () => {
  it('reads Services and EndpointSlices only in its namespace', async() => {
    const get = jest.fn(async(type: string) => (type === 'service' ? { data: [SERVICE] } : { data: [slice('checkout', [])] }));
    const tools = createClusterTools(get, 'a2ui-demo');

    await tools.run('list_services', {});
    await tools.run('list_endpoints', { service: 'checkout' });

    expect(get.mock.calls).toStrictEqual([['service', 'a2ui-demo'], ['discovery.k8s.io.endpointslice', 'a2ui-demo']]);
  });

  it('reads one Service by namespaced id', async() => {
    const get = jest.fn().mockResolvedValue(SERVICE);

    await createClusterTools(get, 'a2ui-demo').run('get_service', { name: 'checkout' });

    expect(get).toHaveBeenCalledWith('service', 'a2ui-demo/checkout');
  });

  it.each([
    ['get_service', { name: '../kube-system/kubernetes' }],
    ['list_endpoints', { service: 'a/b' }],
  ])('%s rejects a malformed name without calling the cluster', async(tool, input) => {
    const get = jest.fn();
    const result = await createClusterTools(get, 'a2ui-demo').run(tool, input);

    expect({ ok: result.ok, called: get.mock.calls.length }).toStrictEqual({ ok: false, called: 0 });
  });
});

describe('planWorkloadChange for a Service', () => {
  const target = {
    kind: 'Service', namespace: 'a2ui-demo', name: 'checkout'
  };

  it('builds a guarded targetPort change', () => {
    const plan = planWorkloadChange({
      ...target, change: 'targetPort', value: '8080'
    }, SERVICE);

    expect(plan.ok && {
      operations: plan.operations, guards: plan.guards, port: plan.target.port
    }).toStrictEqual({
      operations: [{
        op: 'replace', path: '/spec/ports/0/targetPort', value: 8080
      }],
      guards: [
        {
          op: 'test', path: '/metadata/resourceVersion', value: '900'
        },
        {
          op: 'test', path: '/spec/ports/0/targetPort', value: 80
        },
      ],
      port: 'http',
    });
  });

  it('accepts a named target port', () => {
    const plan = planWorkloadChange({
      ...target, change: 'targetPort', value: 'http'
    }, SERVICE);

    expect(plan.ok && plan.to).toBe('http');
  });

  it('chooses a port by name on a multi-port Service', () => {
    const multi = {
      ...SERVICE,
      spec: {
        ...SERVICE.spec,
        ports: [{
          name: 'metrics', port: 9090, targetPort: 9090
        }, {
          name: 'http', port: 80, targetPort: 80
        }]
      }
    };
    const plan = planWorkloadChange({
      ...target, change: 'targetPort', port: 'http', value: 8080
    }, multi);

    expect(plan.ok && plan.operations[0].path).toBe('/spec/ports/1/targetPort');
  });

  it.each([
    ['a workload change on a Service', { change: 'image', value: 'nginx:1' }, 'unsupportedChange'],
    ['an unknown Service port', {
      change: 'targetPort', port: 'grpc', value: 8080
    }, 'unknownPort'],
    ['port 0', { change: 'targetPort', value: 0 }, 'invalidPort'],
    ['an invalid port name', { change: 'targetPort', value: 'HTTP_PORT' }, 'invalidPort'],
    ['the current target port', { change: 'targetPort', value: 80 }, 'unchanged'],
  ])('rejects %s', (_label, change, reason) => {
    expect(planWorkloadChange({ ...target, ...change }, SERVICE)).toStrictEqual({ ok: false, reason });
  });

  it('rejects a port selection on a multi-port Service without a port', () => {
    const multi = { ...SERVICE, spec: { ...SERVICE.spec, ports: [{ name: 'a', port: 1 }, { name: 'b', port: 2 }] } };

    expect(planWorkloadChange({
      ...target, change: 'targetPort', value: 8080
    }, multi)).toStrictEqual({ ok: false, reason: 'unknownPort' });
  });

  it('rejects targetPort on a Deployment', () => {
    const deployment = {
      kind: 'Deployment', metadata: { name: 'checkout', namespace: 'a2ui-demo' }, spec: { template: { spec: { containers: [] } } }
    };

    expect(planWorkloadChange({
      kind: 'Deployment', namespace: 'a2ui-demo', name: 'checkout', change: 'targetPort', value: 8080
    }, deployment)).toStrictEqual({ ok: false, reason: 'unsupportedChange' });
  });
});
