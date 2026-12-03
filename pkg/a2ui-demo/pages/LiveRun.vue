<script setup lang="ts">
import {
  computed, nextTick, onMounted, ref, shallowRef
} from 'vue';
import { useStore } from 'vuex';
import { RcButton } from '@components/RcButton';
import { Banner } from '@components/Banner';
import { LabeledInput } from '@components/Form/LabeledInput';
import { RcSection } from '@components/RcSection';
import { useI18n } from '@shell/composables/useI18n';
import { A2uiSurface, useA2uiSession } from '../a2ui-vue';
import { createClusterTools } from '../live/cluster-tools';
import { useLiveDiagnosis, type LiveEvent } from '../live/use-live-diagnosis';
import { applyRenderBatch } from '../live/render-batch';
import {
  A2uiChildViewFrame, A2uiHostDialogs, A2uiRolloutCard, A2uiSaveView, createClusterClient, DEMO_INGRESS_DOMAIN, useDashboardA2uiHost
} from '../host';
import EventLog from './EventLog.vue';
import type { LogEntry } from './types';
import { describeForModel } from '../host/extensions';
import NamespaceSelect from './NamespaceSelect.vue';

const RELAY_URL = '/a2ui-relay/diagnose/step';

const props = defineProps<{
  /** Asked as soon as the page opens, for example a saved view's prompt ("Regenerate"). */
  askFirst?: { namespace: string; prompt: string };
}>();

const emit = defineEmits<{ reset: [] }>();

const store = useStore();
const { t } = useI18n(store);

const namespace = ref('a2ui-demo');
const question = ref(t('a2uiDemo.live.defaultQuestion', {}, true));
const log = ref<LogEntry[]>([]);
const activeAction = ref<string>();
const surfaces = ref<HTMLElement>();

// Catalogs, live status and the write gate (review_change, review_create) are shared with Liz.
const host = useDashboardA2uiHost({
  namespace:     () => namespace.value,
  onLog:         (entry) => log.value.push(entry),
  ingressDomain: DEMO_INGRESS_DOMAIN,
});

// The relay's read-only tools run here, redacted and limited to the page's namespace.
const client = createClusterClient(store);
const tools = computed(() => createClusterTools(client.get, namespace.value, client.logs, client.nodeStats));

// The messages behind the current surface, for Save view: everything rendered without errors
// since the last createSurface, which redraws the surface from scratch.
const surfaceMessages = shallowRef<unknown[]>([]);
// The question that produced the surface; a saved view keeps it for Regenerate.
const askedPrompt = ref<string>();

function render(messages: unknown[]) {
  const errors = applyRenderBatch(session, messages);

  if (!errors.length) {
    const redraws = messages.some((m) => !!(m as { createSurface?: unknown })?.createSurface);

    surfaceMessages.value = redraws ? [...messages] : [...surfaceMessages.value, ...messages];
  }

  return errors;
}

const session = useA2uiSession({
  catalogs: host.catalogs,
  onAction(action) {
    if (host.onAction(action)) {
      return;
    }

    const ctx = (action.context ?? {}) as Record<string, unknown>;
    const targetName = typeof ctx.name === 'string' && ctx.name ? ctx.name : undefined;
    const targetNamespace = typeof ctx.namespace === 'string' && /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/.test(ctx.namespace) ? ctx.namespace : undefined;

    if (targetNamespace && targetNamespace !== namespace.value) {
      namespace.value = targetNamespace;
    }

    activeAction.value = action.name === 'show_overview' ? t('a2uiDemo.live.loadingOverview', {}, true) : targetName ? t('a2uiDemo.live.investigatingTarget', { name: targetName }, true) : t('a2uiDemo.live.runningAction', { action: action.name }, true);
    log.value.push({
      kind: 'out', summary: action.name, details: [JSON.stringify(ctx, null, 2)]
    });
    host.rollout.stop();
    host.child.close();
    live.sendAction({
      name:    action.name,
      context: ctx,
    }).finally(() => {
      activeAction.value = undefined;
    });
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
  extensions:   describeForModel,
  relayUrl:     RELAY_URL,
  namespace:    () => namespace.value,
  capabilities: session.processor.getClientCapabilities({ version: '1.0', includeInlineCatalogs: true }),
  runTool:      (name, input) => tools.value.run(name, input),
  render,
  onEvent:      record,
});

const busy = computed(() => live.state.value === 'thinking' || live.state.value === 'tools');
const started = computed(() => live.turnCount.value > 0);
const starterPrompts = computed(() => [
  t('a2uiDemo.live.prompts.triage', {}, true),
  t('a2uiDemo.live.prompts.clusterUnhealthy', {}, true),
  t('a2uiDemo.live.prompts.checkout', {}, true),
  t('a2uiDemo.live.prompts.inventory', {}, true),
]);

const status = computed(() => {
  if (host.rollout.state.value !== 'idle' && host.rolloutText.value) {
    return host.rolloutText.value;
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
  askedPrompt.value = prompt;
  host.child.close();
  const asking = live.ask(prompt);

  await nextTick();
  surfaces.value?.focus();
  await asking;
}

onMounted(() => {
  if (props.askFirst) {
    namespace.value = props.askFirst.namespace;
    ask(props.askFirst.prompt);
  }
});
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
      <NamespaceSelect
        v-model:value="namespace"
        class="namespace"
        :label="t('a2uiDemo.live.namespace')"
        :mode="started ? 'view' : 'edit'"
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
        <A2uiRolloutCard :host="host" />
        <div :class="{ 'diagnosis-snapshot': host.hasWritten.value && host.rollout.state.value !== 'idle' }">
          <p
            v-if="host.hasWritten.value && host.rollout.state.value !== 'idle'"
            class="snapshot-label"
          >
            {{ t(host.isCreate.value ? 'a2uiDemo.live.preCreateSnapshot' : 'a2uiDemo.live.preFixSnapshot') }}
          </p>
          <A2uiSaveView
            v-if="session.surfaces.value.length && !busy"
            class="save-view"
            :host="host"
            :messages="surfaceMessages"
            :namespace="namespace"
            :prompt="askedPrompt"
            source="demo page"
          />
          <!-- The page background, so agent Sections and Cards alternate from it (RcSection's own rule). -->
          <A2uiChildViewFrame :host="host">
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
          </A2uiChildViewFrame>
        </div>
      </div>
      <EventLog :entries="log" />
    </div>

    <A2uiHostDialogs :host="host" />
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

.save-view {
  margin-bottom: 8px;
}

.rollout-card {
  margin-bottom: 16px;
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

</style>
