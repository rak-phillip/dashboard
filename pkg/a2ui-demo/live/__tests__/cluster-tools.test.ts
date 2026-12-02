import {
  createClusterTools, matchesSelector, redactLogs, reviewCopy, trimEvents, trimPods, trimWorkload
} from '../cluster-tools';

const DEPLOYMENT = {
  apiVersion: 'apps/v1',
  kind:       'Deployment',
  metadata:   {
    name:          'checkout',
    namespace:     'a2ui-demo',
    labels:        { app: 'checkout' },
    annotations:   { 'kubectl.kubernetes.io/last-applied-configuration': '{"secret":"leak"}' },
    managedFields: [{ manager: 'kubectl' }],
  },
  spec: {
    replicas: 3,
    selector: { matchLabels: { app: 'checkout' } },
    template: {
      spec: {
        containers: [{
          name:    'checkout',
          image:   'nginx',
          env:     [{ name: 'API_KEY', value: 'hunter2' }],
          envFrom: [{ secretRef: { name: 'creds' } }],
          ports:   [{
            name: 'http', containerPort: 8080, protocol: 'TCP'
          }],
          readinessProbe: { httpGet: { path: '/', port: 8081 } },
        }],
      },
    },
  },
  status: {
    readyReplicas:   0,
    updatedReplicas: 3,
    conditions:      [{
      type: 'Available', status: 'False', reason: 'MinimumReplicasUnavailable', message: 'no'
    }]
  },
};

describe('trimWorkload', () => {
  it('keeps what a diagnosis needs', () => {
    expect(trimWorkload(DEPLOYMENT)).toStrictEqual({
      kind:      'Deployment',
      name:      'checkout',
      namespace: 'a2ui-demo',
      replicas:  {
        desired: 3, ready: 0, updated: 3, available: 0
      },
      selector:   { app: 'checkout' },
      conditions: [{
        type: 'Available', status: 'False', reason: 'MinimumReplicasUnavailable', message: 'no'
      }],
      containers: [{
        name:  'checkout',
        image: 'nginx',
        ports: [{
          name: 'http', containerPort: 8080, protocol: 'TCP'
        }],
        readinessProbe: { httpGet: { path: '/', port: 8081 } },
        livenessProbe:  undefined,
        startupProbe:   undefined,
        resources:      undefined,
      }],
    });
  });

  it.each(['hunter2', 'API_KEY', 'creds', 'last-applied-configuration', 'leak', 'managedFields'])('never includes %s', (secret) => {
    expect(JSON.stringify(trimWorkload(DEPLOYMENT))).not.toContain(secret);
  });
});

describe('trimPods', () => {
  const pod = (name: string, ready: boolean, reason?: string) => ({
    metadata: { name },
    spec:     { containers: [{ name: 'c' }] },
    status:   {
      phase:             'Running',
      containerStatuses: [{
        name: 'c', ready, restartCount: 2, state: reason ? { waiting: { reason, message: 'x'.repeat(400) } } : { running: {} }
      }]
    },
  });

  it('summarizes readiness, restarts and waiting reasons', () => {
    expect(trimPods([pod('a', false, 'ImagePullBackOff')])).toStrictEqual([{
      name:       'a',
      phase:      'Running',
      ready:      '0/1',
      restarts:   2,
      containers: [{
        name: 'c', ready: false, reason: 'ImagePullBackOff', message: 'x'.repeat(300)
      }]
    }]);
  });

  it('returns at most 20 pods', () => {
    expect(trimPods(Array.from({ length: 25 }, (_, i) => pod(`p${ i }`, true)))).toHaveLength(20);
  });
});

