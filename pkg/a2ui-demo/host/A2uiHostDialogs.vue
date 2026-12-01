<script setup lang="ts">
import PatchReviewModal from '../pages/PatchReviewModal.vue';
import CreateReviewModal from '../pages/CreateReviewModal.vue';
import type { DashboardA2uiHost } from './use-dashboard-a2ui-host';

// The review dialogs of the browser-side write gate; open and close with the host's state.
const props = defineProps<{ host: DashboardA2uiHost }>();
const { change, create } = props.host;
</script>

<template>
  <PatchReviewModal
    :show="change.open.value"
    :plan="change.plan.value"
    :applying="change.applying.value"
    :apply-error="change.applyError.value"
    :validation="change.validation.value"
    :validation-error="change.validationError.value"
    live
    @confirm="change.confirm"
    @close="change.close"
  />
  <CreateReviewModal
    :show="create.open.value"
    :plan="create.plan.value"
    :applying="create.applying.value"
    :apply-error="create.applyError.value"
    :validation="create.validation.value"
    :validation-error="create.validationError.value"
    @confirm="create.confirm"
    @close="create.close"
  />
</template>
