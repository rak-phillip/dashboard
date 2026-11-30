<script setup lang="ts">
import { computed, nextTick, ref, shallowRef } from 'vue';
import { useStore } from 'vuex';
import { RcButton } from '@components/RcButton';
import { Banner } from '@components/Banner';
import { BadgeState } from '@components/BadgeState';
import { LabeledInput } from '@components/Form/LabeledInput';
import { RcSection } from '@components/RcSection';
import { useI18n } from '@shell/composables/useI18n';
import type { ActionPayload } from '@a2ui/web_core/state';
import { A2uiSurface, useA2uiSession } from '../a2ui-vue';
import {
  dashboardVueCatalog, provideLiveResourceStatus, rancherVueCatalog, resourceRefKey, type LiveResourceStatus
} from '../rancher-catalog';
import {
  createClusterTools, RESOURCE_TYPES, reviewCopy, type ClusterGet, type ClusterLogs
} from '../live/cluster-tools';
import { applyChange, dryRunChange, useRolloutTracker, type ClusterPatch } from '../live/apply-patch';
import { planWorkloadChange, type ChangePlan } from '../live/change-plan';
import { planCreate, type CreatePlan } from '../live/create-plan';
import { applyCreate, dryRunCreate, type ClusterPost } from '../live/apply-create';
import { useLiveDiagnosis, type LiveEvent } from '../live/use-live-diagnosis';
import { applyRenderBatch } from '../live/render-batch';
import EventLog from './EventLog.vue';
import PatchReviewModal from './PatchReviewModal.vue';
import CreateReviewModal from './CreateReviewModal.vue';
import type { LogEntry } from './types';

const RELAY_URL = '/a2ui-relay/diagnose/step';

const emit = defineEmits<{ reset: [] }>();

const store = useStore();
const { t } = useI18n(store);
const namespace = ref('a2ui-demo');
const question = ref(t('a2uiDemo.live.defaultQuestion', {}, true));
const log = ref<LogEntry[]>([]);
const review = shallowRef<ChangePlan>();
const validation = ref<'pending' | 'valid' | 'invalid'>();
const validationError = ref<string>();
const reviewOpen = ref(false);
const applying = ref(false);
const applyError = ref<string>();
const appliedTargets = ref<string[]>([]);
const creation = shallowRef<CreatePlan>();
// The last confirmed write, so the rollout panel can word it and link to what it touched.
const lastWrite = ref<{ type: 'change' | 'create'; resources: { kind: string; namespace: string; name: string }[] }>();
const createOpen = ref(false);
const createValidation = ref<'pending' | 'valid' | 'invalid'>();
const createValidationError = ref<string>();
const creating = ref(false);
const createError = ref<string>();
const activeAction = ref<string>();
const liveStatuses = ref<Record<string, LiveResourceStatus>>({});
const livePodNamespaces = ref<string[]>([]);
const surfaces = ref<HTMLElement>();
let lastRolloutKey = '';

// Supply live cluster status to ResourceSummary through a store-free provider.
provideLiveResourceStatus((target) => {
  const known = liveStatuses.value[resourceRefKey(target)];

  if (known) {
    return known;
  }
  if (target.kind === 'Pod' && livePodNamespaces.value.includes(target.namespace)) {
    return {
      ready: 0, desired: 1, missing: true
    };
  }

  return undefined;
});

const targetKey = (kind: string, ns: string, name: string) => `${ kind }/${ ns }/${ name }`;
const isTargetApplied = (kind: string, ns: string, name: string) => appliedTargets.value.includes(targetKey(kind, ns, name));
const hasAppliedPatch = computed(() => appliedTargets.value.length > 0);

