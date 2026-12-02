import { defineComponent, h, nextTick } from 'vue';
import { mount } from '@vue/test-utils';
import type { ActionPayload } from '@a2ui/web_core/state';
import { GATE_ACTION_NAMES, useDashboardA2uiHost, type DashboardA2uiHost } from '../use-dashboard-a2ui-host';
import { useSecretValues, type SecretValues } from '../../rancher-catalog/secret-values';
import { readFileSync } from 'fs';
import path from 'path';

const mockStore = {
  getters: {
    'cluster/urlFor':    (type: string) => `/v1/${ type }`,
    'cluster/schemaFor': () => undefined,
    'cluster/byId':      () => undefined,
    clusterId:           'local',
  } as Record<string, unknown>,
  dispatch: jest.fn(),
};

jest.mock('vuex', () => ({ useStore: () => mockStore }));

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function action(name: string, context: Record<string, unknown> = {}): ActionPayload {
  return {
    name, surfaceId: 's1', sourceComponentId: 'button', timestamp: '2026-12-01T00:00:00Z', context
  } as ActionPayload;
}

function mountHost(namespace = 'a2ui-demo') {
  let host: DashboardA2uiHost | undefined;
  let secrets: SecretValues | undefined;
  const log = jest.fn();
  // Stands in for a SecretField: a child of the host that reaches the secret values by injection.
  const Field = defineComponent({
    setup() {
      secrets = useSecretValues();

      return () => null;
    },
  });

  mount(defineComponent({
    setup() {
      host = useDashboardA2uiHost({
        namespace: () => namespace, onLog: log, ingressDomain: '34.222.0.206.nip.io'
      });

      return () => h(Field);
    },
  }));

  return {
    host: host as DashboardA2uiHost, secrets: secrets as SecretValues, log
  };
}

const nginx = {
  name: 'web', image: 'nginxinc/nginx-unprivileged:1.27-alpine', replicas: 2, port: 8080, expose: 'yes'
};

describe('gate action names', () => {
  it('match the actions the prompts describe', () => {
    const described: { name: string }[] = JSON.parse(readFileSync(path.join(__dirname, '../gate-actions.json'), 'utf8'));

    expect(GATE_ACTION_NAMES.filter((name) => name !== 'review_patch')).toStrictEqual(described.map((a) => a.name));
  });
});

