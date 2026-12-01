import { onScopeDispose, readonly, ref } from 'vue';
import type { JsonPatchOperation, ReadinessPatchPlan } from '../replay/readiness-patch';
import { RESOURCE_TYPES, WORKLOAD_TYPES } from './cluster-tools';
import type { ChangePlan } from './change-plan';

type Json = Record<string, any>;

export type ConfirmedPlan = Extract<ReadinessPatchPlan, { ok: true }>;

/** App-owned JSON Patch callback, wired to Dashboard's store with the user's session. */
export type ClusterPatch = (type: string, path: string, operations: JsonPatchOperation[]) => Promise<Json>;

export type ApplyPatchResult =
  | {
      ok: true;
      operations: JsonPatchOperation[];
      generation?: number;
      resourceVersion?: string;
    }
  | {
      ok: false;
      kind: 'conflict' | 'forbidden' | 'error';
      message: string;
    };

export interface RolloutStatus {
  kind: string;
  namespace: string;
  name: string;
  desired: number;
  ready: number;
  updated: number;
  available: number;
  generation: number;
  observedGeneration: number;
  complete: boolean;
}

export type RolloutState = 'idle' | 'rolling' | 'ready' | 'timeout' | 'error';

/**
 * Prepends RFC 6902 `test` operations so Kubernetes rejects the PATCH if the
 * Deployment changed between opening the review modal and clicking Apply.
 */
export function buildGuardedPatch(plan: ConfirmedPlan): JsonPatchOperation[] {
  const guards: JsonPatchOperation[] = [];

  if (plan.resourceVersion) {
    guards.push({
      op: 'test', path: '/metadata/resourceVersion', value: plan.resourceVersion
    });
  }
  if (plan.operations.length > 0) {
    guards.push({
      op: 'test', path: plan.operations[0].path, value: plan.from
    });
  }

  return [...guards, ...plan.operations];
}

function formatStoreError(e: unknown): { status?: number; message: string } {
  const failure = e as { message?: string; _statusText?: string; _status?: number; status?: number } | undefined;
  const status = failure?._status ?? failure?.status;
  const message = failure?.message ?? (status ? `${ status } ${ failure?._statusText ?? '' }`.trim() : String(e));

  return { status, message };
}

/**
 * Applies a confirmed readiness-probe patch to the live cluster. This lives
 * outside `cluster-tools.ts` so the model's tool registry stays strictly
 * read-only and never holds a reference to a write function.
 */
export async function applyReadinessPatch(patch: ClusterPatch, plan: ConfirmedPlan): Promise<ApplyPatchResult> {
  const type = WORKLOAD_TYPES[plan.target.kind];

  if (!type) {
    return {
      ok: false, kind: 'error', message: `Unsupported workload kind: ${ plan.target.kind }`
    };
  }

  const operations = buildGuardedPatch(plan);

  try {
    const updated = await patch(type, `${ plan.target.namespace }/${ plan.target.name }`, operations);

    return {
      ok:              true,
      operations,
      generation:      typeof updated?.metadata?.generation === 'number' ? updated.metadata.generation : undefined,
      resourceVersion: typeof updated?.metadata?.resourceVersion === 'string' ? updated.metadata.resourceVersion : undefined,
    };
  } catch (e) {
    const { status, message } = formatStoreError(e);

    if (status === 409 || status === 422) {
      return {
        ok: false, kind: 'conflict', message
      };
    }
    if (status === 403) {
      return {
        ok: false, kind: 'forbidden', message
      };
    }

    return {
      ok: false, kind: 'error', message
    };
  }
}

export type ValidChangePlan = Extract<ChangePlan, { ok: true }>;

export type DryRunResult =
  | { ok: true; after: Json }
  | { ok: false; kind: 'conflict' | 'forbidden' | 'invalid' | 'error'; message: string };

function failureKind(status?: number): 'conflict' | 'forbidden' | 'invalid' | 'error' {
  if (status === 409) {
    return 'conflict';
  }
  if (status === 403) {
    return 'forbidden';
  }

  return status === 422 ? 'invalid' : 'error';
}

function changeRequest(plan: ValidChangePlan) {
  const type = plan.type ?? RESOURCE_TYPES[plan.target.kind];

  return {
    type,
    path:       `${ plan.target.namespace }/${ plan.target.name }`,
    operations: [...plan.guards, ...plan.operations],
  };
}

