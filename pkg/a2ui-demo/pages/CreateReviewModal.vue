<script setup lang="ts">
import { computed } from 'vue';
import { useStore } from 'vuex';
import jsyaml from 'js-yaml';
import { RcModal } from '@components/RcModal';
import { RcButton } from '@components/RcButton';
import { Banner } from '@components/Banner';
import { RcCodeMirror } from '@components/RcCodeMirror';
import { useI18n } from '@shell/composables/useI18n';
import { reviewCopy } from '../live/cluster-tools';
import type { CreatePlan } from '../live/create-plan';

const props = defineProps<{
  show: boolean;
  plan?: CreatePlan;
  validation?: 'pending' | 'valid' | 'invalid';
  validationError?: string;
  applying?: boolean;
  applyError?: string;
}>();

const emit = defineEmits<{
  confirm: [];
  close: [];
}>();

const { t } = useI18n(useStore());

const summary = computed(() => {
  if (!props.plan?.ok) {
    return '';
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
    const copy = reviewCopy(resource);

    // A dry run returns placeholder cluster IPs; the real Service gets different ones.
    if (copy.kind === 'Service' && copy.spec) {
      delete copy.spec.clusterIP;
      delete copy.spec.clusterIPs;
    }

    return {
      title: `${ resource.kind } ${ resource.metadata?.namespace }/${ resource.metadata?.name }`,
      yaml:  jsyaml.dump(copy),
    };
  });
});

const canCreate = computed(() => !!props.plan?.ok && props.validation === 'valid' && !props.applying);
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
      :label="t('a2uiDemo.create.notice', {}, true)"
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
      :label="t(`a2uiDemo.create.rejected.${ plan.reason }`, {}, true)"
    />

    <template #actions="{ close }">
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
