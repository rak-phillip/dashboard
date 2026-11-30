import { planReadinessPatch } from '../readiness-patch';
import { RECORDED_CHECKOUT_DEPLOYMENT } from '../recorded-deployment';

const VALID = {
  kind: 'Deployment', namespace: 'a2ui-demo', name: 'checkout', container: 'checkout', readinessProbePort: '8080'
};

describe('planReadinessPatch', () => {
  it('builds a replace operation and both sides of the diff from the Deployment', () => {
    const plan = planReadinessPatch(VALID, RECORDED_CHECKOUT_DEPLOYMENT);

    expect(plan.ok && {
      target: plan.target, from: plan.from, to: plan.to, operations: plan.operations
    }).toStrictEqual({
      target: {
        kind: 'Deployment', namespace: 'a2ui-demo', name: 'checkout', container: 'checkout'
      },
      from:       8081,
      to:         8080,
      operations: [{
        op: 'replace', path: '/spec/template/spec/containers/0/readinessProbe/httpGet/port', value: 8080
      }],
    });
  });

  it('changes only the probe port in the patched copy', () => {
    const plan = planReadinessPatch(VALID, RECORDED_CHECKOUT_DEPLOYMENT);
    const expected = JSON.parse(JSON.stringify(RECORDED_CHECKOUT_DEPLOYMENT));

    expected.spec.template.spec.containers[0].readinessProbe.httpGet.port = 8080;

    expect(plan.ok && plan.after).toStrictEqual(expected);
  });

  it('leaves the live Deployment untouched', () => {
    planReadinessPatch(VALID, RECORDED_CHECKOUT_DEPLOYMENT);

    expect(RECORDED_CHECKOUT_DEPLOYMENT.spec.template.spec.containers[0].readinessProbe.httpGet.port).toBe(8081);
  });

  it('accepts a numeric port', () => {
    const plan = planReadinessPatch({ ...VALID, readinessProbePort: 9090 }, RECORDED_CHECKOUT_DEPLOYMENT);

    expect(plan.ok && plan.to).toBe(9090);
  });

  it.each([
    ['no context', undefined, 'notObject'],
    ['a string context', 'patch it', 'notObject'],
    ['another kind', { ...VALID, kind: 'StatefulSet' }, 'wrongKind'],
    ['another namespace', { ...VALID, namespace: 'default' }, 'wrongTarget'],
    ['another name', { ...VALID, name: 'inventory' }, 'wrongTarget'],
    ['an unknown container', { ...VALID, container: 'sidecar' }, 'unknownContainer'],
    ['an empty port', { ...VALID, readinessProbePort: '' }, 'invalidPort'],
    ['a non-numeric port', { ...VALID, readinessProbePort: 'http' }, 'invalidPort'],
    ['a fractional port', { ...VALID, readinessProbePort: '80.5' }, 'invalidPort'],
    ['port 0', { ...VALID, readinessProbePort: '0' }, 'invalidPort'],
    ['port 65536', { ...VALID, readinessProbePort: '65536' }, 'invalidPort'],
    ['a negative port', { ...VALID, readinessProbePort: '-1' }, 'invalidPort'],
    ['the current port', { ...VALID, readinessProbePort: '8081' }, 'unchanged'],
  ])('rejects %s', (_label, context, reason) => {
    expect(planReadinessPatch(context, RECORDED_CHECKOUT_DEPLOYMENT)).toStrictEqual({ ok: false, reason });
  });

  it('rejects a container without an HTTP readiness probe', () => {
    const live = JSON.parse(JSON.stringify(RECORDED_CHECKOUT_DEPLOYMENT));

    delete live.spec.template.spec.containers[0].readinessProbe;

    expect(planReadinessPatch(VALID, live)).toStrictEqual({ ok: false, reason: 'noHttpProbe' });
  });
});
