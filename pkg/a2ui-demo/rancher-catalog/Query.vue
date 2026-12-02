<script setup lang="ts">
import { watch } from 'vue';
import { useStore } from 'vuex';
import { useI18n } from '@shell/composables/useI18n';
import { useQuery, type QueryRow } from './live-query';

// A live query declared in the document: the host runs it with the user's session and writes the
// rows back through the `rows` binding (for example /data/pods), the way a TextField writes its value.
// A DataTable template over the same path then stays current in saved views and templates, with no
// model and no rows copied in by the model (gap log A72).
const props = defineProps<{
  kind?: string;
  namespace?: string;
  labelSelector?: string;
  onlyUnhealthy?: boolean;
  every?: number;
  relatedKind?: string;
  relatedName?: string;
  rows?: unknown;
}>();

const emit = defineEmits<{ 'update:rows': [rows: QueryRow[]] }>();

const { t } = useI18n(useStore());
const query = props.kind ? useQuery()?.({
  kind: props.kind, namespace: props.namespace || undefined, labelSelector: props.labelSelector, onlyUnhealthy: props.onlyUnhealthy === true, every: props.every, relatedKind: props.relatedKind || undefined, relatedName: props.relatedName || undefined
}) : undefined;

watch(() => query?.rows.value, (rows) => {
  if (rows) {
    emit('update:rows', [...rows]);
  }
}, { immediate: true });
</script>

<template>
  <p
    v-if="!query"
    class="a2ui-query-note"
  >
    {{ t('a2uiDemo.query.unavailable', {}, true) }}
  </p>
  <p
    v-else-if="query.error.value"
    class="a2ui-query-note"
    role="status"
  >
    {{ t('a2uiDemo.query.failed', { detail: query.error.value }, true) }}
  </p>
</template>

<style lang="scss" scoped>
.a2ui-query-note {
  margin: 0;
  font-size: 12px;
  color: var(--muted);
}
</style>
