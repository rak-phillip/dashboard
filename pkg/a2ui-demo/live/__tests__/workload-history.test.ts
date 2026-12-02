import {
  buildWorkloadHistory, lastModified, maskTemplate, referencedConfig, revisionDiff, templateChanges
} from '../workload-history';

type Json = Record<string, any>;

const template = (container: Json, extra: Json = {}): Json => ({
  spec: {
    containers: [{
      name: 'orders', image: 'nginx:1.27', ...container
    }],
    ...extra
  }
});
const probe = (port: number) => ({ httpGet: { path: '/', port } });

const deployment: Json = {
  kind:     'Deployment',
  metadata: {
    name: 'orders', namespace: 'a2ui-demo', uid: 'd1', annotations: { 'deployment.kubernetes.io/revision': '3' }
  },
  spec:   { replicas: 2 },
  status: {
    readyReplicas:   2,
    updatedReplicas: 1,
    conditions:      [{
      type: 'Progressing', status: 'False', reason: 'ProgressDeadlineExceeded'
    }]
  },
};

function replicaSet(revision: number, created: string, tpl: Json, cause?: string): Json {
  return {
    kind:     'ReplicaSet',
    metadata: {
      name: `orders-r${ revision }`, uid: `rs${ revision }`, creationTimestamp: created, ownerReferences: [{ uid: 'd1' }], annotations: { 'deployment.kubernetes.io/revision': String(revision), ...(cause ? { 'kubernetes.io/change-cause': cause } : {}) }
    },
    spec: { template: tpl },
  };
}

const rs1 = replicaSet(1, '2026-12-02T16:00:00Z', template({ readinessProbe: probe(8080), env: [{ name: 'ORDERS_BATCH_SIZE', value: '25' }] }));
const rs2 = replicaSet(2, '2026-12-02T16:02:00Z', template({ readinessProbe: probe(8080), env: [{ name: 'ORDERS_BATCH_SIZE', value: '50' }] }), 'raise batch size to 50');
const rs3 = replicaSet(3, '2026-12-02T16:06:00Z', template({ readinessProbe: probe(8081), env: [{ name: 'ORDERS_BATCH_SIZE', value: '50' }] }), 'move health checks');
const pod3: Json = {
  metadata: { name: 'orders-r3-abc', ownerReferences: [{ uid: 'rs3' }] },
  status:   {
    containerStatuses: [{
      name:         'orders',
      restartCount: 4,
      lastState:    {
        terminated: {
          reason: 'Completed', exitCode: 0, finishedAt: '2026-12-02T16:07:30Z'
        }
      }
    }]
  },
};
const warning: Json = {
  type: 'Warning', reason: 'Unhealthy', message: 'Readiness probe failed: connection refused', count: 9, firstTimestamp: '2026-12-02T16:06:10Z', involvedObject: { kind: 'Pod', name: 'orders-r3-abc' }
};
const configMap: Json = {
  kind:     'ConfigMap',
  metadata: {
    name: 'orders-config', creationTimestamp: '2026-12-02T16:00:00Z', managedFields: [{ time: '2026-12-02T16:00:00Z' }, { time: '2026-12-02T16:04:00Z' }]
  }
};

const history = () => buildWorkloadHistory({
  deployment, replicaSets: [rs3, rs1, rs2], pods: [pod3], events: [warning], configs: [configMap]
});

