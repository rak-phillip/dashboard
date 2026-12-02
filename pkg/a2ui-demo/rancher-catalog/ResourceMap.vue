<script setup lang="ts">
import {
  computed, nextTick, onBeforeUnmount, onMounted, ref, watch
} from 'vue';
import { useRoute } from 'vue-router';
import { useStore } from 'vuex';
import { BadgeState } from '@components/BadgeState';
import { useI18n } from '@shell/composables/useI18n';
import { colorForState } from '@shell/plugins/dashboard-store/resource-class';
import { flexStyle } from '../a2ui-vue/basic/layout';
import type { MapColumn, MapNode } from '../live/resource-map';
import { useResourceMap } from './live-map';

// What an app is made of, drawn by the host from the namespace's specs and kept live; the model
// only names the workload, so the map also works in saved views and templates with no model call.
const props = defineProps<{
  kind?: string;
  namespace?: string;
  name?: string;
  title?: string;
  weight?: number;
}>();

const { t } = useI18n(useStore());
const route = useRoute();
const map = useResourceMap()?.({
  kind: props.kind ?? 'Deployment', namespace: props.namespace ?? '', name: props.name ?? ''
});

const COLUMNS: MapColumn[] = ['ingress', 'service', 'workload', 'pod', 'storage'];
const TYPES: Record<string, string> = {
  Deployment:            'apps.deployment',
  StatefulSet:           'apps.statefulset',
  DaemonSet:             'apps.daemonset',
  Pod:                   'pod',
  Service:               'service',
  Ingress:               'networking.k8s.io.ingress',
  PersistentVolumeClaim: 'persistentvolumeclaim',
  Secret:                'secret',
  ConfigMap:             'configmap',
};

const graph = computed(() => map?.graph.value);
const columns = computed(() => COLUMNS.map((column) => ({ column, nodes: (graph.value?.nodes ?? []).filter((n) => n.column === column) })).filter((c) => c.nodes.length));

const linkFor = (node: MapNode) => (TYPES[node.kind] && node.state !== 'missing' && route?.params?.cluster ? {
  name:   'c-cluster-product-resource-namespace-id',
  params: {
    cluster: route.params.cluster, product: 'explorer', resource: TYPES[node.kind], namespace: props.namespace, id: node.name
  },
} : undefined);

const badgeColor = (node: MapNode) => colorForState(node.state ?? '', node.error, node.transitioning).replace('text-', 'bg-');

// Edges are drawn over the columns from each node's measured position.
const frame = ref<HTMLElement>();
const elements = new Map<string, Element>();
const paths = ref<string[]>([]);

function setElement(key: string, el: unknown) {
  if (el instanceof Element) {
    elements.set(key, el);
  } else {
    elements.delete(key);
  }
}

function measure() {
  const box = frame.value?.getBoundingClientRect();

  if (!box) {
    return;
  }
  paths.value = (graph.value?.edges ?? []).flatMap(({ from, to }) => {
    const a = elements.get(from)?.getBoundingClientRect();
    const b = elements.get(to)?.getBoundingClientRect();

    if (!a || !b) {
      return [];
    }
    const x1 = a.right - box.left;
    const y1 = a.top + a.height / 2 - box.top;
    const x2 = b.left - box.left;
    const y2 = b.top + b.height / 2 - box.top;
    const dx = Math.max(16, (x2 - x1) / 2);

    return [`M${ x1 },${ y1 } C${ x1 + dx },${ y1 } ${ x2 - dx },${ y2 } ${ x2 },${ y2 }`];
  });
}

let observer: ResizeObserver | undefined;

onMounted(() => {
  if (typeof ResizeObserver !== 'undefined' && frame.value) {
    observer = new ResizeObserver(() => measure());
    observer.observe(frame.value);
  }
});
onBeforeUnmount(() => observer?.disconnect());
watch(graph, async() => {
  await nextTick();
  measure();
});

const nameOf = (key: string) => graph.value?.nodes.find((n) => n.key === key);
const connections = computed(() => (graph.value?.edges ?? []).map(({ from, to }) => `${ nameOf(from)?.kind } ${ nameOf(from)?.name } → ${ nameOf(to)?.kind } ${ nameOf(to)?.name }`));
</script>

<template>
  <figure
    class="a2ui-resource-map"
    :style="flexStyle(undefined, undefined, weight)"
    data-testid="a2ui-resource-map"
  >
    <figcaption
      v-if="title"
      class="caption"
    >
      {{ title }}
    </figcaption>
    <p
      v-if="!map"
      class="note"
    >
      {{ t('a2uiDemo.map.unavailable', {}, true) }}
    </p>
    <p
      v-else-if="map.error.value"
      class="note"
    >
      {{ map.error.value }}
    </p>
    <p
      v-else-if="!graph"
      class="note"
    >
      {{ t('a2uiDemo.map.loading', {}, true) }}
    </p>
    <div
      v-else
      ref="frame"
      class="frame"
    >
      <svg
        class="edges"
        aria-hidden="true"
      >
        <path
          v-for="(d, index) in paths"
          :key="index"
          :d="d"
        />
      </svg>
      <section
        v-for="col in columns"
        :key="col.column"
        class="column"
        :aria-label="t(`a2uiDemo.map.column.${ col.column }`)"
      >
        <h4 class="column-title">
          {{ t(`a2uiDemo.map.column.${ col.column }`) }}
        </h4>
        <ul>
          <li
            v-for="node in col.nodes"
            :key="node.key"
            :ref="(el) => setElement(node.key, el)"
            class="node"
            :class="{ error: node.error }"
          >
            <span class="kind">{{ node.kind }}</span>
            <router-link
              v-if="linkFor(node)"
              :to="linkFor(node)"
              class="name"
            >
              {{ node.name }}
            </router-link>
            <span
              v-else
              class="name"
            >{{ node.name }}</span>
            <div class="meta">
              <BadgeState
                v-if="node.state"
                :color="badgeColor(node)"
                :label="node.state === 'missing' ? t('a2uiDemo.map.missing') : node.state"
              />
              <span
                v-if="node.detail"
                class="detail"
              >{{ node.detail }}</span>
            </div>
          </li>
        </ul>
      </section>
      <ul class="sr-only">
        <li
          v-for="(line, index) in connections"
          :key="index"
        >
          {{ line }}
        </li>
      </ul>
    </div>
  </figure>
</template>

<style lang="scss" scoped>
.a2ui-resource-map {
  margin: 0;
  overflow-x: auto;
}

.caption,
.note,
.kind,
.column-title,
.detail {
  color: var(--muted);
}

.note {
  margin: 0;
}

.frame {
  position: relative;
  display: grid;
  grid-auto-flow: column;
  // Columns shrink to fit the answer's width; long names wrap instead of scrolling sideways.
  grid-auto-columns: minmax(0, 1fr);
  gap: 24px;
  padding: 4px 0;
}

.edges {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;

  path {
    fill: none;
    stroke: var(--border);
    stroke-width: 1.5px;
  }
}

.column {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: center;
}

.column-title {
  margin: 0 0 8px;
  font-size: 12px;
  font-weight: normal;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

ul {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.node {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--body-bg);

  &.error {
    border-color: var(--error);
  }
}

.kind {
  font-size: 11px;
}

// Kinds like PersistentVolumeClaim and Ingress hosts are long single words; wrap them in narrow columns.
.name,
.kind,
.detail {
  min-width: 0;
  overflow-wrap: anywhere;
}

.meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
</style>
