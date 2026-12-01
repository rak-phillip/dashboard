<script setup lang="ts">
import { onMounted, ref, shallowRef, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useStore } from 'vuex';
import { RcButton } from '@components/RcButton';
import { Banner } from '@components/Banner';
import { LabeledInput } from '@components/Form/LabeledInput';
import { useI18n } from '@shell/composables/useI18n';
import { NAME as EXPLORER } from '@shell/config/product/explorer';
import {
  A2uiHostDialogs, A2uiRolloutCard, DEMO_INGRESS_DOMAIN, SAVED_VIEW_ROUTE, syncSavedViewsNav, useDashboardA2uiHost
} from '../host';
import type { SavedView } from '../host/saved-views';
import SavedViewSurface from './SavedViewSurface.vue';

// Saved views in a namespace: open one without a model call, interact live on demand, regenerate or delete.
const props = defineProps<{
  selectedNamespace?: string;
  selectedViewId?: string;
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

const host = useDashboardA2uiHost({ namespace: () => namespace.value, ingressDomain: DEMO_INGRESS_DOMAIN });

function openView(view: SavedView) {
  opened.value = view;
  if (route.params.viewId !== view.id || route.params.namespace !== view.namespace) {
    router.replace({
      name:   SAVED_VIEW_ROUTE,
      params: {
        cluster:   route.params.cluster,
        product:   EXPLORER,
        namespace: view.namespace,
        viewId:    view.id,
      },
    });
  }
}

async function refresh() {
  loading.value = true;
  error.value = undefined;
  try {
    views.value = await host.views.list(namespace.value.trim());
    syncSavedViewsNav(store, views.value);

    if (props.selectedViewId) {
      opened.value = views.value.find((v) => v.id === props.selectedViewId);
    } else if (opened.value && !views.value.some((v) => v.id === opened.value?.id)) {
      opened.value = undefined;
    }
  } catch (e) {
    error.value = (e as { message?: string })?.message ?? String(e);
  } finally {
    loading.value = false;
  }
}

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
    opened.value = undefined;
  }
});

onMounted(refresh);
</script>

<template>
  <div class="views-run">
    <form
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
    <div class="panes">
      <nav
        class="list"
        :aria-label="t('a2uiDemo.views.listLabel')"
      >
        <p
          v-if="!views.length && !loading"
          class="empty"
        >
          {{ t('a2uiDemo.views.empty', { namespace }, true) }}
        </p>
        <RcButton
          v-for="view in views"
          :key="view.id"
          variant="ghost"
          class="entry"
          :class="{ active: opened?.id === view.id }"
          :aria-current="opened?.id === view.id || undefined"
          data-testid="a2ui-view-entry"
          @click="openView(view)"
        >
          <span class="entry-text">
            <span class="entry-title">{{ view.title }}</span>
            <span class="entry-meta">{{ new Date(view.createdAt).toLocaleString() }} · {{ view.source }}</span>
          </span>
        </RcButton>
      </nav>
      <div class="view">
        <A2uiRolloutCard :host="host" />
        <SavedViewSurface
          v-if="opened"
          :key="`${ opened.id }-${ viewRun }`"
          :view="opened"
          :host="host"
          @regenerate="opened.prompt && emit('regenerate', { namespace: opened.namespace, prompt: opened.prompt })"
          @remove="opened && remove(opened)"
          @reset="viewRun++"
          @saved="refresh"
        />
        <p
          v-else-if="views.length"
          class="empty"
        >
          {{ t('a2uiDemo.views.pick') }}
        </p>
      </div>
    </div>
    <A2uiHostDialogs :host="host" />
  </div>
</template>

<style lang="scss" scoped>
.filter {
  display: flex;
  align-items: center;
  gap: 8px;

  .namespace {
    flex: 0 0 240px;
  }
}

.panes {
  display: grid;
  grid-template-columns: minmax(200px, 1fr) minmax(0, 3fr);
  gap: 16px;
  margin-top: 16px;
}

.list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.entry {
  justify-content: flex-start;
  height: auto;
  text-align: left;

  &.active {
    outline: 1px solid var(--primary);
  }
}

.entry-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 4px 0;
}

.entry-title {
  font-weight: 600;
}

.entry-meta,
.empty {
  color: var(--muted);
}

.empty {
  margin: 0;
}

.rollout-card {
  margin-bottom: 16px;
}
</style>
