<script setup lang="ts">
import { computed, onMounted, shallowRef, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useStore } from 'vuex';
import { useI18n } from '@shell/composables/useI18n';
import { A2uiHostDialogs, A2uiRolloutCard, DEMO_INGRESS_DOMAIN, useDashboardA2uiHost } from '../host';
import { savedViewsVersion, type SavedView } from '../host/saved-views';
import { contextForResource } from '../host/view-context';
import { WORKLOAD_TYPES } from '../live/cluster-tools';
import EmptyState from '../rancher-catalog/EmptyState.vue';
import PinnedView from './PinnedView.vue';

// The "Composed" card in a workload's row of detail cards: every card view composed for this kind,
// drawn for this workload with no model call; with none yet, a link to compose one.
const props = defineProps<{ resource?: { type?: string; metadata?: { name?: string; namespace?: string }; spec?: Record<string, any> } }>();

const { t } = useI18n(useStore());
const route = useRoute();
const kind = computed(() => Object.keys(WORKLOAD_TYPES).find((k) => WORKLOAD_TYPES[k] === props.resource?.type) ?? 'Deployment');
const context = computed(() => (props.resource ? contextForResource(kind.value, props.resource) : undefined));
const host = useDashboardA2uiHost({ namespace: () => props.resource?.metadata?.namespace, ingressDomain: DEMO_INGRESS_DOMAIN });
const views = shallowRef<SavedView[]>([]);

async function load() {
  if (props.resource?.type) {
    try {
      views.value = await host.views.listCardsFor(props.resource.type);
    } catch {
      views.value = [];
    }
  }
}

onMounted(load);
watch(savedViewsVersion, load);

const composeRoute = computed(() => ({
  name: 'c-cluster-explorer-a2ui-compose', params: { cluster: route?.params?.cluster }, query: { location: `workloadCard:${ kind.value }` }
}));
</script>

<template>
  <div
    class="workload-card"
    data-testid="a2ui-workload-card"
  >
    <EmptyState
      v-if="!views.length"
      :rows="[]"
    >
      {{ t('a2uiDemo.card.empty', { kind }, true) }}
      <router-link :to="composeRoute">
        {{ t('a2uiDemo.card.compose') }}
      </router-link>
    </EmptyState>
    <A2uiRolloutCard :host="host" />
    <PinnedView
      v-for="view in views"
      :key="view.id"
      :view="view"
      :host="host"
      :context="context"
      compact
    />
    <A2uiHostDialogs :host="host" />
  </div>
</template>

<style lang="scss" scoped>
.workload-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
</style>
