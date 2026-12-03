<script setup lang="ts">
import {
  computed, onMounted, ref, shallowRef, watch
} from 'vue';
import { useStore } from 'vuex';
import { RcButton } from '@components/RcButton';
import { RcSection } from '@components/RcSection';
import { Banner } from '@components/Banner';
import { LabeledInput } from '@components/Form/LabeledInput';
import { useI18n } from '@shell/composables/useI18n';
import { A2uiSurface } from '../a2ui-vue';
import {
  A2uiChildViewFrame, A2uiHostDialogs, A2uiRolloutCard, A2uiSaveView, checkTemplate, contextForResource, DEMO_INGRESS_DOMAIN, useDashboardA2uiHost
} from '../host';
import { WORKLOAD_TYPES } from '../live/cluster-tools';
import { useRelayConversation } from '../live/use-relay-conversation';
import { savedViewsVersion, type SavedView } from '../host/saved-views';
import Tabbed from '@shell/components/Tabbed/index.vue';
import Tab from '@shell/components/Tabbed/Tab.vue';
import PinnedView from './PinnedView.vue';

// An "Investigate" tab on workload detail pages: the agent's diagnosis renders where the user
// already is. Opening the tab calls nothing; the model runs only when the user presses Diagnose.
const props = defineProps<{
  resource: { type?: string; metadata?: { name?: string; namespace?: string }; spec?: { selector?: { matchLabels?: Record<string, string> } } };
}>();

const { t } = useI18n(useStore());

const namespace = computed(() => props.resource?.metadata?.namespace ?? '');
const name = computed(() => props.resource?.metadata?.name ?? '');
const kind = computed(() => Object.keys(WORKLOAD_TYPES).find((k) => WORKLOAD_TYPES[k] === props.resource?.type) ?? 'Deployment');

const host = useDashboardA2uiHost({ namespace: () => namespace.value, ingressDomain: DEMO_INGRESS_DOMAIN });
const {
  session, live, busy, status, ask, surfaceMessages, askedPrompt
} = useRelayConversation({
  host, namespace: () => namespace.value, context: () => context.value
});

const started = computed(() => live.turnCount.value > 0);

// Views pinned to this resource, drawn before anything is asked.
const pinned = shallowRef<SavedView[]>([]);
// Templates for this kind, drawn with this resource as their context.
const templates = shallowRef<SavedView[]>([]);
// Views pinned to this resource first, then templates for its kind.
const views = computed(() => [...pinned.value, ...templates.value]);
const tabsKey = computed(() => views.value.map((v) => v.id).join(','));
const context = computed(() => contextForResource(kind.value, props.resource));
// Whether the current surface could be saved as a template for every resource of this kind.
const templateCheck = computed(() => checkTemplate(surfaceMessages.value, context.value));
const resourceRef = computed(() => (props.resource?.type && name.value ? {
  kind: kind.value, type: props.resource.type, name: name.value
} : undefined));

async function loadViews() {
  if (resourceRef.value && namespace.value) {
    try {
      const [forThis, forKind] = await Promise.all([
        host.views.listPinnedTo(namespace.value, resourceRef.value),
        host.views.listTemplatesFor(resourceRef.value.type),
      ]);

      pinned.value = forThis;
      templates.value = forKind;
    } catch {
      // Pinned views are a convenience; the tab still diagnoses without them.
    }
  }
}

onMounted(loadViews);
// A view saved, published or discarded on this page shows up, or goes, without a reload.
watch(savedViewsVersion, loadViews);
const followUp = ref('');

function diagnose() {
  ask(t('a2uiDemo.investigate.prompt', {
    kind: kind.value, name: name.value, namespace: namespace.value
  }, true));
}

// Asks the model to redraw the current view so it works for any resource of this kind.
function makeTemplate() {
  ask(t('a2uiDemo.investigate.templatePrompt', { kind: kind.value }, true));
}

function askFollowUp() {
  const prompt = followUp.value.trim();

  if (prompt && !busy.value) {
    followUp.value = '';
    ask(prompt);
  }
}
</script>

