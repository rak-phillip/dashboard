import { effectScope } from 'vue';
import { createResourceListResolver } from '../resource-list';

const flush = () => Promise.resolve().then(() => Promise.resolve());

describe('createResourceListResolver', () => {
  let get: jest.Mock;

  beforeEach(() => {
    jest.useFakeTimers();
    get = jest.fn();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('rejects unsupported kinds without calling the cluster', () => {
    const resolve = createResourceListResolver(get);
    const result = resolve({ kind: 'Secret', namespace: 'a2ui-demo' });

    expect(result.error.value).toBe('unsupported kind Secret');
    expect(get).not.toHaveBeenCalled();
  });

  it.each(['bad', 'app=a b', '=value', 'a b=c'])('rejects invalid label selector %p', (labelSelector) => {
    const resolve = createResourceListResolver(get);
    const result = resolve({
      kind: 'Pod', namespace: 'a2ui-demo', labelSelector
    });

    expect(result.error.value).toBe(`invalid label selector "${ labelSelector }"`);
    expect(get).not.toHaveBeenCalled();
  });

  it('queries Steve with bracket notation for dotted label keys and filters client-side', async() => {
    get.mockResolvedValue({
      data: [
        {
          metadata: {
            name: 'web-2', namespace: 'a2ui-demo', labels: { 'app.kubernetes.io/name': 'web' }
          }
        },
        {
          metadata: {
            name: 'web-1', namespace: 'a2ui-demo', labels: { 'app.kubernetes.io/name': 'web' }
          }
        },
        {
          metadata: {
            name: 'other', namespace: 'a2ui-demo', labels: { 'app.kubernetes.io/name': 'db' }
          }
        },
        {
          metadata: {
            name: 'wrong-ns', namespace: 'default', labels: { 'app.kubernetes.io/name': 'web' }
          }
        },
      ],
    });

    const scope = effectScope();
    const result = scope.run(() => createResourceListResolver(get)({
      kind:          'Pod',
      namespace:     'a2ui-demo',
      labelSelector: 'app.kubernetes.io/name=web',
    }))!;

    await flush();

    expect(get).toHaveBeenCalledWith(
      'pod',
      `a2ui-demo?filter=${ encodeURIComponent('metadata.labels[app.kubernetes.io/name]=web') }`,
    );
    expect(result.items.value).toStrictEqual([
      {
        kind: 'Pod', namespace: 'a2ui-demo', name: 'web-1'
      },
      {
        kind: 'Pod', namespace: 'a2ui-demo', name: 'web-2'
      },
    ]);
    expect(result.error.value).toBeUndefined();
    scope.stop();
  });

  it('refreshes on the interval and stops when its Vue scope is disposed', async() => {
    get.mockResolvedValue({ data: [] });

    const scope = effectScope();

    scope.run(() => createResourceListResolver(get, 5_000)({
      kind:      'Deployment',
      namespace: 'a2ui-demo',
    }));

    await flush();
    expect(get).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(5_000);
    await flush();
    expect(get).toHaveBeenCalledTimes(2);

    scope.stop();
    jest.advanceTimersByTime(15_000);
    await flush();
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('records fetch errors without throwing', async() => {
    get.mockRejectedValue(new Error('forbidden'));

    const scope = effectScope();
    const result = scope.run(() => createResourceListResolver(get)({
      kind:      'Service',
      namespace: 'a2ui-demo',
    }))!;

    await flush();
    expect(result.error.value).toBe('forbidden');
    scope.stop();
  });

  it('lists unhealthy workloads across all namespaces when kind is Workload and namespace is omitted', async() => {
    get.mockImplementation(async(type: string) => {
      if (type === 'apps.deployment') {
        return {
          data: [
            {
              kind:     'Deployment',
              metadata: { name: 'payments', namespace: 'a2ui-shop' },
              spec:     { replicas: 1 },
              status:   { readyReplicas: 0, availableReplicas: 0 },
            },
            {
              kind:     'Deployment',
              metadata: { name: 'catalog', namespace: 'a2ui-shop' },
              spec:     { replicas: 1 },
              status:   { readyReplicas: 1, availableReplicas: 1 },
            },
            {
              kind:     'Deployment',
              metadata: { name: 'inventory', namespace: 'a2ui-demo' },
              spec:     { replicas: 1 },
              status:   { readyReplicas: 0, availableReplicas: 0 },
            },
          ],
        };
      }

      return { data: [] };
    });

    const scope = effectScope();
    const result = scope.run(() => createResourceListResolver(get)({
      kind:          'Workload',
      onlyUnhealthy: true,
    }))!;

    await flush();

    expect(get).toHaveBeenCalledWith('apps.deployment', '');
    expect(get).toHaveBeenCalledWith('apps.statefulset', '');
    expect(get).toHaveBeenCalledWith('apps.daemonset', '');
    expect(result.items.value).toStrictEqual([
      {
        kind:      'Deployment',
        namespace: 'a2ui-demo',
        name:      'inventory',
      },
      {
        kind:      'Deployment',
        namespace: 'a2ui-shop',
        name:      'payments',
      },
    ]);
    scope.stop();
  });
});
