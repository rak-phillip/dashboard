import { effectScope } from 'vue';
import { planReadinessPatch } from '../../replay/readiness-patch';
import { RECORDED_CHECKOUT_DEPLOYMENT } from '../../replay/recorded-deployment';
import {
  applyReadinessPatch, buildGuardedPatch, readRolloutStatus, useRolloutTracker, type ConfirmedPlan
} from '../apply-patch';

const VALID = {
  kind: 'Deployment', namespace: 'a2ui-demo', name: 'checkout', container: 'checkout', readinessProbePort: '8080'
};

function makePlan(resourceVersion?: string): ConfirmedPlan {
  const plan = planReadinessPatch(VALID, RECORDED_CHECKOUT_DEPLOYMENT, resourceVersion);

  if (!plan.ok) {
    throw new Error(`Expected valid plan, got ${ plan.reason }`);
  }

  return plan;
}

describe('buildGuardedPatch', () => {
  it('prepends resourceVersion and current-port test operations before replace', () => {
    const ops = buildGuardedPatch(makePlan('4219'));

    expect(ops).toStrictEqual([
      {
        op: 'test', path: '/metadata/resourceVersion', value: '4219'
      },
      {
        op: 'test', path: '/spec/template/spec/containers/0/readinessProbe/httpGet/port', value: 8081
      },
      {
        op: 'replace', path: '/spec/template/spec/containers/0/readinessProbe/httpGet/port', value: 8080
      },
    ]);
  });

  it('omits the resourceVersion test when the plan has none', () => {
    const ops = buildGuardedPatch(makePlan());

    expect(ops).toStrictEqual([
      {
        op: 'test', path: '/spec/template/spec/containers/0/readinessProbe/httpGet/port', value: 8081
      },
      {
        op: 'replace', path: '/spec/template/spec/containers/0/readinessProbe/httpGet/port', value: 8080
      },
    ]);
  });
});

describe('applyReadinessPatch', () => {
  it('sends the guarded JSON Patch to the workload path and returns generation', async() => {
    const plan = makePlan('100');
    const patch = jest.fn().mockResolvedValue({ metadata: { generation: 3, resourceVersion: '101' } });

    const result = await applyReadinessPatch(patch, plan);

    expect(patch).toHaveBeenCalledWith('apps.deployment', 'a2ui-demo/checkout', buildGuardedPatch(plan));
    expect(result).toStrictEqual({
      ok:              true,
      operations:      buildGuardedPatch(plan),
      generation:      3,
      resourceVersion: '101',
    });
  });

  it.each([
    ['409 conflict', { _status: 409, message: 'resourceVersion mismatch' }, 'conflict', 'resourceVersion mismatch'],
    ['422 test op failure', { _status: 422, message: 'test operation failed' }, 'conflict', 'test operation failed'],
    ['403 forbidden', { _status: 403, _statusText: 'Forbidden' }, 'forbidden', '403 Forbidden'],
    ['500 server error', { _status: 500, _statusText: 'Internal Server Error' }, 'error', '500 Internal Server Error'],
  ])('maps %s to a typed failure', async(_label, rejection, kind, message) => {
    const patch = jest.fn().mockRejectedValue(rejection);

    const result = await applyReadinessPatch(patch, makePlan('100'));

    expect(result).toStrictEqual({
      ok: false, kind, message
    });
  });

  it('rejects unsupported workload kinds without calling patch', async() => {
    const patch = jest.fn();
    const plan: ConfirmedPlan = {
      ...makePlan('100'),
      target: {
        kind: 'Secret', namespace: 'a2ui-demo', name: 'creds', container: 'c'
      },
    };

    const result = await applyReadinessPatch(patch, plan);

    expect(patch.mock.calls).toStrictEqual([]);
    expect(result).toStrictEqual({
      ok: false, kind: 'error', message: 'Unsupported workload kind: Secret'
    });
  });
});

describe('readRolloutStatus', () => {
  const deployment = (ready: number, updated: number, available: number, observedGeneration: number) => ({
    kind:     'Deployment',
    metadata: {
      name: 'checkout', namespace: 'a2ui-demo', generation: 2
    },
    spec:   { replicas: 3 },
    status: {
      readyReplicas: ready, updatedReplicas: updated, availableReplicas: available, observedGeneration
    },
  });

  it('stays incomplete until observedGeneration catches up with the patched generation', () => {
    const status = readRolloutStatus(deployment(3, 3, 3, 1), 2);

    expect(status.complete).toBe(false);
  });

  it('marks complete when observedGeneration and all replica counts match', () => {
    const status = readRolloutStatus(deployment(3, 3, 3, 2), 2);

    expect(status).toStrictEqual({
      kind:               'Deployment',
      namespace:          'a2ui-demo',
      name:               'checkout',
      desired:            3,
      ready:              3,
      updated:            3,
      available:          3,
      generation:         2,
      observedGeneration: 2,
      complete:           true,
    });
  });
});

describe('useRolloutTracker', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('polls until the rollout completes and emits updates', async() => {
    const poll = jest.fn()
      .mockResolvedValueOnce({
        kind:     'Deployment',
        metadata: {
          name: 'checkout', namespace: 'a2ui-demo', generation: 2
        },
        spec:   { replicas: 3 },
        status: {
          readyReplicas: 1, updatedReplicas: 3, availableReplicas: 1, observedGeneration: 2
        },
      })
      .mockResolvedValueOnce({
        kind:     'Deployment',
        metadata: {
          name: 'checkout', namespace: 'a2ui-demo', generation: 2
        },
        spec:   { replicas: 3 },
        status: {
          readyReplicas: 3, updatedReplicas: 3, availableReplicas: 3, observedGeneration: 2
        },
      });
    const seen: number[] = [];
    const scope = effectScope();
    const tracker = scope.run(() => useRolloutTracker({
      poll,
      intervalMs: 1000,
      onUpdate:   (s) => seen.push(s.ready),
    }))!;

    await tracker.start({ kind: 'Deployment', name: 'checkout' }, 2);
    expect(tracker.state.value).toBe('rolling');

    await jest.advanceTimersByTimeAsync(1000);
    expect(poll).toHaveBeenCalledWith('Deployment', 'checkout');
    expect({ state: tracker.state.value, seen }).toStrictEqual({ state: 'ready', seen: [1, 3] });

    scope.stop();
  });

  it('stops with an error if polling fails', async() => {
    const poll = jest.fn().mockRejectedValue({ _status: 503, _statusText: 'Service Unavailable' });
    const scope = effectScope();
    const tracker = scope.run(() => useRolloutTracker({ poll, intervalMs: 1000 }))!;

    await tracker.start({ kind: 'Deployment', name: 'checkout' }, 2);

    expect({ state: tracker.state.value, error: tracker.error.value }).toStrictEqual({ state: 'error', error: '503 Service Unavailable' });
    scope.stop();
  });
});
