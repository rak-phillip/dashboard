<script setup lang="ts">
import {
  computed, onMounted, ref, shallowRef, watch
} from 'vue';
import { useRoute } from 'vue-router';
import { useStore } from 'vuex';
import { RcButton } from '@components/RcButton';
import { Banner } from '@components/Banner';
import { LabeledInput } from '@components/Form/LabeledInput';
import LabeledSelect from '@shell/components/form/LabeledSelect.vue';
import { useI18n } from '@shell/composables/useI18n';
import { A2uiHostDialogs, createClusterClient, DEMO_INGRESS_DOMAIN, useDashboardA2uiHost } from '../host';
import { checkTemplate, contextForList, contextForResource } from '../host/view-context';
import { composeLocationOf } from '../host/compose-edit';
import { WORKLOAD_TYPES } from '../live/cluster-tools';
import { useRelayConversation } from '../live/use-relay-conversation';
import TemplatePreview from './TemplatePreview.vue';
import ComponentInspector from './ComponentInspector.vue';
import ExportExtensionModal from './ExportExtensionModal.vue';
import MarkdownBlocks from '../a2ui-vue/basic/MarkdownBlocks.vue';
import { parseSimpleMarkdown } from '../a2ui-vue/basic/markdown';
import type { SavedView } from '../host/saved-views';

type Json = Record<string, any>;

// Compose: build a view for a Dashboard location instead of asking the troubleshooting chat. Choose
// where it goes, pick a sample, describe it, preview it on more than one sample, then save a draft or
// publish it with the placement already set, so it can't land where its bindings don't fit (A70).
const store = useStore();
const { t } = useI18n(store);
const client = createClusterClient(store);

const KINDS = Object.keys(WORKLOAD_TYPES);
// Where the view goes, as "<location>:<kind>": a tab or a card on every workload of a kind, a
// panel above the Workloads list, or a card on the Cluster Dashboard. A card's "Compose one" link presets it.
const LOCATIONS = [...KINDS.map((k) => `workloadTab:${ k }`), ...KINDS.map((k) => `workloadCard:${ k }`), 'workloadsPanel:Workload', 'clusterDashboard:Cluster'];
const route = useRoute();
const requested = typeof route?.query?.location === 'string' ? route.query.location : '';
const locationValue = ref(LOCATIONS.includes(requested) ? requested : 'workloadTab:Deployment');
const location = computed(() => locationValue.value.split(':')[0]);
const isClusterWide = computed(() => location.value === 'workloadsPanel' || location.value === 'clusterDashboard');
// Cluster-wide locations have no sample to bind to; the tools still need a namespace, so they read Deployments for one.
const kind = computed(() => (isClusterWide.value ? 'Deployment' : locationValue.value.split(':')[1]));
const type = computed(() => WORKLOAD_TYPES[kind.value]);

// Samples: workloads of the chosen kind the user can read, across namespaces.
const samples = shallowRef<Json[]>([]);
// Opened from a draft's Edit button: preview on the resource it was shown for, if any.
const sampleId = ref<string | undefined>(typeof route?.query?.sample === 'string' ? route.query.sample : undefined);
const preferredNamespace = ref<string>();
const sample = computed(() => samples.value.find((s) => s.id === sampleId.value));
const sampleContext = computed(() => (sample.value ? contextForResource(kind.value, sample.value) : undefined));
const previewContext = computed(() => (isClusterWide.value ? contextForList(location.value === 'clusterDashboard' ? 'cluster' : 'workload') : sampleContext.value));

async function loadSamples() {
  try {
    const listed: Json[] = (await client.get(type.value, ''))?.data ?? [];

    samples.value = listed.sort((a, b) => String(a.id).localeCompare(String(b.id))).slice(0, 200);
    if (!samples.value.some((s) => s.id === sampleId.value)) {
      sampleId.value = (samples.value.find((s) => s.metadata?.namespace === preferredNamespace.value) ?? samples.value[0])?.id;
    }
  } catch {
    samples.value = [];
  }
}

onMounted(loadSamples);
watch(kind, loadSamples);

