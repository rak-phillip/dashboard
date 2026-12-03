<script setup lang="ts">
import { computed } from 'vue';
import { useStore } from 'vuex';
import LabeledSelect from '@shell/components/form/LabeledSelect.vue';
import { NAMESPACE } from '@shell/config/types';

// A namespace picker from the namespaces Dashboard already loaded for the cluster, so it makes no request.
defineProps<{ value: string; label: string }>();
const emit = defineEmits<{ 'update:value': [value: string] }>();

const store = useStore();
const options = computed(() => {
  const loaded: { id?: string; metadata?: { name?: string } }[] = store.getters['allNamespaces']?.length ? store.getters['allNamespaces'] : store.getters['cluster/all'](NAMESPACE);

  return Array.from(new Set(loaded.map((ns) => ns.metadata?.name ?? ns.id ?? '').filter(Boolean))).sort();
});
</script>

<template>
  <LabeledSelect
    :value="value"
    :label="label"
    :options="options"
    :searchable="true"
    data-testid="a2ui-namespace-select"
    @update:value="emit('update:value', $event)"
  />
</template>