describe('useDashboardA2uiHost', () => {
  beforeEach(() => {
    mockStore.dispatch.mockReset();
    mockStore.dispatch.mockImplementation((_type: string, req: { method?: string; data?: unknown }) => Promise.resolve(req?.method === 'post' ? { ...(req.data as object), metadata: { ...(req.data as any).metadata, generation: 1 } } : {}));
  });

  it('leaves actions that are not write-gate actions to the agent', async() => {
    const { host } = mountHost();

    expect(host.onAction(action('investigate', { name: 'checkout' }))).toBe(false);
    await flush();
    expect(mockStore.dispatch.mock.calls).toStrictEqual([]);
  });

  it.each(['review_change', 'review_create'])('handles %p in the browser', (name) => {
    const { host } = mountHost();

    expect(host.onAction(action(name))).toBe(true);
  });

  it('dry-runs every resource of a create before offering it', async() => {
    const { host } = mountHost();

    host.onAction(action('review_create', nginx));
    await flush();

    expect({
      open:       host.create.open.value,
      validation: host.create.validation.value,
      requests:   mockStore.dispatch.mock.calls.map(([, req]) => `${ req.method } ${ req.url }`),
    }).toStrictEqual({
      open:       true,
      validation: 'valid',
      requests:   ['post /v1/apps.deployment?dryRun=All', 'post /v1/service?dryRun=All'],
    });
  });

  it('creates in the host namespace, not the one the agent names', async() => {
    const { host } = mountHost('a2ui-demo');

    host.onAction(action('review_create', { ...nginx, namespace: 'kube-system' }));
    await flush();

    expect(mockStore.dispatch.mock.calls.map(([, req]) => req.data.metadata.namespace)).toStrictEqual(['a2ui-demo', 'a2ui-demo']);
  });

  it('falls back to the action namespace when the host has none', async() => {
    const { host } = mountHost('');

    host.onAction(action('review_create', {
      ...nginx, expose: 'no', namespace: 'a2ui-shop'
    }));
    await flush();

    expect(mockStore.dispatch.mock.calls.map(([, req]) => req.data.metadata.namespace)).toStrictEqual(['a2ui-shop']);
  });

  it('creates nothing until the user confirms', async() => {
    const { host } = mountHost();

    host.onAction(action('review_create', { ...nginx, expose: 'no' }));
    await flush();

    expect(mockStore.dispatch.mock.calls.every(([, req]) => req.url.endsWith('?dryRun=All'))).toBe(true);
  });

  it('creates the resources on confirm and closes the review', async() => {
    const { host } = mountHost();

    host.onAction(action('review_create', { ...nginx, expose: 'no' }));
    await flush();
    mockStore.dispatch.mockClear();
    const confirming = host.create.confirm();

    await flush();
    host.rollout.stop();
    await confirming;
    await nextTick();

    expect({
      open:   host.create.open.value,
      create: mockStore.dispatch.mock.calls[0][1].url,
      links:  host.writtenLinks.value.map((l) => l.label),
    }).toStrictEqual({
      open: false, create: '/v1/apps.deployment', links: ['Deployment web']
    });
  });

  it('rejects an invalid create without asking Kubernetes', async() => {
    const { host } = mountHost();

    host.onAction(action('review_create', { ...nginx, name: 'Not A DNS Label' }));
    await flush();

    expect({ ok: host.create.plan.value?.ok, requests: mockStore.dispatch.mock.calls.length }).toStrictEqual({ ok: false, requests: 0 });
  });

  describe('review_app', () => {
    const app = {
      name:    'navidrome',
      image:   'deluan/navidrome:0.58.0',
      ports:   [{ name: 'http', port: 4533 }],
      web:     'http',
      env:     [{ name: 'ND_MUSICFOLDER', value: '/music' }],
      secrets: [{ name: 'ND_PASSWORDENCRYPTIONKEY' }],
      storage: [{
        path: '/data', size: '1Gi', persistent: true
      }],
    };

    it('builds the Secret from the value typed in the browser, not from the action', async() => {
      const { host, secrets } = mountHost();

      secrets.set('ND_PASSWORDENCRYPTIONKEY', 'typed-in-browser');
      host.onAction(action('review_app', { app }));
      await flush();

      const secret = mockStore.dispatch.mock.calls.map(([, req]) => req.data).find((r) => r.kind === 'Secret');

      expect(secret.stringData).toStrictEqual({ ND_PASSWORDENCRYPTIONKEY: 'typed-in-browser' });
    });

    it('rejects the review until every secret is filled in, without asking Kubernetes', async() => {
      const { host } = mountHost();

      host.onAction(action('review_app', { app }));
      await flush();

      expect({ reason: (host.create.plan.value as { reason?: string }).reason, requests: mockStore.dispatch.mock.calls.length }).toStrictEqual({ reason: 'secretMissing', requests: 0 });
    });

    it('dry-runs Secret, PVC, Deployment, Service and Ingress in order', async() => {
      const { host, secrets } = mountHost();

      secrets.set('ND_PASSWORDENCRYPTIONKEY', 'k');
      host.onAction(action('review_app', { app }));
      await flush();

      expect(mockStore.dispatch.mock.calls.map(([, req]) => req.url)).toStrictEqual([
        '/v1/secret?dryRun=All',
        '/v1/persistentvolumeclaim?dryRun=All',
        '/v1/apps.deployment?dryRun=All',
        '/v1/service?dryRun=All',
        '/v1/networking.k8s.io.ingress?dryRun=All',
      ]);
    });

    it('forgets the secret values and offers the web UI after the create', async() => {
      const { host, secrets } = mountHost();

      secrets.set('ND_PASSWORDENCRYPTIONKEY', 'k');
      host.onAction(action('review_app', { app }));
      await flush();
      const confirming = host.create.confirm();

      await flush();
      host.rollout.stop();
      await confirming;

      expect({ secrets: secrets.snapshot(), url: host.appUrl.value }).toStrictEqual({ secrets: {}, url: 'http://navidrome.a2ui-demo.34.222.0.206.nip.io/' });
    });
  });
});

