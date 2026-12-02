<script setup lang="ts">
import {
  computed, onMounted, ref, shallowRef, watch
} from 'vue';
import { useStore } from 'vuex';
import { RcButton } from '@components/RcButton';
import { Banner } from '@components/Banner';
import { LabeledInput } from '@components/Form/LabeledInput';
import LabeledSelect from '@shell/components/form/LabeledSelect.vue';
import { useI18n } from '@shell/composables/useI18n';
import { A2uiHostDialogs, createClusterClient, DEMO_INGRESS_DOMAIN, useDashboardA2uiHost } from '../host';
import { checkTemplate, contextForResource } from '../host/view-context';
import { WORKLOAD_TYPES } from '../live/cluster-tools';
import { useRelayConversation } from '../live/use-relay-conversation';
import TemplatePreview from './TemplatePreview.vue';

type Json = Record<string, any>;

// Compose: build a view for a Dashboard location instead of asking the troubleshooting chat. Choose
// where it goes, pick a sample, describe it, preview it on more than one sample, then save a draft or
// publish it with the placement already set, so it can't land where its bindings don't fit (A70).
const store = useStore();
const { t } = useI18n(store);
const client = createClusterClient(store);

const KINDS = Object.keys(WORKLOAD_TYPES);
const kind = ref('Deployment');
const type = computed(() => WORKLOAD_TYPES[kind.value]);

// Samples: workloads of the chosen kind the user can read, across namespaces.
const samples = shallowRef<Json[]>([]);
const sampleId = ref<string>();
const sample = computed(() => samples.value.find((s) => s.id === sampleId.value));
const sampleContext = computed(() => (sample.value ? contextForResource(kind.value, sample.value) : undefined));

async function loadSamples() {
  try {
    const listed: Json[] = (await client.get(type.value, ''))?.data ?? [];

    samples.value = listed.sort((a, b) => String(a.id).localeCompare(String(b.id))).slice(0, 200);
    if (!samples.value.some((s) => s.id === sampleId.value)) {
      sampleId.value = samples.value[0]?.id;
    }
  } catch {
    samples.value = [];
  }
}

onMounted(loadSamples);
watch(kind, loadSamples);

const host = useDashboardA2uiHost({ namespace: () => sample.value?.metadata?.namespace, ingressDomain: DEMO_INGRESS_DOMAIN });
const {
  live, busy, status, ask, surfaceMessages
} = useRelayConversation({
  host,
  namespace: () => sample.value?.metadata?.namespace ?? '',
  context:   () => sampleContext.value,
  compose:   () => ({ location: 'workloadTab', kind: kind.value }),
});

const started = computed(() => live.turnCount.value > 0);
const description = ref('');
const revision = ref(0);

watch(surfaceMessages, () => {
  revision.value++;
});

function draft() {
  const text = description.value.trim();

  if (text && !busy.value && sample.value) {
    description.value = '';
    ask(text);
  }
}

const check = computed(() => (sampleContext.value && surfaceMessages.value.length ? checkTemplate(surfaceMessages.value, sampleContext.value) : undefined));
const checkProblem = computed(() => {
  const c = check.value;

  if (!c || c.ok) {
    return '';
  }

  return c.reason === 'literal' ? t('a2uiDemo.views.templateLiteral', { found: c.found.join(', ') }, true) : t('a2uiDemo.views.templateNoContext', {}, true);
});

const titled = computed(() => {
  const components = surfaceMessages.value.flatMap((m) => (m as { updateComponents?: { components?: { title?: unknown }[] } })?.updateComponents?.components ?? []);

  return String(components.find((c) => typeof c.title === 'string' && c.title.trim())?.title ?? '');
});
const title = ref('');

watch(titled, (value) => {
  if (value && !title.value) {
    title.value = value;
  }
});

const saving = ref(false);
const saveError = ref<string>();
const saved = ref<{ title: string; draft: boolean }>();
const canSave = computed(() => !!check.value?.ok && !!title.value.trim() && !busy.value && !saving.value && !!sample.value);

async function save(publish: boolean) {
  if (!canSave.value || !sample.value) {
    return;
  }
  saving.value = true;
  saveError.value = undefined;
  try {
    const input = {
      namespace: sample.value.metadata.namespace, title: title.value.trim(), source: 'Compose', messages: [...surfaceMessages.value], pins: { template: { type: type.value } }
    };
    const view = publish ? await host.views.save(input) : host.views.saveDraft(input);

    saved.value = { title: view.title, draft: !!view.draft };
  } catch (e) {
    saveError.value = (e as { message?: string })?.message ?? String(e);
  } finally {
    saving.value = false;
  }
}

const sampleOptions = computed(() => samples.value.map((s) => ({ label: `${ s.metadata?.namespace }/${ s.metadata?.name }`, value: s.id })));
const kindOptions = KINDS.map((k) => ({ label: t('a2uiDemo.compose.locationTab', { kind: k }, true), value: k }));
</script>

<template>
  <div class="compose-run">
    <section class="step">
      <h3>{{ t('a2uiDemo.compose.where') }}</h3>
      <LabeledSelect
        v-model:value="kind"
        :label="t('a2uiDemo.compose.location')"
        :options="kindOptions"
        :disabled="started"
        data-testid="a2ui-compose-location"
      />
      <p class="note">
        {{ t('a2uiDemo.compose.locationNote', { kind }, true) }}
      </p>
    </section>

    <section class="step">
      <h3>{{ t('a2uiDemo.compose.sample') }}</h3>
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

    <section class="step">
      <h3>{{ t(started ? 'a2uiDemo.compose.adjust' : 'a2uiDemo.compose.describe') }}</h3>
      <form
        class="describe"
        @submit.prevent="draft"
      >
        <LabeledInput
          v-model:value="description"
          type="multiline"
          :label="t(started ? 'a2uiDemo.compose.adjustLabel' : 'a2uiDemo.compose.describeLabel')"
          :placeholder="t(started ? 'a2uiDemo.compose.adjustPlaceholder' : 'a2uiDemo.compose.describePlaceholder', { kind }, true)"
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
          {{ t(started ? 'a2uiDemo.compose.adjustButton' : 'a2uiDemo.compose.draftButton') }}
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
    </section>

    <section
      v-if="surfaceMessages.length && sampleContext"
      class="step"
    >
      <h3>{{ t('a2uiDemo.compose.preview', { name: sample?.metadata?.name }, true) }}</h3>
      <Banner
        v-if="checkProblem"
        color="warning"
        :label="checkProblem"
      />
      <TemplatePreview
        :key="`${ sampleId }:${ revision }`"
        :messages="surfaceMessages"
        :context="sampleContext"
        :host="host"
      />
    </section>

    <section
      v-if="surfaceMessages.length"
      class="step"
    >
      <h3>{{ t('a2uiDemo.compose.save') }}</h3>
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
        {{ t(saved.draft ? 'a2uiDemo.compose.savedDraft' : 'a2uiDemo.compose.published', { title: saved.title, kind }, true) }}
      </p>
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
</style>
