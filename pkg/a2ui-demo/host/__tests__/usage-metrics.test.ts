import { effectScope, nextTick } from 'vue';
import { createUsageResolver, parseQuantity, readUsage } from '../usage-metrics';

type Json = Record<string, any>;

const deployment: Json = {
  metadata: { name: 'orders', namespace: 'a2ui-demo' },
  spec:     {
    selector: { matchLabels: { app: 'orders' } },
    template: { spec: { containers: [{ name: 'orders', resources: { requests: { cpu: '10m', memory: '16Mi' }, limits: { memory: '64Mi' } } }] } },
  },
};
const podMetric = (name: string, app: string, cpu: string, memory: string, timestamp = '2026-12-02T16:34:49Z'): Json => ({
  metadata: { name, labels: { app } }, timestamp, containers: [{ name: app, usage: { cpu, memory } }]
});
const metrics = [podMetric('orders-a', 'orders', '113162n', '7216Ki'), podMetric('orders-b', 'orders', '158571n', '7180Ki', '2026-12-02T16:34:55Z'), podMetric('checkout-a', 'checkout', '0', '6840Ki')];

describe('parseQuantity', () => {
  it.each([
    ['250m', 'cpu', 0.25],
    ['1', 'cpu', 1],
    ['113162n', 'cpu', 0.000113162],
    ['500u', 'cpu', 0.0005],
    ['7216Ki', 'memory', 7216 * 1024],
    ['64Mi', 'memory', 64 * 1024 * 1024],
    ['1G', 'memory', 1e9],
    ['1024', 'memory', 1024],
  ])('parses %p as %p %p', (quantity, metric, expected) => {
    expect(parseQuantity(quantity, metric as 'cpu' | 'memory')).toBeCloseTo(expected, 12);
  });

  it.each([[''], ['abc'], ['5Xi'], [undefined]])('rejects %p', (quantity) => {
    expect(parseQuantity(quantity, 'memory')).toBeUndefined();
  });
});

describe('readUsage', () => {
  const query = {
    kind: 'Deployment', namespace: 'a2ui-demo', name: 'orders', metric: 'memory' as const
  };

  it('totals the usage of the workload\'s pods only', () => {
    expect(readUsage(metrics, deployment, query).sample?.value).toBe((7216 + 7180) * 1024);
  });

  it('uses the newest measurement time', () => {
    expect(readUsage(metrics, deployment, query).sample?.time).toBe(Date.parse('2026-12-02T16:34:55Z'));
  });

  it('scales requests and limits by the pods measured', () => {
    const { request, limit, pods } = readUsage(metrics, deployment, query);

    expect({
      request, limit, pods
    }).toStrictEqual({
      request: 2 * 16 * 1024 ** 2, limit: 2 * 64 * 1024 ** 2, pods: 2
    });
  });

  it('leaves the limit out when a container sets none', () => {
    expect(readUsage(metrics, deployment, { ...query, metric: 'cpu' }).limit).toBeUndefined();
  });

  it('reads one pod by name', () => {
    const pod = { metadata: { name: 'checkout-a' }, spec: { containers: [{ name: 'checkout' }] } };

    expect(readUsage(metrics, pod, {
      kind: 'Pod', namespace: 'a2ui-demo', name: 'checkout-a', metric: 'memory'
    }).sample?.value).toBe(6840 * 1024);
  });

  it('reports no sample when no pod is measured', () => {
    expect(readUsage([], deployment, query)).toStrictEqual({ pods: 0 });
  });
});

describe('createUsageResolver', () => {
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('rejects an invalid query without reading the cluster', () => {
    const get = jest.fn();
    const usage = createUsageResolver(get, get)({
      kind: 'Service', namespace: 'a2ui-demo', name: 'orders', metric: 'cpu'
    });

    expect({ error: !!usage.error.value, calls: get.mock.calls }).toStrictEqual({ error: true, calls: [] });
  });

  it('reads the workload through Steve and the metrics fresh from metrics.k8s.io', async() => {
    const get = jest.fn(() => Promise.resolve(deployment));
    const podMetrics = jest.fn(() => Promise.resolve(metrics));
    const scope = effectScope();

    scope.run(() => createUsageResolver(get, podMetrics, 60_000)({
      kind: 'Deployment', namespace: 'a2ui-demo', name: 'orders', metric: 'memory'
    }));
    await flush();
    scope.stop();

    expect({ get: get.mock.calls, podMetrics: podMetrics.mock.calls }).toStrictEqual({ get: [['apps.deployment', 'a2ui-demo/orders']], podMetrics: [['a2ui-demo']] });
  });

  it('adds a sample for each new measurement', async() => {
    jest.useFakeTimers();
    let measured = Date.parse('2026-12-02T16:41:00Z');
    const podMetrics = jest.fn(() => {
      measured += 15_000;

      return Promise.resolve([podMetric('orders-a', 'orders', '1m', '7Mi', new Date(measured).toISOString())]);
    });
    const scope = effectScope();
    const usage = scope.run(() => createUsageResolver(jest.fn(() => Promise.resolve(deployment)), podMetrics, 1_000)({
      kind: 'Deployment', namespace: 'a2ui-demo', name: 'orders', metric: 'memory'
    }));

    await jest.advanceTimersByTimeAsync(2_500);
    scope.stop();
    jest.useRealTimers();

    expect(usage?.samples.value).toHaveLength(3);
  });

  it('keeps one sample when the measurement hasn\'t changed', async() => {
    jest.useFakeTimers();
    const get = jest.fn(() => Promise.resolve(deployment));
    const scope = effectScope();
    const usage = scope.run(() => createUsageResolver(get, () => Promise.resolve(metrics), 1_000)({
      kind: 'Deployment', namespace: 'a2ui-demo', name: 'orders', metric: 'memory'
    }));

    await jest.advanceTimersByTimeAsync(2_500);
    scope.stop();
    jest.useRealTimers();
    await nextTick();

    expect(usage?.samples.value).toHaveLength(1);
  });

  it('stops sampling when the component goes away', async() => {
    jest.useFakeTimers();
    const get = jest.fn(() => Promise.resolve(deployment));
    const scope = effectScope();

    scope.run(() => createUsageResolver(get, () => Promise.resolve(metrics), 1_000)({
      kind: 'Deployment', namespace: 'a2ui-demo', name: 'orders', metric: 'memory'
    }));
    scope.stop();
    const calls = get.mock.calls.length;

    await jest.advanceTimersByTimeAsync(5_000);
    jest.useRealTimers();

    expect(get.mock.calls).toHaveLength(calls);
  });
});
