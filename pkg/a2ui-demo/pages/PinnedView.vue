<script setup lang="ts">
import { computed, ref } from 'vue';
import { useStore } from 'vuex';
import { RcSection } from '@components/RcSection';
import { Banner } from '@components/Banner';
import { useI18n } from '@shell/composables/useI18n';
import { A2uiSurface, useA2uiSession } from '../a2ui-vue';
import { applyRenderBatch } from '../live/render-batch';
import type { DashboardA2uiHost } from '../host';
import { SAVED_VIEW_ROUTE } from '../host/nav-views';
import type { SavedView } from '../host/saved-views';
import { applyViewContext, type ViewContext } from '../host/view-context';
import A2uiWatchToggle from '../host/A2uiWatchToggle.vue';

// A pinned view drawn where it's pinned, with no model call: live components show the cluster
// now and write-gate buttons work. A button that would ask the agent points to the full view.
const props = defineProps<{
  view: SavedView;
  host: DashboardA2uiHost;
  /** The page's resource, for a template that binds to /context. */
  context?: ViewContext;
}>();

const store = useStore();
const { t } = useI18n(store);
const agentAction = ref<string>();

const session = useA2uiSession({
  catalogs: props.host.catalogs,
  onAction(action) {
    if (!props.host.onAction(action)) {
      agentAction.value = action.name;
    }
  },
});

applyRenderBatch(session, props.view.messages);
applyViewContext(session, props.context);

// A template opened on its own page needs to know which resource it was open for.
const openRoute = computed(() => ({
  name:   SAVED_VIEW_ROUTE,
  params: {
    cluster: store.getters['clusterId'], product: 'explorer', namespace: props.view.namespace, viewId: props.view.id
  },
  query: props.context ? { ...props.context } : undefined,
}));
</script>

<template>
  <section
    class="pinned-view"
    :aria-label="view.title"
    data-testid="a2ui-pinned-view"
  >
    <header class="pinned-header">
      <strong>{{ view.title }}</strong>
      <span class="pinned-meta">{{ t('a2uiDemo.views.pinnedMeta', { createdAt: new Date(view.createdAt).toLocaleString() }, true) }}</span>
      <A2uiWatchToggle
        v-if="!context"
        :view="view"
      />
      <router-link
        class="pinned-open"
        :to="openRoute"
      >
        {{ t('a2uiDemo.views.openFull') }}
      </router-link>
    </header>
    <Banner
      v-if="agentAction"
      color="info"
      :label="t('a2uiDemo.views.pinnedAgentAction', { action: agentAction }, true)"
    />
    <Banner
      v-if="session.errors.value.length"
      color="error"
      :label="session.errors.value.map((e) => `${ e.code }: ${ e.message }`).join('\n')"
    />
    <RcSection
      type="primary"
      mode="no-header"
      background="primary"
      :expandable="false"
    >
      <A2uiSurface
        v-for="surface in session.surfaces.value"
        :key="surface.id"
        :surface="surface"
        :catalogs="session.catalogs"
      />
    </RcSection>
  </section>
</template>

<style lang="scss" scoped>
.pinned-view {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.pinned-header {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px 12px;
}

.pinned-meta {
  color: var(--muted);
}

.pinned-open {
  margin-left: auto;
}
</style>
