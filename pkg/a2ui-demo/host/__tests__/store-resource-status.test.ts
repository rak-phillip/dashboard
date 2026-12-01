import {
  describe, it, expect, jest, beforeEach
} from '@jest/globals';
import { createStoreResourceResolver } from '../store-resource-status';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('createStoreResourceResolver', () => {
  let resources: Record<string, any>;
  let schemas: string[];
  let dispatch: jest.Mock<(...args: unknown[]) => Promise<unknown>>; // eslint-disable-line no-unused-vars
  let resolve: ReturnType<typeof createStoreResourceResolver>;

  const checkout = {
    kind:      'Deployment',
    namespace: 'a2ui-demo',
    name:      'checkout'
  };

  beforeEach(() => {
    resources = {};
    schemas = ['apps.deployment', 'apps.statefulset', 'apps.daemonset', 'pod'];
    dispatch = jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue({}); // eslint-disable-line no-unused-vars
    const store: any = {
      getters: {
        'cluster/schemaFor': (type: string) => (schemas.includes(type) ? { id: type } : undefined),
        'cluster/byId':      (type: string, id: string) => resources[`${ type }/${ id }`],
      },
      dispatch,
    };

    resolve = createStoreResourceResolver(store);
  });

  it('loads a resource through cluster/find the first time it is asked for', async() => {
    resolve(checkout);
    await flush();

    expect(dispatch).toHaveBeenCalledWith('cluster/find', {
      type: 'apps.deployment',
      id:   'a2ui-demo/checkout'
    });
  });

  it('loads each resource only once', async() => {
    resolve(checkout);
    resolve(checkout);
    await flush();

    expect(dispatch.mock.calls).toHaveLength(1);
  });

  it('returns nothing while the resource is still loading', () => {
    expect(resolve(checkout)).toBeUndefined();
  });

  it.each([
    ['Service', ['service']],
    ['Deployment', []],
  ])('returns nothing and loads nothing for %p without a supported schema', async(kind, available) => {
    schemas = available;

    expect(resolve({
      ...checkout,
      kind
    })).toBeUndefined();
    await flush();
    expect(dispatch.mock.calls).toStrictEqual([]);
  });

  it.each([
    ['Deployment', 'apps.deployment', {
      spec:   { replicas: 3 },
      status: { readyReplicas: 2 }
    }, {
      ready:   2,
      desired: 3
    }],
    ['Deployment', 'apps.deployment', {
      spec:   { replicas: 3 },
      status: {}
    }, {
      ready:   0,
      desired: 3
    }],
    ['StatefulSet', 'apps.statefulset', {
      spec:   { replicas: 1 },
      status: { readyReplicas: 1 }
    }, {
      ready:   1,
      desired: 1
    }],
    ['DaemonSet', 'apps.daemonset', {
      status: {
        numberReady:            4,
        desiredNumberScheduled: 5
      }
    }, {
      ready:   4,
      desired: 5
    }],
    ['Pod', 'pod', {
      spec:   { containers: [{}, {}] },
      status: { containerStatuses: [{ ready: true }, { ready: false }] }
    }, {
      ready:   1,
      desired: 2
    }],
  ])('counts ready and desired for a %p', (kind, type, resource, expected) => {
    resources[`${ type }/a2ui-demo/checkout`] = {
      ...resource,
      stateDisplay:    'Active',
      stateBackground: 'bg-success'
    };

    expect(resolve({
      ...checkout,
      kind
    })).toStrictEqual({
      ...expected,
      stateLabel: 'Active',
      stateColor: 'bg-success'
    });
  });

  it('reports a resource as missing once it leaves the store', () => {
    resources['apps.deployment/a2ui-demo/checkout'] = {
      spec:   { replicas: 3 },
      status: { readyReplicas: 3 }
    };
    resolve(checkout);
    delete resources['apps.deployment/a2ui-demo/checkout'];

    expect(resolve(checkout)).toStrictEqual({
      ready:   0,
      desired: 0,
      missing: true
    });
  });

  it('reports a resource as missing when cluster/find fails', async() => {
    dispatch.mockRejectedValue({ status: 404 });
    resolve(checkout);
    await flush();

    expect(resolve(checkout)).toStrictEqual({
      ready:   0,
      desired: 0,
      missing: true
    });
  });
});
