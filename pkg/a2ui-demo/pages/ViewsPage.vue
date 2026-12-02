<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useStore } from 'vuex';
import { useI18n } from '@shell/composables/useI18n';
import ViewsRun from './ViewsRun.vue';
import type { ViewContext } from '../host/view-context';

const route = useRoute();
const router = useRouter();
const { t } = useI18n(useStore());

const routeNamespace = computed(() => (typeof route.params.namespace === 'string' ? route.params.namespace : undefined));
const routeViewId = computed(() => (typeof route.params.viewId === 'string' ? route.params.viewId : undefined));
// The resource a template was opened for (see PinnedView), as its /context.
const routeContext = computed<ViewContext | undefined>(() => {
  const q = route.query;
  const text = (key: string) => (typeof q[key] === 'string' ? String(q[key]) : '');

  return text('kind') && text('name') && text('namespace') ? {
    kind: text('kind'), type: text('type'), name: text('name'), namespace: text('namespace'), podSelector: text('podSelector')
  } : undefined;
});

function onRegenerate(request: { namespace: string; prompt: string }) {
  router.push({
    name:   'c-cluster-explorer-a2ui-demo',
    params: { cluster: route.params.cluster },
    query:  {
      mode:      'live',
      namespace: request.namespace,
      prompt:    request.prompt,
    },
  });
}
</script>

<template>
  <div class="a2ui-views-page">
    <header class="masthead">
      <h1>{{ t('a2uiDemo.views.pageTitle') }}</h1>
      <span class="badge">{{ t('a2uiDemo.page.viewsBadge') }}</span>
    </header>
    <ViewsRun
      :selected-namespace="routeNamespace"
      :selected-view-id="routeViewId"
      :context="routeContext"
      @regenerate="onRegenerate"
    />
  </div>
</template>

<style lang="scss" scoped>
.a2ui-views-page {
  padding: 16px;
}

.masthead {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;

  h1 {
    margin: 0;
  }
}

.badge {
  padding: 2px 8px;
  border: 1px solid var(--border);
  border-radius: 12px;
  font-size: 12px;
}
</style>
