<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useStore } from 'vuex';
import { BadgeState } from '@components/BadgeState';
import { useI18n } from '@shell/composables/useI18n';
import { WORKLOAD_TYPES, POD } from '@shell/config/types';

const props = defineProps<{
  kind?: string;
  namespace?: string;
  name?: string;
  ready?: number;
  desired?: number;
}>();

const { t } = useI18n(useStore());
const route = useRoute();

// Agents name a kind; Dashboard decides where that may link to.
const RESOURCE_TYPES: Record<string, string> = {
  Deployment:  WORKLOAD_TYPES.DEPLOYMENT,
  StatefulSet: WORKLOAD_TYPES.STATEFUL_SET,
  DaemonSet:   WORKLOAD_TYPES.DAEMON_SET,
  Pod:         POD,
};

const detailRoute = computed(() => {
  const resource = props.kind ? RESOURCE_TYPES[props.kind] : undefined;
  const cluster = route?.params?.cluster;

  if (!resource || !cluster || !props.namespace || !props.name) {
    return undefined;
  }

  return {
    name:   'c-cluster-product-resource-namespace-id',
    params: {
      cluster, product: 'explorer', resource, namespace: props.namespace, id: props.name
    },
  };
});

const readiness = computed(() => {
  if (typeof props.ready !== 'number' || typeof props.desired !== 'number') {
    return undefined;
  }

  const ready = props.ready >= props.desired && props.desired > 0;

  return {
    color: ready ? 'bg-success' : 'bg-warning',
    label: t(ready ? 'a2uiDemo.resourceSummary.ready' : 'a2uiDemo.resourceSummary.notReady', {}, true),
    count: t('a2uiDemo.resourceSummary.count', { ready: props.ready, desired: props.desired }, true),
  };
});
</script>

<template>
  <div class="resource-summary">
    <div class="identity">
      <span class="kind">{{ kind }}</span>
      <router-link
        v-if="detailRoute"
        :to="detailRoute"
        class="name"
        data-testid="resource-summary-link"
      >
        {{ name }}
      </router-link>
      <span
        v-else
        class="name"
      >{{ name }}</span>
      <span
        v-if="namespace"
        class="namespace"
      >{{ t('a2uiDemo.resourceSummary.namespace', { namespace }, true) }}</span>
    </div>
    <div
      v-if="readiness"
      class="readiness"
    >
      <BadgeState
        :color="readiness.color"
        :label="readiness.label"
      />
      <span>{{ readiness.count }}</span>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.resource-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
}

.identity {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px;
}

.kind,
.namespace {
  color: var(--muted);
}

.name {
  font-weight: 600;
}

.readiness {
  display: flex;
  align-items: center;
  gap: 8px;
}
</style>
