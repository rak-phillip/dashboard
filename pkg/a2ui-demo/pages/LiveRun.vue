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
import { dashboardVueCatalog, rancherVueCatalog } from '../rancher-catalog';
import { createClusterTools, reviewCopy, type ClusterGet } from '../live/cluster-tools';
import { applyReadinessPatch, useRolloutTracker, type ClusterPatch } from '../live/apply-patch';
import { useLiveDiagnosis, type LiveEvent } from '../live/use-live-diagnosis';
import { applyRenderBatch } from '../live/render-batch';
import { planReadinessPatch, type ReadinessPatchPlan } from '../replay/readiness-patch';
import EventLog from './EventLog.vue';
import PatchReviewModal from './PatchReviewModal.vue';
import type { LogEntry } from './types';

const RELAY_URL = '/a2ui-relay/diagnose/step';

const emit = defineEmits<{ reset: [] }>();

const store = useStore();
const { t } = useI18n(store);
const namespace = ref('a2ui-demo');
const question = ref(t('a2uiDemo.live.defaultQuestion', {}, true));
const log = ref<LogEntry[]>([]);
const review = shallowRef<ReadinessPatchPlan>();
const reviewOpen = ref(false);
const applying = ref(false);
const applyError = ref<string>();
const patchApplied = ref(false);
const surfaces = ref<HTMLElement>();
let lastRolloutKey = '';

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
const tools = computed(() => createClusterTools(get, namespace.value));

const rollout = useRolloutTracker({
  poll: (kind, name) => tools.value.getWorkloadRaw(kind, name),
  onUpdate(next) {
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
  if (patchApplied.value) {
    log.value.push({ kind: 'review', summary: t('a2uiDemo.log.duplicate', {}, true) });

    return;
  }

  const context = (action.context ?? {}) as Record<string, unknown>;

  applyError.value = undefined;

  try {
    const raw = await tools.value.getWorkloadRaw(String(context.kind ?? 'Deployment'), String(context.name ?? ''));

    review.value = planReadinessPatch(context, reviewCopy(raw), raw?.metadata?.resourceVersion);
  } catch (e) {
    review.value = { ok: false, reason: 'wrongTarget' };
  }
  reviewOpen.value = true;
  log.value.push({
    kind:    'review',
    summary: review.value.ok ? t('a2uiDemo.live.reviewPlanned', { port: review.value.to }, true) : t(`a2uiDemo.review.rejected.${ review.value.reason }`, {}, true),
    details: [JSON.stringify(context, null, 2)],
  });
}

async function confirmPatch() {
  if (!review.value?.ok || applying.value || patchApplied.value) {
    return;
  }

  const plan = review.value;

  applying.value = true;
  applyError.value = undefined;

  const result = await applyReadinessPatch(patch, plan);

  applying.value = false;

  if (!result.ok) {
    const key = result.kind === 'conflict' ? 'a2uiDemo.review.conflict' : result.kind === 'forbidden' ? 'a2uiDemo.review.forbidden' : 'a2uiDemo.review.failed';

    applyError.value = t(key, { detail: result.message }, true);
    log.value.push({
      kind: 'error', summary: applyError.value, details: [result.message]
    });

    return;
  }

  patchApplied.value = true;
  reviewOpen.value = false;
  lastRolloutKey = '';
  log.value.push({
    kind:    'review',
    summary: t('a2uiDemo.live.patchApplied', {
      name: plan.target.name, from: plan.from, to: plan.to
    }, true),
    details: [JSON.stringify(result.operations, null, 2)],
  });

  await rollout.start(plan.target, result.generation ?? 0);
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
    if (action.name === 'review_patch') {
      openReview(action);
    } else {
      log.value.push({
        kind: 'out', summary: action.name, details: [JSON.stringify(action.context ?? {}, null, 2)]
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
const asked = computed(() => live.state.value !== 'idle');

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
    return t('a2uiDemo.live.thinking');
  case 'tools':
    return t('a2uiDemo.live.tools');
  case 'done':
    return t('a2uiDemo.live.done');
  case 'failed':
    return live.failure.value?.message ?? '';
  default:
    return '';
  }
});

async function ask() {
  const asking = live.ask(question.value);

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
      @submit.prevent="ask"
    >
      <LabeledInput
        v-model:value="namespace"
        class="namespace"
        :label="t('a2uiDemo.live.namespace')"
        :mode="asked ? 'view' : 'edit'"
        :require-dirty="false"
      />
      <LabeledInput
        v-model:value="question"
        class="question"
        :label="t('a2uiDemo.live.question')"
        :mode="asked ? 'view' : 'edit'"
        :require-dirty="false"
      />
      <RcButton
        variant="primary"
        type="submit"
        :disabled="asked || !question.trim()"
        data-testid="a2ui-live-ask"
      >
        {{ t('a2uiDemo.live.ask') }}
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
    <p
      class="status"
      aria-live="polite"
      data-testid="a2ui-live-status"
    >
      {{ status }}
    </p>

    <div class="panes">
      <div
        ref="surfaces"
        class="surfaces"
        tabindex="-1"
        role="region"
        :aria-label="t('a2uiDemo.page.surfacesLabel', {}, true)"
        :aria-busy="busy"
      >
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
            :label="t('a2uiDemo.live.rolloutSuccessBanner', {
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
        </RcSection>
        <div :class="{ 'diagnosis-snapshot': patchApplied }">
          <p
            v-if="patchApplied"
            class="snapshot-label"
          >
            {{ t('a2uiDemo.live.preFixSnapshot') }}
          </p>
          <A2uiSurface
            v-for="surface in session.surfaces.value"
            :key="surface.id"
            :surface="surface"
            :catalogs="session.catalogs"
          />
        </div>
      </div>
      <EventLog :entries="log" />
    </div>

    <PatchReviewModal
      :show="reviewOpen"
      :plan="review"
      :applying="applying"
      :apply-error="applyError"
      live
      @confirm="confirmPatch"
      @close="closeReview"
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
  margin: 8px 0 16px;
}

.surfaces:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 4px;
}

.panes {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
  gap: 16px;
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
</style>
