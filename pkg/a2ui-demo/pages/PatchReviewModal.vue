<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useStore } from 'vuex';
import jsyaml from 'js-yaml';
import { RcModal } from '@components/RcModal';
import { RcButton } from '@components/RcButton';
import { Banner } from '@components/Banner';
import FileDiff from '@shell/components/FileDiff.vue';
import { useI18n } from '@shell/composables/useI18n';
import type { ReadinessPatchPlan } from '../replay/readiness-patch';
import type { ChangePlan } from '../live/change-plan';
import type { EditableValues } from '../host/use-dashboard-a2ui-host';
import ReviewEditForm from './ReviewEditForm.vue';

const props = defineProps<{
  show: boolean;
  plan?: ReadinessPatchPlan | ChangePlan;
  /** Computed from the live object; confirming sends a real JSON Patch to the cluster. */
  live?: boolean;
  /** Live only: whether Kubernetes accepted the guarded patch in a server-side dry run. */
  validation?: 'pending' | 'valid' | 'invalid';
  validationError?: string;
  applying?: boolean;
  applyError?: string;
  /** Values the user may edit; editing plans the change again. Omitted in replay mode. */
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

const diff = computed(() => {
  if (!props.plan?.ok || !props.plan.after) {
    return undefined;
  }

  return { orig: jsyaml.dump(props.plan.before), neu: jsyaml.dump(props.plan.after) };
});

const summary = computed(() => {
  const plan = props.plan;

  if (!plan?.ok) {
    return '';
  }

  const args = {
    kind: plan.target.kind, namespace: plan.target.namespace, name: plan.target.name, container: plan.target.container, port: 'port' in plan.target ? plan.target.port : undefined, volume: 'volume' in plan.target ? plan.target.volume : undefined, resource: 'resource' in plan.target ? plan.target.resource : undefined, from: plan.from, to: plan.to
  };

  if ('summary' in plan && plan.summary) {
    return plan.summary;
  }

  return 'change' in plan ? t(`a2uiDemo.review.change.${ plan.change }`, args, true) : t('a2uiDemo.review.summary', args, true);
});

const operations = computed(() => (props.plan?.ok ? [...('guards' in props.plan ? props.plan.guards : []), ...props.plan.operations] : []));

// In live mode nothing can be applied until Kubernetes has validated the exact patch.
const canApply = computed(() => !!props.plan?.ok && !props.applying && !editing.value && (!props.live || props.validation === 'valid'));
</script>

<template>
  <RcModal
    :show="show"
    :title="t('a2uiDemo.review.title')"
    size="large"
    :click-to-close="false"
    data-testid="a2ui-demo-patch-review"
    @close="!applying && emit('close')"
  >
    <Banner
      class="review-banner"
      :color="live ? 'warning' : 'info'"
      :label="t(live ? 'a2uiDemo.review.liveNotice' : 'a2uiDemo.review.simulated', {}, true)"
    />
    <Banner
      v-if="applyError"
      class="review-banner"
      color="error"
      :label="applyError"
      data-testid="a2ui-demo-patch-error"
    />
    <template v-if="plan?.ok">
      <p>{{ summary }}</p>
      <Banner
        v-if="live && validation"
        class="review-banner"
        :color="validation === 'invalid' ? 'error' : validation === 'valid' ? 'success' : 'info'"
        :label="validation === 'invalid' ? t('a2uiDemo.review.dryRunFailed', { detail: validationError }, true) : t(validation === 'valid' ? 'a2uiDemo.review.dryRunValid' : 'a2uiDemo.review.dryRunPending', {}, true)"
        data-testid="a2ui-demo-patch-validation"
      />
      <FileDiff
        v-if="diff"
        :filename="`${ plan.target.name }.yaml`"
        :orig="diff.orig"
        :neu="diff.neu"
        :side-by-side="false"
        :auto-resize="false"
        :min-height="200"
      />
      <p class="operation">
        <span>{{ t('a2uiDemo.review.operation') }}</span>
        <code>{{ JSON.stringify(operations) }}</code>
      </p>
    </template>
    <Banner
      v-else-if="plan"
      class="review-banner"
      color="error"
      :label="'detail' in plan && plan.detail ? t('a2uiDemo.extension.rejected', { detail: plan.detail }, true) : t(`a2uiDemo.review.rejected.${ plan.reason }`, {}, true)"
    />
    <ReviewEditForm
      v-if="editing && editable"
      :values="editable"
      :labels="{ value: t('a2uiDemo.edit.newValue') }"
      @revise="revise"
      @cancel="editing = false"
    />

    <template #actions="{ close }">
      <RcButton
        v-if="editable && !editing"
        variant="secondary"
        :disabled="applying"
        data-testid="a2ui-demo-patch-edit"
        @click="editing = true"
      >
        {{ t('a2uiDemo.edit.button') }}
      </RcButton>
      <RcButton
        variant="secondary"
        :disabled="applying"
        data-testid="a2ui-demo-patch-close"
        @click="close()"
      >
        {{ t('a2uiDemo.review.cancel') }}
      </RcButton>
      <RcButton
        variant="primary"
        :disabled="!canApply"
        :aria-busy="applying || undefined"
        data-testid="a2ui-demo-patch-apply"
        @click="emit('confirm')"
      >
        {{ t(applying ? 'a2uiDemo.review.applying' : (live ? 'a2uiDemo.review.applyLive' : 'a2uiDemo.review.apply')) }}
      </RcButton>
    </template>
  </RcModal>
</template>

<style lang="scss" scoped>
// Banner carries its own vertical margin, which stacks with RcModal's section gap.
.review-banner {
  margin: 0;
}

.operation {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  overflow-wrap: anywhere;
}
</style>
