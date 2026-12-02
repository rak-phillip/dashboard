<script setup lang="ts">
import {
  computed, onMounted, ref, shallowRef, watch
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useStore } from 'vuex';
import { RcButton } from '@components/RcButton';
import { Banner } from '@components/Banner';
import { LabeledInput } from '@components/Form/LabeledInput';
import Tabbed from '@shell/components/Tabbed/index.vue';
import Tab from '@shell/components/Tabbed/Tab.vue';
import { useI18n } from '@shell/composables/useI18n';
import { NAME as EXPLORER } from '@shell/config/product/explorer';
import {
  A2uiHostDialogs, A2uiRolloutCard, DEMO_INGRESS_DOMAIN, SAVED_VIEW_ROUTE, syncSavedViewsNav, useDashboardA2uiHost
} from '../host';
import { savedViewsVersion, type SavedView } from '../host/saved-views';
import SavedViewSurface from './SavedViewSurface.vue';
import type { ViewContext } from '../host/view-context';

// Saved views in a namespace: open one without a model call, interact live on demand, regenerate or delete.
const props = defineProps<{
  selectedNamespace?: string;
  selectedViewId?: string;
  /** The resource a template was opened for, from the route. */
  context?: ViewContext;
}>();

const emit = defineEmits<{ regenerate: [request: { namespace: string; prompt: string }] }>();

const route = useRoute();
const router = useRouter();
const store = useStore();
const { t } = useI18n(store);

const namespace = ref(props.selectedNamespace || 'a2ui-demo');
const views = shallowRef<SavedView[]>([]);
const opened = shallowRef<SavedView>();
const viewRun = ref(0);
const loading = ref(false);
const error = ref<string>();

// Direct side-nav view route renders full-width; the Views overview page uses Dashboard's side-tabs.
const singleViewMode = computed(() => !!props.selectedViewId);
const tabsKey = computed(() => views.value.map((v) => v.id).join(','));

const host = useDashboardA2uiHost({ namespace: () => namespace.value, ingressDomain: DEMO_INGRESS_DOMAIN });

async function refresh() {
  loading.value = true;
  error.value = undefined;
  try {
    views.value = await host.views.list(namespace.value.trim());
    syncSavedViewsNav(store, views.value, namespace.value.trim());

    if (props.selectedViewId) {
      opened.value = views.value.find((v) => v.id === props.selectedViewId);
    } else if (!opened.value || !views.value.some((v) => v.id === opened.value?.id)) {
      opened.value = views.value[0];
    }
  } catch (e) {
    error.value = (e as { message?: string })?.message ?? String(e);
  } finally {
    loading.value = false;
  }
}

// Saving, publishing or discarding anywhere on the page lists the views again.
watch(savedViewsVersion, () => refresh());

async function remove(view: SavedView) {
  try {
    await host.views.remove(view);
    if (opened.value?.id === view.id) {
      opened.value = undefined;
      if (route.name === SAVED_VIEW_ROUTE) {
        router.replace({
          name:   'c-cluster-explorer-a2ui-views',
          params: { cluster: route.params.cluster, product: EXPLORER },
        });
      }
    }
    await refresh();
  } catch (e) {
    error.value = (e as { message?: string })?.message ?? String(e);
  }
}

watch(() => [props.selectedNamespace, props.selectedViewId] as const, async([nextNs, nextId]) => {
  if (nextNs && nextNs !== namespace.value) {
    namespace.value = nextNs;
    await refresh();

    return;
  }
  if (nextId) {
    const match = views.value.find((v) => v.id === nextId);

    if (match) {
      opened.value = match;
      viewRun.value++;
    } else {
      await refresh();
    }
  } else {
    opened.value = views.value[0];
  }
});

onMounted(refresh);
</script>

<template>
  <div class="views-run">
    <form
      v-if="!singleViewMode"
      class="filter"
      @submit.prevent="refresh"
    >
      <LabeledInput
        v-model:value="namespace"
        class="namespace"
        :label="t('a2uiDemo.live.namespace')"
        :require-dirty="false"
      />
      <RcButton
        variant="secondary"
        type="submit"
        :disabled="loading"
        data-testid="a2ui-views-refresh"
      >
        {{ t('a2uiDemo.views.refresh') }}
      </RcButton>
    </form>
    <Banner
      v-if="error"
      color="error"
      :label="t('a2uiDemo.views.listFailed', { detail: error }, true)"
    />
    <A2uiRolloutCard :host="host" />
    <SavedViewSurface
      v-if="singleViewMode && opened"
      :key="`${ opened.id }-${ viewRun }`"
      :view="opened"
      :host="host"
      :context="context"
      @regenerate="opened.prompt && emit('regenerate', { namespace: opened.aboutNamespace, prompt: opened.prompt })"
      @remove="opened && remove(opened)"
      @reset="viewRun++"
      @saved="refresh"
    />
    <Tabbed
      v-else-if="views.length"
      :key="tabsKey"
      class="views-tabs"
      :side-tabs="true"
      :use-hash="false"
      :show-extension-tabs="false"
      :default-tab="opened?.id || views[0]?.id"
    >
      <Tab
        v-for="(view, index) in views"
        :key="view.id"
        :name="view.id"
        :label="view.draft ? t('a2uiDemo.views.draftTab', { title: view.title }, true) : view.title"
        :weight="views.length - index"
      >
        <SavedViewSurface
          :key="`${ view.id }-${ viewRun }`"
          :view="view"
          :host="host"
          @regenerate="view.prompt && emit('regenerate', { namespace: view.aboutNamespace, prompt: view.prompt })"
          @remove="remove(view)"
          @reset="viewRun++"
          @saved="refresh"
        />
      </Tab>
    </Tabbed>
    <p
      v-else-if="!loading"
      class="empty"
    >
      {{ t('a2uiDemo.views.empty', { namespace }, true) }}
    </p>
    <A2uiHostDialogs :host="host" />
  </div>
</template>

<style lang="scss" scoped>
.filter {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 16px;

  .namespace {
    flex: 0 0 240px;
  }
}

.empty {
  margin: 0;
  color: var(--muted);
}

.rollout-card {
  margin-bottom: 16px;
}
</style>
