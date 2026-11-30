<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useStore } from 'vuex';
import { BadgeState } from '@components/BadgeState';
import { useI18n } from '@shell/composables/useI18n';
import { WORKLOAD_TYPES, POD, SERVICE } from '@shell/config/types';
import { useLiveResourceStatus } from './live-resource';

const props = defineProps<{
  kind?: string;
  namespace?: string;
  name?: string;
  ready?: number;
  desired?: number;
}>();

const { t } = useI18n(useStore());
const route = useRoute();
const resolveLive = useLiveResourceStatus();

// Agents name a kind; Dashboard decides where that may link to.
const RESOURCE_TYPES: Record<string, string> = {
  Deployment:  WORKLOAD_TYPES.DEPLOYMENT,
  StatefulSet: WORKLOAD_TYPES.STATEFUL_SET,
  DaemonSet:   WORKLOAD_TYPES.DAEMON_SET,
  Pod:         POD,
  Service:     SERVICE,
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

const live = computed(() => {
  if (!resolveLive || !props.kind || !props.namespace || !props.name) {
    return undefined;
  }

  return resolveLive({
    kind: props.kind, namespace: props.namespace, name: props.name
  });
});

const readiness = computed(() => {
  if (live.value?.missing) {
    return {
      color: 'bg-disabled',
      label: t('a2uiDemo.resourceSummary.replaced', {}, true),
      count: '',
    };
  }

  const readyCount = live.value?.ready ?? props.ready;
  const desiredCount = live.value?.desired ?? props.desired;

  if (typeof readyCount !== 'number' || typeof desiredCount !== 'number') {
    return undefined;
  }

  const ready = readyCount >= desiredCount && desiredCount > 0;

  return {
    color: live.value?.stateColor ?? (ready ? 'bg-success' : 'bg-warning'),
    label: live.value?.stateLabel ?? t(ready ? 'a2uiDemo.resourceSummary.ready' : 'a2uiDemo.resourceSummary.notReady', {}, true),
    count: t('a2uiDemo.resourceSummary.count', { ready: readyCount, desired: desiredCount }, true),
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
      <span v-if="readiness.count">{{ readiness.count }}</span>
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
