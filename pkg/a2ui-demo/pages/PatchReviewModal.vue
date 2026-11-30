<script setup lang="ts">
import { computed } from 'vue';
import { useStore } from 'vuex';
import jsyaml from 'js-yaml';
import { RcModal } from '@components/RcModal';
import { RcButton } from '@components/RcButton';
import { Banner } from '@components/Banner';
import FileDiff from '@shell/components/FileDiff.vue';
import { useI18n } from '@shell/composables/useI18n';
import type { ReadinessPatchPlan } from '../replay/readiness-patch';

const props = defineProps<{
  show: boolean;
  plan?: ReadinessPatchPlan;
  /** Computed from the live object; applying is not offered in this build. */
  live?: boolean;
}>();

const emit = defineEmits<{
  confirm: [];
  close: [];
}>();

const { t } = useI18n(useStore());

const diff = computed(() => {
  if (!props.plan?.ok) {
    return undefined;
  }

  return { orig: jsyaml.dump(props.plan.before), neu: jsyaml.dump(props.plan.after) };
});
</script>

<template>
  <RcModal
    :show="show"
    :title="t('a2uiDemo.review.title')"
    size="large"
    :click-to-close="false"
    data-testid="a2ui-demo-patch-review"
    @close="emit('close')"
  >
    <Banner
      class="review-banner"
      color="info"
      :label="t(live ? 'a2uiDemo.review.liveNotice' : 'a2uiDemo.review.simulated', {}, true)"
    />
    <template v-if="plan?.ok">
      <p>
        {{ t('a2uiDemo.review.summary', {
          kind: plan.target.kind, namespace: plan.target.namespace, name: plan.target.name,
          container: plan.target.container, from: plan.from, to: plan.to
        }, true) }}
      </p>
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
        <code>{{ JSON.stringify(plan.operations) }}</code>
      </p>
    </template>
    <Banner
      v-else-if="plan"
      class="review-banner"
      color="error"
      :label="t(`a2uiDemo.review.rejected.${ plan.reason }`, {}, true)"
    />

    <template
      v-if="!live"
      #primary-action
    >
      <RcButton
        variant="primary"
        :disabled="!plan?.ok"
        data-testid="a2ui-demo-patch-apply"
        @click="emit('confirm')"
      >
        {{ t('a2uiDemo.review.apply') }}
      </RcButton>
    </template>
    <template
      v-else
      #actions="{ close }"
    >
      <RcButton
        variant="secondary"
        data-testid="a2ui-demo-patch-close"
        @click="close()"
      >
        {{ t('a2uiDemo.review.close') }}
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
