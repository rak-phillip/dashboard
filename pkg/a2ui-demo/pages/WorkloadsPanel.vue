<script setup lang="ts">
import { computed, onMounted, shallowRef, watch } from 'vue';
import { useRoute } from 'vue-router';
import { A2uiHostDialogs, A2uiRolloutCard, DEMO_INGRESS_DOMAIN, useDashboardA2uiHost } from '../host';
import { savedViewsVersion, type SavedView } from '../host/saved-views';
import { contextForList } from '../host/view-context';
import PinnedView from './PinnedView.vue';

// Panels composed for a resource list (the Workloads list, or one kind's list), drawn above it with
// no model call. Renders nothing when there are none, so lists without panels look as they always did.
const route = useRoute();
const listType = computed(() => String(route?.params?.resource ?? 'workload'));
const host = useDashboardA2uiHost({ namespace: () => undefined, ingressDomain: DEMO_INGRESS_DOMAIN });
const views = shallowRef<SavedView[]>([]);

async function load() {
  try {
    const shared = await host.views.listPanelsFor('workload');
    const specific = listType.value === 'workload' ? [] : await host.views.listPanelsFor(listType.value);
    const seen = new Set(shared.map((v) => v.id));

    views.value = [...shared, ...specific.filter((v) => !seen.has(v.id))];
  } catch {
    views.value = [];
  }
}

onMounted(load);
watch([savedViewsVersion, listType], load);
</script>

<template>
  <div
    v-if="views.length"
    class="workloads-panel"
    data-testid="a2ui-workloads-panel"
  >
    <A2uiRolloutCard :host="host" />
    <PinnedView
      v-for="view in views"
      :key="view.id"
      :view="view"
      :host="host"
      :context="contextForList(listType)"
    />
    <A2uiHostDialogs :host="host" />
  </div>
</template>

<style lang="scss" scoped>
.workloads-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-bottom: 16px;
}
</style>
