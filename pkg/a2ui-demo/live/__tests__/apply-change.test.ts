import { applyChange, dryRunChange } from '../apply-patch';
import { planWorkloadChange } from '../change-plan';

const live = {
  apiVersion: 'apps/v1',
  kind:       'Deployment',
  metadata:   {
    name: 'inventory', namespace: 'a2ui-demo', resourceVersion: '42', generation: 1
  },
  spec: { replicas: 1, template: { spec: { containers: [{ name: 'inventory', image: 'nginxinc/nginx-unprivileged:9.99-does-not-exist' }] } } },
};

function validPlan() {
  const plan = planWorkloadChange({
    kind: 'Deployment', namespace: 'a2ui-demo', name: 'inventory', change: 'image', value: 'nginxinc/nginx-unprivileged:1.27-alpine'
  }, live);

  if (!plan.ok) {
    throw new Error('expected a valid plan');
  }

  return plan;
}

const GUARDED = [
  {
    op: 'test', path: '/metadata/resourceVersion', value: '42'
  },
  {
    op: 'test', path: '/spec/template/spec/containers/0/image', value: 'nginxinc/nginx-unprivileged:9.99-does-not-exist'
  },
  {
    op: 'replace', path: '/spec/template/spec/containers/0/image', value: 'nginxinc/nginx-unprivileged:1.27-alpine'
  },
];

describe('dryRunChange', () => {
  it('sends the guarded patch with dryRun=All and returns what Kubernetes would store', async() => {
    const after = { ...live, metadata: { ...live.metadata, generation: 2 } };
    const patch = jest.fn().mockResolvedValue(after);

    expect(await dryRunChange(patch, validPlan())).toStrictEqual({ ok: true, after });
    expect(patch).toHaveBeenCalledWith('apps.deployment', 'a2ui-demo/inventory?dryRun=All', GUARDED);
  });

  it.each([
    [409, 'conflict'],
    [403, 'forbidden'],
    [422, 'invalid'],
    [500, 'error'],
  ])('maps a %i from the dry run to %s', async(status, kind) => {
    const patch = jest.fn().mockRejectedValue({ _status: status, _statusText: 'nope' });

    expect(await dryRunChange(patch, validPlan())).toStrictEqual({
      ok: false, kind, message: `${ status } nope`
    });
  });
});

describe('applyChange', () => {
  it('sends the same guarded patch without dryRun', async() => {
    const patch = jest.fn().mockResolvedValue({ metadata: { generation: 2, resourceVersion: '43' } });

    expect(await applyChange(patch, validPlan())).toStrictEqual({
      ok: true, operations: GUARDED, generation: 2, resourceVersion: '43'
    });
    expect(patch).toHaveBeenCalledWith('apps.deployment', 'a2ui-demo/inventory', GUARDED);
  });

  it.each([
    [422, 'conflict'],
    [409, 'conflict'],
    [403, 'forbidden'],
  ])('reports a %i on apply as %s', async(status, kind) => {
    const patch = jest.fn().mockRejectedValue({ _status: status, message: 'failed test' });
    const result = await applyChange(patch, validPlan());

    expect(result.ok ? undefined : result.kind).toBe(kind);
  });
});
