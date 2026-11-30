import { onScopeDispose, readonly, ref, shallowRef } from 'vue';

export interface FixtureStep {
  label: string;
  /** Pause before the step's messages are applied. */
  delayMs?: number;
  /** Action name that must be emitted before this step starts. */
  waitFor?: string;
  note?: string;
  messages: unknown[];
}

export interface Fixture {
  name: string;
  description?: string;
  protocolVersion: string;
  steps: FixtureStep[];
}

export type PlayerState = 'idle' | 'playing' | 'waiting' | 'done' | 'failed';

export interface FixturePlayerOptions {
  /** Applies one step's messages; returns protocol errors. */
  apply: (messages: unknown[]) => unknown[];
  /** Scheduler, replaceable in tests. */
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Replays a recorded agent conversation step by step. A step with `waitFor`
 * holds until `notifyAction` reports that action, which is how the replay
 * hands control to app-owned confirmation before continuing.
 */
export function useFixturePlayer(fixture: Fixture, options: FixturePlayerOptions) {
  const sleep = options.sleep ?? defaultSleep;
  const state = ref<PlayerState>('idle');
  /** Index of the next step to apply. */
  const nextStep = ref(0);
  const waitingFor = ref<string>();
  const failure = shallowRef<{ step: string; errors: unknown[] }>();

  let run = 0;
  let release: ((name: string) => void) | undefined;

  function waitForAction(name: string, token: number): Promise<boolean> {
    waitingFor.value = name;
    state.value = 'waiting';

    return new Promise((resolve) => {
      release = (emitted) => {
        if (token !== run) {
          resolve(false);
        } else if (emitted === name) {
          release = undefined;
          waitingFor.value = undefined;
          state.value = 'playing';
          resolve(true);
        }
      };
    });
  }

  async function play() {
    if (state.value === 'playing' || state.value === 'waiting') {
      return;
    }

    const token = ++run;

    state.value = 'playing';

    while (nextStep.value < fixture.steps.length) {
      const step = fixture.steps[nextStep.value];

      if (step.waitFor && !(await waitForAction(step.waitFor, token))) {
        return;
      }

      await sleep(step.delayMs ?? 0);

      if (token !== run) {
        return;
      }

      const errors = options.apply(step.messages);

      nextStep.value++;

      if (errors.length) {
        failure.value = { step: step.label, errors };
        state.value = 'failed';

        return;
      }
    }

    state.value = 'done';
  }

  function notifyAction(name: string) {
    release?.(name);
  }

  /** Stops playback; the caller resets the session it applied messages to. */
  function reset() {
    run++;
    release?.('');
    release = undefined;
    nextStep.value = 0;
    waitingFor.value = undefined;
    failure.value = undefined;
    state.value = 'idle';
  }

  onScopeDispose(() => {
    run++;
    release?.('');
  });

  return {
    state:      readonly(state),
    nextStep:   readonly(nextStep),
    waitingFor: readonly(waitingFor),
    failure:    readonly(failure),
    play,
    notifyAction,
    reset,
  };
}
