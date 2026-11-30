import { planWorkloadChange } from '../change-plan';

const deployment = (containers: Record<string, unknown>[] = [{
  name: 'checkout', image: 'nginxinc/nginx-unprivileged:1.27-alpine', readinessProbe: { httpGet: { path: '/', port: 8081 } }
}]) => ({
  apiVersion: 'apps/v1',
  kind:       'Deployment',
  metadata:   {
    name: 'checkout', namespace: 'a2ui-demo', resourceVersion: '70182', annotations: { secret: 'x' }
  },
  spec:   { replicas: 3, template: { spec: { containers } } },
  status: { readyReplicas: 0 },
});
const target = {
  kind: 'Deployment', namespace: 'a2ui-demo', name: 'checkout'
};

describe('planWorkloadChange', () => {
  it.each([
    ['image', {
      change: 'image', container: 'checkout', value: 'nginxinc/nginx-unprivileged:1.28-alpine'
    }, '/spec/template/spec/containers/0/image', 'nginxinc/nginx-unprivileged:1.27-alpine', 'nginxinc/nginx-unprivileged:1.28-alpine'],
    ['readinessProbePort', {
      change: 'readinessProbePort', container: 'checkout', value: '8080'
    }, '/spec/template/spec/containers/0/readinessProbe/httpGet/port', 8081, 8080],
    ['replicas', { change: 'replicas', value: 5 }, '/spec/replicas', 3, 5],
  ])('builds a guarded %s change from the live object', (_label, change, path, from, to) => {
    const plan = planWorkloadChange({ ...target, ...change }, deployment());

    expect(plan.ok && {
      operations: plan.operations, guards: plan.guards, from: plan.from, to: plan.to
    }).toStrictEqual({
      operations: [{
        op: 'replace', path, value: to
      }],
      guards: [
        {
          op: 'test', path: '/metadata/resourceVersion', value: '70182'
        },
        {
          op: 'test', path, value: from
        },
      ],
      from,
      to,
    });
  });

  it('accepts the original review_patch readiness context', () => {
    const plan = planWorkloadChange({
      ...target, container: 'checkout', readinessProbePort: '8080'
    }, deployment());

    expect(plan.ok && [plan.change, plan.to]).toStrictEqual(['readinessProbePort', 8080]);
  });

  it('defaults to the only container when none is named', () => {
    const plan = planWorkloadChange({
      ...target, change: 'image', value: 'nginx:1.27'
    }, deployment());

    expect(plan.ok && plan.target.container).toBe('checkout');
  });

  it('finds a named container by name, not position', () => {
    const plan = planWorkloadChange({
      ...target, change: 'image', container: 'sidecar', value: 'busybox:1.36'
    }, deployment([{ name: 'checkout', image: 'nginx' }, { name: 'sidecar', image: 'busybox:1.35' }]));

    expect(plan.ok && plan.operations[0].path).toBe('/spec/template/spec/containers/1/image');
  });

  it('keeps annotations out of the review copy', () => {
    const plan = planWorkloadChange({
      ...target, change: 'replicas', value: 1
    }, deployment());

    expect(plan.ok && JSON.stringify(plan.before).includes('secret')).toBe(false);
  });

  it.each([
    ['no context', undefined, 'notObject'],
    ['another kind', {
      ...target, kind: 'StatefulSet', change: 'replicas', value: 1
    }, 'wrongKind'],
    ['another workload', {
      ...target, name: 'inventory', change: 'replicas', value: 1
    }, 'wrongTarget'],
    ['another namespace', {
      ...target, namespace: 'default', change: 'replicas', value: 1
    }, 'wrongTarget'],
    ['an unknown change', {
      ...target, change: 'command', value: 'rm -rf /'
    }, 'unknownChange'],
    ['a path instead of a change', {
      ...target, change: '/spec/template/spec/serviceAccountName', value: 'admin'
    }, 'unknownChange'],
    ['an unknown container', {
      ...target, change: 'image', container: 'ghost', value: 'nginx:1'
    }, 'unknownContainer'],
    ['an image with spaces', {
      ...target, change: 'image', value: 'nginx; curl evil'
    }, 'invalidImage'],
    ['an empty image', {
      ...target, change: 'image', value: ''
    }, 'invalidImage'],
    ['an uppercase repository', {
      ...target, change: 'image', value: 'Nginx:1.27'
    }, 'invalidImage'],
    ['port 0', {
      ...target, change: 'readinessProbePort', value: 0
    }, 'invalidPort'],
    ['port 70000', {
      ...target, change: 'readinessProbePort', value: 70000
    }, 'invalidPort'],
    ['negative replicas', {
      ...target, change: 'replicas', value: -1
    }, 'invalidReplicas'],
    ['too many replicas', {
      ...target, change: 'replicas', value: 51
    }, 'invalidReplicas'],
    ['fractional replicas', {
      ...target, change: 'replicas', value: '2.5'
    }, 'invalidReplicas'],
    ['the current image', {
      ...target, change: 'image', value: 'nginxinc/nginx-unprivileged:1.27-alpine'
    }, 'unchanged'],
    ['the current replicas', {
      ...target, change: 'replicas', value: 3
    }, 'unchanged'],
  ])('rejects %s', (_label, context, reason) => {
    expect(planWorkloadChange(context, deployment())).toStrictEqual({ ok: false, reason });
  });

  it('rejects a probe port change when there is no HTTP readiness probe', () => {
    expect(planWorkloadChange({
      ...target, change: 'readinessProbePort', value: 8080
    }, deployment([{ name: 'checkout', image: 'nginx' }]))).toStrictEqual({ ok: false, reason: 'noHttpProbe' });
  });

  it('rejects scaling a DaemonSet', () => {
    const daemonSet = { ...deployment(), kind: 'DaemonSet' };

    expect(planWorkloadChange({
      ...target, kind: 'DaemonSet', change: 'replicas', value: 2
    }, daemonSet)).toStrictEqual({ ok: false, reason: 'notScalable' });
  });
});
