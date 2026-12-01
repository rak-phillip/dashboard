import { CREATED_BY_LABEL } from '../live/create-plan';
import type { A2uiActionExtension, A2uiCreate, A2uiLookup } from './extensions';

type Json = Record<string, any>;

const NAME = /^[a-z0-9]([-a-z0-9.]{0,251}[a-z0-9])?$/;

export type ExtensionCreatePlan =
  | {
      ok: true;
      kind: 'extension';
      action: string;
      summary: string;
      /** The first resource, which names the plan in logs and links. */
      spec: { name: string; namespace: string };
      resources: Json[];
      dryRun?: Json[];
    }
  | { ok: false; kind: 'extension'; reason: 'invalid'; detail: string };

export const isExtensionCreatePlan = (plan: { ok: boolean } | undefined): plan is ExtensionCreatePlan => !!plan && 'kind' in plan && plan.kind === 'extension';

/**
 * Builds an extension's resources for the page's namespace: the host sets every namespace and
 * Dashboard's created-by label, so an extension can't write elsewhere. The extension's own check
 * runs first; the host then dry-runs, reviews and creates the resources like a built-in create.
 */
export async function planExtensionCreate(action: A2uiActionExtension & { handler: A2uiCreate }, namespace: string, context: Record<string, unknown>, lookup: A2uiLookup): Promise<ExtensionCreatePlan> {
  const fail = (detail: string): ExtensionCreatePlan => ({
    ok: false, kind: 'extension', reason: 'invalid', detail
  });

  if (!namespace) {
    return fail('no namespace');
  }

  const problem = await action.handler.validate?.(context, namespace, lookup);

  if (problem) {
    return fail(problem);
  }

  let manifests: Json[];

  try {
    manifests = action.handler.build(context);
  } catch (e) {
    return fail((e as Error)?.message ?? String(e));
  }

  if (!manifests.length || manifests.some((m) => !m?.apiVersion || !m?.kind || !NAME.test(String(m?.metadata?.name ?? '')))) {
    return fail('the extension built a resource without apiVersion, kind or a valid name');
  }

  const resources = manifests.map((m) => ({
    ...m,
    metadata: {
      ...m.metadata, namespace, labels: { ...(m.metadata?.labels ?? {}), [CREATED_BY_LABEL]: 'a2ui-demo' }
    },
  }));

  return {
    ok: true, kind: 'extension', action: action.name, summary: action.handler.summary(context, namespace), spec: { name: resources[0].metadata.name, namespace }, resources
  };
}
