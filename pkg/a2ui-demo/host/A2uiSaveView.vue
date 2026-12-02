<script setup lang="ts">
import { computed, ref } from 'vue';
import { useStore } from 'vuex';
import { RcButton } from '@components/RcButton';
import { RcModal } from '@components/RcModal';
import { Banner } from '@components/Banner';
import { LabeledInput } from '@components/Form/LabeledInput';
import { Checkbox } from '@components/Form/Checkbox';
import { useI18n } from '@shell/composables/useI18n';
import type { DashboardA2uiHost } from './use-dashboard-a2ui-host';
import { CLUSTER_VIEWS_NAMESPACE, type SavedView } from './saved-views';
import type { TemplateCheck } from './view-context';
import { refreshSavedViewsNav } from './nav-views';

// Keeps the surface drawn by `messages` as a saved view in `namespace`.
const props = defineProps<{
  host: DashboardA2uiHost;
  messages: readonly unknown[];
  namespace?: string;
  prompt?: string;
  source: string;
  /** The resource the view is about, when the host knows it (the Investigate tab); offers pinning to it. */
  resource?: { kind: string; type: string; name: string };
  /** Offers saving as a template for every resource of this kind, when the surface passes the check. */
  template?: { kind: string; type: string; check: TemplateCheck };
}>();

const emit = defineEmits<{ saved: [view: SavedView] }>();

const store = useStore();
const { t } = useI18n(store);
const open = ref(false);
const title = ref('');
const saving = ref(false);
const error = ref<string>();
const saved = ref<string>();
const savedAsDraft = ref(false);
const pinClusterDashboard = ref(false);
const pinResource = ref(false);
const asTemplate = ref(false);

// Pinned to the cluster dashboard, a view is stored where everyone with access can read it.
const storedIn = computed(() => (pinClusterDashboard.value || asTemplate.value ? CLUSTER_VIEWS_NAMESPACE : props.namespace));

// Why the surface can't be a template yet, or nothing when it can.
const templateProblem = computed(() => {
  const check = props.template?.check;

  if (!check || check.ok) {
    return '';
  }

  return check.reason === 'literal' ? t('a2uiDemo.views.templateLiteral', { found: check.found.join(', ') }, true) : t('a2uiDemo.views.templateNoContext', {}, true);
});

// The first titled component (usually a Section) names the view; otherwise the prompt does.
const suggestedTitle = computed(() => {
  const components = props.messages.flatMap((m) => (m as { updateComponents?: { components?: { title?: unknown }[] } })?.updateComponents?.components ?? []);
  const titled = components.find((c) => typeof c.title === 'string' && c.title.trim());

  return String(titled?.title ?? props.prompt ?? '').slice(0, 80);
});

function start() {
  title.value = suggestedTitle.value;
  error.value = undefined;
  pinClusterDashboard.value = false;
  pinResource.value = false;
  // A surface that binds to /context only makes sense as a template; saved any other way it renders
  // with empty bindings (gap log A70).
  asTemplate.value = !!props.template && !templateProblem.value;
  open.value = true;
}

// Private first: a draft is kept in this browser until its author publishes it.
async function save(publish = false) {
  if (!props.namespace || !title.value.trim() || saving.value) {
    return;
  }
  saving.value = true;
  error.value = undefined;
  try {
    const input = {
      namespace: props.namespace,
      title:     title.value.trim(),
      prompt:    props.prompt,
      source:    props.source,
      messages:  [...props.messages],
      pins:      {
        clusterDashboard: pinClusterDashboard.value || undefined,
        resource:         pinResource.value && props.resource ? { type: props.resource.type, name: props.resource.name } : undefined,
        template:         asTemplate.value && props.template ? { type: props.template.type } : undefined,
      },
    };
    const view = publish ? await props.host.views.save(input) : props.host.views.saveDraft(input);

    saved.value = view.title;
    savedAsDraft.value = !!view.draft;
    open.value = false;
    emit('saved', view);
    if (!view.draft) {
      refreshSavedViewsNav(store, props.host.views, view.namespace);
    }
  } catch (e) {
    error.value = (e as { message?: string })?.message ?? String(e);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="save-view">
    <RcButton
      variant="secondary"
      size="small"
      :disabled="!namespace || !messages.length"
      data-testid="a2ui-save-view"
      @click="start"
    >
      {{ t('a2uiDemo.views.save') }}
    </RcButton>
    <span
      v-if="saved"
      class="saved"
      role="status"
    >{{ savedAsDraft ? t('a2uiDemo.views.savedDraft', { title: saved }, true) : t('a2uiDemo.views.saved', { title: saved, namespace: storedIn }, true) }}</span>
    <RcModal
      :show="open"
      :title="t('a2uiDemo.views.saveTitle')"
      :click-to-close="!saving"
      @close="!saving && (open = false)"
    >
      <p>{{ t('a2uiDemo.views.saveNotice', { namespace: storedIn }, true) }}</p>
      <LabeledInput
        v-model:value="title"
        :label="t('a2uiDemo.views.name')"
        :require-dirty="false"
        mode="edit"
      />
      <fieldset class="pins">
        <legend>{{ t('a2uiDemo.views.pinLegend') }}</legend>
        <Checkbox
          v-model:value="pinClusterDashboard"
          :label="t('a2uiDemo.views.pinClusterDashboard', { namespace: CLUSTER_VIEWS_NAMESPACE }, true)"
          :disabled="pinResource || asTemplate"
          data-testid="a2ui-save-view-pin-cluster"
        />
        <Checkbox
          v-if="resource"
          v-model:value="pinResource"
          :label="t('a2uiDemo.views.pinResource', { kind: resource.kind, name: resource.name }, true)"
          :disabled="pinClusterDashboard || asTemplate"
          data-testid="a2ui-save-view-pin-resource"
        />
        <Checkbox
          v-if="template"
          v-model:value="asTemplate"
          :label="t('a2uiDemo.views.asTemplate', { kind: template.kind }, true)"
          :disabled="pinClusterDashboard || pinResource || !!templateProblem"
          data-testid="a2ui-save-view-template"
        />
        <p
          v-if="template && templateProblem"
          class="template-problem"
        >
          {{ templateProblem }}
        </p>
      </fieldset>
      <Banner
        v-if="error"
        color="error"
        :label="t('a2uiDemo.views.saveFailed', { detail: error }, true)"
      />
      <template #actions="{ close }">
        <RcButton
          variant="secondary"
          :disabled="saving"
          @click="close()"
        >
          {{ t('a2uiDemo.review.cancel') }}
        </RcButton>
        <RcButton
          variant="secondary"
          :disabled="saving || !title.trim()"
          data-testid="a2ui-save-view-publish"
          @click="save(true)"
        >
          {{ t('a2uiDemo.views.publishNow') }}
        </RcButton>
        <RcButton
          variant="primary"
          :disabled="saving || !title.trim()"
          data-testid="a2ui-save-view-confirm"
          @click="save()"
        >
          {{ t('a2uiDemo.views.saveDraft') }}
        </RcButton>
      </template>
    </RcModal>
  </div>
</template>

<style lang="scss" scoped>
.save-view {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.saved {
  color: var(--muted);
}

.template-problem {
  margin: 0;
  color: var(--muted);
}

.pins {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  border: 0;

  legend {
    margin-bottom: 4px;
    font-weight: 600;
  }
}
</style>