describe('editing a planned change in the review', () => {
  const checkout = {
    apiVersion: 'apps/v1',
    kind:       'Deployment',
    metadata:   {
      name: 'checkout', namespace: 'a2ui-demo', resourceVersion: '41'
    },
    spec: {
      replicas: 3,
      template: {
        spec: {
          containers: [{
            name: 'checkout', image: 'nginx:1.27', readinessProbe: { httpGet: { path: '/', port: 8081 } }
          }]
        }
      }
    },
  };
  const probeChange = {
    kind: 'Deployment', namespace: 'a2ui-demo', name: 'checkout', change: 'readinessProbePort', container: 'checkout', value: 8082
  };
  const patches = () => mockStore.dispatch.mock.calls.filter(([, req]) => req.method === 'patch').map(([, req]) => req.data);

  beforeEach(() => {
    mockStore.dispatch.mockReset();
    mockStore.dispatch.mockImplementation((_type: string, req: { method?: string; data?: unknown }) => {
      if (req.method === 'patch') {
        return Promise.resolve(checkout);
      }
      if (req.method === 'post') {
        return Promise.resolve({ ...(req.data as object), metadata: { ...(req.data as any).metadata, generation: 1 } });
      }

      return Promise.resolve(checkout);
    });
  });

  it('offers the planned value for editing', async() => {
    const { host } = mountHost();

    host.onAction(action('review_change', probeChange));
    await flush();

    expect(host.change.editable.value).toStrictEqual({ value: 8082 });
  });

  it('offers the value of a rejection that a different value fixes', async() => {
    const { host } = mountHost();

    host.onAction(action('review_change', { ...probeChange, value: 99999 }));
    await flush();

    expect({ reason: host.change.plan.value?.ok ? undefined : host.change.plan.value?.reason, editable: host.change.editable.value }).toStrictEqual({ reason: 'invalidPort', editable: { value: 99999 } });
  });

  it('offers nothing to edit when the target is wrong', async() => {
    const { host } = mountHost();

    host.onAction(action('review_change', { ...probeChange, name: 'other' }));
    await flush();

    expect(host.change.editable.value).toBeUndefined();
  });

  it('plans and dry-runs the edited value with guards from a fresh read', async() => {
    const { host } = mountHost();

    host.onAction(action('review_change', probeChange));
    await flush();
    await host.change.revise({ value: '8080' });
    await flush();

    expect(patches().at(-1)).toStrictEqual([
      {
        op: 'test', path: '/metadata/resourceVersion', value: '41'
      },
      {
        op: 'test', path: '/spec/template/spec/containers/0/readinessProbe/httpGet/port', value: 8081
      },
      {
        op: 'replace', path: '/spec/template/spec/containers/0/readinessProbe/httpGet/port', value: 8080
      },
    ]);
  });

  it('keeps the review open and valid after an edit', async() => {
    const { host } = mountHost();

    host.onAction(action('review_change', probeChange));
    await flush();
    await host.change.revise({ value: 8080 });
    await flush();

    expect({
      open: host.change.open.value, validation: host.change.validation.value, to: host.change.plan.value?.ok ? host.change.plan.value.to : undefined
    }).toStrictEqual({
      open: true, validation: 'valid', to: 8080
    });
  });

  it('logs the edit as made without a model call', async() => {
    const { host, log } = mountHost();

    host.onAction(action('review_change', probeChange));
    await flush();
    await host.change.revise({ value: 8080 });

    expect(log).toHaveBeenCalledWith({ kind: 'review', summary: 'a2uiDemo.edit.logged-{"changes":"8082 → 8080"}' });
  });

  it('offers the create form values except the namespace', async() => {
    const { host } = mountHost();

    host.onAction(action('review_create', { ...nginx, namespace: 'kube-system' }));
    await flush();

    expect(host.create.editable.value).toStrictEqual({
      name: 'web', image: 'nginxinc/nginx-unprivileged:1.27-alpine', replicas: 2, port: 8080, expose: 'yes'
    });
  });

  it('builds and dry-runs the create again with the edited values', async() => {
    const { host } = mountHost();

    host.onAction(action('review_create', { ...nginx, image: 'nginx:NOT VALID' }));
    await flush();
    const rejected = host.create.plan.value?.ok;

    await host.create.revise({ image: 'nginxinc/nginx-unprivileged:1.27-alpine' });
    await flush();

    expect({
      rejected, validation: host.create.validation.value, image: host.create.plan.value?.ok ? host.create.plan.value.spec.image : undefined
    }).toStrictEqual({
      rejected: false, validation: 'valid', image: 'nginxinc/nginx-unprivileged:1.27-alpine'
    });
  });

  it('keeps a number field a number when the edit is still one', async() => {
    const { host } = mountHost();

    host.onAction(action('review_create', nginx));
    await flush();
    await host.create.revise({ replicas: '4' });
    await flush();

    expect(host.create.editable.value?.replicas).toBe(4);
  });

  it('ignores edits to fields the form did not offer', async() => {
    const { host } = mountHost();

    host.onAction(action('review_create', nginx));
    await flush();
    await host.create.revise({ namespace: 'kube-system' });
    await flush();

    expect(mockStore.dispatch.mock.calls.filter(([, req]) => req.method === 'post').map(([, req]) => req.data.metadata.namespace)).toStrictEqual(['a2ui-demo', 'a2ui-demo', 'a2ui-demo', 'a2ui-demo']);
  });

  it('edits an app spec inside context.app', async() => {
    const { host, secrets } = mountHost();
    const app = {
      name: 'navidrome', image: 'deluan/navidrome:0.53.3', replicas: 1, ports: [{ name: 'http', port: 4533 }], web: 'http', env: [], secrets: [], storage: []
    };

    secrets.set('unused', 'x');
    host.onAction(action('review_app', { app }));
    await flush();
    await host.create.revise({ image: 'deluan/navidrome:0.54.0' });
    await flush();

    expect(host.create.plan.value?.ok ? host.create.plan.value.spec.image : undefined).toBe('deluan/navidrome:0.54.0');
  });
});