describe('trimEvents', () => {
  const event = (name: string, last: string, message = 'm') => ({
    type: 'Warning', reason: 'Unhealthy', message, count: 3, involvedObject: { kind: 'Pod', name }, lastTimestamp: last
  });

  it('filters by object name prefix and sorts newest first', () => {
    const events = [event('checkout-a', '2026-11-30T10:00:00Z'), event('inventory-a', '2026-11-30T12:00:00Z'), event('checkout-b', '2026-11-30T11:00:00Z')];

    expect(trimEvents(events, 'checkout').map((e) => e.object)).toStrictEqual(['Pod/checkout-b', 'Pod/checkout-a']);
  });

  it('truncates long messages', () => {
    expect(trimEvents([event('a', 't', 'y'.repeat(500))])[0].message).toHaveLength(300);
  });
});

describe('reviewCopy', () => {
  it('drops annotations, managed fields and status but keeps the spec', () => {
    expect(reviewCopy(DEPLOYMENT)).toStrictEqual({
      apiVersion: 'apps/v1',
      kind:       'Deployment',
      metadata:   {
        name: 'checkout', namespace: 'a2ui-demo', labels: { app: 'checkout' }
      },
      spec: DEPLOYMENT.spec,
    });
  });
});

describe('createClusterTools', () => {
  function setup() {
    const get = jest.fn(async(type: string, path: string) => (type === 'apps.deployment' ? DEPLOYMENT : {
      data: [], type, path
    }));

    return { get, tools: createClusterTools(get, 'a2ui-demo') };
  }

  it('reads workloads only in its namespace', async() => {
    const { get, tools } = setup();

    await tools.run('get_workload', { kind: 'Deployment', name: 'checkout' });

    expect(get).toHaveBeenCalledWith('apps.deployment', 'a2ui-demo/checkout');
  });

  it('lists pods in its namespace and applies the selector itself', async() => {
    const pod = (name: string, labels: Record<string, string>) => ({
      metadata: { name, labels }, spec: { containers: [] }, status: {}
    });
    const get = jest.fn(async() => ({ data: [pod('checkout-a', { app: 'checkout' }), pod('inventory-a', { app: 'inventory', tier: 'web' })] }));
    const tools = createClusterTools(get, 'a2ui-demo');
    const result = await tools.run('list_pods', { labelSelector: 'app=inventory' });

    expect({ path: get.mock.calls[0], pods: result.ok ? (result.data as { name: string }[]).map((p) => p.name) : result.error }).toStrictEqual({ path: ['pod', 'a2ui-demo'], pods: ['inventory-a'] });
  });

  it('lists all pods in its namespace when labelSelector is empty', async() => {
    const pod = (name: string) => ({
      metadata: { name, labels: {} }, spec: { containers: [] }, status: {}
    });
    const get = jest.fn(async() => ({ data: [pod('checkout-a'), pod('inventory-a')] }));
    const tools = createClusterTools(get, 'a2ui-demo');
    const result = await tools.run('list_pods', { labelSelector: '' });

    expect(result.ok ? (result.data as { name: string }[]).map((p) => p.name) : result.error).toStrictEqual(['checkout-a', 'inventory-a']);
  });

  it('lists Deployments, StatefulSets and DaemonSets in its namespace without leaking secrets', async() => {
    const get = jest.fn(async(type: string) => ({ data: type === 'apps.deployment' ? [DEPLOYMENT] : [] }));
    const tools = createClusterTools(get, 'a2ui-demo');
    const result = await tools.run('list_workloads', {});

    expect(get).toHaveBeenCalledWith('apps.deployment', 'a2ui-demo');
    expect(get).toHaveBeenCalledWith('apps.statefulset', 'a2ui-demo');
    expect(get).toHaveBeenCalledWith('apps.daemonset', 'a2ui-demo');
    expect(result).toStrictEqual({
      ok:   true,
      data: [{
        kind:      'Deployment',
        name:      'checkout',
        namespace: 'a2ui-demo',
        replicas:  {
          desired: 3, ready: 0, updated: 3, available: 0
        },
        rollout:    'complete',
        healthy:    false,
        conditions: [{
          type: 'Available', status: 'False', reason: 'MinimumReplicasUnavailable', message: 'no'
        }],
      }],
    });
    expect(JSON.stringify(result)).not.toContain('hunter2');
  });

  it.each([
    ['an unknown kind', 'get_workload', { kind: 'Secret', name: 'x' }, /kind must be one of/],
    ['a path in the name', 'get_workload', { kind: 'Deployment', name: '../kube-system/x' }, /not a valid Kubernetes name/],
    ['a namespace in the name', 'get_workload', { kind: 'Deployment', name: 'kube-system/x' }, /not a valid Kubernetes name/],
    ['a malformed selector', 'list_pods', { labelSelector: 'app=x&namespace=kube-system' }, /labelSelector must look like/],
    ['an unknown tool', 'delete_pod', {}, /unknown tool delete_pod/],
  ])('rejects %s without calling the cluster', async(_label, tool, input, message) => {
    const { get, tools } = setup();
    const result = await tools.run(tool, input);

    expect({
      ok: result.ok, error: result.ok ? undefined : message.test(result.error), called: get.mock.calls.length
    }).toStrictEqual({
      ok: false, error: true, called: 0
    });
  });

  it('reports store failures as tool errors', async() => {
    const tools = createClusterTools(jest.fn().mockRejectedValue({ _status: 404, _statusText: 'Not Found' }), 'a2ui-demo');

    expect(await tools.run('get_workload', { kind: 'Deployment', name: 'missing' })).toStrictEqual({ ok: false, error: '404 Not Found' });
  });
});