const host = useDashboardA2uiHost({ namespace: () => sample.value?.metadata?.namespace, ingressDomain: DEMO_INGRESS_DOMAIN });
// The model's words for the last request: what it built, or why it couldn't (A78).
const reply = ref('');
const replyChanged = ref(false);
let surfaceBeforeAsk: unknown[] = [];
const {
  live, busy, status, ask, surfaceMessages
} = useRelayConversation({
  host,
  namespace: () => sample.value?.metadata?.namespace ?? '',
  context:   () => previewContext.value,
  compose:   () => ({ location: location.value, kind: location.value === 'clusterDashboard' ? 'Cluster' : location.value === 'workloadsPanel' ? 'Workload' : kind.value }),
  onEvent(event) {
    if (event.type === 'text') {
      reply.value = event.text;
    }
  },
});

watch(busy, (now) => {
  if (!now) {
    replyChanged.value = surfaceMessages.value !== surfaceBeforeAsk;
  }
});

const started = computed(() => live.turnCount.value > 0);
const description = ref('');
const title = ref('');
const revision = ref(0);
const editedMessages = shallowRef<unknown[]>();
const undoStack = shallowRef<unknown[][]>([]);
const activeMessages = computed(() => editedMessages.value ?? surfaceMessages.value);

watch(surfaceMessages, () => {
  editedMessages.value = undefined;
  undoStack.value = [];
});

watch(activeMessages, () => {
  revision.value++;
});

// Edit on a draft opens it here: its placement fixes the location, and saving updates it in place.
const requestedDraft = typeof route?.query?.draft === 'string' ? route.query.draft : '';
const editing = requestedDraft ? host.views.getDraft(requestedDraft) : undefined;
const editingLocation = editing ? composeLocationOf(editing.pins) : undefined;
const editingId = ref(editing && editingLocation ? editing.id : undefined);

// The page's heading names the draft being edited.
const emit = defineEmits<{ editing: [title: string | undefined] }>();

watch(editingId, (id) => emit('editing', id ? editing?.title : undefined), { immediate: true });
const draftMissing = !!requestedDraft && !editingId.value;

if (editing && editingLocation) {
  locationValue.value = editingLocation;
  preferredNamespace.value = editing.aboutNamespace;
  title.value = editing.title;
  editedMessages.value = [...editing.messages];
}
const refining = computed(() => started.value || !!editingId.value);

function applyInspectorEdit(next: unknown[]) {
  undoStack.value = [...undoStack.value, activeMessages.value];
  editedMessages.value = next;
}

function undoInspectorEdit() {
  if (!undoStack.value.length) {
    return;
  }
  const previous = undoStack.value[undoStack.value.length - 1];

  undoStack.value = undoStack.value.slice(0, -1);
  editedMessages.value = previous;
}

function draft() {
  const text = description.value.trim();

  if (text && !busy.value && sample.value) {
    description.value = '';
    reply.value = '';
    surfaceBeforeAsk = surfaceMessages.value;
    // The model hasn't seen a loaded draft or inspector edits, so it gets the current view to change.
    ask(editedMessages.value ? `The view now consists of these A2UI messages, edited outside this conversation; they replace anything you rendered before: ${ JSON.stringify(editedMessages.value) }\nRedraw it with createSurface, keeping everything the user doesn't ask to change. The change: ${ text }` : text);
  }
}

// A tab or card must bind to /context and never name the sample; cluster-wide views have no single resource.
const check = computed(() => {
  if (!activeMessages.value.length) {
    return undefined;
  }

  return isClusterWide.value ? { ok: true as const } : (sampleContext.value ? checkTemplate(activeMessages.value, sampleContext.value) : undefined);
});
const checkProblem = computed(() => {
  const c = check.value;

  if (!c || c.ok) {
    return '';
  }

  return c.reason === 'literal' ? t('a2uiDemo.views.templateLiteral', { found: c.found.join(', ') }, true) : t('a2uiDemo.views.templateNoContext', {}, true);
});

const titled = computed(() => {
  const components = activeMessages.value.flatMap((m) => (m as { updateComponents?: { components?: { title?: unknown }[] } })?.updateComponents?.components ?? []);

  return String(components.find((c) => typeof c.title === 'string' && c.title.trim())?.title ?? '');
});

watch(titled, (value) => {
  if (value && !title.value) {
    title.value = value;
  }
});

const saving = ref(false);
const saveError = ref<string>();
const saved = ref<SavedView>();
const exporting = ref(false);
const canSave = computed(() => !!check.value?.ok && !!title.value.trim() && !busy.value && !saving.value && !!sample.value);

function pinsFor() {
  if (location.value === 'clusterDashboard') {
    return { clusterDashboard: true };
  }
  if (location.value === 'workloadsPanel') {
    return { panel: { list: 'workload' } };
  }

  return location.value === 'workloadCard' ? { card: { type: type.value } } : { template: { type: type.value } };
}