describe('templateChanges', () => {
  it('reports a probe port change field by field', () => {
    expect(templateChanges(template({ readinessProbe: probe(8080) }), template({ readinessProbe: probe(8081) }))).toStrictEqual(['container orders readinessProbe.httpGet.port: 8080 → 8081']);
  });

  it('reports an image change', () => {
    expect(templateChanges(template({}), template({ image: 'nginx:1.28' }))).toStrictEqual(['container orders image: nginx:1.27 → nginx:1.28']);
  });

  it('names a changed environment variable without its values', () => {
    expect(templateChanges(rs1.spec.template, rs2.spec.template)).toStrictEqual(['container orders env ORDERS_BATCH_SIZE changed']);
  });

  it('never includes argument values', () => {
    expect(templateChanges(template({ args: ['--token=old'] }), template({ args: ['--token=new'] }))).toStrictEqual(['container orders command or arguments changed']);
  });

  it.each([
    [template({ env: [] }), template({ env: [{ name: 'A', value: '1' }] }), ['container orders env A added']],
    [template({ env: [{ name: 'A', value: '1' }] }), template({ env: [] }), ['container orders env A removed']],
  ])('reports added and removed variables by name', (before, after, expected) => {
    expect(templateChanges(before, after)).toStrictEqual(expected);
  });

  it('recognizes a rollout restart', () => {
    expect(templateChanges(template({}), { ...template({}), metadata: { annotations: { 'kubectl.kubernetes.io/restartedAt': '2026-12-02T16:00:00Z' } } })).toStrictEqual(['restarted (kubectl rollout restart)']);
  });

  it('reports nothing for identical templates', () => {
    expect(templateChanges(rs2.spec.template, rs2.spec.template)).toStrictEqual([]);
  });
});

describe('referencedConfig', () => {
  it('collects ConfigMaps and Secrets from env, envFrom and volumes', () => {
    const tpl = template({
      envFrom: [{ configMapRef: { name: 'cm-a' } }, { secretRef: { name: 'sec-a' } }],
      env:     [{ name: 'X', valueFrom: { secretKeyRef: { name: 'sec-b', key: 'k' } } }],
    }, { volumes: [{ name: 'v', configMap: { name: 'cm-b' } }] });

    expect(referencedConfig(tpl)).toStrictEqual({ configMaps: ['cm-a', 'cm-b'], secrets: ['sec-a', 'sec-b'] });
  });

  it('returns empty lists for a template without references', () => {
    expect(referencedConfig(template({}))).toStrictEqual({ configMaps: [], secrets: [] });
  });
});

describe('lastModified', () => {
  it('uses the newest managedFields time', () => {
    expect(lastModified(configMap)).toBe('2026-12-02T16:04:00Z');
  });

  it('falls back to the creation time', () => {
    expect(lastModified({ metadata: { creationTimestamp: '2026-12-01T00:00:00Z' } })).toBe('2026-12-01T00:00:00Z');
  });
});

describe('buildWorkloadHistory', () => {
  it('merges rollouts, config edits, warnings and restarts newest first', () => {
    expect(history().entries.map((e) => `${ e.type } ${ e.title }`)).toStrictEqual([
      'restart orders last restarted',
      'warning Unhealthy',
      'rollout Revision 3',
      'config ConfigMap orders-config edited',
      'rollout Revision 2',
      'rollout Revision 1',
    ]);
  });

  it('describes what a revision changed and why', () => {
    expect(history().entries.find((e) => e.revision === 3)?.detail).toBe('"move health checks" — container orders readinessProbe.httpGet.port: 8080 → 8081');
  });

  it('links a revision to the one before it for a diff', () => {
    expect(history().entries.find((e) => e.revision === 3)?.previousRevision).toBe(2);
  });

  it('suspects the newest change with a problem after it', () => {
    expect(history().suspect).toStrictEqual({
      time: '2026-12-02T16:06:00Z', title: 'Revision 3', object: 'ReplicaSet/orders-r3', firstProblem: '2026-12-02T16:06:10Z'
    });
  });

  it('suspects nothing when there are no problems', () => {
    expect(buildWorkloadHistory({
      deployment, replicaSets: [rs1, rs2], pods: [], events: [], configs: []
    }).suspect).toBeUndefined();
  });

  it('reports a rollout that stopped progressing', () => {
    expect(history().status).toStrictEqual({
      desired: 2, ready: 2, updated: 1, rolloutStuck: true
    });
  });

  it('ignores ReplicaSets and events that belong to other workloads', () => {
    const other = {
      ...replicaSet(1, '2026-12-02T15:00:00Z', template({})),
      metadata: {
        ...rs1.metadata, name: 'payments-r1', ownerReferences: [{ uid: 'other' }]
      }
    };
    const otherEvent = { ...warning, involvedObject: { kind: 'Pod', name: 'payments-r1-x' } };

    expect(buildWorkloadHistory({
      deployment, replicaSets: [rs1, other], pods: [], events: [otherEvent], configs: []
    }).entries.map((e) => e.object)).toStrictEqual(['ReplicaSet/orders-r1']);
  });

  it('ignores normal events', () => {
    expect(buildWorkloadHistory({
      deployment,
      replicaSets: [rs1],
      pods:        [],
      events:      [{
        ...warning, type: 'Normal', involvedObject: { kind: 'Deployment', name: 'orders' }
      }],
      configs: []
    }).entries.map((e) => e.type)).toStrictEqual(['rollout']);
  });

  it('never includes environment values anywhere', () => {
    expect(JSON.stringify(history())).not.toContain('"25"');
  });
});

