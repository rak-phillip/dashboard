<script setup lang="ts">
import { computed } from 'vue';
import { useStore } from 'vuex';
import { useI18n } from '@shell/composables/useI18n';
import ResourceSummary from './ResourceSummary.vue';
import { useResourceList } from './live-list';

// The resources Dashboard finds now, not a list the agent wrote: the host fetches and refreshes
// them, and each row is a ResourceSummary with live status.
const props = defineProps<{
  kind?: string;
  namespace?: string;
  labelSelector?: string;
  title?: string;
}>();

const MAX_ROWS = 50;

const { t } = useI18n(useStore());
const resolve = useResourceList();
// Read once: a list is defined by its query, which the agent sets when it renders the component.
const list = resolve && props.kind && props.namespace ? resolve({
  kind: props.kind, namespace: props.namespace, labelSelector: props.labelSelector
}) : undefined;

const rows = computed(() => (list?.items.value ?? []).slice(0, MAX_ROWS));
const hidden = computed(() => Math.max(0, (list?.items.value?.length ?? 0) - MAX_ROWS));
</script>

<template>
  <div
    class="resource-list"
    data-testid="a2ui-resource-list"
  >
    <p
      v-if="title"
      class="list-title"
    >
      {{ title }}
    </p>
    <p
      v-if="!list"
      class="list-note"
    >
      {{ t('a2uiDemo.resourceList.unavailable', {}, true) }}
    </p>
    <p
      v-else-if="list.error.value"
      class="list-note"
    >
      {{ t('a2uiDemo.resourceList.failed', { detail: list.error.value }, true) }}
    </p>
    <p
      v-else-if="!list.items.value"
      class="list-note"
    >
      {{ t('a2uiDemo.resourceList.loading', {}, true) }}
    </p>
    <p
      v-else-if="!rows.length"
      class="list-note"
    >
      {{ t('a2uiDemo.resourceList.empty', { kind, namespace }, true) }}
    </p>
    <ResourceSummary
      v-for="row in rows"
      :key="`${ row.kind }/${ row.namespace }/${ row.name }`"
      :kind="row.kind"
      :namespace="row.namespace"
      :name="row.name"
    />
    <p
      v-if="hidden"
      class="list-note"
    >
      {{ t('a2uiDemo.resourceList.more', { count: hidden }, true) }}
    </p>
  </div>
</template>

<style lang="scss" scoped>
.resource-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.list-title {
  margin: 0;
  font-weight: 600;
}

.list-note {
  margin: 0;
  color: var(--muted);
}
</style>