async function save(publish: boolean) {
  if (!canSave.value || !sample.value) {
    return;
  }
  saving.value = true;
  saveError.value = undefined;
  try {
    const input = {
      namespace: sample.value.metadata.namespace, title: title.value.trim(), source: 'Compose', messages: [...activeMessages.value], pins: pinsFor()
    };
    let view;

    if (editingId.value) {
      const updated = host.views.updateDraft(editingId.value, input);

      view = publish ? await host.views.publish(updated) : updated;
      if (publish) {
        editingId.value = undefined;
      }
    } else {
      view = publish ? await host.views.save(input) : host.views.saveDraft(input);
    }

    saved.value = view;
  } catch (e) {
    saveError.value = (e as { message?: string })?.message ?? String(e);
  } finally {
    saving.value = false;
  }
}

const sampleOptions = computed(() => samples.value.map((s) => ({ label: `${ s.metadata?.namespace }/${ s.metadata?.name }`, value: s.id })));
const locationOptions = LOCATIONS.map((value) => {
  const [loc, k] = value.split(':');

  return { label: t(`a2uiDemo.compose.location.${ loc }`, { kind: k }, true), value };
});
</script>

<template>
  <div class="compose-run">
    <Banner
      v-if="!editingId && draftMissing"
      color="warning"
      :label="t('a2uiDemo.compose.draftMissing', {}, true)"
      data-testid="a2ui-compose-draft-missing"
    />
    <div class="where-and-sample">
      <section class="step">
        <h3>1. {{ t('a2uiDemo.compose.where') }}</h3>
        <LabeledSelect
          v-model:value="locationValue"
          :label="t('a2uiDemo.compose.locationLabel')"
          :options="locationOptions"
          :disabled="refining"
          data-testid="a2ui-compose-location"
        />
        <p class="note">
          {{ t(`a2uiDemo.compose.locationNote.${ location }`, { kind }, true) }}
        </p>
      </section>

      <section
        v-if="!isClusterWide"
        class="step"
      >
        <h3>2. {{ t('a2uiDemo.compose.sample') }}</h3>
        <LabeledSelect
          v-model:value="sampleId"
          :label="t('a2uiDemo.compose.sampleLabel', { kind }, true)"
          :options="sampleOptions"
          data-testid="a2ui-compose-sample"
        />
        <p class="note">
          {{ t('a2uiDemo.compose.sampleNote', {}, true) }}
        </p>
      </section>
    </div>

    <section class="step">
      <h3>{{ isClusterWide ? 2 : 3 }}. {{ t(refining ? 'a2uiDemo.compose.adjust' : 'a2uiDemo.compose.describe') }}</h3>
      <form
        class="describe"
        @submit.prevent="draft"
      >
        <LabeledInput
          v-model:value="description"
          type="multiline"
          :label="t(refining ? 'a2uiDemo.compose.adjustLabel' : 'a2uiDemo.compose.describeLabel')"
          :placeholder="t(refining ? 'a2uiDemo.compose.adjustPlaceholder' : `a2uiDemo.compose.describePlaceholder.${ location }`, { kind }, true)"
          :disabled="busy"
          :require-dirty="false"
          data-testid="a2ui-compose-describe"
        />
        <RcButton
          variant="primary"
          type="submit"
          :disabled="busy || !description.trim() || !sample"
          data-testid="a2ui-compose-draft"
        >
          {{ t(refining ? 'a2uiDemo.compose.adjustButton' : 'a2uiDemo.compose.draftButton') }}
        </RcButton>
      </form>
      <p
        class="note"
        aria-live="polite"
      >
        {{ status }}
      </p>
      <Banner
        v-if="live.failure.value"
        color="error"
        :label="live.failure.value.message"
      />
      <Banner
        v-else-if="reply && !busy"
        :color="replyChanged ? 'info' : 'warning'"
        data-testid="a2ui-compose-reply"
      >
        <div class="reply">
          <p>{{ t(replyChanged ? 'a2uiDemo.compose.replyChanged' : 'a2uiDemo.compose.replyUnchanged', {}, true) }}</p>
          <MarkdownBlocks :blocks="parseSimpleMarkdown(reply)" />
        </div>
      </Banner>
    </section>

    <section
      v-if="activeMessages.length && previewContext"
      class="step"
    >
      <h3>{{ isClusterWide ? 3 : 4 }}. {{ location === 'clusterDashboard' ? t('a2uiDemo.compose.previewClusterDashboard') : location === 'workloadsPanel' ? t('a2uiDemo.compose.previewPanel') : t('a2uiDemo.compose.preview', { name: sample?.metadata?.name }, true) }}</h3>
      <Banner
        v-if="checkProblem"
        color="warning"
        :label="checkProblem"
      />
      <div
        :class="{ 'card-preview': location === 'workloadCard', 'panel-preview': isClusterWide }"
        :data-testid="location === 'workloadCard' ? 'a2ui-compose-card-frame' : undefined"
      >
        <div
          v-if="location === 'workloadCard'"
          class="card-preview-title"
        >
          {{ t('a2uiDemo.card.title') }}
        </div>
        <TemplatePreview
          :key="`${ sampleId }:${ revision }`"
          :messages="activeMessages"
          :context="previewContext"
          :host="host"
        />
      </div>
      <ComponentInspector
        :messages="activeMessages"
        :catalogs="host.catalogs"
        :can-undo="undoStack.length > 0"
        :scope="{ kind: isClusterWide ? undefined : kind, clusterWide: isClusterWide }"
        @update="applyInspectorEdit"
        @undo="undoInspectorEdit"
      />
    </section>

    <section
      v-if="activeMessages.length"
      class="step"
    >
      <h3>{{ isClusterWide ? 4 : 5 }}. {{ t('a2uiDemo.compose.save') }}</h3>
      <LabeledInput
        v-model:value="title"
        :label="t('a2uiDemo.views.name')"
        :require-dirty="false"
        data-testid="a2ui-compose-title"
      />
      <div class="buttons">
        <RcButton
          variant="primary"
          :disabled="!canSave"
          data-testid="a2ui-compose-save-draft"
          @click="save(false)"
        >
          {{ t('a2uiDemo.views.saveDraft') }}
        </RcButton>
        <RcButton
          variant="secondary"
          :disabled="!canSave"
          data-testid="a2ui-compose-publish"
          @click="save(true)"
        >
          {{ t('a2uiDemo.views.publishNow') }}
        </RcButton>
      </div>
      <p
        v-if="saved"
        class="note"
        role="status"
      >
        {{ t(`a2uiDemo.compose.${ saved.draft ? 'savedDraft' : 'published' }.${ location }`, { title: saved.title, kind }, true) }}
        <RcButton
          variant="link"
          size="small"
          data-testid="a2ui-compose-export"
          @click="exporting = true"
        >
          {{ t('a2uiDemo.exportView.button') }}
        </RcButton>
      </p>
      <ExportExtensionModal
        v-if="saved"
        :show="exporting"
        :view="saved"
        @close="exporting = false"
      />
      <Banner
        v-if="saveError"
        color="error"
        :label="t('a2uiDemo.views.saveFailed', { detail: saveError }, true)"
      />
    </section>

    <A2uiHostDialogs :host="host" />
  </div>