describe('maskTemplate', () => {
  it('masks environment values but keeps their names', () => {
    expect(maskTemplate(rs2.spec.template).spec.containers[0].env).toStrictEqual([{ name: 'ORDERS_BATCH_SIZE', value: '••••••' }]);
  });

  it('keeps references to ConfigMaps and Secrets', () => {
    const env = [{ name: 'X', valueFrom: { secretKeyRef: { name: 's', key: 'k' } } }];

    expect(maskTemplate(template({ env })).spec.containers[0].env).toStrictEqual(env);
  });

  it('masks command and arguments', () => {
    const masked = maskTemplate(template({ command: ['run'], args: ['--token=abc'] })).spec.containers[0];

    expect({ command: masked.command, args: masked.args }).toStrictEqual({ command: ['••••••'], args: ['••••••'] });
  });

  it('drops the pod-template-hash label', () => {
    expect(maskTemplate({ metadata: { labels: { app: 'orders', 'pod-template-hash': 'abc' } } }).metadata.labels).toStrictEqual({ app: 'orders' });
  });

  it('leaves the original untouched', () => {
    maskTemplate(rs2.spec.template);

    expect(rs2.spec.template.spec.containers[0].env[0].value).toBe('50');
  });
});

describe('revisionDiff', () => {
  it('compares a revision with the one before it', () => {
    const diff = revisionDiff(deployment, [rs1, rs2, rs3], 3);

    expect(diff.ok && {
      from: diff.from, to: diff.to, before: diff.before.spec.containers[0].readinessProbe.httpGet.port, after: diff.after.spec.containers[0].readinessProbe.httpGet.port
    }).toStrictEqual({
      from: 2, to: 3, before: 8080, after: 8081
    });
  });

  it('compares with a chosen earlier revision', () => {
    const diff = revisionDiff(deployment, [rs1, rs2, rs3], 3, 1);

    expect(diff.ok && diff.from).toBe(1);
  });

  it.each([
    [1, undefined, 'noPrevious'],
    [7, undefined, 'notFound'],
    [3, 9, 'notFound'],
  ])('revision %p against %p is rejected as %p', (revision, previous, reason) => {
    expect(revisionDiff(deployment, [rs1, rs2, rs3], revision, previous)).toStrictEqual({ ok: false, reason });
  });

  it('ignores ReplicaSets of other Deployments', () => {
    const foreign = { ...rs2, metadata: { ...rs2.metadata, ownerReferences: [{ uid: 'other' }] } };

    expect(revisionDiff(deployment, [rs1, foreign, rs3], 3)).toStrictEqual({ ...revisionDiff(deployment, [rs1, rs3], 3) });
  });
});
