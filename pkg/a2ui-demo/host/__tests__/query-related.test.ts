import { effectScope } from 'vue';
import { createQueryResolver, projectRow, querySpecProblem } from '../query';

type Json = Record<string, any>;

const NOW = Date.parse('2026-12-02T18:00:00Z');

// navidrome: two PVCs (one mounted), a ConfigMap through envFrom, a Secret through env, one missing ConfigMap.
const workload: Json = {
  kind:     'Deployment',
  metadata: { name: 'navidrome', namespace: 'a2ui-demo' },
  spec:     {
    selector: { matchLabels: { app: 'navidrome' } },
    template: {
      metadata: { labels: { app: 'navidrome' } },
      spec:     {
        volumes: [
          { name: 'data', persistentVolumeClaim: { claimName: 'navidrome-data' } },
          { name: 'music', persistentVolumeClaim: { claimName: 'navidrome-music' } },
          { name: 'extra', configMap: { name: 'navidrome-extra' } },
        ],
        containers: [{
          name:         'navidrome',
          volumeMounts: [{ name: 'data', mountPath: '/data' }],
          envFrom:      [{ configMapRef: { name: 'navidrome-config' } }],
          env:          [{ name: 'ND_PASSWORD', valueFrom: { secretKeyRef: { name: 'navidrome-secrets', key: 'password' } } }],
        }],
      },
    },
  },
  status: { readyReplicas: 1 },
};
const claim = (name: string, phase: string): Json => ({
  metadata: {
    name, namespace: 'a2ui-demo', creationTimestamp: '2026-12-01T18:00:00Z'
  },
  spec: {
    storageClassName: 'local-path', accessModes: ['ReadWriteOnce'], volumeName: `pv-${ name }`, resources: { requests: { storage: '2Gi' } }
  },
  status: { phase, capacity: { storage: '2Gi' } },
});
const configMap: Json = {
  metadata: {
    name: 'navidrome-config', namespace: 'a2ui-demo', creationTimestamp: '2026-12-01T18:00:00Z'
  },
  data: { ND_LOGLEVEL: 'debug', ND_PORT: '4533' }
};

function clusterGet(): jest.Mock {
  return jest.fn((type: string) => {
    const lists: Record<string, Json[]> = {
      persistentvolumeclaim: [claim('navidrome-data', 'Bound'), claim('navidrome-music', 'Pending'), claim('other', 'Bound')],
      configmap:             [configMap],
      pod:                   [],
      service:               [],
    };

    return Promise.resolve(type === 'apps.deployment' ? workload : { data: lists[type] ?? [] });
  });
}

async function run(request: Parameters<ReturnType<typeof createQueryResolver>>[0], get = clusterGet()) {
  const scope = effectScope();
  const query = scope.run(() => createQueryResolver(get)(request));

  await new Promise((resolve) => setTimeout(resolve, 0));
  scope.stop();

  return {
    rows: query?.rows.value ?? [], error: query?.error.value, get
  };
}

const related = (kind: string) => ({
  kind, namespace: 'a2ui-demo', relatedKind: 'Deployment', relatedName: 'navidrome'
});

describe('querySpecProblem', () => {
  it.each([
    ['a Secret listed by label', { kind: 'Secret' }],
    ['a related query on a non-workload', { ...related('ConfigMap'), relatedKind: 'Service' }],
    ['a related query without a namespace', { ...related('ConfigMap'), namespace: undefined }],
    ['a related query for an unknown kind', related('ConfigMap,Node')],
  ])('refuses %s', (_, spec) => {
    expect(querySpecProblem(spec)).toStrictEqual(expect.any(String));
  });

  it.each([
    ['related storage, config and Secrets', related('PersistentVolumeClaim,ConfigMap,Secret')],
    ['PVCs by label', { kind: 'PersistentVolumeClaim', labelSelector: 'app=navidrome' }],
    ['ConfigMaps in a namespace', { kind: 'ConfigMap', namespace: 'a2ui-demo' }],
  ])('accepts %s', (_, spec) => {
    expect(querySpecProblem(spec)).toBeUndefined();
  });
});

describe('projectRow for storage and config', () => {
  it('projects a PVC\'s status, size, class and access modes', () => {
    expect(projectRow('PersistentVolumeClaim', claim('navidrome-data', 'Bound'), NOW)).toMatchObject({
      status: 'Bound', capacity: '2Gi', storageClass: 'local-path', accessModes: 'ReadWriteOnce', volume: 'pv-navidrome-data', unhealthy: false
    });
  });

  it('marks an unbound PVC unhealthy', () => {
    expect(projectRow('PersistentVolumeClaim', claim('x', 'Pending'), NOW).unhealthy).toBe(true);
  });

  it('gives a ConfigMap\'s key names and never its values', () => {
    const row = projectRow('ConfigMap', configMap, NOW);

    expect({
      keys: row.keys, keyNames: row.keyNames, leaks: JSON.stringify(row).includes('debug')
    }).toStrictEqual({
      keys: 2, keyNames: 'ND_LOGLEVEL, ND_PORT', leaks: false
    });
  });

  it('says a ConfigMap that exists is present', () => {
    expect(projectRow('ConfigMap', configMap, NOW).status).toBe('Present');
  });
});

describe('related queries', () => {
  it('lists the PVCs the workload uses, not every PVC in the namespace', async() => {
    const { rows } = await run(related('PersistentVolumeClaim'));

    expect(rows.map((r) => r.name)).toStrictEqual(['navidrome-data', 'navidrome-music']);
  });

  it('says how each PVC is used, including one that is not mounted', async() => {
    const { rows } = await run(related('PersistentVolumeClaim'));

    expect(rows.map((r) => r.usedAs)).toStrictEqual(['volume data at /data', 'volume music (not mounted)']);
  });

  it('lists storage, config and Secrets together', async() => {
    const { rows } = await run(related('PersistentVolumeClaim,ConfigMap,Secret'));

    expect(rows.map((r) => `${ r.kind }/${ r.name }`).sort()).toStrictEqual([
      'ConfigMap/navidrome-config', 'ConfigMap/navidrome-extra', 'PersistentVolumeClaim/navidrome-data', 'PersistentVolumeClaim/navidrome-music', 'Secret/navidrome-secrets'
    ]);
  });

  it('marks a referenced ConfigMap that does not exist as missing', async() => {
    const { rows } = await run(related('ConfigMap'));

    expect(rows.find((r) => r.name === 'navidrome-extra')).toMatchObject({ status: 'Missing', unhealthy: true });
  });

  it('names a Secret without reading it', async() => {
    const { rows, get } = await run(related('Secret'));

    expect({ row: rows[0], readSecrets: get.mock.calls.filter(([type]) => type === 'secret') }).toStrictEqual({
      row: {
        id: 'Secret/a2ui-demo/navidrome-secrets', kind: 'Secret', name: 'navidrome-secrets', namespace: 'a2ui-demo', age: '', unhealthy: false, health: 'Healthy', status: 'Referenced', usedAs: 'env ND_PASSWORD'
      },
      readSecrets: []
    });
  });

  it('reads only the lists the requested kinds need', async() => {
    const { get } = await run(related('PersistentVolumeClaim'));

    expect(get.mock.calls.map(([type]) => type).sort()).toStrictEqual(['apps.deployment', 'persistentvolumeclaim']);
  });

  it('reports a bad related query without reading', async() => {
    const { error, get } = await run({ ...related('PersistentVolumeClaim'), relatedName: 'Not A Name' });

    expect({ error: !!error, calls: get.mock.calls }).toStrictEqual({ error: true, calls: [] });
  });
});