// GET with the user's own Dashboard session; tools never see a token.
const get: ClusterGet = (type, path) => {
  const base = String(store.getters['cluster/urlFor'](type)).split('?')[0];

  return store.dispatch('cluster/request', { url: `${ base }/${ path }` });
};
// App-owned PATCH using the user's Dashboard session; never exposed to the model.
const patch: ClusterPatch = (type, path, operations) => {
  const base = String(store.getters['cluster/urlFor'](type)).split('?')[0];

  return store.dispatch('cluster/request', {
    url:     `${ base }/${ path }`,
    method:  'patch',
    headers: { 'content-type': 'application/json-patch+json' },
    data:    operations,
  });
};
// App-owned POST using the user's Dashboard session; never exposed to the model.
const post: ClusterPost = (type, manifest, { dryRun }) => {
  const base = String(store.getters['cluster/urlFor'](type)).split('?')[0];

  return store.dispatch('cluster/request', {
    url:    dryRun ? `${ base }?dryRun=All` : base,
    method: 'post',
    data:   manifest,
  });
};
// Container log tail as text through the Kubernetes API proxy, with the user's session.
const logs: ClusterLogs = async(ns, pod, { container, previous, tailLines }) => {
  const query = new URLSearchParams({ tailLines: String(tailLines), previous: String(previous) });

  if (container) {
    query.set('container', container);
  }
  try {
    const res = await store.dispatch('cluster/request', {
      url:          `/k8s/clusters/${ store.getters['clusterId'] }/api/v1/namespaces/${ ns }/pods/${ pod }/log?${ query }`,
      responseType: 'text',
    });

    return String(res?.data ?? '');
  } catch (e) {
    // With responseType text the store wraps the Kubernetes Status JSON as a string in `data`.
    const failure = e as { data?: unknown; _status?: number; _statusText?: string };
    let message: string | undefined;

    try {
      message = typeof failure?.data === 'string' ? JSON.parse(failure.data)?.message : undefined;
    } catch {
      message = typeof failure?.data === 'string' ? failure.data.slice(0, 300) : undefined;
    }

    throw new Error(message ?? `${ failure?._status ?? '' } ${ failure?._statusText ?? 'log request failed' }`.trim());
  }
};
const tools = computed(() => createClusterTools(get, namespace.value, logs));

async function refreshNamespacePods(ns: string) {
  try {
    const pods: Record<string, any>[] = (await get('pod', ns)).data ?? [];
    const next: Record<string, LiveResourceStatus> = {};

    for (const [key, val] of Object.entries(liveStatuses.value)) {
      if (!key.startsWith(`Pod/${ ns }/`)) {
        next[key] = val;
      }
    }
    for (const pod of pods) {
      const podName = pod?.metadata?.name;

      if (!podName) {
        continue;
      }
      const statuses: Record<string, any>[] = pod?.status?.containerStatuses ?? [];
      const desired = (pod?.spec?.containers ?? statuses).length;
      const ready = statuses.filter((s) => s.ready).length;

      next[resourceRefKey({
        kind: 'Pod', namespace: ns, name: podName
      })] = { ready, desired };
    }
    liveStatuses.value = next;
    if (!livePodNamespaces.value.includes(ns)) {
      livePodNamespaces.value = [...livePodNamespaces.value, ns];
    }
  } catch {
    // Non-fatal: workload status still updates even if pod refresh fails.
  }
}

const rollout = useRolloutTracker({
  poll: (kind, name) => tools.value.getWorkloadRaw(kind, name),
  onUpdate(next) {
    liveStatuses.value = {
      ...liveStatuses.value,
      [resourceRefKey(next)]: { ready: next.ready, desired: next.desired },
    };
    refreshNamespacePods(next.namespace);

    const key = `${ next.ready }/${ next.desired }/${ next.updated }/${ next.complete }`;

    if (key === lastRolloutKey) {
      return;
    }
    lastRolloutKey = key;
    log.value.push({
      kind:    'review',
      summary: next.complete ? t('a2uiDemo.live.rolloutComplete', {
        name: next.name, ready: next.ready, desired: next.desired
      }, true) : t('a2uiDemo.live.rolloutProgress', {
        name: next.name, ready: next.ready, desired: next.desired, updated: next.updated
      }, true),
    });
  },
});

