<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useStore } from 'vuex';
import jsyaml from 'js-yaml';
import { RcModal } from '@components/RcModal';
import { RcButton } from '@components/RcButton';
import { Banner } from '@components/Banner';
import { RcCodeMirror } from '@components/RcCodeMirror';
import { useI18n } from '@shell/composables/useI18n';
import { reviewCopy } from '../live/cluster-tools';
import type { CreatePlan } from '../live/create-plan';
import { isAppPlan, redactSecret, type AppPlan } from '../live/app-plan';
import { isExtensionCreatePlan, type ExtensionCreatePlan } from '../host/extension-create';
import type { EditableValues } from '../host/use-dashboard-a2ui-host';
import ReviewEditForm from './ReviewEditForm.vue';

const props = defineProps<{
  show: boolean;
  plan?: CreatePlan | AppPlan | ExtensionCreatePlan;
  validation?: 'pending' | 'valid' | 'invalid';
  validationError?: string;
  applying?: boolean;
  applyError?: string;
  /** The form's values the user may edit; editing builds and dry-runs the resources again. */
  editable?: EditableValues;
}>();

const emit = defineEmits<{
  confirm: [];
  close: [];
  revise: [values: EditableValues];
}>();

const { t } = useI18n(useStore());

// Edit mode: the user changes the planned values and the host plans them again, with no model call.
const editing = ref(false);

watch(() => [props.plan, props.show], () => {
  editing.value = false;
});

function revise(values: EditableValues) {
  editing.value = false;
  emit('revise', values);
}

const isApp = computed(() => isAppPlan(props.plan));

// For an app spec, the rules Dashboard applied, one line each, so the user sees why each resource exists.
const rules = computed(() => (props.plan?.ok && 'rules' in props.plan ? props.plan.rules : []).map((rule) => t(`a2uiDemo.app.rule.${ rule.key }`, rule.params, true)));

const rejection = computed(() => {
  if (!props.plan || props.plan.ok) {
    return '';
  }
  if (isExtensionCreatePlan(props.plan)) {
    return t('a2uiDemo.extension.rejected', { detail: props.plan.detail }, true);
  }

  return t(`a2uiDemo.${ isApp.value ? 'app' : 'create' }.rejected.${ props.plan.reason }`, { detail: 'detail' in props.plan ? props.plan.detail ?? '' : '' }, true);
});

const summary = computed(() => {
  if (!props.plan?.ok) {
    return '';
  }
  if (isExtensionCreatePlan(props.plan)) {
    return props.plan.summary;
  }
  if (isAppPlan(props.plan)) {
    const { spec, resources } = props.plan;

    return t('a2uiDemo.app.summary', {
      name: spec.name, namespace: spec.namespace, image: spec.image, resources: resources.map((r) => r.kind).join(', ')
    }, true);
  }
  const { spec } = props.plan;

  return t(spec.expose ? 'a2uiDemo.create.summaryExposed' : 'a2uiDemo.create.summary', {
    namespace: spec.namespace, name: spec.name, image: spec.image, replicas: spec.replicas, port: spec.containerPort ?? '—'
  }, true);
});

// Preview what Kubernetes would store (dry run); before validation, what Dashboard will send.
const previews = computed(() => {
  if (!props.plan?.ok) {
    return [];
  }

  return (props.plan.dryRun ?? props.plan.resources).map((resource) => {
    // A dry-run Secret comes back with its values base64-encoded in `data`; never show them.
    const redacted = redactSecret(resource);
    const copy = reviewCopy(redacted);

    // reviewCopy keeps workload fields only; show a Secret's type and (masked) keys instead.
    const shown = redacted.kind === 'Secret' ? {
      apiVersion: copy.apiVersion, kind: copy.kind, metadata: copy.metadata, type: redacted.type, data: redacted.data ?? redacted.stringData
    } : copy;

    // A dry run returns placeholder cluster IPs; the real Service gets different ones.
    if (copy.kind === 'Service' && copy.spec) {
      delete copy.spec.clusterIP;
      delete copy.spec.clusterIPs;
    }

    return {
      title: `${ resource.kind } ${ resource.metadata?.namespace }/${ resource.metadata?.name }`,
      yaml:  jsyaml.dump(shown),
    };
  });
});

const canCreate = computed(() => !!props.plan?.ok && props.validation === 'valid' && !props.applying && !editing.value);
</script>

<template>
  <RcModal
    :show="show"
    :title="t('a2uiDemo.create.title')"
    size="large"
    :click-to-close="false"
    data-testid="a2ui-demo-create-review"
    @close="!applying && emit('close')"
  >
    <Banner
      class="review-banner"
      color="warning"
      :label="t(isApp ? 'a2uiDemo.app.notice' : 'a2uiDemo.create.notice', {}, true)"
    />
    <Banner
      v-if="applyError"
      class="review-banner"
      color="error"
      :label="applyError"
      data-testid="a2ui-demo-create-error"
    />
    <template v-if="plan?.ok">
      <p>{{ summary }}</p>
      <ul
        v-if="rules.length"
        class="rules"
        data-testid="a2ui-demo-create-rules"
      >
        <li
          v-for="rule in rules"
          :key="rule"
        >
          {{ rule }}
        </li>
      </ul>
      <Banner
        v-if="validation"
        class="review-banner"
        :color="validation === 'invalid' ? 'error' : validation === 'valid' ? 'success' : 'info'"
        :label="validation === 'invalid' ? t('a2uiDemo.create.dryRunFailed', { detail: validationError }, true) : t(validation === 'valid' ? 'a2uiDemo.create.dryRunValid' : 'a2uiDemo.create.dryRunPending', {}, true)"
        data-testid="a2ui-demo-create-validation"
      />
      <figure
        v-for="preview in previews"
        :key="preview.title"
        class="preview"
      >
        <figcaption>{{ preview.title }}</figcaption>
        <div class="code">
          <RcCodeMirror
            :model-value="preview.yaml"
            language="yaml"
            read-only
            line-numbers
            :fold-gutter="false"
            :keymap-indicator="false"
          />
        </div>
      </figure>
    </template>
    <Banner
      v-else-if="plan"
      class="review-banner"
      color="error"
      :label="rejection"
    />
    <ReviewEditForm
      v-if="editing && editable"
      :values="editable"
      @revise="revise"
      @cancel="editing = false"
    />

    <template #actions="{ close }">
      <RcButton
        v-if="editable && !editing"
        variant="secondary"
        :disabled="applying"
        data-testid="a2ui-demo-create-edit"
        @click="editing = true"
      >
        {{ t('a2uiDemo.edit.button') }}
      </RcButton>
      <RcButton
        variant="secondary"
        :disabled="applying"
        data-testid="a2ui-demo-create-cancel"
        @click="close()"
      >
        {{ t('a2uiDemo.review.cancel') }}
      </RcButton>
      <RcButton
        variant="primary"
        :disabled="!canCreate"
        data-testid="a2ui-demo-create-apply"
        @click="emit('confirm')"
      >
        {{ t(applying ? 'a2uiDemo.create.creating' : 'a2uiDemo.create.apply') }}
      </RcButton>
    </template>
  </RcModal>
</template>

<style lang="scss" scoped>
// Banner carries its own vertical margin, which stacks with RcModal's section gap.
.review-banner {
  margin: 0;
}

.rules {
  margin: 0;
  padding-left: 20px;
}

.preview {
  margin: 0;

  figcaption {
    margin-bottom: 4px;
    color: var(--muted);
  }

  .code {
    max-height: 280px;
    overflow: auto;
  }
}
</style>
