import { effectScope } from 'vue';
import { useFixturePlayer, type Fixture } from '../fixture-player';

const FIXTURE: Fixture = {
  name:            'test',
  protocolVersion: '1.0',
  steps:           [
    { label: 'one', messages: ['m1'] },
    {
      label: 'two', delayMs: 50, messages: ['m2']
    },
    {
      label: 'three', waitFor: 'confirm', messages: ['m3']
    },
  ],
};

const flush = () => new Promise((resolve) => setTimeout(resolve));

function setup(apply: (messages: unknown[]) => unknown[] = () => []) {
  const scope = effectScope();
  const applied: unknown[][] = [];
  const sleep = jest.fn(() => Promise.resolve());
  const player = scope.run(() => useFixturePlayer(FIXTURE, {
    apply: (messages) => {
      applied.push(messages);

      return apply(messages);
    },
    sleep,
  }))!;

  return {
    player, applied, sleep, scope
  };
}

describe('useFixturePlayer', () => {
  it('applies steps in order and stops at a waitFor step', async() => {
    const { player, applied } = setup();

    player.play();
    await flush();

    expect({
      applied, state: player.state.value, waitingFor: player.waitingFor.value
    }).toStrictEqual({
      applied: [['m1'], ['m2']], state: 'waiting', waitingFor: 'confirm'
    });
  });

  it('waits each step\'s delay before applying it', async() => {
    const { player, sleep } = setup();

    player.play();
    await flush();

    expect(sleep.mock.calls).toStrictEqual([[0], [50]]);
  });

  it('ignores a different action while waiting', async() => {
    const { player, applied } = setup();

    player.play();
    await flush();
    player.notifyAction('cancel');
    await flush();

    expect(applied).toHaveLength(2);
  });

  it('continues after the awaited action and finishes', async() => {
    const { player, applied } = setup();

    player.play();
    await flush();
    player.notifyAction('confirm');
    await flush();

    expect({ applied, state: player.state.value }).toStrictEqual({ applied: [['m1'], ['m2'], ['m3']], state: 'done' });
  });

  it('stops and reports the step when apply returns errors', async() => {
    const { player, applied } = setup((messages) => (messages[0] === 'm2' ? ['bad'] : []));

    player.play();
    await flush();

    expect({
      applied, state: player.state.value, failure: player.failure.value
    }).toStrictEqual({
      applied: [['m1'], ['m2']], state: 'failed', failure: { step: 'two', errors: ['bad'] }
    });
  });

  it('reset cancels a waiting replay so a later action does nothing', async() => {
    const { player, applied } = setup();

    player.play();
    await flush();
    player.reset();
    player.notifyAction('confirm');
    await flush();

    expect({
      applied, state: player.state.value, nextStep: player.nextStep.value
    }).toStrictEqual({
      applied: [['m1'], ['m2']], state: 'idle', nextStep: 0
    });
  });

  it('ignores play while already playing', async() => {
    const { player, applied } = setup();

    player.play();
    player.play();
    await flush();

    expect(applied).toStrictEqual([['m1'], ['m2']]);
  });

  it('stops applying steps when its scope is disposed', async() => {
    const { player, applied, scope } = setup();

    player.play();
    scope.stop();
    await flush();

    expect(applied).toStrictEqual([]);
  });
});
