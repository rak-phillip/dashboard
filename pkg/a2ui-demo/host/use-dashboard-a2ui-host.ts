import { computed, ref, shallowRef } from 'vue';
import { useStore } from 'vuex';
import { useI18n } from '@shell/composables/useI18n';
import type { ActionPayload } from '@a2ui/web_core/state';
import {
  createSecretValues, dashboardVueCatalog, provideLiveResourceStatus, provideResourceList, provideSecretValues, provideQuery, provideResourceMap, provideUsage, provideVolume, rancherVueCatalog
} from '../rancher-catalog';
import { createClusterTools, RESOURCE_TYPES, reviewCopy, WORKLOAD_TYPES } from '../live/cluster-tools';
import { applyChange, dryRunChange, useRolloutTracker } from '../live/apply-patch';
import { planRollback, planWorkloadChange, type ChangePlan } from '../live/change-plan';
import { planCreate, type CreatePlan } from '../live/create-plan';
import { compileApp, isAppPlan, type AppPlan } from '../live/app-plan';
import { applyCreate, dryRunCreate } from '../live/apply-create';
import type { LogEntry } from '../pages/types';
import { createClusterClient } from './cluster-client';
import { createStoreResourceResolver } from './store-resource-status';
import { createResourceListResolver } from './resource-list';
import { createUsageResolver } from './usage-metrics';
import { createVolumeResolver } from './volume-usage';
import { createResourceMapResolver } from './resource-map';
import { createQueryResolver } from './query';
import { browserDrafts, createSavedViews } from './saved-views';
import {
  a2uiRegistry, actionFor, dataSourceFor, notifyWrite, type A2uiActionExtension, type A2uiCreate, type A2uiFieldChange, type A2uiLookup
} from './extensions';
import { planFieldChange } from './field-change';
import { isExtensionCreatePlan, planExtensionCreate, type ExtensionCreatePlan } from './extension-create';
import { revisionDiff, type RevisionDiff } from '../live/workload-history';

export type Validation = 'pending' | 'valid' | 'invalid';

/** Values the user may edit in a review, by field name. */
export type EditableValues = Record<string, string | number>;

// Rejections that a different value fixes; the others (wrong target, unknown change) need the agent.
const VALUE_REJECTIONS: readonly string[] = ['invalidPort', 'invalidImage', 'invalidReplicas', 'unchanged', 'invalidRevision', 'revisionNotFound', 'invalidStrategy', 'invalidMountPath', 'mountPathInUse', 'invalidQuantity', 'requestAboveLimit'];

export interface DashboardA2uiHostOptions {
  /**
   * The namespace writes go to: the demo page's namespace field, or the chat's namespace context
   * in Liz. When it returns nothing, the action's own `namespace` is used, and the user still
   * sees it in the review before anything is written.
   */
  namespace: () => string | undefined;
  /** Receives one entry per review step, for a host that shows an event log. */
  onLog?: (entry: LogEntry) => void;
  /**
   * Public DNS suffix for the Ingress of an app's web port (review_app), for example
   * 34.222.0.206.nip.io. Nothing in a cluster knows its public address, so it's configuration;
   * without it apps get a Service but no Ingress.
   */
  ingressDomain?: string;
}

/**
 * Action names the browser handles itself; every other action belongs to the agent. The prompts
 * learn them from gate-actions.json, and a test keeps the two lists in step. `review_patch` is
 * the replay fixture's older name for `review_change`.
 */
export const GATE_ACTION_NAMES: readonly string[] = ['review_change', 'review_rollback', 'review_create', 'review_app', 'view_revision_diff', 'review_patch'];

/**
 * What a Dashboard page needs to host agent-generated UI: the catalogs, live resource status,
 * and the browser-side write gate (Dashboard builds the change or the resources, Kubernetes
 * dry-runs them, the user confirms, then the rollout is tracked). Render `A2uiHostDialogs`
 * with the returned host, and pass `onAction` to `useA2uiSession` before the agent's handler.
 */