<template>
  <div
    class="investigate-tab"
    data-testid="a2ui-investigate-tab"
  >
    <!-- One side tab per view, so several views don't run together. -->
    <div
      v-if="views.length"
      class="pinned"
    >
      <h3>{{ t('a2uiDemo.investigate.views', { kind, name }, true) }}</h3>
      <Tabbed
        :key="tabsKey"
        class="views-tabs"
        :side-tabs="true"
        :use-hash="false"
        :show-extension-tabs="false"
        :default-tab="views[0].id"
      >
        <Tab
          v-for="(view, index) in views"
          :key="view.id"
          :name="view.id"
          :label="view.draft ? t('a2uiDemo.views.draftTab', { title: view.title }, true) : view.title"
          :weight="views.length - index"
          :show-header="false"
        >
          <!-- Pinned here or a template for every kind: either way it's about this resource. -->
          <PinnedView
            :view="view"
            :host="host"
            :context="context"
          />
        </Tab>
      </Tabbed>
    </div>
    <template v-if="!started">
      <p>{{ t('a2uiDemo.investigate.intro', { kind }, true) }}</p>
      <p class="notice">
        {{ t('a2uiDemo.investigate.notice', { namespace }, true) }}
      </p>
      <RcButton
        variant="primary"
        :disabled="busy || !name || !namespace"
        data-testid="a2ui-investigate-diagnose"
        @click="diagnose"
      >
        {{ t('a2uiDemo.investigate.diagnose') }}
      </RcButton>
    </template>
    <!-- Asking anything is always possible; Diagnose is only the most common first question. -->
    <form
      class="follow-up"
      data-testid="a2ui-investigate-ask"
      @submit.prevent="askFollowUp"
    >
      <LabeledInput
        v-model:value="followUp"
        class="follow-up-input"
        :label="started ? t('a2uiDemo.live.followUp') : t('a2uiDemo.investigate.ask', { kind }, true)"
        :placeholder="started ? t('a2uiDemo.live.followUpPlaceholder', {}, true) : t('a2uiDemo.investigate.askPlaceholder', { name }, true)"
        :disabled="busy"
        :require-dirty="false"
      />
      <RcButton
        variant="primary"
        type="submit"
        :disabled="busy || !followUp.trim()"
      >
        {{ t('a2uiDemo.live.send') }}
      </RcButton>
    </form>
    <p
      class="status"
      aria-live="polite"
      data-testid="a2ui-investigate-status"
    >
      {{ status }}
    </p>
    <Banner
      v-if="live.failure.value"
      color="error"
      :label="live.failure.value.message"
    />
    <A2uiRolloutCard :host="host" />
    <div
      v-if="session.surfaces.value.length"
      class="surfaces"
      :class="{ 'is-busy': busy }"
      :aria-busy="busy"
      :inert="busy || undefined"
    >
      <div
        v-if="!busy"
        class="surface-actions"
      >
        <A2uiSaveView
          :host="host"
          :messages="surfaceMessages"
          :namespace="namespace"
          :prompt="askedPrompt"
          source="Investigate tab"
          :resource="resourceRef"
          :template="resourceRef ? { kind, type: resourceRef.type, check: templateCheck } : undefined"
        />
        <RcButton
          variant="secondary"
          size="small"
          data-testid="a2ui-investigate-make-template"
          @click="makeTemplate"
        >
          {{ t('a2uiDemo.investigate.makeTemplate', { kind }, true) }}
        </RcButton>
      </div>
      <A2uiChildViewFrame :host="host">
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
    <A2uiHostDialogs :host="host" />
  </div>
</template>

<style lang="scss" scoped>
.investigate-tab {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;

  > .pinned,
  > .surfaces,
  > .follow-up,
  > .rollout-card {
    align-self: stretch;
  }
}

.surface-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.pinned {
  display: flex;
  flex-direction: column;
  gap: 12px;

  h3 {
    margin: 0;
  }
}

.notice,
.status {
  margin: 0;
  color: var(--muted);
}

.follow-up {
  display: flex;
  align-items: center;
  gap: 8px;

  .follow-up-input {
    flex: 1 1 auto;
  }
}

.surfaces {
  display: flex;
  flex-direction: column;
  gap: 8px;

  &.is-busy > * {
    opacity: 0.45;
  }
}
</style>
