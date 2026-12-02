import { composeEditRoute, composeLocationOf } from '../compose-edit';
import type { SavedView } from '../saved-views';

const draft: SavedView = {
  id:             'draft-abc',
  namespace:      'a2ui-views',
  aboutNamespace: 'a2ui-demo',
  title:          'Health',
  createdAt:      '2026-12-02T00:00:00Z',
  source:         'Compose',
  messages:       [],
  pins:           { template: { type: 'apps.deployment' } },
  draft:          true,
};

describe('composeLocationOf', () => {
  it.each([
    [{ template: { type: 'apps.deployment' } }, 'workloadTab:Deployment'],
    [{ template: { type: 'apps.statefulset' } }, 'workloadTab:StatefulSet'],
    [{ card: { type: 'apps.daemonset' } }, 'workloadCard:DaemonSet'],
    [{ panel: { list: 'workload' } }, 'workloadsPanel:Workload'],
    [{ clusterDashboard: true }, 'clusterDashboard:Cluster'],
  ])('maps %j to %s', (pins, location) => {
    expect(composeLocationOf(pins)).toBe(location);
  });

  it.each([
    ['a resource pin', { resource: { type: 'apps.deployment', name: 'checkout' } }],
    ['a template for a non-workload type', { template: { type: 'service' } }],
    ['a panel for another list', { panel: { list: 'service' } }],
    ['no placement', {}],
    ['missing pins', undefined],
  ])('has no Compose location for %s', (_, pins) => {
    expect(composeLocationOf(pins)).toBeUndefined();
  });
});

describe('composeEditRoute', () => {
  it('opens the draft in Compose', () => {
    expect(composeEditRoute(draft, 'local')).toStrictEqual({
      name: 'c-cluster-explorer-a2ui-compose', params: { cluster: 'local' }, query: { draft: 'draft-abc' }
    });
  });

  it('previews on the resource the draft was shown for', () => {
    const context = {
      kind: 'Deployment', type: 'apps.deployment', name: 'orders', namespace: 'a2ui-demo', podSelector: 'app=orders'
    };

    expect(composeEditRoute(draft, 'local', context)?.query).toStrictEqual({ draft: 'draft-abc', sample: 'a2ui-demo/orders' });
  });

  it('offers no edit for a published view', () => {
    expect(composeEditRoute({ ...draft, draft: undefined }, 'local')).toBeUndefined();
  });

  it('offers no edit for a placement Compose does not build', () => {
    expect(composeEditRoute({ ...draft, pins: { resource: { type: 'apps.deployment', name: 'checkout' } } }, 'local')).toBeUndefined();
  });
});