export function useDashboardA2uiHost(options: DashboardA2uiHostOptions) {
  const store = useStore();
  const { t } = useI18n(store);
  const client = createClusterClient(store);
  const log = (entry: LogEntry) => options.onLog?.(entry);

  provideLiveResourceStatus(createStoreResourceResolver(store));
  provideResourceList(createResourceListResolver(client.get));
  provideUsage(createUsageResolver(client.get, client.podMetrics));
  provideVolume(createVolumeResolver(client.get, client.nodeStats));
  provideResourceMap(createResourceMapResolver(client.get));
  provideQuery(createQueryResolver(client.get, client.podMetrics));

  // What SecretFields hold: read when a Secret is built, cleared after the create.
  const secretValues = createSecretValues();

  provideSecretValues(secretValues);

  const namespaceFor = (action: ActionPayload) => {
    const context = (action.context ?? {}) as Record<string, unknown>;

    return options.namespace() || (typeof context.namespace === 'string' ? context.namespace : '');
  };
  const toolsFor = (namespace: string) => createClusterTools(client.get, namespace, client.logs, client.nodeStats);

  // Targets already written in this session, so a second press of the same button can't apply twice.
  const appliedTargets = ref<string[]>([]);
  const targetKey = (kind: string, ns: string, name: string) => `${ kind }/${ ns }/${ name }`;
  const isTargetApplied = (kind: string, ns: string, name: string) => appliedTargets.value.includes(targetKey(kind, ns, name));
  // The last confirmed write, so the rollout card can word it and link to what it touched.
  const lastWrite = ref<{ type: 'change' | 'create'; resources: { kind: string; namespace: string; name: string }[]; url?: string }>();

  const review = shallowRef<ChangePlan>();
  // What the open change review was planned from, so an edit can plan it again.
  const changeRequest = shallowRef<{ action: ActionPayload; extension?: A2uiActionExtension & { handler: A2uiFieldChange } }>();
  const reviewOpen = ref(false);
  const validation = ref<Validation>();
  const validationError = ref<string>();
  const applying = ref(false);
  const applyError = ref<string>();

  const creation = shallowRef<CreatePlan | AppPlan | ExtensionCreatePlan>();
  // What the open create review was built from: the action, the planner, and where its form values are.
  const createRequest = shallowRef<{ action: ActionPayload; replan:(action: ActionPayload) => Promise<void>; formKey?: 'app' }>();
  // What an extension's checks may read: the user's own session, as for every other read.
  const lookup: A2uiLookup = { get: client.get };
  const createOpen = ref(false);
  const createValidation = ref<Validation>();
  const createValidationError = ref<string>();
  const creating = ref(false);
  const createError = ref<string>();

  // A host-side child view over the agent's answer (A2UI has no navigation); Back closes it.
  const childView = shallowRef<{ type: 'revisionDiff'; pending: boolean; diff?: RevisionDiff; name: string; revision: number }>();

  /** Reads the Deployment and its ReplicaSets with the user's session and opens the masked revision diff. */
  async function openRevisionDiff(action: ActionPayload) {
    const context = (action.context ?? {}) as Record<string, unknown>;
    const name = String(context.name ?? '');
    const revision = Number(context.revision);
    const previous = context.previousRevision === undefined || context.previousRevision === null || context.previousRevision === '' ? undefined : Number(context.previousRevision);
    const namespace = namespaceFor(action);
    const view: NonNullable<typeof childView.value> = {
      type: 'revisionDiff', pending: true, name, revision
    };

    childView.value = view;
    log({ kind: 'review', summary: t('a2uiDemo.child.opened', { name, revision }, true) });

    let diff: RevisionDiff;

    try {
      if (!namespace || !Number.isInteger(revision)) {
        throw new Error('no namespace or revision');
      }
      const [deployment, replicaSets] = await Promise.all([
        toolsFor(namespace).getWorkloadRaw('Deployment', name),
        client.get('apps.replicaset', namespace),
      ]);

      diff = revisionDiff(deployment, replicaSets.data ?? [], revision, Number.isInteger(previous) ? previous : undefined);
    } catch (e) {
      diff = { ok: false, reason: 'notFound' };
    }
    // The user may have gone Back, or opened another row, while this was loading.
    if (childView.value === view) {
      childView.value = {
        ...view, pending: false, diff
      };
    }
  }

  function closeChildView() {
    childView.value = undefined;
  }

  let rolloutNamespace = '';
  let lastRolloutKey = '';
  const rollout = useRolloutTracker({
    // An app's first rollout includes pulling its image and binding new volumes.
    timeoutMs: 240_000,
    poll:      (kind, name) => toolsFor(rolloutNamespace).getWorkloadRaw(kind, name),
    onUpdate(next) {
      const key = `${ next.ready }/${ next.desired }/${ next.updated }/${ next.complete }`;

      if (key === lastRolloutKey) {
        return;
      }
      lastRolloutKey = key;
      log({
        kind:    'review',
        summary: next.complete ? t('a2uiDemo.live.rolloutComplete', {
          name: next.name, ready: next.ready, desired: next.desired
        }, true) : t('a2uiDemo.live.rolloutProgress', {
          name: next.name, ready: next.ready, desired: next.desired, updated: next.updated
        }, true),
      });
    },
  });

  async function trackRollout(target: { kind: string; namespace: string; name: string }, generation: number) {
    rolloutNamespace = target.namespace;
    lastRolloutKey = '';
    await rollout.start(target, generation);
  }

  /** Plans a built-in change (review_change) or an extension's field change, then dry-runs it for review. */
  async function openReview(action: ActionPayload, extension?: A2uiActionExtension & { handler: A2uiFieldChange }) {
    const context = (action.context ?? {}) as Record<string, unknown>;
    const namespace = namespaceFor(action);
    const kind = extension ? extension.handler.kind : String(context.kind ?? 'Deployment');
    const name = String(context.name ?? '');

    changeRequest.value = { action, extension };

    if (isTargetApplied(kind, namespace, name)) {
      log({ kind: 'review', summary: t('a2uiDemo.log.duplicate', {}, true) });

      return;
    }

    applyError.value = undefined;
    validation.value = undefined;
    validationError.value = undefined;

    try {
      const source = extension ? dataSourceFor(kind) : undefined;

      if (!namespace || (extension && !source)) {
        review.value = { ok: false, reason: 'wrongTarget' };
      } else if (action.name === 'review_rollback') {
        const [live, replicaSets] = await Promise.all([toolsFor(namespace).getWorkloadRaw('Deployment', name), client.get('apps.replicaset', namespace)]);

        review.value = planRollback(context, live, replicaSets.data ?? []);
      } else if (extension && source) {
        review.value = await planFieldChange(extension, source.type, await client.get(source.type, `${ encodeURIComponent(namespace) }/${ encodeURIComponent(name) }`), context.value, lookup);
      } else {
        review.value = planWorkloadChange(context, await toolsFor(namespace).getResourceRaw(kind, name));
      }
    } catch (e) {
      review.value = { ok: false, reason: 'wrongTarget' };
    }
    reviewOpen.value = true;

    const plan = review.value;

    log({
      kind:    'review',
      summary: plan.ok ? t('a2uiDemo.live.changePlanned', {
        name: plan.target.name, change: plan.change, from: String(plan.from), to: String(plan.to)
      }, true) : t(`a2uiDemo.review.rejected.${ plan.reason }`, {}, true),
      details: [JSON.stringify(context, null, 2)],
    });

    if (!plan.ok) {
      return;
    }

    // Kubernetes validates the exact guarded patch before Apply is offered.
    validation.value = 'pending';
    const result = await dryRunChange(client.patch, plan);

    if (review.value !== plan) {
      return;
    }
    if (result.ok) {
      review.value = { ...plan, after: reviewCopy(result.after) };
      validation.value = 'valid';
    } else {
      validation.value = 'invalid';
      validationError.value = result.message;
    }
    log({
      kind:    result.ok ? 'review' : 'error',
      summary: t(result.ok ? 'a2uiDemo.review.dryRunValid' : 'a2uiDemo.review.dryRunFailed', { detail: result.ok ? '' : result.message }, true),
    });
  }

  async function confirmPatch() {
    if (!review.value?.ok || applying.value || validation.value !== 'valid') {
      return;
    }

    const plan = review.value;

    if (isTargetApplied(plan.target.kind, plan.target.namespace, plan.target.name)) {
      return;
    }

    applying.value = true;
    applyError.value = undefined;

    const result = await applyChange(client.patch, plan);

    applying.value = false;

    if (!result.ok) {
      const key = result.kind === 'conflict' ? 'a2uiDemo.review.conflict' : result.kind === 'forbidden' ? 'a2uiDemo.review.forbidden' : 'a2uiDemo.review.failed';

      applyError.value = t(key, { detail: result.message }, true);
      log({
        kind: 'error', summary: applyError.value, details: [result.message]
      });

      return;
    }

    appliedTargets.value = [...appliedTargets.value, targetKey(plan.target.kind, plan.target.namespace, plan.target.name)];
    reviewOpen.value = false;
    log({
      kind:    'review',
      summary: t('a2uiDemo.live.changeApplied', {
        name: plan.target.name, change: plan.change, from: String(plan.from), to: String(plan.to)
      }, true),
      details: [JSON.stringify(result.operations, null, 2)],
    });
    lastWrite.value = { type: 'change', resources: [{ ...plan.target }] };
    notifyWrite({
      type:      'change',
      action:    String(plan.change),
      resources: [{
        kind: plan.target.kind, namespace: plan.target.namespace, name: plan.target.name
      }]
    });

    // Only workloads roll out; a Service or an extension's resource takes effect as is.
    if (WORKLOAD_TYPES[plan.target.kind]) {
      await trackRollout(plan.target, result.generation ?? 0);
    }
  }

  /** Builds manifests from the agent's form values in this namespace, then has Kubernetes dry-run them. */
  function openCreate(action: ActionPayload) {
    const context = (action.context ?? {}) as Record<string, unknown>;

    createRequest.value = { action, replan: openCreate };

    return reviewResources(context, planCreate(context, namespaceFor(action)));
  }

  /** Compiles the app spec (and the browser-held secret values) into resources, then dry-runs them. */
  function openApp(action: ActionPayload) {
    const context = (action.context ?? {}) as Record<string, unknown>;

    createRequest.value = {
      action, replan: openApp, formKey: 'app'
    };

    return reviewResources(context, compileApp(context.app, {
      namespace: namespaceFor(action), secretValues: secretValues.snapshot(), ingressDomain: options.ingressDomain
    }));
  }

  /** An extension's create action: its resources, built for this namespace, then the same review. */
  async function openExtensionCreate(action: ActionPayload, extension: A2uiActionExtension & { handler: A2uiCreate }) {
    const context = (action.context ?? {}) as Record<string, unknown>;

    createRequest.value = { action, replan: (next) => openExtensionCreate(next, extension) };

    return reviewResources(context, await planExtensionCreate(extension, namespaceFor(action), context, lookup));
  }

  async function reviewResources(context: Record<string, unknown>, plan: CreatePlan | AppPlan | ExtensionCreatePlan) {
    const rejected = (reason: string, detail?: string) => (isExtensionCreatePlan(plan) ? t('a2uiDemo.extension.rejected', { detail: detail ?? '' }, true) : t(`a2uiDemo.${ isAppPlan(plan) ? 'app' : 'create' }.rejected.${ reason }`, { detail: detail ?? '' }, true));

    createError.value = undefined;
    createValidation.value = undefined;
    createValidationError.value = undefined;
    creation.value = plan;
    createOpen.value = true;
    log({
      kind:    'review',
      summary: plan.ok ? t('a2uiDemo.create.planned', { name: plan.spec.name, count: plan.resources.length }, true) : rejected(plan.reason, 'detail' in plan ? plan.detail : undefined),
      details: [JSON.stringify(context, null, 2)],
    });

    if (!plan.ok) {
      return;
    }
    if (!isExtensionCreatePlan(plan) && isTargetApplied('Deployment', plan.spec.namespace, plan.spec.name)) {
      createValidation.value = 'invalid';
      createValidationError.value = t('a2uiDemo.log.duplicate', {}, true);

      return;
    }

    createValidation.value = 'pending';
    const result = await dryRunCreate(client.post, plan);

    if (creation.value !== plan) {
      return;
    }
    if (result.ok) {
      creation.value = { ...plan, dryRun: result.results };
      createValidation.value = 'valid';
    } else {
      createValidation.value = 'invalid';
      createValidationError.value = `${ result.resource }: ${ result.message }`;
    }
    log({
      kind:    result.ok ? 'review' : 'error',
      summary: result.ok ? t('a2uiDemo.create.dryRunValid', {}, true) : t('a2uiDemo.create.dryRunFailed', { detail: createValidationError.value }, true),
    });
  }

  async function confirmCreate() {
    const plan = creation.value;

    if (!plan?.ok || creating.value || createValidation.value !== 'valid') {
      return;
    }

    creating.value = true;
    createError.value = undefined;
    const result = await applyCreate(client.post, plan);

    creating.value = false;

    if (!result.ok) {
      createError.value = t(`a2uiDemo.create.failed.${ result.kind }`, {
        resource: result.resource, detail: result.message, created: result.created.join(', ') || '—'
      }, true);
      log({
        kind: 'error', summary: createError.value, details: [result.message]
      });

      return;
    }

    const target = {
      kind: 'Deployment', namespace: plan.spec.namespace, name: plan.spec.name
    };

    if (!isExtensionCreatePlan(plan)) {
      appliedTargets.value = [...appliedTargets.value, targetKey(target.kind, target.namespace, target.name)];
    }
    createOpen.value = false;
    log({
      kind:    'review',
      summary: t('a2uiDemo.create.created', { resources: plan.resources.map((r) => `${ r.kind }/${ r.metadata.name }`).join(', ') }, true),
    });
    lastWrite.value = {
      type:      'create',
      resources: plan.resources.map((r) => ({
        kind: r.kind, namespace: r.metadata.namespace, name: r.metadata.name
      })),
      url: 'url' in plan ? plan.url : undefined,
    };
    secretValues.clear();
    notifyWrite({
      type: 'create', action: isExtensionCreatePlan(plan) ? plan.action : isAppPlan(plan) ? 'review_app' : 'review_create', resources: lastWrite.value.resources
    });
    // Only a workload rolls out; an extension's resources (an Issuer, say) take effect as created.
    if (isExtensionCreatePlan(plan)) {
      return;
    }
    await trackRollout(target, result.results[plan.resources.findIndex((r) => r.kind === 'Deployment')]?.metadata?.generation ?? 1);
  }

  function closeReview() {
    if (reviewOpen.value && !applying.value) {
      reviewOpen.value = false;
      log({ kind: 'review', summary: t('a2uiDemo.log.cancelled', {}, true) });
    }
  }

  function closeCreate() {
    if (createOpen.value && !creating.value) {
      createOpen.value = false;
      log({ kind: 'review', summary: t('a2uiDemo.log.cancelled', {}, true) });
    }
  }

  // A field keeps a number type when the original was a number and the edit is still one.
  const editedValue = (original: unknown, edited: string | number) => (typeof original === 'number' && /^\d+$/.test(String(edited).trim()) ? Number(edited) : edited);
  const logEdit = (changes: string[]) => log({ kind: 'review', summary: t('a2uiDemo.edit.logged', { changes: changes.join(', ') }, true) });

  // Which context field holds the value a change review edits: a rollback's revision, the replay
  // fixture's review_patch port, or every other change's value.
  const valueKey = (action: ActionPayload) => {
    const context = (action.context ?? {}) as Record<string, unknown>;

    if (action.name === 'review_rollback') {
      return 'revision';
    }

    return context.change === undefined && context.readinessProbePort !== undefined ? 'readinessProbePort' : 'value';
  };

  /** The value the change review lets the user edit, when a different value could fix or change the plan. */
  const changeEditable = computed<EditableValues | undefined>(() => {
    const plan = review.value;
    const context = (changeRequest.value?.action.context ?? {}) as Record<string, unknown>;

    if (!plan || !changeRequest.value || (!plan.ok && !VALUE_REJECTIONS.includes(plan.reason) && !plan.detail)) {
      return undefined;
    }

    const value = plan.ok ? plan.to : context[valueKey(changeRequest.value.action)];

    return { value: typeof value === 'string' || typeof value === 'number' ? value : '' };
  });

  /** Plans the change again with the user's value: same checks, fresh live object, new dry run, no model call. */
  async function reviseChange(values: EditableValues) {
    const request = changeRequest.value;

    if (!request || applying.value || values.value === undefined) {
      return;
    }

    const context = { ...(request.action.context ?? {}) } as Record<string, unknown>;
    const key = valueKey(request.action);
    const value = editedValue(context[key], values.value);

    logEdit([`${ String(context[key] ?? '—') } → ${ value }`]);
    context[key] = value;
    await openReview({ ...request.action, context }, request.extension);
  }

  const formOf = (request: NonNullable<typeof createRequest.value>) => {
    const context = (request.action.context ?? {}) as Record<string, unknown>;
    const form = request.formKey ? context[request.formKey] : context;

    return (form && typeof form === 'object' ? form : {}) as Record<string, unknown>;
  };

  /** The create form's top-level text and number values; the namespace stays the page's. */
  const createEditable = computed<EditableValues | undefined>(() => {
    if (!createRequest.value) {
      return undefined;
    }

    const fields = Object.entries(formOf(createRequest.value)).filter(([key, value]) => key !== 'namespace' && (typeof value === 'string' || typeof value === 'number'));

    return fields.length ? Object.fromEntries(fields) as EditableValues : undefined;
  });

  /** Builds the resources again from the edited values, through the same planner and dry run. */
  async function reviseCreate(values: EditableValues) {
    const request = createRequest.value;

    if (!request || creating.value) {
      return;
    }

    const original = formOf(request);
    const editable = createEditable.value ?? {};
    const form = { ...original };
    const changes: string[] = [];

    for (const [key, edited] of Object.entries(values)) {
      if (!(key in editable)) {
        continue;
      }
      const value = editedValue(original[key], edited);

      if (value !== original[key]) {
        changes.push(`${ key }: ${ String(original[key] ?? '—') } → ${ value }`);
        form[key] = value;
      }
    }

    const context = request.formKey ? { ...(request.action.context ?? {}), [request.formKey]: form } : form;

    logEdit(changes.length ? changes : [t('a2uiDemo.edit.noChanges', {}, true)]);
    await request.replan({ ...request.action, context });
  }

  /** Handles a write-gate action in the browser and returns true; returns false for the agent's actions. */
  function onAction(action: ActionPayload): boolean {
    switch (action.name) {
    case 'review_change':
    case 'review_rollback':
    case 'review_patch':
      openReview(action);

      return true;
    case 'review_create':
      openCreate(action);

      return true;
    case 'review_app':
      openApp(action);

      return true;
    case 'view_revision_diff':
      openRevisionDiff(action);

      return true;
    default: {
      const extension = actionFor(action.name);

      if (extension?.handler.type === 'create') {
        openExtensionCreate(action, { ...extension, handler: extension.handler });

        return true;
      }
      if (extension?.handler.type === 'field-change') {
        openReview(action, { ...extension, handler: extension.handler });

        return true;
      }

      return false;
    }
    }
  }

  // Detail-page links for what the last write touched, through Dashboard's own route.
  const writtenLinks = computed(() => (lastWrite.value?.resources ?? []).flatMap((r) => {
    const resource = RESOURCE_TYPES[r.kind] ?? dataSourceFor(r.kind)?.type;

    return resource ? [{
      key:   `${ r.kind }/${ r.namespace }/${ r.name }`,
      label: `${ r.kind } ${ r.name }`,
      to:    {
        name:   'c-cluster-product-resource-namespace-id',
        params: {
          cluster: store.getters['clusterId'], product: 'explorer', resource, namespace: r.namespace, id: r.name
        },
      },
    }] : [];
  }));

  const rolloutPercent = computed(() => {
    const s = rollout.status.value;

    if (!s || s.desired <= 0) {
      return rollout.state.value === 'ready' ? 100 : 0;
    }

    return Math.min(100, Math.round((s.ready / s.desired) * 100));
  });

  /** One sentence for the rollout, or empty while no rollout is being tracked. */
  const rolloutText = computed(() => {
    const s = rollout.status.value;

    switch (rollout.state.value) {
    case 'rolling':
      return s ? t('a2uiDemo.live.rolloutProgress', {
        name: s.name, ready: s.ready, desired: s.desired, updated: s.updated
      }, true) : t('a2uiDemo.live.rolloutStarting');
    case 'ready':
      return s ? t('a2uiDemo.live.rolloutComplete', {
        name: s.name, ready: s.ready, desired: s.desired
      }, true) : '';
    case 'timeout':
      return t('a2uiDemo.live.rolloutTimeout');
    case 'error':
      return rollout.error.value ?? '';
    default:
      return '';
    }
  });

  return {
    // Extensions' catalogs join the core ones (a collect hook); extensions register at load time.
    catalogs:   [rancherVueCatalog, dashboardVueCatalog, ...a2uiRegistry().catalogs.map((c) => c.catalog)],
    views:      createSavedViews(client, browserDrafts(() => store.getters['auth/principalId'])),
    child:      { view: childView, close: closeChildView },
    onAction,
    rollout,
    rolloutPercent,
    rolloutText,
    writtenLinks,
    isCreate:   computed(() => lastWrite.value?.type === 'create'),
    appUrl:     computed(() => lastWrite.value?.url),
    hasWritten: computed(() => appliedTargets.value.length > 0),
    change:     {
      plan: review, open: reviewOpen, validation, validationError, applying, applyError, confirm: confirmPatch, close: closeReview, editable: changeEditable, revise: reviseChange
    },
    create: {
      plan: creation, open: createOpen, validation: createValidation, validationError: createValidationError, applying: creating, applyError: createError, confirm: confirmCreate, close: closeCreate, editable: createEditable, revise: reviseCreate
    },
  };
}

export type DashboardA2uiHost = ReturnType<typeof useDashboardA2uiHost>;