</template>

<style lang="scss" scoped>
.where-and-sample {
  display: flex;
  flex-wrap: wrap;
  gap: 24px;

  // Side by side when there's room; a cluster-wide location has no sample, so Where takes the row.
  > .step {
    flex: 1 1 320px;
    min-width: 0;
  }
}

.reply {
  display: flex;
  flex-direction: column;
  gap: 4px;

  p {
    margin: 0;
  }
}

.compose-run {
  display: flex;
  flex-direction: column;
  gap: 24px;
  max-width: 1100px;
}

.step {
  display: flex;
  flex-direction: column;
  gap: 8px;

  h3 {
    margin: 0;
  }
}

.note {
  margin: 0;
  color: var(--muted);
}

.describe {
  display: flex;
  flex-direction: column;
  gap: 8px;
  align-items: flex-start;

  :first-child {
    align-self: stretch;
  }
}

.buttons {
  display: flex;
  gap: 8px;
}

.card-preview {
  max-width: 360px;
  padding: 16px;
  border: 1px solid var(--border);
  border-radius: var(--border-radius);
  background: var(--body-bg);
}

.card-preview-title {
  font-size: 16px;
  font-weight: 600;
  margin-bottom: 12px;
}

.panel-preview {
  padding: 16px;
  border: 1px solid var(--border);
  border-radius: var(--border-radius);
  background: var(--body-bg);
}
</style>
