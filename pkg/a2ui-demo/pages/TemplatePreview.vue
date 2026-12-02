<script setup lang="ts">
import { RcSection } from '@components/RcSection';
import { Banner } from '@components/Banner';
import { A2uiSurface, useA2uiSession } from '../a2ui-vue';
import { applyRenderBatch } from '../live/render-batch';
import type { DashboardA2uiHost } from '../host';
import A2uiChildViewFrame from '../host/A2uiChildViewFrame.vue';
import { applyViewContext, type ViewContext } from '../host/view-context';

// A composed view drawn for one sample resource, the way it will render where it's published: a fresh
// session from the messages, with that resource as /context. Remount it (key) to preview another sample.
const props = defineProps<{
  messages: readonly unknown[];
  context: ViewContext;
  host: DashboardA2uiHost;
}>();

const session = useA2uiSession({
  catalogs: props.host.catalogs,
  // Write-gate buttons still work; anything that would ask the agent does nothing in a preview.
  onAction: (action) => {
    props.host.onAction(action);
  },
});

applyRenderBatch(session, [...props.messages]);
applyViewContext(session, props.context);
</script>

<template>
  <div
    class="template-preview"
    data-testid="a2ui-compose-preview"
  >
    <Banner
      v-if="session.errors.value.length"
      color="error"
      :label="session.errors.value.map((e) => `${ e.code }: ${ e.message }`).join('\n')"
    />
    <A2uiChildViewFrame :host="host">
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
    </A2uiChildViewFrame>
  </div>
</template>
