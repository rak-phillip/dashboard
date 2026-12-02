import { effectScope } from 'vue';
import { age, createQueryResolver, projectRow } from '../query';

type Json = Record<string, any>;

const NOW = Date.parse('2026-12-02T18:00:00Z');
const podResource = (name: string, ready: boolean, restarts: number, extra: Json = {}): Json => ({
  metadata: {
    name, namespace: 'a2ui-demo', labels: { app: 'orders' }, creationTimestamp: '2026-12-02T17:48:00Z', annotations: { secret: 'x' }
  },
  spec: {
    nodeName:   'node-1',
    containers: [{
      name: 'orders', image: 'nginx:1.27', env: [{ name: 'TOKEN', value: 'hunter2' }]
    }]
  },
  status: {
    phase:             'Running',
    containerStatuses: [{
      ready, restartCount: restarts, state: ready ? { running: {} } : { waiting: { reason: 'CrashLoopBackOff' } }
    }]
  },
  ...extra,
});

describe('age', () => {
  it.each([
    ['2026-12-02T17:59:30Z', '30s'],
    ['2026-12-02T17:48:00Z', '12m'],
    ['2026-12-02T15:00:00Z', '3h'],
    ['2026-11-29T18:00:00Z', '3d'],
    ['not a time', ''],
  ])('since %p is %p', (timestamp, expected) => {
    expect(age(timestamp, NOW)).toBe(expected);
  });
});

describe('projectRow', () => {
  it('projects a pod into flat, safe fields', () => {
    expect(projectRow('Pod', podResource('orders-b', false, 21), NOW)).toStrictEqual({
      id: 'Pod/a2ui-demo/orders-b', kind: 'Pod', name: 'orders-b', namespace: 'a2ui-demo', age: '12m', unhealthy: true, health: 'Unhealthy', phase: 'Running', ready: '0/1', restarts: 21, node: 'node-1', image: 'nginx:1.27', reason: 'CrashLoopBackOff'
    });
  });

  it('never carries environment values or annotations', () => {
    const row = JSON.stringify(projectRow('Pod', podResource('orders-b', false, 21), NOW));

    expect({ env: row.includes('hunter2'), annotation: row.includes('secret') }).toStrictEqual({ env: false, annotation: false });
  });

  it('projects a workload\'s readiness and image', () => {
    const deployment = {
      kind: 'Deployment', metadata: { name: 'orders', namespace: 'a2ui-demo' }, spec: { replicas: 2, template: { spec: { containers: [{ image: 'nginx:1.27' }] } } }, status: { readyReplicas: 2, availableReplicas: 2 }
    };

    expect(projectRow('Deployment', deployment, NOW)).toMatchObject({
      ready: '2/2', desired: 2, available: 2, image: 'nginx:1.27', unhealthy: false
    });
  });
});

describe('createQueryResolver', () => {
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('rejects a kind it cannot list without reading', () => {
    const get = jest.fn();
    const query = createQueryResolver(get)({ kind: 'Secret' });

    expect({ error: !!query.error.value, calls: get.mock.calls }).toStrictEqual({ error: true, calls: [] });
  });

  it('keeps only unhealthy rows when asked', async() => {
    const get = jest.fn(() => Promise.resolve({ data: [podResource('orders-a', true, 0), podResource('orders-b', false, 21)] }));
    const scope = effectScope();
    const query = scope.run(() => createQueryResolver(get)({
      kind: 'Pod', namespace: 'a2ui-demo', onlyUnhealthy: true
    }));

    await flush();
    scope.stop();

    expect(query?.rows.value?.map((r) => r.name)).toStrictEqual(['orders-b']);
  });

  it('caps the rows at 50', async() => {
    const get = jest.fn(() => Promise.resolve({ data: Array.from({ length: 60 }, (_, i) => podResource(`p-${ String(i).padStart(2, '0') }`, true, 0)) }));
    const scope = effectScope();
    const query = scope.run(() => createQueryResolver(get)({ kind: 'Pod', namespace: 'a2ui-demo' }));

    await flush();
    scope.stop();

    expect(query?.rows.value).toHaveLength(50);
  });

  it('runs no more often than every 10 seconds', async() => {
    jest.useFakeTimers();
    const get = jest.fn(() => Promise.resolve({ data: [] }));
    const scope = effectScope();

    scope.run(() => createQueryResolver(get)({
      kind: 'Pod', namespace: 'a2ui-demo', every: 1
    }));
    await jest.advanceTimersByTimeAsync(9_000);
    scope.stop();
    jest.useRealTimers();

    expect(get.mock.calls).toHaveLength(1);
  });
});
