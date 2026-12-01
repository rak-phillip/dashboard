import { RESOURCE_TYPES } from './cluster-tools';
import { dataSourceFor } from '../host/extensions';

type Json = Record<string, any>;

/** Any plan with resources to create, in order: the fixed template (review_create) or an app spec (review_app). */
export interface ValidCreatePlan { resources: Json[] }

// Kinds Dashboard may create. Kept apart from RESOURCE_TYPES, which also drives the model's read
// tools, so adding Secret here never makes Secrets readable by the model.
const CREATE_TYPES: Record<string, string> = {
  ...RESOURCE_TYPES,
  Secret:                'secret',
  PersistentVolumeClaim: 'persistentvolumeclaim',
  Ingress:               'networking.k8s.io.ingress',
};

/** App-owned create callback, wired to Dashboard's store with the user's session; never exposed to the model. */
export type ClusterPost = (type: string, manifest: Json, options: { dryRun: boolean }) => Promise<Json>;

export type CreateFailureKind = 'exists' | 'forbidden' | 'invalid' | 'error';

export type CreateResult =
  | { ok: true; results: Json[] }
  | { ok: false; kind: CreateFailureKind; message: string; resource: string; created: string[] };

function failure(e: unknown): { kind: CreateFailureKind; message: string } {
  const f = e as { message?: string; _status?: number; _statusText?: string } | undefined;
  const status = f?._status;
  const message = f?.message ?? (status ? `${ status } ${ f?._statusText ?? '' }`.trim() : String(e));

  if (status === 409) {
    return { kind: 'exists', message };
  }
  if (status === 403) {
    return { kind: 'forbidden', message };
  }

  return { kind: status === 422 ? 'invalid' : 'error', message };
}

const label = (manifest: Json) => `${ manifest.kind }/${ manifest.metadata?.name }`;

async function createAll(post: ClusterPost, plan: ValidCreatePlan, dryRun: boolean): Promise<CreateResult> {
  const results: Json[] = [];
  const created: string[] = [];

  for (const manifest of plan.resources) {
    // Extensions create only kinds they registered a data source for.
    const type = CREATE_TYPES[manifest.kind] ?? dataSourceFor(manifest.kind)?.type;

    if (!type) {
      return {
        ok: false, kind: 'error', message: `Unsupported kind ${ manifest.kind }`, resource: label(manifest), created
      };
    }

    try {
      results.push(await post(type, manifest, { dryRun }));
      if (!dryRun) {
        created.push(label(manifest));
      }
    } catch (e) {
      return {
        ok: false, ...failure(e), resource: label(manifest), created
      };
    }
  }

  return { ok: true, results };
}

/** Kubernetes validates and defaults every resource without storing anything. */
export function dryRunCreate(post: ClusterPost, plan: ValidCreatePlan): Promise<CreateResult> {
  return createAll(post, plan, true);
}

/**
 * Creates the resources in order. If a later one fails, the result says which
 * were already created, so the UI can report a partial create honestly.
 */
export function applyCreate(post: ClusterPost, plan: ValidCreatePlan): Promise<CreateResult> {
  return createAll(post, plan, false);
}
