import {
  compare, emptyWatchState, observe, watchTargets, type Observation, type WatchState
} from '../view-watch';
import { notificationFor } from '../view-watcher';

const DASHBOARD = 'urn:rancher:a2ui:catalog:dashboard:v1';

const messages = [
  { version: '1.0', createSurface: { surfaceId: 's', catalogId: 'basic' } },
  {
    version:         '1.0',
    updateDataModel: {
      surfaceId: 's',
      path:      '/',
      value:     {
        workload: {
          kind: 'Deployment', namespace: 'a2ui-demo', name: 'checkout'
        }
      }
    }
  },
  {
    version:          '1.0',
    updateComponents: {
      surfaceId:  's',
      components: [
        {
          id: 'root', component: 'Column', children: ['a', 'b', 'c', 'd']
        },
        {
          id: 'a', component: 'ResourceSummary', '@catalogId': DASHBOARD, kind: { '@path': '/workload/kind' }, namespace: { '@path': '/workload/namespace' }, name: { '@path': '/workload/name' }
        },
        {
          id: 'b', component: 'ResourceList', '@catalogId': DASHBOARD, kind: 'Workload', onlyUnhealthy: true
        },
        {
          id: 'c', component: 'ResourceList', '@catalogId': DASHBOARD, kind: 'Pod', namespace: { '@path': '/context/namespace' }
        },
        {
          id: 'd', component: 'ResourceSummary', '@catalogId': DASHBOARD, kind: 'Deployment', namespace: 'a2ui-demo', name: 'checkout'
        },
      ],
    },
  },
];

const obs = (name: string, unhealthy: boolean, label = unhealthy ? '0/1 ready' : '1/1 ready'): Observation => ({
  kind: 'Deployment', namespace: 'a2ui-demo', name, unhealthy, label
});

const baselined = (...observations: Observation[]): WatchState => compare(emptyWatchState(), observations).state;

describe('watchTargets', () => {
  it('finds live components, resolving bindings and de-duplicating', () => {
    expect(watchTargets(messages)).toStrictEqual([
      {
        kind: 'Deployment', namespace: 'a2ui-demo', name: 'checkout'
      },
      {
        kind: 'Workload', namespace: undefined, labelSelector: undefined
      },
    ]);
  });

  it('finds nothing in a view without live components', () => {
    expect(watchTargets([{
      updateComponents: {
        surfaceId:  's',
        components: [{
          id: 'root', component: 'Text', text: 'hi'
        }]
      }
    }])).toStrictEqual([]);
  });
});

describe('compare', () => {
  it('records the first check as a baseline without changes', () => {
    expect(compare(emptyWatchState(), [obs('checkout', true)]).changes).toStrictEqual([]);
  });

  it('waits for a second check before reporting a resource that turned unhealthy', () => {
    const once = compare(baselined(obs('checkout', false)), [obs('checkout', true)]);
    const twice = compare(once.state, [obs('checkout', true)]);

    expect([once.changes, twice.changes]).toStrictEqual([[], [obs('checkout', true)]]);
  });

  it('ignores a blip that recovers before the second check', () => {
    const once = compare(baselined(obs('checkout', false)), [obs('checkout', true)]);
    const twice = compare(once.state, [obs('checkout', false)]);

    expect({ changes: twice.changes, pending: twice.state.pending }).toStrictEqual({ changes: [], pending: {} });
  });

  it('reports an unhealthy resource that leaves the view as gone', () => {
    const once = compare(baselined(obs('inventory', true)), []);
    const twice = compare(once.state, []);

    expect(twice.changes).toStrictEqual([{ ...obs('inventory', false, 'gone'), gone: true }]);
  });

  it('reports a new unhealthy resource but not a new healthy one', () => {
    const state = baselined(obs('checkout', false));
    const once = compare(state, [obs('checkout', false), obs('new-ok', false), obs('new-bad', true)]);
    const twice = compare(once.state, [obs('checkout', false), obs('new-ok', false), obs('new-bad', true)]);

    expect(twice.changes).toStrictEqual([obs('new-bad', true)]);
  });

  it('does not report the same state twice', () => {
    const once = compare(baselined(obs('checkout', false)), [obs('checkout', true)]);
    const twice = compare(once.state, [obs('checkout', true)]);
    const thrice = compare(twice.state, [obs('checkout', true, '1/3 ready')]);

    expect({ changes: thrice.changes, label: thrice.state.seen['Deployment/a2ui-demo/checkout'].label }).toStrictEqual({ changes: [], label: '1/3 ready' });
  });
});

describe('observe', () => {
  it('reports a missing named resource as unhealthy', async() => {
    const get = jest.fn().mockRejectedValue({ _status: 404 });

    expect(await observe(get, {
      kind: 'Deployment', namespace: 'a2ui-demo', name: 'gone'
    })).toStrictEqual([{
      kind: 'Deployment', namespace: 'a2ui-demo', name: 'gone', unhealthy: true, label: 'not found'
    }]);
  });

  it('rethrows other read failures so the check changes nothing', async() => {
    const get = jest.fn().mockRejectedValue({ _status: 500 });

    await expect(observe(get, {
      kind: 'Deployment', namespace: 'a2ui-demo', name: 'checkout'
    })).rejects.toStrictEqual({ _status: 500 });
  });

  it('lists a ResourceList target with each resource\'s state', async() => {
    const get = jest.fn().mockResolvedValue({
      data: [{
        metadata: { name: 'checkout', namespace: 'a2ui-demo' }, spec: { replicas: 3 }, status: { readyReplicas: 0 }
      }]
    });

    expect(await observe(get, { kind: 'Deployment', namespace: 'a2ui-demo' })).toStrictEqual([obs('checkout', true, '0/3 ready')]);
  });
});

describe('notificationFor', () => {
  const view = {
    cluster: 'local', namespace: 'a2ui-views', id: 'a2ui-view-abc', title: 'Unhealthy workloads'
  };

  it('warns about broken resources and links to the view', () => {
    const notification = notificationFor(view, [obs('checkout', true), { ...obs('inventory', false, 'gone'), gone: true }], 1);

    expect(notification).toStrictEqual({
      id:            'a2ui-watch-local/a2ui-views/a2ui-view-abc-1',
      level:         4,
      title:         '"Unhealthy workloads": 1 unhealthy',
      message:       'Deployment a2ui-demo/checkout is unhealthy (0/1 ready). Deployment a2ui-demo/inventory is no longer in the view',
      primaryAction: {
        label: 'Open view',
        route: {
          name:   'c-cluster-explorer-a2ui-view',
          params: {
            cluster: 'local', product: 'explorer', namespace: 'a2ui-views', viewId: 'a2ui-view-abc'
          }
        }
      },
    });
  });

  it('reports success when everything recovered', () => {
    expect(notificationFor(view, [obs('checkout', false)], 1).level).toStrictEqual(3);
  });
});