describe('view_revision_diff', () => {
  const owner = { uid: 'd1' };
  const rs = (revision: number, port: number) => ({
    metadata: {
      name: `orders-r${ revision }`, ownerReferences: [owner], annotations: { 'deployment.kubernetes.io/revision': String(revision) }
    },
    spec: {
      template: {
        spec: {
          containers: [{
            name: 'orders', env: [{ name: 'A', value: 'secret-ish' }], readinessProbe: { httpGet: { port } }
          }]
        }
      }
    },
  });
  const orders = {
    kind:     'Deployment',
    metadata: {
      name: 'orders', namespace: 'a2ui-demo', uid: 'd1'
    },
    spec: { template: { spec: { containers: [{ name: 'orders' }] } } }
  };

  beforeEach(() => {
    mockStore.dispatch.mockReset();
    mockStore.dispatch.mockImplementation((_type: string, req: { url: string }) => Promise.resolve(req.url.includes('replicaset') ? { data: [rs(2, 8080), rs(3, 8081)] } : orders));
  });

  it('is handled in the browser', () => {
    const { host } = mountHost();

    expect(host.onAction(action('view_revision_diff', { name: 'orders', revision: 3 }))).toBe(true);
  });

  it('opens a masked diff of the revision and the one before it', async() => {
    const { host } = mountHost();

    host.onAction(action('view_revision_diff', { name: 'orders', revision: 3 }));
    await flush();
    const view = host.child.view.value;

    expect(view?.diff?.ok && {
      pending: view.pending, from: view.diff.from, to: view.diff.to, env: view.diff.after.spec.containers[0].env
    }).toStrictEqual({
      pending: false, from: 2, to: 3, env: [{ name: 'A', value: '••••••' }]
    });
  });

  it('reads only, never writes', async() => {
    const { host } = mountHost();

    host.onAction(action('view_revision_diff', { name: 'orders', revision: 3 }));
    await flush();

    expect(mockStore.dispatch.mock.calls.map(([, req]) => req.method ?? 'get')).toStrictEqual(['get', 'get']);
  });

  it('reports a revision Kubernetes no longer keeps', async() => {
    const { host } = mountHost();

    host.onAction(action('view_revision_diff', { name: 'orders', revision: 9 }));
    await flush();

    expect(host.child.view.value?.diff).toStrictEqual({ ok: false, reason: 'notFound' });
  });

  it('closes with Back', async() => {
    const { host } = mountHost();

    host.onAction(action('view_revision_diff', { name: 'orders', revision: 3 }));
    await flush();
    host.child.close();

    expect(host.child.view.value).toBeUndefined();
  });

  it('drops a result that arrives after Back', async() => {
    const { host } = mountHost();

    host.onAction(action('view_revision_diff', { name: 'orders', revision: 3 }));
    host.child.close();
    await flush();

    expect(host.child.view.value).toBeUndefined();
  });
});

