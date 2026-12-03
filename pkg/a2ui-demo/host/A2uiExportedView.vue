<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useStore } from 'vuex';
import { Banner } from '@components/Banner';
import { useI18n } from '@shell/composables/useI18n';
import { A2uiSurface, useA2uiSession } from '../a2ui-vue';
import { applyRenderBatch } from '../live/render-batch';
import { WORKLOAD_TYPES } from '../live/cluster-tools';
import { DEMO_INGRESS_DOMAIN } from './demo-config';
import { useDashboardA2uiHost } from './use-dashboard-a2ui-host';
import { applyViewContext, contextForList, contextForResource, type ViewContext } from './view-context';
import A2uiChildViewFrame from './A2uiChildViewFrame.vue';
import A2uiHostDialogs from './A2uiHostDialogs.vue';

// A composed view exported as an extension: drawn from its own messages with no saved view and no
// model call. Each instance has its own host, so its review dialogs and child views stay its own.
const props = defineProps<{
  /** The view's A2UI messages, as Compose saved them. */
  messages: unknown[];
  /** The detail page's resource, for a view on a workload's tab or card. */
  resource?: { type?: string; metadata?: { name?: string; namespace?: string }; spec?: Record<string, any> };
  /** The resource list's type, for a panel above a list. */
  list?: string;
}>();

const { t } = useI18n(useStore());
const agentAction = ref<string>();

const host = useDashboardA2uiHost({ namespace: () => props.resource?.metadata?.namespace, ingressDomain: DEMO_INGRESS_DOMAIN });
const session = useA2uiSession({
  catalogs: host.catalogs,
  onAction(action) {
    if (!host.onAction(action)) {
      agentAction.value = action.name;
    }
  },
});

const context = computed<ViewContext | undefined>(() => {
  if (props.resource) {
    const kind = Object.keys(WORKLOAD_TYPES).find((k) => WORKLOAD_TYPES[k] === props.resource?.type) ?? 'Deployment';

    return contextForResource(kind, props.resource);
  }

  return props.list ? contextForList(props.list) : undefined;
});

applyRenderBatch(session, props.messages);
watch(context, (value) => applyViewContext(session, value), { immediate: true });
</script>

<template>
  <div
    class="exported-view"
    data-testid="a2ui-exported-view"
  >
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
    <A2uiChildViewFrame :host="host">
      <A2uiSurface
        v-for="surface in session.surfaces.value"
        :key="surface.id"
        :surface="surface"
        :catalogs="session.catalogs"
      />
    </A2uiChildViewFrame>
    <A2uiHostDialogs :host="host" />
  </div>
</template>

<style lang="scss" scoped>
.exported-view {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
</style>
