import { compileApp, readAppSpec, redactSecret } from '../app-plan';

const navidrome = {
  name:     'navidrome',
  image:    'deluan/navidrome:0.58.0',
  replicas: 1,
  ports:    [{ name: 'http', port: 4533 }],
  web:      'http',
  env:      [{ name: 'ND_MUSICFOLDER', value: '/music' }, { name: 'ND_DATAFOLDER', value: '/data' }],
  secrets:  [{ name: 'ND_PASSWORDENCRYPTIONKEY' }],
  storage:  [{
    path: '/data', size: '1Gi', persistent: true
  }, {
    path: '/music', size: '10Gi', persistent: true
  }],
};

const gitea = {
  name:    'gitea',
  image:   'gitea/gitea:1.22',
  ports:   [{ name: 'http', port: 3000 }, { name: 'ssh', port: 22 }],
  web:     'http',
  env:     [{ name: 'GITEA__server__ROOT_URL', value: 'http://gitea/' }],
  secrets: [],
  storage: [{
    path: '/tmp/cache', size: '512Mi', persistent: false
  }],
};

const options = {
  namespace: 'a2ui-demo', secretValues: { ND_PASSWORDENCRYPTIONKEY: 'not-for-the-model' }, ingressDomain: '34.222.0.206.nip.io'
};

const ok = (plan: ReturnType<typeof compileApp>) => {
  if (!plan.ok) {
    throw new Error(`rejected: ${ plan.reason }`);
  }

  return plan;
};
const byKind = (plan: ReturnType<typeof ok>, kind: string) => plan.resources.filter((r) => r.kind === kind);
const container = (plan: ReturnType<typeof ok>) => byKind(plan, 'Deployment')[0].spec.template.spec.containers[0];

describe('compileApp', () => {
  it('creates Secret, PVCs, Deployment, Service and Ingress in dependency order', () => {
    expect(ok(compileApp(navidrome, options)).resources.map((r) => `${ r.kind }/${ r.metadata.name }`)).toStrictEqual([
      'Secret/navidrome-secrets',
      'PersistentVolumeClaim/navidrome-data',
      'PersistentVolumeClaim/navidrome-music',
      'Deployment/navidrome',
      'Service/navidrome',
      'Ingress/navidrome',
    ]);
  });

  it('puts every resource in the host namespace with the app label', () => {
    expect(new Set(ok(compileApp(navidrome, options)).resources.map((r) => `${ r.metadata.namespace } ${ r.metadata.labels.app }`))).toStrictEqual(new Set(['a2ui-demo navidrome']));
  });

  it('uses Recreate when the app has a ReadWriteOnce volume', () => {
    expect(byKind(ok(compileApp(navidrome, options)), 'Deployment')[0].spec.strategy).toStrictEqual({ type: 'Recreate' });
  });

  it('keeps a rolling update for an app with only scratch storage', () => {
    expect(byKind(ok(compileApp(gitea, options)), 'Deployment')[0].spec.strategy).toStrictEqual({ type: 'RollingUpdate' });
  });

  it('mounts each persistent path from its own claim', () => {
    const plan = ok(compileApp(navidrome, options));

    expect({
      mounts:  container(plan).volumeMounts,
      volumes: byKind(plan, 'Deployment')[0].spec.template.spec.volumes,
    }).toStrictEqual({
      mounts:  [{ name: 'data', mountPath: '/data' }, { name: 'music', mountPath: '/music' }],
      volumes: [{ name: 'data', persistentVolumeClaim: { claimName: 'navidrome-data' } }, { name: 'music', persistentVolumeClaim: { claimName: 'navidrome-music' } }],
    });
  });

  it('gives scratch storage an emptyDir with a size limit', () => {
    expect(byKind(ok(compileApp(gitea, options)), 'Deployment')[0].spec.template.spec.volumes).toStrictEqual([{ name: 'tmp-cache', emptyDir: { sizeLimit: '512Mi' } }]);
  });

  it('references secret settings from the Secret instead of inlining them', () => {
    expect(container(ok(compileApp(navidrome, options))).env).toStrictEqual([
      { name: 'ND_MUSICFOLDER', value: '/music' },
      { name: 'ND_DATAFOLDER', value: '/data' },
      { name: 'ND_PASSWORDENCRYPTIONKEY', valueFrom: { secretKeyRef: { name: 'navidrome-secrets', key: 'ND_PASSWORDENCRYPTIONKEY' } } },
    ]);
  });

  it('selects the pods by the app label and targets ports by name', () => {
    expect(byKind(ok(compileApp(gitea, options)), 'Service')[0].spec).toStrictEqual({
      type:     'ClusterIP',
      selector: { app: 'gitea' },
      ports:    [{
        name: 'http', port: 3000, targetPort: 'http'
      }, {
        name: 'ssh', port: 22, targetPort: 'ssh'
      }],
    });
  });

  it('routes the web port through an Ingress under the ingress domain', () => {
    const plan = ok(compileApp(navidrome, options));

    expect({ url: plan.url, rule: byKind(plan, 'Ingress')[0].spec.rules[0] }).toStrictEqual({
      url:  'http://navidrome.a2ui-demo.34.222.0.206.nip.io/',
      rule: {
        host: 'navidrome.a2ui-demo.34.222.0.206.nip.io',
        http: {
          paths: [{
            path: '/', pathType: 'Prefix', backend: { service: { name: 'navidrome', port: { name: 'http' } } }
          }]
        }
      },
    });
  });

  it('creates no Ingress without an ingress domain, and says so', () => {
    const plan = ok(compileApp(navidrome, { ...options, ingressDomain: undefined }));

    expect({ ingress: byKind(plan, 'Ingress').length, rule: plan.rules.at(-1) }).toStrictEqual({ ingress: 0, rule: { key: 'noIngressDomain', params: { port: 'http' } } });
  });

  it('creates no Service for an app without ports', () => {
    expect(byKind(ok(compileApp({
      ...gitea, ports: [], web: undefined
    }, options)), 'Service')).toStrictEqual([]);
  });

  it('rejects a secret setting the user has not filled in', () => {
    expect(compileApp(navidrome, { ...options, secretValues: {} })).toStrictEqual({
      ok: false, kind: 'app', reason: 'secretMissing', detail: 'ND_PASSWORDENCRYPTIONKEY'
    });
  });

  it('lists the rules it applied', () => {
    expect(ok(compileApp(navidrome, options)).rules.map((r) => r.key)).toStrictEqual(['labels', 'secret', 'persistent', 'persistent', 'recreate', 'service', 'ingress']);
  });
});