describe('matchesSelector', () => {
  const labels = { app: 'inventory', tier: 'web' };

  it.each([
    ['app=inventory', true],
    ['app==inventory', true],
    ['app=checkout', false],
    ['app=inventory,tier=web', true],
    ['app=inventory, tier=db', false],
    ['tier!=db', true],
    ['tier!=web', false],
    ['missing=', false],
    ['missing!=x', true],
  ])('%s → %p', (selector, expected) => {
    expect(matchesSelector(labels, selector)).toBe(expected);
  });

  it('matches nothing for pods without labels unless the term is a negation', () => {
    expect([matchesSelector(undefined, 'app=x'), matchesSelector(undefined, 'app!=x')]).toStrictEqual([false, true]);
  });
});

describe('redactLogs', () => {
  it.each([
    ['a bearer header', 'GET / Authorization: Bearer abc.def-123', 'GET / Authorization: Bearer [REDACTED]'],
    ['a password assignment', 'connecting with password=hunter2 to db', 'connecting with password=[REDACTED] to db'],
    ['a quoted JSON token', '{"token": "s3cr3t", "user": "x"}', '{"token": "[REDACTED]", "user": "x"}'],
    ['an API key', 'API_KEY: abcd1234', 'API_KEY: [REDACTED]'],
    ['a JWT', 'session eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.c2lnbmF0dXJlMTIz ok', 'session [REDACTED_JWT] ok'],
    ['an AWS access key', 'key AKIAABCDEFGHIJKLMNOP used', 'key [REDACTED_AWS_KEY] used'],
    ['credentials in a URL', 'dial postgres://app:pa55@db:5432/x', 'dial postgres://[REDACTED]@db:5432/x'],
  ])('redacts %s', (_label, line, expected) => {
    expect(redactLogs(line).lines).toStrictEqual([expected]);
  });

  it('leaves ordinary lines alone', () => {
    expect(redactLogs('2026/11/30 [notice] start worker process 33\nlistening on :8080')).toStrictEqual({
      lines: ['2026/11/30 [notice] start worker process 33', 'listening on :8080'], omittedLines: 0, redactions: 0
    });
  });

  it('keeps the last 60 lines and reports how many were left out', () => {
    const text = Array.from({ length: 75 }, (_, i) => `line ${ i }`).join('\n');
    const result = redactLogs(`${ text }\n`);

    expect({
      first: result.lines[0], count: result.lines.length, omitted: result.omittedLines
    }).toStrictEqual({
      first: 'line 15', count: 60, omitted: 15
    });
  });

  it('shortens very long lines', () => {
    expect(redactLogs('x'.repeat(500)).lines[0]).toHaveLength(301);
  });
});

