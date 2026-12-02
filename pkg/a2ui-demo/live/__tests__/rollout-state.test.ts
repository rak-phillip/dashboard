import { rolloutState, ROLLOUT_STALL_SECONDS, trimWorkloadSummary } from '../cluster-tools';
import { isUnhealthy } from '../../host/resource-list';
import { observe } from '../../host/view-watch';

type Json = Record<string, any>;

const NOW = Date.parse('2026-12-02T20:00:00Z');
const ago = (seconds: number) => new Date(NOW - seconds * 1000).toISOString();

// checkout after its readiness probe was patched in place: the old ReplicaSet keeps 3/3 ready,
// the new pod never becomes ready, so the rollout can't continue.
function deployment(status: Json, spec: Json = {}, metadata: Json = {}): Json {
  return {
    kind:     'Deployment',
    metadata: {
      name: 'checkout', namespace: 'a2ui-demo', generation: 2, ...metadata
    },
    spec:   { replicas: 3, ...spec },
    status: {
      observedGeneration: 2, replicas: 3, updatedReplicas: 3, readyReplicas: 3, availableReplicas: 3, ...status
    },
  };
}
const progressing = (lastUpdateSeconds: number, conditionStatus = 'True', reason = 'ReplicaSetUpdated') => ({
  conditions: [{
    type: 'Progressing', status: conditionStatus, reason, lastUpdateTime: ago(lastUpdateSeconds)
  }]
});
const stuck = (lastUpdateSeconds: number) => deployment({
  replicas: 4, updatedReplicas: 1, readyReplicas: 3, availableReplicas: 3, unavailableReplicas: 1, ...progressing(lastUpdateSeconds)
});

describe('rolloutState', () => {
  it('calls a finished rollout complete', () => {
    expect(rolloutState(deployment(progressing(3600, 'True', 'NewReplicaSetAvailable')), NOW)).toBe('complete');
  });

  it('calls a rollout that moved recently progressing', () => {
    expect(rolloutState(stuck(30), NOW)).toBe('progressing');
  });

  it(`calls a rollout with no progress for over ${ ROLLOUT_STALL_SECONDS }s stalled`, () => {
    expect(rolloutState(stuck(ROLLOUT_STALL_SECONDS + 1), NOW)).toBe('stalled');
  });

  it('calls a rollout past its progress deadline stalled at once', () => {
    expect(rolloutState(deployment(progressing(5, 'False', 'ProgressDeadlineExceeded')), NOW)).toBe('stalled');
  });

  it('calls a spec the controller has not seen yet progressing', () => {
    const unseen = stuck(600);

    unseen.metadata.generation = 3;

    expect(rolloutState(unseen, NOW)).toBe('progressing');
  });

  it('calls a paused rollout paused, not stalled', () => {
    expect(rolloutState(deployment({ updatedReplicas: 1, ...progressing(600, 'Unknown', 'DeploymentPaused') }, { paused: true }), NOW)).toBe('paused');
  });

  it('calls an incomplete rollout with no progress time progressing', () => {
    expect(rolloutState(deployment({ updatedReplicas: 1 }), NOW)).toBe('progressing');
  });
});

describe('workload health with rollouts', () => {
  it('counts a stalled rollout as unhealthy even with every old pod ready', () => {
    expect(trimWorkloadSummary(stuck(600), undefined, NOW).healthy).toBe(false);
  });

  it('keeps a rollout that is still moving healthy, so applying a fix does not alert', () => {
    expect(trimWorkloadSummary(stuck(10), undefined, NOW).healthy).toBe(true);
  });

  it('reports no rollout state for kinds without a progress condition', () => {
    expect(trimWorkloadSummary({ ...stuck(600), kind: 'StatefulSet' }, undefined, NOW).rollout).toBeUndefined();
  });

  it('flags a stalled Deployment in lists and alerts', () => {
    const stalled = stuck(0);

    stalled.status.conditions[0].lastUpdateTime = '2000-01-01T00:00:00Z';

    expect(isUnhealthy(stalled, 'Deployment')).toBe(true);
  });
});

describe('change alert label for a stalled rollout', () => {
  it('says the rollout stalled', async() => {
    const stalled = stuck(0);

    stalled.status.conditions[0].lastUpdateTime = '2000-01-01T00:00:00Z';
    const [observed] = await observe(jest.fn().mockResolvedValue(stalled), {
      kind: 'Deployment', namespace: 'a2ui-demo', name: 'checkout'
    });

    expect({ unhealthy: observed.unhealthy, label: observed.label }).toStrictEqual({ unhealthy: true, label: '3/3 ready · rollout stalled' });
  });
});
