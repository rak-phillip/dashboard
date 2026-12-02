import { planRollback } from '../change-plan';

type Json = Record<string, any>;

const template = (port: number): Json => ({
  metadata: { labels: { app: 'orders' } },
  spec:     {
    containers: [{
      name: 'orders', image: 'nginx:1.27', readinessProbe: { httpGet: { port } }
    }]
  },
});

const live: Json = {
  apiVersion: 'apps/v1',
  kind:       'Deployment',
  metadata:   {
    name: 'orders', namespace: 'a2ui-demo', uid: 'd1', resourceVersion: '900', annotations: { 'deployment.kubernetes.io/revision': '3' }
  },
  spec: { replicas: 2, template: template(8081) },
};

const rs = (revision: number, port: number, owner = 'd1'): Json => ({
  metadata: {
    name: `orders-r${ revision }`, ownerReferences: [{ uid: owner }], annotations: { 'deployment.kubernetes.io/revision': String(revision) }
  },
  spec: { template: { ...template(port), metadata: { labels: { app: 'orders', 'pod-template-hash': `h${ revision }` } } } },
});

const replicaSets = [rs(1, 8080), rs(2, 8080), rs(3, 8081)];
const context = {
  kind: 'Deployment', namespace: 'a2ui-demo', name: 'orders', revision: 2
};

describe('planRollback', () => {
  it('replaces the pod template with the one the revision kept', () => {
    const plan = planRollback(context, live, replicaSets);

    expect(plan.ok && plan.operations).toStrictEqual([{
      op: 'replace', path: '/spec/template', value: template(8080)
    }]);
  });

  it('guards the resource version and the current revision', () => {
    const plan = planRollback(context, live, replicaSets);

    expect(plan.ok && plan.guards).toStrictEqual([
      {
        op: 'test', path: '/metadata/resourceVersion', value: '900'
      },
      {
        op: 'test', path: '/metadata/annotations/deployment.kubernetes.io~1revision', value: '3'
      },
    ]);
  });

  it('describes the change as from the current revision to the chosen one', () => {
    const plan = planRollback(context, live, replicaSets);

    expect(plan.ok && {
      change: plan.change, from: plan.from, to: plan.to
    }).toStrictEqual({
      change: 'rollback', from: 3, to: 2
    });
  });

  it('accepts the revision as text from an edit', () => {
    expect(planRollback({ ...context, revision: ' 1 ' }, live, replicaSets).ok).toBe(true);
  });

  it.each([
    [{ ...context, revision: 'two' }, 'invalidRevision'],
    [{ ...context, revision: 0 }, 'invalidRevision'],
    [{ ...context, revision: 7 }, 'revisionNotFound'],
    [{ ...context, revision: 3 }, 'unchanged'],
    [{ ...context, name: 'payments' }, 'wrongTarget'],
    [{ ...context, namespace: 'kube-system' }, 'wrongTarget'],
    [{ ...context, kind: 'StatefulSet' }, 'wrongKind'],
  ])('rejects %p as %p', (ctx, reason) => {
    expect(planRollback(ctx, live, replicaSets)).toStrictEqual({ ok: false, reason });
  });

  it('rejects a missing context', () => {
    expect(planRollback(undefined, live, replicaSets)).toStrictEqual({ ok: false, reason: 'notObject' });
  });

  it('treats a revision with the same template as unchanged', () => {
    expect(planRollback({ ...context, revision: 2 }, { ...live, spec: { ...live.spec, template: template(8080) } }, replicaSets)).toStrictEqual({ ok: false, reason: 'unchanged' });
  });

  it('ignores ReplicaSets of other Deployments', () => {
    expect(planRollback(context, live, [rs(2, 8080, 'other'), rs(3, 8081)])).toStrictEqual({ ok: false, reason: 'revisionNotFound' });
  });
});
