<script setup lang="ts">
import A2uiWatchToggle from '../host/A2uiWatchToggle.vue';
import { computed, ref, shallowRef } from 'vue';
import { useStore } from 'vuex';
import { useRouter } from 'vue-router';
import { RcButton } from '@components/RcButton';
import { RcSection } from '@components/RcSection';
import { Banner } from '@components/Banner';
import { LabeledInput } from '@components/Form/LabeledInput';
import { useI18n } from '@shell/composables/useI18n';
import { A2uiSurface, useA2uiSession } from '../a2ui-vue';
import { createClusterTools } from '../live/cluster-tools';
import { useLiveDiagnosis } from '../live/use-live-diagnosis';
import { applyRenderBatch } from '../live/render-batch';
import { A2uiChildViewFrame, A2uiSaveView, createClusterClient, type DashboardA2uiHost } from '../host';
import type { SavedView } from '../host/saved-views';
import { composeEditRoute, composeLocationOf } from '../host/compose-edit';
import { applyViewContext, type ViewContext } from '../host/view-context';
import { describeForModel } from '../host/extensions';
import ExportExtensionModal from './ExportExtensionModal.vue';

// Draws one saved view immediately with no model call. Live components show the cluster now;
// write-gate buttons run in the browser; agent actions and follow-ups continue live from here.
const RELAY_URL = '/a2ui-relay/diagnose/step';

const props = defineProps<{
  view: SavedView;
  host: DashboardA2uiHost;
  /** The resource a template is shown for; without one a template can't render. */
  context?: ViewContext;
}>();

const templateType = computed(() => props.view.pins?.template?.type ?? props.view.pins?.card?.type);
const needsResource = computed(() => !!templateType.value && !props.context);
const emit = defineEmits<{ regenerate: []; remove: []; reset: []; saved: [view: SavedView] }>();

// Only a view composed for a place can become an extension; one pinned to a single resource can't.
const canExport = computed(() => !!composeLocationOf(props.view.pins));
const exporting = ref(false);

// A draft is only in its author's browser; publishing saves it where it's pinned for everyone.
const publishing = ref(false);
const publishError = ref<string>();

async function publish() {
  publishing.value = true;
  publishError.value = undefined;
  try {
    emit('saved', await props.host.views.publish(props.view));
  } catch (e) {
    publishError.value = (e as { message?: string })?.message ?? String(e);
  } finally {
    publishing.value = false;
  }
}

const store = useStore();
const { t } = useI18n(store);
const client = createClusterClient(store);
const activeNamespace = ref(props.view.aboutNamespace);
const tools = computed(() => createClusterTools(client.get, activeNamespace.value, client.logs, client.nodeStats));

const surfaceMessages = shallowRef<unknown[]>([...props.view.messages]);
const activeAction = ref<string>();
const followUp = ref('');
const lastPrompt = ref(props.view.prompt);

function render(messages: unknown[]) {
  const errors = applyRenderBatch(session, messages);

  applyViewContext(session, props.context);

  if (!errors.length) {
    const redraws = messages.some((m) => !!(m as { createSurface?: unknown })?.createSurface);

    surfaceMessages.value = redraws ? [...messages] : [...surfaceMessages.value, ...messages];
  }

  return errors;
}

const savedPreamble = () => `The user opened saved view "${ props.view.title }"${ props.view.prompt ? ` (originally asked: "${ props.view.prompt }")` : '' }.`;

const session = useA2uiSession({
  catalogs: props.host.catalogs,
  onAction(action) {
    if (props.host.onAction(action)) {
      return;
    }

    const ctx = (action.context ?? {}) as Record<string, unknown>;
    const targetName = typeof ctx.name === 'string' && ctx.name ? ctx.name : undefined;
    const targetNamespace = typeof ctx.namespace === 'string' && /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/.test(ctx.namespace) ? ctx.namespace : undefined;

    if (targetNamespace) {
      activeNamespace.value = targetNamespace;
    }

    activeAction.value = action.name === 'show_overview' ? t('a2uiDemo.live.loadingOverview', {}, true) : targetName ? t('a2uiDemo.live.investigatingTarget', { name: targetName }, true) : t('a2uiDemo.live.runningAction', { action: action.name }, true);
    props.host.rollout.stop();
    props.host.child.close();
    live.sendAction({ name: action.name, context: ctx }, live.turnCount.value === 0 ? savedPreamble() : undefined).finally(() => {
      activeAction.value = undefined;
    });
  },
});

const live = useLiveDiagnosis({
  extensions:   describeForModel,
  relayUrl:     RELAY_URL,
  namespace:    () => activeNamespace.value,
  capabilities: session.processor.getClientCapabilities({ version: '1.0', includeInlineCatalogs: true }),
  runTool:      (name, input) => tools.value.run(name, input),
  render,
});

const busy = computed(() => live.state.value === 'thinking' || live.state.value === 'tools');
const interacted = computed(() => live.turnCount.value > 0);
const status = computed(() => {
  switch (live.state.value) {
  case 'thinking':
    return activeAction.value ? `${ activeAction.value } (${ t('a2uiDemo.live.thinking') })` : t('a2uiDemo.live.thinking');
  case 'tools':
    return activeAction.value ? `${ activeAction.value } (${ t('a2uiDemo.live.tools') })` : t('a2uiDemo.live.tools');
  default:
    return '';
  }
});