describe('readAppSpec', () => {
  it.each([
    ['notObject', null],
    ['invalidName', { ...gitea, name: 'Gitea' }],
    ['invalidImage', { ...gitea, image: 'not an image' }],
    ['invalidReplicas', { ...gitea, replicas: 0 }],
    ['invalidPorts', { ...gitea, ports: [{ name: 'http', port: 70000 }] }],
    ['invalidPorts', { ...gitea, ports: [{ name: 'http', port: 3000 }, { name: 'http', port: 3001 }] }],
    ['invalidWeb', { ...gitea, web: 'admin' }],
    ['invalidEnv', { ...gitea, env: [{ name: '1BAD', value: 'x' }] }],
    ['duplicateSetting', {
      ...gitea, env: [{ name: 'TOKEN', value: 'x' }], secrets: [{ name: 'TOKEN' }]
    }],
    ['invalidStorage', { ...gitea, storage: [{ path: 'relative', size: '1Gi' }] }],
    ['invalidStorage', { ...gitea, storage: [{ path: '/data/../etc', size: '1Gi' }] }],
    ['invalidStorage', { ...gitea, storage: [{ path: '/data', size: '500Gi' }] }],
    ['invalidStorage', { ...gitea, storage: [{ path: '/data', size: '1TB' }] }],
    ['tooMany', { ...gitea, storage: Array.from({ length: 6 }, (_, i) => ({ path: `/d${ i }`, size: '1Gi' })) }],
  ])('rejects %p', (reason, spec) => {
    expect(readAppSpec(spec).ok === false && (readAppSpec(spec) as { reason: string }).reason).toStrictEqual(reason);
  });

  it('reads numbers typed into text fields', () => {
    const read = readAppSpec({
      ...gitea, replicas: '2', ports: [{ name: 'http', port: '3000' }]
    });

    expect(read.ok && { replicas: read.spec.replicas, ports: read.spec.ports }).toStrictEqual({ replicas: 2, ports: [{ name: 'http', port: 3000 }] });
  });
});

describe('redactSecret', () => {
  it('masks values and keeps keys', () => {
    expect(redactSecret({
      kind: 'Secret', metadata: { name: 's' }, data: { A: 'c2VjcmV0' }, stringData: { B: 'secret' }
    })).toStrictEqual({
      kind: 'Secret', metadata: { name: 's' }, data: { A: '••••••' }, stringData: { B: '••••••' }
    });
  });

  it('leaves other kinds alone', () => {
    const service = { kind: 'Service', spec: {} };

    expect(redactSecret(service)).toBe(service);
  });
});

// Specs Gemini 2.5 Pro wrote through Liz on 2026-12-01 for "Deploy Navidrome / Gitea / Vaultwarden".
describe('compileApp with model-written specs', () => {
  const written = {
    navidrome: {
      name:     'navidrome',
      image:    'deluan/navidrome:latest',
      replicas: 1,
      ports:    [{ name: 'http', port: 4533 }],
      web:      'http',
      env:      [{ name: 'ND_SCANSCHEDULE', value: '@every 1h' }, { name: 'ND_LOGLEVEL', value: 'info' }],
      secrets:  [],
      storage:  [{
        path: '/data', size: '1Gi', persistent: true
      }, {
        path: '/music', size: '10Gi', persistent: true
      }]
    },
    gitea: {
      name:     'gitea',
      image:    'gitea/gitea:1.21',
      replicas: 1,
      ports:    [{ name: 'web', port: 3000 }],
      web:      'web',
      storage:  [{
        path: '/data', size: '10Gi', persistent: true
      }],
      secrets: []
    },
    vaultwarden: {
      name:     'vaultwarden',
      image:    'vaultwarden/server:1.30.5',
      replicas: 1,
      ports:    [{ name: 'http', port: 80 }, { name: 'websocket', port: 3012 }],
      web:      'http',
      env:      [{ name: 'WEBSOCKET_ENABLED', value: 'true' }, { name: 'DATA_FOLDER', value: '/data' }],
      secrets:  [{ name: 'ADMIN_TOKEN' }],
      storage:  [{
        path: '/data', size: '8Gi', persistent: true
      }, {
        path: '/tmp', size: '1Gi', persistent: false
      }]
    },
  };

  it.each([
    ['navidrome', ['PersistentVolumeClaim', 'PersistentVolumeClaim', 'Deployment', 'Service', 'Ingress']],
    ['gitea', ['PersistentVolumeClaim', 'Deployment', 'Service', 'Ingress']],
    ['vaultwarden', ['Secret', 'PersistentVolumeClaim', 'Deployment', 'Service', 'Ingress']],
  ])('compiles %p', (name, kinds) => {
    const plan = compileApp(written[name as keyof typeof written], { ...options, secretValues: { ADMIN_TOKEN: 'typed' } });

    expect(plan.ok && plan.resources.map((r) => r.kind)).toStrictEqual(kinds);
  });
});