/**
 * Sends the guarded patch with `dryRun=All`: Kubernetes validates and defaults
 * it without persisting anything, and returns the object as it would be.
 * Verified on Rancher v2.17 that Steve passes dryRun through (unlike labelSelector).
 */
export async function dryRunChange(patch: ClusterPatch, plan: ValidChangePlan): Promise<DryRunResult> {
  const { type, path, operations } = changeRequest(plan);

  if (!type) {
    return {
      ok: false, kind: 'error', message: `Unsupported workload kind: ${ plan.target.kind }`
    };
  }

  try {
    return { ok: true, after: await patch(type, `${ path }?dryRun=All`, operations) };
  } catch (e) {
    const { status, message } = formatStoreError(e);

    return {
      ok: false, kind: failureKind(status), message
    };
  }
}

/** Applies a reviewed, dry-run-validated change with the same guards. */
export async function applyChange(patch: ClusterPatch, plan: ValidChangePlan): Promise<ApplyPatchResult> {
  const { type, path, operations } = changeRequest(plan);

  if (!type) {
    return {
      ok: false, kind: 'error', message: `Unsupported workload kind: ${ plan.target.kind }`
    };
  }

  try {
    const updated = await patch(type, path, operations);

    return {
      ok:              true,
      operations,
      generation:      typeof updated?.metadata?.generation === 'number' ? updated.metadata.generation : undefined,
      resourceVersion: typeof updated?.metadata?.resourceVersion === 'string' ? updated.metadata.resourceVersion : undefined,
    };
  } catch (e) {
    const { status, message } = formatStoreError(e);
    const kind = failureKind(status);

    return {
      ok: false, kind: kind === 'invalid' ? 'conflict' : kind, message
    };
  }
}

export function readRolloutStatus(raw: Json, minGeneration = 0): RolloutStatus {
  const desired = Number(raw?.spec?.replicas ?? 0);
  const ready = Number(raw?.status?.readyReplicas ?? 0);
  const updated = Number(raw?.status?.updatedReplicas ?? 0);
  const available = Number(raw?.status?.availableReplicas ?? 0);
  const generation = Number(raw?.metadata?.generation ?? 0);
  const observedGeneration = Number(raw?.status?.observedGeneration ?? 0);
  const targetGeneration = Math.max(generation, minGeneration);
  const observed = targetGeneration === 0 || observedGeneration >= targetGeneration;
  const complete = observed && (desired === 0 || (updated >= desired && ready >= desired && available >= desired));

  return {
    kind:      String(raw?.kind ?? 'Deployment'),
    namespace: String(raw?.metadata?.namespace ?? ''),
    name:      String(raw?.metadata?.name ?? ''),
    desired,
    ready,
    updated,
    available,
    generation,
    observedGeneration,
    complete,
  };
}

export interface RolloutTrackerOptions {
  poll: (kind: string, name: string) => Promise<Json>;
  intervalMs?: number;
  timeoutMs?: number;
  onUpdate?: (status: RolloutStatus) => void;
}

export function useRolloutTracker(options: RolloutTrackerOptions) {
  const intervalMs = options.intervalMs ?? 2000;
  const timeoutMs = options.timeoutMs ?? 90_000;
  const state = ref<RolloutState>('idle');
  const status = ref<RolloutStatus>();
  const error = ref<string>();

  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let runId = 0;

  function stop() {
    stopped = true;
    runId++;
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  }

  async function start(target: { kind: string; name: string }, minGeneration = 0) {
    stop();
    stopped = false;
    const currentRun = ++runId;
    const deadline = Date.now() + timeoutMs;

    state.value = 'rolling';
    error.value = undefined;

    const tick = async() => {
      if (stopped || currentRun !== runId) {
        return;
      }

      try {
        const raw = await options.poll(target.kind, target.name);

        if (stopped || currentRun !== runId) {
          return;
        }

        const next = readRolloutStatus(raw, minGeneration);

        status.value = next;
        options.onUpdate?.(next);

        if (next.complete) {
          state.value = 'ready';

          return;
        }
      } catch (e) {
        if (stopped || currentRun !== runId) {
          return;
        }

        error.value = formatStoreError(e).message;
        state.value = 'error';

        return;
      }

      if (Date.now() >= deadline) {
        state.value = 'timeout';

        return;
      }

      timer = setTimeout(tick, intervalMs);
    };

    await tick();
  }

  onScopeDispose(stop);

  return {
    state: readonly(state), status: readonly(status), error: readonly(error), start, stop
  };
}