async function askFollowUp() {
  const prompt = followUp.value.trim();

  if (!prompt || busy.value) {
    return;
  }

  followUp.value = '';
  lastPrompt.value = prompt;
  props.host.rollout.stop();
  props.host.child.close();
  const message = live.turnCount.value === 0 ? `${ savedPreamble() } Follow-up question: ${ prompt }` : prompt;

  await live.ask(message);
}

applyRenderBatch(session, props.view.messages);
applyViewContext(session, props.context);

const router = useRouter();
const editRoute = computed(() => composeEditRoute(props.view, store.getters['clusterId'], props.context));
</script>

<template>
  <div class="saved-view">
    <div class="view-header">
      <div>
        <h2>{{ view.title }}</h2>
        <p class="view-meta">
          {{ t('a2uiDemo.views.meta', { createdAt: new Date(view.createdAt).toLocaleString(), source: view.source || '—', namespace: view.aboutNamespace }, true) }}
        </p>
      </div>
      <div class="view-actions">
        <A2uiWatchToggle
          v-if="!view.draft"
          :view="view"
        />
        <RcButton
          v-if="view.draft"
          variant="primary"
          size="small"
          :disabled="busy || publishing"
          data-testid="a2ui-view-publish"
          @click="publish"
        >
          {{ t(publishing ? 'a2uiDemo.views.publishing' : 'a2uiDemo.views.publish') }}
        </RcButton>
        <RcButton
          v-if="editRoute"
          variant="secondary"
          size="small"
          :disabled="busy || publishing"
          data-testid="a2ui-view-edit"
          @click="router.push(editRoute)"
        >
          {{ t('a2uiDemo.views.editDraft') }}
        </RcButton>
        <RcButton
          v-if="interacted"
          variant="secondary"
          size="small"
          :disabled="busy"
          data-testid="a2ui-view-back-to-saved"
          @click="emit('reset')"
        >
          {{ t('a2uiDemo.views.backToSaved') }}
        </RcButton>
        <RcButton
          v-if="view.prompt"
          variant="secondary"
          size="small"
          :disabled="busy"
          data-testid="a2ui-view-regenerate"
          @click="emit('regenerate')"
        >
          {{ t('a2uiDemo.views.regenerate') }}
        </RcButton>
        <RcButton
          v-if="canExport"
          variant="secondary"
          size="small"
          :disabled="busy || publishing"
          data-testid="a2ui-view-export"
          @click="exporting = true"
        >
          {{ t('a2uiDemo.exportView.button') }}
        </RcButton>
        <RcButton
          variant="secondary"
          size="small"
          :disabled="busy"
          data-testid="a2ui-view-delete"
          @click="emit('remove')"
        >
          {{ t(view.draft ? 'a2uiDemo.views.discardDraft' : 'a2uiDemo.views.delete') }}
        </RcButton>
      </div>
    </div>
    <Banner
      v-if="!interacted"
      color="info"
      :label="t('a2uiDemo.views.liveNotice', {}, true)"
    />
    <Banner
      v-if="live.failure.value"
      color="error"
      :label="live.failure.value.message"
    />
    <Banner
      v-if="session.errors.value.length"
      color="error"
      :label="session.errors.value.map((e) => `${ e.code }: ${ e.message }`).join('\n')"
    />
    <form
      class="follow-up"
      @submit.prevent="askFollowUp"
    >
      <LabeledInput
        v-model:value="followUp"
        class="follow-up-input"
        :label="t('a2uiDemo.live.followUp')"
        :placeholder="t('a2uiDemo.live.followUpPlaceholder', {}, true)"
        :disabled="busy"
        :require-dirty="false"
      />
      <RcButton
        variant="primary"
        type="submit"
        :disabled="busy || !followUp.trim()"
        data-testid="a2ui-view-ask"
      >
        {{ t('a2uiDemo.live.send') }}
      </RcButton>
    </form>
    <div
      class="surface-wrap"
      :class="{ 'is-busy': busy }"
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
      <A2uiSaveView
        v-if="interacted && !busy"
        class="save-view"
        :host="host"
        :messages="surfaceMessages"
        :namespace="view.aboutNamespace"
        :prompt="lastPrompt"
        source="demo page"
        @saved="emit('saved', $event)"
      />
      <Banner
        v-if="needsResource"
        color="info"
        :label="t('a2uiDemo.views.templateNeedsResource', { type: templateType ?? '' }, true)"
        data-testid="a2ui-view-template-needs-resource"
      />
      <Banner
        v-if="publishError"
        color="error"
        :label="t('a2uiDemo.views.publishFailed', { detail: publishError }, true)"
      />
      <A2uiChildViewFrame
        v-else
        :host="host"
      >
        <RcSection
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
      </A2uiChildViewFrame>
    </div>
    <ExportExtensionModal
      v-if="canExport"
      :show="exporting"
      :view="view"
      @close="exporting = false"
    />
  </div>
</template>

<style lang="scss" scoped>
.saved-view {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.view-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;

  h2 {
    margin: 0;
  }
}

.view-meta {
  margin: 4px 0 0;
  color: var(--muted);
}

.view-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.follow-up {
  display: flex;
  align-items: center;
  gap: 8px;

  .follow-up-input {
    flex: 1 1 auto;
  }
}

.surface-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;

  &.is-busy > :not(.busy-indicator) {
    opacity: 0.55;
    transition: opacity 0.15s ease;
  }
}

.busy-indicator {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.busy-label {
  color: var(--muted);
  font-size: 13px;
}

.busy-track {
  height: 4px;
  border-radius: 2px;
  background: var(--border);
  overflow: hidden;
  position: relative;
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
    left: -35%;
  }

  100% {
    left: 100%;
  }
}
</style>