describe('review_rollback', () => {
  const tpl = (port: number) => ({ metadata: { labels: { app: 'orders' } }, spec: { containers: [{ name: 'orders', readinessProbe: { httpGet: { port } } }] } });
  const rs = (revision: number, port: number) => ({
    metadata: {
      name: `orders-r${ revision }`, ownerReferences: [{ uid: 'd1' }], annotations: { 'deployment.kubernetes.io/revision': String(revision) }
    },
    spec: { template: tpl(port) },
  });
  const orders = {
    apiVersion: 'apps/v1',
    kind:       'Deployment',
    metadata:   {
      name: 'orders', namespace: 'a2ui-demo', uid: 'd1', resourceVersion: '900', annotations: { 'deployment.kubernetes.io/revision': '3' }
    },
    spec: { replicas: 2, template: tpl(8081) },
  };
  const rollback = {
    kind: 'Deployment', namespace: 'a2ui-demo', name: 'orders', revision: 2
  };
  const patches = () => mockStore.dispatch.mock.calls.filter(([, req]) => req.method === 'patch').map(([, req]) => req.url);

  beforeEach(() => {
    mockStore.dispatch.mockReset();
    mockStore.dispatch.mockImplementation((_type: string, req: { url: string; method?: string }) => {
      if (req.method === 'patch') {
        return Promise.resolve({ ...orders, metadata: { ...orders.metadata, generation: 4 } });
      }

      return Promise.resolve(req.url.includes('replicaset') ? { data: [rs(1, 8080), rs(2, 8080), rs(3, 8081)] } : orders);
    });
  });

  it('is handled in the browser', () => {
    const { host } = mountHost();

    expect(host.onAction(action('review_rollback', rollback))).toBe(true);
  });

  it('opens a rollback review and dry-runs it', async() => {
    const { host } = mountHost();

    host.onAction(action('review_rollback', rollback));
    await flush();

    expect({
      open: host.change.open.value, validation: host.change.validation.value, change: host.change.plan.value?.ok && host.change.plan.value.change, patches: patches()
    }).toStrictEqual({
      open: true, validation: 'valid', change: 'rollback', patches: ['/v1/apps.deployment/a2ui-demo/orders?dryRun=All']
    });
  });

  it('writes nothing until the user confirms', async() => {
    const { host } = mountHost();

    host.onAction(action('review_rollback', rollback));
    await flush();

    expect(patches().filter((url) => !url.includes('dryRun'))).toStrictEqual([]);
  });

  it('lets the user edit the revision', async() => {
    const { host } = mountHost();

    host.onAction(action('review_rollback', rollback));
    await flush();
    const editable = host.change.editable.value;

    await host.change.revise({ value: '1' });
    await flush();

    expect({ editable, to: host.change.plan.value?.ok && host.change.plan.value.to }).toStrictEqual({ editable: { value: 2 }, to: 1 });
  });

  it('offers an edit when the revision is gone', async() => {
    const { host } = mountHost();

    host.onAction(action('review_rollback', { ...rollback, revision: 9 }));
    await flush();

    expect({ reason: !host.change.plan.value?.ok && host.change.plan.value?.reason, editable: host.change.editable.value }).toStrictEqual({ reason: 'revisionNotFound', editable: { value: 9 } });
  });
});
