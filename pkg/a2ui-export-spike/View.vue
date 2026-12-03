<script setup lang="ts">
import { computed, watch } from 'vue';
import { Banner } from '@components/Banner';
// The A2UI runtime comes from the A2UI Demo extension; shell rewrites @pkg/ to the importing package.
import { A2uiSurface, useA2uiSession } from '../a2ui-demo/a2ui-vue';
import { applyRenderBatch } from '../a2ui-demo/live/render-batch';
import {
  A2uiChildViewFrame, A2uiHostDialogs, DEMO_INGRESS_DOMAIN, applyViewContext, contextForResource, useDashboardA2uiHost
} from '../a2ui-demo/host';
import view from './view.json';

const props = defineProps<{ resource?: { type?: string; metadata?: { name?: string; namespace?: string }; spec?: Record<string, any> } }>();

const host = useDashboardA2uiHost({ namespace: () => props.resource?.metadata?.namespace, ingressDomain: DEMO_INGRESS_DOMAIN });
const session = useA2uiSession({ catalogs: host.catalogs, onAction: (action) => host.onAction(action) });
const context = computed(() => (props.resource ? contextForResource('Deployment', props.resource) : undefined));

applyRenderBatch(session, view.messages);
watch(context, (value) => applyViewContext(session, value), { immediate: true });
</script>

<template>
  <div data-testid="a2ui-export-spike">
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
