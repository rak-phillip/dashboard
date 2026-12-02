import { effectScope } from 'vue';
import { createQueryResolver, projectHistoryRows, querySpecProblem } from '../query';
import type { WorkloadHistory } from '../../live/workload-history';

type Json = Record<string, any>;

const NOW = Date.parse('2026-12-02T18:00:00Z');

const history: WorkloadHistory = {
  kind:            'Deployment',
  name:            'orders',
  namespace:       'a2ui-demo',
  currentRevision: 3,
  status:          {
    desired: 2, ready: 1, updated: 1, rolloutStuck: false
  },
  entries: [
    {
      time: '2026-12-02T17:50:00Z', type: 'warning', title: 'BackOff', detail: 'Back-off restarting failed container', object: 'Pod/orders-3-a', count: 9
    },
    {
      time: '2026-12-02T17:40:00Z', type: 'rollout', title: 'Revision 3', detail: 'env ORDERS_BATCH_SIZE changed', revision: 3, previousRevision: 2, object: 'ReplicaSet/orders-3'
    },
    {
      time: '2026-12-02T16:00:00Z', type: 'rollout', title: 'Revision 2', detail: 'image changed', revision: 2, previousRevision: 1, object: 'ReplicaSet/orders-2'
    },
  ],
  suspect: {
    time: '2026-12-02T17:40:00Z', title: 'Revision 3', object: 'ReplicaSet/orders-3', firstProblem: '2026-12-02T17:50:00Z'
  },
  truncated: false,
};

describe('projectHistoryRows', () => {
  it('keeps the timeline newest first', () => {
    expect(projectHistoryRows(history, NOW).map((r) => r.title)).toStrictEqual(['BackOff', 'Revision 3', 'Revision 2']);
  });

  it('highlights the suspect change and the problems, not the earlier rollout', () => {
    expect(projectHistoryRows(history, NOW).map((r) => [r.title, r.suspect, r.unhealthy])).toStrictEqual([
      ['BackOff', false, true], ['Revision 3', true, true], ['Revision 2', false, false]
    ]);
  });

  it('gives rollouts their revisions as numbers, so row buttons can pass them on', () => {
    expect(projectHistoryRows(history, NOW).filter((r) => r.isRollout).map((r) => [r.revision, r.previousRevision, r.isCurrent])).toStrictEqual([[3, 2, true], [2, 1, false]]);
  });

  it('leaves revision fields out of rows that are not rollouts', () => {
    expect('revision' in projectHistoryRows(history, NOW)[0]).toBe(false);
  });

  it('says how long ago each change was', () => {
    expect(projectHistoryRows(history, NOW)[1].age).toBe('20m');
  });
});

describe('querySpecProblem for Change', () => {
  it.each([
    ['a StatefulSet', {
      kind: 'Change', namespace: 'a2ui-demo', relatedKind: 'StatefulSet', relatedName: 'db'
    }],
    ['no workload', { kind: 'Change', namespace: 'a2ui-demo' }],
    ['no namespace', {
      kind: 'Change', relatedKind: 'Deployment', relatedName: 'orders'
    }],
  ])('refuses %s', (_, spec) => {
    expect(querySpecProblem(spec)).toStrictEqual(expect.any(String));
  });

  it('accepts a Deployment', () => {
    expect(querySpecProblem({
      kind: 'Change', namespace: 'a2ui-demo', relatedKind: 'Deployment', relatedName: 'orders'
    })).toBeUndefined();
  });
});

describe('the Change query', () => {
  const deployment: Json = {
    kind:     'Deployment',
    metadata: {
      name: 'orders', namespace: 'a2ui-demo', uid: 'd1', annotations: { 'deployment.kubernetes.io/revision': '2' }
    },
    spec:   { replicas: 1 },
    status: {}
  };
  const rs = (revision: number, image: string, created: string): Json => ({
    metadata: {
      name: `orders-${ revision }`, uid: `rs${ revision }`, creationTimestamp: created, ownerReferences: [{ uid: 'd1' }], annotations: { 'deployment.kubernetes.io/revision': String(revision) }
    },
    spec: { template: { spec: { containers: [{ name: 'orders', image }] } } },
  });

  function clusterGet() {
    return jest.fn((type: string) => {
      const lists: Record<string, Json[]> = {
        'apps.replicaset': [rs(1, 'nginx:1.26', '2026-12-02T15:00:00Z'), rs(2, 'nginx:1.27', '2026-12-02T16:00:00Z')], pod: [], event: []
      };

      return Promise.resolve(type === 'apps.deployment' ? deployment : { data: lists[type] ?? [] });
    });
  }

  it('lists the Deployment\'s revisions, newest first', async() => {
    const get = clusterGet();
    const scope = effectScope();
    const query = scope.run(() => createQueryResolver(get)({
      kind: 'Change', namespace: 'a2ui-demo', relatedKind: 'Deployment', relatedName: 'orders'
    }));

    await new Promise((resolve) => setTimeout(resolve, 0));
    scope.stop();

    expect(query?.rows.value?.map((r) => [r.title, r.isCurrent])).toStrictEqual([['Revision 2', true], ['Revision 1', false]]);
  });

  it('reads nothing for a query it refuses', () => {
    const get = clusterGet();
    const query = createQueryResolver(get)({ kind: 'Change', namespace: 'a2ui-demo' });

    expect({ error: !!query.error.value, calls: get.mock.calls }).toStrictEqual({ error: true, calls: [] });
  });
});
