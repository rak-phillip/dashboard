import { planWorkloadChange } from '../change-plan';

type Json = Record<string, any>;

const live: Json = {
  apiVersion: 'apps/v1',
  kind:       'Deployment',
  metadata:   {
    name: 'notes', namespace: 'a2ui-demo', resourceVersion: '77'
  },
  spec: {
    strategy: { type: 'RollingUpdate', rollingUpdate: { maxSurge: '25%' } },
    template: {
      spec: {
        containers: [{
          name: 'notes', image: 'nginx', volumeMounts: [{ name: 'data', mountPath: '/data' }]
        }],
        volumes: [{ name: 'data', persistentVolumeClaim: { claimName: 'notes-data' } }, { name: 'uploads', persistentVolumeClaim: { claimName: 'notes-uploads' } }],
      },
    },
  },
};
const ctx = (change: string, extra: Json) => ({
  kind: 'Deployment', namespace: 'a2ui-demo', name: 'notes', change, ...extra
});

describe('strategy change', () => {
  it('replaces the whole strategy, dropping rollingUpdate settings', () => {
    const plan = planWorkloadChange(ctx('strategy', { value: 'Recreate' }), live);

    expect(plan.ok && plan.operations).toStrictEqual([{
      op: 'replace', path: '/spec/strategy', value: { type: 'Recreate' }
    }]);
  });

  it('guards the resource version and the current strategy', () => {
    const plan = planWorkloadChange(ctx('strategy', { value: 'Recreate' }), live);

    expect(plan.ok && plan.guards).toStrictEqual([
      {
        op: 'test', path: '/metadata/resourceVersion', value: '77'
      },
      {
        op: 'test', path: '/spec/strategy/type', value: 'RollingUpdate'
      },
    ]);
  });

  it.each([
    ['Blue', 'invalidStrategy'],
    ['RollingUpdate', 'unchanged'],
  ])('rejects %p as %p', (value, reason) => {
    expect(planWorkloadChange(ctx('strategy', { value }), live)).toStrictEqual({ ok: false, reason });
  });

  it('applies to Deployments only', () => {
    expect(planWorkloadChange({ ...ctx('strategy', { value: 'Recreate' }), kind: 'StatefulSet' }, { ...live, kind: 'StatefulSet' })).toStrictEqual({ ok: false, reason: 'unsupportedChange' });
  });
});

describe('mountVolume change', () => {
  it('appends a mount for the volume at the path', () => {
    const plan = planWorkloadChange(ctx('mountVolume', { volume: 'uploads', value: '/uploads' }), live);

    expect(plan.ok && plan.operations).toStrictEqual([{
      op: 'add', path: '/spec/template/spec/containers/0/volumeMounts/-', value: { name: 'uploads', mountPath: '/uploads' }
    }]);
  });

  it('creates the mount list when the container has none', () => {
    const bare = JSON.parse(JSON.stringify(live));

    delete bare.spec.template.spec.containers[0].volumeMounts;

    const plan = planWorkloadChange(ctx('mountVolume', { volume: 'uploads', value: '/uploads' }), bare);

    expect(plan.ok && plan.operations).toStrictEqual([{
      op: 'add', path: '/spec/template/spec/containers/0/volumeMounts', value: [{ name: 'uploads', mountPath: '/uploads' }]
    }]);
  });

  it('names the volume and container in the target', () => {
    const plan = planWorkloadChange(ctx('mountVolume', { volume: 'uploads', value: '/uploads' }), live);

    expect(plan.ok && plan.target).toStrictEqual({
      kind: 'Deployment', namespace: 'a2ui-demo', name: 'notes', container: 'notes', volume: 'uploads'
    });
  });

  it.each([
    [{ volume: 'missing', value: '/x' }, 'unknownVolume'],
    [{ volume: 'data', value: '/x' }, 'unchanged'],
    [{ volume: 'uploads', value: 'uploads' }, 'invalidMountPath'],
    [{ volume: 'uploads', value: '/a/../etc' }, 'invalidMountPath'],
    [{ volume: 'uploads', value: '/data' }, 'mountPathInUse'],
    [{ volume: 'uploads', value: '/data/uploads' }, 'mountPathInUse'],
    [{
      volume: 'uploads', value: '/x', container: 'sidecar'
    }, 'unknownContainer'],
  ])('rejects %p as %p', (extra, reason) => {
    expect(planWorkloadChange(ctx('mountVolume', extra), live)).toStrictEqual({ ok: false, reason });
  });
});