describe('get_pod_logs', () => {
  it('reads the tail of a pod in its namespace and redacts it', async() => {
    const logs = jest.fn().mockResolvedValue('boot\npassword=hunter2\n');
    const tools = createClusterTools(jest.fn(), 'a2ui-demo', logs);

    expect(await tools.run('get_pod_logs', {
      pod: 'checkout-abc', container: '', previous: true
    })).toStrictEqual({
      ok:   true,
      data: {
        pod: 'checkout-abc', container: undefined, previous: true, lines: ['boot', 'password=[REDACTED]'], omittedLines: 0, redactions: 1
      },
    });
    expect(logs).toHaveBeenCalledWith('a2ui-demo', 'checkout-abc', {
      container: undefined, previous: true, tailLines: 60
    });
  });

  it.each([
    ['a path in the pod name', {
      pod: '../kube-system/x', container: '', previous: false
    }, /pod is not a valid/],
    ['a bad container name', {
      pod: 'p', container: 'a b', previous: false
    }, /container is not a valid/],
  ])('rejects %s without reading logs', async(_label, input, message) => {
    const logs = jest.fn();
    const result = await createClusterTools(jest.fn(), 'a2ui-demo', logs).run('get_pod_logs', input);

    expect({
      ok: result.ok, matches: !result.ok && message.test(result.error), called: logs.mock.calls.length
    }).toStrictEqual({
      ok: false, matches: true, called: 0
    });
  });

  it('passes Kubernetes errors through, such as a container that never started', async() => {
    const logs = jest.fn().mockRejectedValue({ message: 'container "inventory" is waiting to start: trying and failing to pull image', _status: 400 });

    expect(await createClusterTools(jest.fn(), 'a2ui-demo', logs).run('get_pod_logs', {
      pod: 'inventory-x', container: '', previous: false
    })).toStrictEqual({ ok: false, error: 'container "inventory" is waiting to start: trying and failing to pull image' });
  });
});

describe('list_unhealthy_workloads', () => {
  it('lists only unhealthy workloads across namespaces, grouped and sorted, without secrets', async() => {
    const get = jest.fn(async(type: string) => {
      if (type === 'apps.deployment') {
        return {
          data: [
            {
              kind:     'Deployment',
              metadata: {
                name:        'payments',
                namespace:   'a2ui-shop',
                annotations: { 'kubectl.kubernetes.io/last-applied-configuration': 'secret-blob' },
              },
              spec:   { replicas: 1, template: { spec: { containers: [{ env: [{ name: 'TOKEN', value: 'x' }] }] } } },
              status: { readyReplicas: 0, availableReplicas: 0 },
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

    const result = await createClusterTools(get, 'a2ui-demo').run('list_unhealthy_workloads', {});

    expect(get).toHaveBeenCalledWith('apps.deployment', '');
    expect(get).toHaveBeenCalledWith('apps.statefulset', '');
    expect(get).toHaveBeenCalledWith('apps.daemonset', '');
    expect(result.ok).toBe(true);
    const data = (result as { ok: true; data: { total: number; truncated: boolean; byNamespace: Record<string, { name: string }[]> } }).data;

    expect(data.total).toBe(2);
    expect(data.truncated).toBe(false);
    expect(Object.keys(data.byNamespace)).toStrictEqual(['a2ui-demo', 'a2ui-shop']);
    expect(data.byNamespace['a2ui-demo'].map((w) => w.name)).toStrictEqual(['inventory']);
    expect(data.byNamespace['a2ui-shop'].map((w) => w.name)).toStrictEqual(['payments']);
    expect(JSON.stringify(data)).not.toContain('secret-blob');
    expect(JSON.stringify(data)).not.toContain('TOKEN');
  });
});