async function openReview(action: ActionPayload) {
  const context = (action.context ?? {}) as Record<string, unknown>;
  const kind = String(context.kind ?? 'Deployment');
  const name = String(context.name ?? '');

  if (isTargetApplied(kind, namespace.value, name)) {
    log.value.push({ kind: 'review', summary: t('a2uiDemo.log.duplicate', {}, true) });

    return;
  }

  applyError.value = undefined;
  validation.value = undefined;
  validationError.value = undefined;

  try {
    review.value = planWorkloadChange(context, await tools.value.getResourceRaw(kind, name));
  } catch (e) {
    review.value = { ok: false, reason: 'wrongTarget' };
  }
  reviewOpen.value = true;

  const plan = review.value;

  log.value.push({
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
  const result = await dryRunChange(patch, plan);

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
  log.value.push({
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

  const result = await applyChange(patch, plan);

  applying.value = false;

  if (!result.ok) {
    const key = result.kind === 'conflict' ? 'a2uiDemo.review.conflict' : result.kind === 'forbidden' ? 'a2uiDemo.review.forbidden' : 'a2uiDemo.review.failed';

    applyError.value = t(key, { detail: result.message }, true);
    log.value.push({
      kind: 'error', summary: applyError.value, details: [result.message]
    });

    return;
  }

  appliedTargets.value = [...appliedTargets.value, targetKey(plan.target.kind, plan.target.namespace, plan.target.name)];
  reviewOpen.value = false;
  lastRolloutKey = '';
  log.value.push({
    kind:    'review',
    summary: t('a2uiDemo.live.changeApplied', {
      name: plan.target.name, change: plan.change, from: String(plan.from), to: String(plan.to)
    }, true),
    details: [JSON.stringify(result.operations, null, 2)],
  });

  lastWrite.value = { type: 'change', resources: [{ ...plan.target }] };

  // A Service change takes effect without a rollout; workloads are tracked until ready.
  if (plan.target.kind !== 'Service') {
    await rollout.start(plan.target, result.generation ?? 0);
  }
}

/** Builds manifests from the agent's form values in this namespace, then has Kubernetes dry-run them. */
async function openCreate(action: ActionPayload) {
  const context = (action.context ?? {}) as Record<string, unknown>;
  const plan = planCreate(context, namespace.value);

  createError.value = undefined;
  createValidation.value = undefined;
  createValidationError.value = undefined;
  creation.value = plan;
  createOpen.value = true;
  log.value.push({
    kind:    'review',
    summary: plan.ok ? t('a2uiDemo.create.planned', { name: plan.spec.name, count: plan.resources.length }, true) : t(`a2uiDemo.create.rejected.${ plan.reason }`, {}, true),
    details: [JSON.stringify(context, null, 2)],
  });

  if (!plan.ok) {
    return;
  }
  if (isTargetApplied('Deployment', plan.spec.namespace, plan.spec.name)) {
    createValidation.value = 'invalid';
    createValidationError.value = t('a2uiDemo.log.duplicate', {}, true);

    return;
  }

  createValidation.value = 'pending';
  const result = await dryRunCreate(post, plan);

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
  log.value.push({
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
  const result = await applyCreate(post, plan);

  creating.value = false;

  if (!result.ok) {
    createError.value = t(`a2uiDemo.create.failed.${ result.kind }`, {
      resource: result.resource, detail: result.message, created: result.created.join(', ') || '—'
    }, true);
    log.value.push({
      kind: 'error', summary: createError.value, details: [result.message]
    });

    return;
  }

  const target = {
    kind: 'Deployment', namespace: plan.spec.namespace, name: plan.spec.name
  };

  appliedTargets.value = [...appliedTargets.value, targetKey(target.kind, target.namespace, target.name)];
  createOpen.value = false;
  lastRolloutKey = '';
  log.value.push({
    kind:    'review',
    summary: t('a2uiDemo.create.created', { resources: plan.resources.map((r) => `${ r.kind }/${ r.metadata.name }`).join(', ') }, true),
  });
  lastWrite.value = {
    type:      'create',
    resources: plan.resources.map((r) => ({
      kind: r.kind, namespace: r.metadata.namespace, name: r.metadata.name
    })),
  };
  await rollout.start(target, result.results[0]?.metadata?.generation ?? 1);
}

function closeCreate() {
  if (createOpen.value && !creating.value) {
    createOpen.value = false;
    log.value.push({ kind: 'review', summary: t('a2uiDemo.log.cancelled', {}, true) });
  }
}

function closeReview() {
  if (reviewOpen.value && !applying.value) {
    reviewOpen.value = false;
    log.value.push({ kind: 'review', summary: t('a2uiDemo.log.cancelled', {}, true) });
  }
}

const session = useA2uiSession({
  catalogs: [rancherVueCatalog, dashboardVueCatalog],
  onAction(action) {
    if (action.name === 'review_change' || action.name === 'review_patch') {
      openReview(action);
    } else if (action.name === 'review_create') {
      openCreate(action);
    } else {
      const ctx = (action.context ?? {}) as Record<string, unknown>;
      const targetName = typeof ctx.name === 'string' && ctx.name ? ctx.name : undefined;

      activeAction.value = action.name === 'show_overview' ? t('a2uiDemo.live.loadingOverview', {}, true) : targetName ? t('a2uiDemo.live.investigatingTarget', { name: targetName }, true) : t('a2uiDemo.live.runningAction', { action: action.name }, true);
      log.value.push({
        kind: 'out', summary: action.name, details: [JSON.stringify(ctx, null, 2)]
      });
      rollout.stop();
      live.sendAction({
        name:    action.name,
        context: ctx,
      }).finally(() => {
        activeAction.value = undefined;
      });
    }
  },
});

function record(event: LiveEvent) {
  switch (event.type) {
  case 'step': {
    const { response, step } = event;
    const calls = response.content.filter((b) => b.type === 'tool_use').map((b) => String(b.name));

    log.value.push({
      kind:    'model',
      summary: t('a2uiDemo.live.step', {
        step, calls: calls.join(', ') || '—', input: response.usage.input_tokens, cached: response.usage.cache_read_input_tokens, output: response.usage.output_tokens
      }, true),
      details: response.content.filter((b) => b.type === 'tool_use').map((b) => `${ b.name } ${ JSON.stringify(b.input, null, 2) }`),
    });
    break;
  }
  case 'text':
    log.value.push({ kind: 'model', summary: event.text });
    break;
  case 'tool': {
    const result = event.result as { ok: boolean; error?: string; data?: unknown; errors?: unknown[]; rendered?: number };

    log.value.push({
      kind:    event.name === 'render_ui' ? 'in' : 'tool',
      summary: event.name === 'render_ui' ? t(result.ok ? 'a2uiDemo.live.rendered' : 'a2uiDemo.live.renderRejected', { count: result.rendered ?? 0 }, true) : `${ event.name } ${ JSON.stringify(event.input) } · ${ result.ok ? 'ok' : result.error }`,
      details: event.name === 'render_ui' ? [JSON.stringify(result.errors?.length ? result.errors : (event.input as { messages?: unknown })?.messages, null, 2)] : [JSON.stringify(result.ok ? result.data : result.error, null, 2)],
    });
    break;
  }
  case 'failure':
    log.value.push({ kind: 'error', summary: `${ event.failure.kind }: ${ event.failure.message }` });
    break;
  }
}

const live = useLiveDiagnosis({
  relayUrl:     RELAY_URL,
  namespace:    () => namespace.value,
  capabilities: session.processor.getClientCapabilities({ version: '1.0', includeInlineCatalogs: true }),
  runTool:      (name, input) => tools.value.run(name, input),
  render:       (messages) => applyRenderBatch(session, messages),
  onEvent:      record,
});

const busy = computed(() => live.state.value === 'thinking' || live.state.value === 'tools');
const started = computed(() => live.turnCount.value > 0);
const starterPrompts = computed(() => [
  t('a2uiDemo.live.prompts.triage', {}, true),
  t('a2uiDemo.live.prompts.checkout', {}, true),
  t('a2uiDemo.live.prompts.inventory', {}, true),
]);

// Detail-page links for what the last write touched, through Dashboard's own route.
const writtenLinks = computed(() => (lastWrite.value?.resources ?? []).flatMap((r) => {
  const resource = RESOURCE_TYPES[r.kind];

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
const isCreate = computed(() => lastWrite.value?.type === 'create');

const rolloutPercent = computed(() => {
  const s = rollout.status.value;

  if (!s || s.desired <= 0) {
    return rollout.state.value === 'ready' ? 100 : 0;
  }

  return Math.min(100, Math.round((s.ready / s.desired) * 100));
});

const status = computed(() => {
  if (rollout.state.value === 'rolling') {
    const s = rollout.status.value;

    return s ? t('a2uiDemo.live.rolloutProgress', {
      name: s.name, ready: s.ready, desired: s.desired, updated: s.updated
    }, true) : t('a2uiDemo.live.rolloutStarting');
  }
  if (rollout.state.value === 'ready' && rollout.status.value) {
    const s = rollout.status.value;

    return t('a2uiDemo.live.rolloutComplete', {
      name: s.name, ready: s.ready, desired: s.desired
    }, true);
  }
  if (rollout.state.value === 'timeout') {
    return t('a2uiDemo.live.rolloutTimeout');
  }
  if (rollout.state.value === 'error') {
    return rollout.error.value ?? '';
  }
  switch (live.state.value) {
  case 'thinking':
    return activeAction.value ? `${ activeAction.value } (${ t('a2uiDemo.live.thinking') })` : t('a2uiDemo.live.thinking');
  case 'tools':
    return activeAction.value ? `${ activeAction.value } (${ t('a2uiDemo.live.tools') })` : t('a2uiDemo.live.tools');
  case 'done':
    return t('a2uiDemo.live.done');
  case 'failed':
    return live.failure.value?.message ?? '';
  default:
    return '';
  }
});

async function ask(override?: string) {
  const prompt = (override ?? question.value).trim();

  if (!prompt || busy.value) {
    return;
  }

  question.value = '';
  const asking = live.ask(prompt);

  await nextTick();
  surfaces.value?.focus();
  await asking;
}
</script>

<template>
  <div class="live-run">
    <Banner
      class="live-banner"
      color="warning"
      :label="t('a2uiDemo.live.notice', {}, true)"
    />

    <form
      class="ask"
      @submit.prevent="ask()"
    >
      <LabeledInput
        v-model:value="namespace"
        class="namespace"
        :label="t('a2uiDemo.live.namespace')"
        :mode="started ? 'view' : 'edit'"
        :require-dirty="false"
      />
      <LabeledInput
        v-model:value="question"
        class="question"
        :label="t(started ? 'a2uiDemo.live.followUp' : 'a2uiDemo.live.question')"
        :placeholder="started ? t('a2uiDemo.live.followUpPlaceholder', {}, true) : undefined"
        :disabled="busy"
        :require-dirty="false"
      />
      <RcButton
        variant="primary"
        type="submit"
        :disabled="busy || !question.trim()"
        data-testid="a2ui-live-ask"
      >
        {{ t(started ? 'a2uiDemo.live.send' : 'a2uiDemo.live.ask') }}
      </RcButton>
      <RcButton
        variant="secondary"
        type="button"
        :disabled="busy"
        data-testid="a2ui-live-reset"
        @click="emit('reset')"
      >
        {{ t('a2uiDemo.page.reset') }}
      </RcButton>
    </form>
    <div
      v-if="!started"
      class="starters"
      role="group"
      :aria-label="t('a2uiDemo.live.startersLabel')"
    >
      <RcButton
        v-for="prompt in starterPrompts"
        :key="prompt"
        variant="secondary"
        size="small"
        type="button"
        :disabled="busy"
        @click="ask(prompt)"
      >
        {{ prompt }}
      </RcButton>
    </div>
    <p
      class="status"
      :class="{ 'sr-only': busy }"
      aria-live="polite"
      data-testid="a2ui-live-status"
    >
      {{ status }}
    </p>

    <div class="panes">
      <div
        ref="surfaces"
        class="surfaces"
        :class="{ 'is-busy': busy }"
        tabindex="-1"
        role="region"
        :aria-label="t('a2uiDemo.page.surfacesLabel', {}, true)"
        :aria-busy="busy"
        :inert="busy || undefined"
      >
        <div
          v-if="busy"
          class="busy-indicator"
          role="progressbar"
          :aria-label="status"
        >
          <span class="busy-label">{{ status }}</span>
          <div class="busy-track">
            <div class="busy-bar" />
          </div>
        </div>
        <RcSection
          v-if="rollout.state.value !== 'idle'"
          class="rollout-card"
          type="secondary"
          background="secondary"
          mode="no-header"
          :expandable="false"
          data-testid="a2ui-live-rollout"
        >
          <Banner
            v-if="rollout.state.value === 'ready' && rollout.status.value"
            class="rollout-banner"
            color="success"
            :label="t(isCreate ? 'a2uiDemo.live.createSuccessBanner' : 'a2uiDemo.live.rolloutSuccessBanner', {
              name: rollout.status.value.name, namespace: rollout.status.value.namespace, ready: rollout.status.value.ready, desired: rollout.status.value.desired
            }, true)"
          />
          <div class="rollout-header">
            <strong class="rollout-title">{{ t('a2uiDemo.live.rolloutTitle') }}</strong>
            <BadgeState
              :color="rollout.state.value === 'ready' ? 'bg-success' : rollout.state.value === 'rolling' ? 'bg-info' : 'bg-warning'"
              :label="t(`a2uiDemo.live.rolloutBadge.${ rollout.state.value }`)"
            />
            <span
              v-if="rollout.status.value"
              class="rollout-count"
            >
              {{ t('a2uiDemo.resourceSummary.count', { ready: rollout.status.value.ready, desired: rollout.status.value.desired }, true) }}
            </span>
          </div>
          <div
            class="rollout-bar"
            role="progressbar"
            :aria-label="t('a2uiDemo.live.rolloutTitle')"
            :aria-valuenow="rolloutPercent"
            aria-valuemin="0"
            aria-valuemax="100"
          >
            <div
              class="rollout-bar-fill"
              :style="{ width: `${ rolloutPercent }%` }"
            />
          </div>
          <p class="rollout-detail">
            {{ status }}
          </p>
          <p
            v-if="writtenLinks.length"
            class="rollout-links"
            data-testid="a2ui-live-written-links"
          >
            <span>{{ t('a2uiDemo.live.openInDashboard') }}</span>
            <router-link
              v-for="link in writtenLinks"
              :key="link.key"
              :to="link.to"
            >
              {{ link.label }}
            </router-link>
          </p>
        </RcSection>
        <div :class="{ 'diagnosis-snapshot': hasAppliedPatch && rollout.state.value !== 'idle' }">
          <p
            v-if="hasAppliedPatch && rollout.state.value !== 'idle'"
            class="snapshot-label"
          >
            {{ t(isCreate ? 'a2uiDemo.live.preCreateSnapshot' : 'a2uiDemo.live.preFixSnapshot') }}
          </p>
          <!-- The page background, so agent Sections and Cards alternate from it (RcSection's own rule). -->
          <RcSection
            class="surface-root"
            type="primary"
            mode="no-header"
            background="primary"
            :expandable="false"
          >
            <A2uiSurface
              v-for="surface in session.surfaces.value"
              :key="surface.id"
              :surface="surface"
              :catalogs="session.catalogs"
            />
          </RcSection>
        </div>
      </div>
      <EventLog :entries="log" />
    </div>

    <PatchReviewModal
      :show="reviewOpen"
      :plan="review"
      :applying="applying"
      :apply-error="applyError"
      :validation="validation"
      :validation-error="validationError"
      live
      @confirm="confirmPatch"
      @close="closeReview"
    />
    <CreateReviewModal
      :show="createOpen"
      :plan="creation"
      :applying="creating"
      :apply-error="createError"
      :validation="createValidation"
      :validation-error="createValidationError"
      @confirm="confirmCreate"
      @close="closeCreate"
    />
  </div>
</template>

<style lang="scss" scoped>
.live-banner {
  margin: 0 0 16px;
}

.ask {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;

  .namespace {
    flex: 0 0 200px;
  }

  .question {
    flex: 1 1 360px;
  }
}

.status {
  min-height: 1.5em;
  margin: 8px 0 0;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.starters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}

.surfaces:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 4px;
}

.surfaces.is-busy {
  cursor: progress;
}

.surfaces.is-busy > :not(.busy-indicator) {
  opacity: 0.45;
  transition: opacity 150ms ease;
}

.busy-indicator {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  margin-bottom: 12px;
  background: var(--box-bg);
  border: 1px solid var(--primary);
  border-radius: 4px;
}

.busy-label {
  font-weight: 600;
}

.busy-track {
  position: relative;
  height: 4px;
  overflow: hidden;
  background: var(--border);
  border-radius: 2px;
}

.busy-bar {
  position: absolute;
  inset: 0 auto 0 0;
  width: 35%;
  background: var(--primary);
  border-radius: 2px;
  animation: a2ui-indeterminate 1.2s ease-in-out infinite;
}

@keyframes a2ui-indeterminate {
  0% {
    transform: translateX(-100%);
  }

  100% {
    transform: translateX(385%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .busy-bar {
    width: 100%;
    animation: none;
  }
}

.panes {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
  gap: 16px;
  margin-top: 16px;
}

.rollout-card {
  margin-bottom: 16px;
}

.rollout-banner {
  margin: 0 0 12px;
}

.diagnosis-snapshot {
  opacity: 0.65;
}

.snapshot-label {
  margin: 0 0 8px;
  font-size: 12px;
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.rollout-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}

.rollout-count {
  margin-left: auto;
  color: var(--muted);
}

.rollout-bar {
  height: 8px;
  overflow: hidden;
  background: var(--border);
  border-radius: 4px;
}

.rollout-bar-fill {
  height: 100%;
  background: var(--success);
  transition: width 200ms ease;
}

.rollout-detail {
  margin: 8px 0 0;
}

.rollout-links {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin: 8px 0 0;
}
</style>
