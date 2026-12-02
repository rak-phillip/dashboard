<script setup lang="ts">
import {
  computed, onMounted, ref, shallowRef, watch
} from 'vue';
import { useRoute } from 'vue-router';
import { useStore } from 'vuex';
import { useI18n } from '@shell/composables/useI18n';
import { DEMO_INGRESS_DOMAIN, useDashboardA2uiHost, A2uiHostDialogs, A2uiRolloutCard } from '../host';
import { CLUSTER_VIEWS_NAMESPACE, savedViewsVersion, type SavedView } from '../host/saved-views';
import PinnedView from './PinnedView.vue';

// The cluster dashboard card: every view pinned there, drawn live without a model call.
const { t } = useI18n(useStore());
const route = useRoute();
const host = useDashboardA2uiHost({ namespace: () => undefined, ingressDomain: DEMO_INGRESS_DOMAIN });
const views = shallowRef<SavedView[]>([]);
const loaded = ref(false);
const error = ref<string>();

const composeRoute = computed(() => ({
  name:   'c-cluster-explorer-a2ui-compose',
  params: { cluster: route?.params?.cluster },
  query:  { location: 'clusterDashboard:Cluster' },
}));

async function load() {
  try {
    views.value = await host.views.listPinnedToClusterDashboard();
  } catch (e) {
    error.value = (e as { message?: string })?.message ?? String(e);
  } finally {
    loaded.value = true;
  }
}

onMounted(load);
watch(savedViewsVersion, load);
</script>

<template>
  <div
    class="pinned-views-card"
    data-testid="a2ui-pinned-views-card"
  >
    <p
      v-if="error"
      class="note"
    >
      {{ t('a2uiDemo.views.listFailed', { detail: error }, true) }}
    </p>
    <p
      v-else-if="loaded && !views.length"
      class="note"
    >
      {{ t('a2uiDemo.views.noPinnedCluster', { namespace: CLUSTER_VIEWS_NAMESPACE }, true) }}
      <router-link :to="composeRoute">
        {{ t('a2uiDemo.card.compose') }}
      </router-link>
    </p>
    <A2uiRolloutCard :host="host" />
    <PinnedView
      v-for="view in views"
      :key="view.id"
      :view="view"
      :host="host"
    />
    <p
      v-if="views.length"
      class="note"
    >
      <router-link :to="composeRoute">
        {{ t('a2uiDemo.card.composeAnother') }}
      </router-link>
    </p>
    <A2uiHostDialogs :host="host" />
  </div>
</template>

<style lang="scss" scoped>
.pinned-views-card {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.note {
  margin: 0;
  color: var(--muted);
}
</style>
