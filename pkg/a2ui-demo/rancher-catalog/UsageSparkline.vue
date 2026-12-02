<script setup lang="ts">
import { computed, ref } from 'vue';
import { useStore } from 'vuex';
import { useI18n } from '@shell/composables/useI18n';
import { flexStyle } from '../a2ui-vue/basic/layout';
import { useUsage, type UsageMetric } from './live-usage';

// A stat tile with a trend: the current total CPU or memory of a workload's pods, sampled by the
// host from metrics.k8s.io since the view opened. Numbers never come from the model (gap log A65).
const props = defineProps<{
  kind?: string;
  namespace?: string;
  name?: string;
  metric?: string;
  title?: string;
  weight?: number;
}>();

const { t } = useI18n(useStore());
const metric: UsageMetric = props.metric === 'cpu' ? 'cpu' : 'memory';
const usage = useUsage()?.({
  kind: props.kind ?? 'Deployment', namespace: props.namespace ?? '', name: props.name ?? '', metric
});

const W = 240;
const H = 48;
const PAD = 3;

const samples = computed(() => usage?.samples.value ?? []);
const reference = computed(() => usage?.limit.value ?? usage?.request.value);
const referenceLabel = computed(() => (usage?.limit.value !== undefined ? 'limit' : usage?.request.value !== undefined ? 'request' : undefined));

function format(value: number | undefined) {
  if (value === undefined) {
    return '—';
  }
  if (metric === 'cpu') {
    return value < 1 ? `${ Math.round(value * 1000) }m` : `${ value.toFixed(2) } ${ t('a2uiDemo.usage.cores') }`;
  }
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let n = value;
  let i = 0;

  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }

  return `${ n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1) } ${ units[i] }`;
}

const time = (ms: number) => new Date(ms).toLocaleTimeString([], {
  hour: '2-digit', minute: '2-digit', second: '2-digit'
});

// The scale starts at zero and reaches the limit (or request), so the line shows headroom.
const top = computed(() => Math.max(...samples.value.map((s) => s.value), reference.value ?? 0) * 1.1 || 1);
const x = (i: number) => (samples.value.length < 2 ? W : PAD + (i * (W - PAD * 2)) / (samples.value.length - 1));
const y = (v: number) => H - PAD - (v / top.value) * (H - PAD * 2);
const path = computed(() => samples.value.map((s, i) => `${ i ? 'L' : 'M' }${ x(i).toFixed(1) },${ y(s.value).toFixed(1) }`).join(' '));
const referenceY = computed(() => (reference.value === undefined ? undefined : y(reference.value)));

const current = computed(() => samples.value.at(-1)?.value);
const active = ref<number>();
const shown = computed(() => (active.value === undefined ? undefined : samples.value[active.value]));

function pointAt(event: PointerEvent) {
  if (!(event.currentTarget instanceof Element) || !samples.value.length) {
    return;
  }
  const box = event.currentTarget.getBoundingClientRect();
  const ratio = (event.clientX - box.left) / box.width;

  active.value = Math.max(0, Math.min(samples.value.length - 1, Math.round(ratio * (samples.value.length - 1))));
}

function step(delta: number) {
  if (samples.value.length) {
    active.value = Math.max(0, Math.min(samples.value.length - 1, (active.value ?? samples.value.length - 1) + delta));
  }
}

const label = computed(() => props.title || t(`a2uiDemo.usage.${ metric }`));
const summary = computed(() => (samples.value.length ? t('a2uiDemo.usage.summary', {
  label: label.value, from: format(samples.value[0].value), to: format(current.value), count: samples.value.length
}, true) : label.value));
</script>

<template>
  <figure
    class="a2ui-usage"
    :style="flexStyle(undefined, undefined, weight)"
    data-testid="a2ui-usage"
  >
    <figcaption class="label">
      {{ label }}
    </figcaption>
    <p
      v-if="!usage"
      class="note"
    >
      {{ t('a2uiDemo.usage.unavailable', {}, true) }}
    </p>
    <p
      v-else-if="usage.error.value"
      class="note"
    >
      {{ usage.error.value }}
    </p>
    <template v-else>
      <p class="value">
        {{ format(current) }}
        <span
          v-if="reference !== undefined"
          class="of"
        >{{ t(`a2uiDemo.usage.of.${ referenceLabel }`, { value: format(reference) }, true) }}</span>
      </p>
      <div
        v-if="samples.length >= 2"
        class="plot"
      >
        <svg
          :viewBox="`0 0 ${ W } ${ H }`"
          preserveAspectRatio="none"
          role="img"
          tabindex="0"
          :aria-label="summary"
          @pointermove="pointAt"
          @pointerleave="active = undefined"
          @keydown.left.prevent="step(-1)"
          @keydown.right.prevent="step(1)"
          @blur="active = undefined"
        >
          <line
            v-if="referenceY !== undefined"
            class="reference"
            x1="0"
            :x2="W"
            :y1="referenceY"
            :y2="referenceY"
          />
          <path
            class="line"
            :d="path"
          />
          <template v-if="active !== undefined && shown">
            <line
              class="crosshair"
              :x1="x(active)"
              :x2="x(active)"
              y1="0"
              :y2="H"
            />
          </template>
        </svg>
        <!-- An HTML dot, so the stretched viewBox can't squash it into an ellipse. -->
        <span
          v-if="active !== undefined && shown"
          class="marker"
          :style="{ left: `${ (x(active) / W) * 100 }%`, top: `${ (y(shown.value) / H) * 100 }%` }"
        />
        <div
          v-if="shown"
          class="tooltip"
          role="status"
        >
          {{ time(shown.time) }} · {{ format(shown.value) }}
        </div>
      </div>
      <p
        v-else
        class="note"
      >
        {{ t('a2uiDemo.usage.collecting', {}, true) }}
      </p>
      <p class="note">
        {{ t('a2uiDemo.usage.footnote', { pods: usage.pods.value }, true) }}
      </p>
      <table class="sr-only">
        <caption>{{ summary }}</caption>
        <tr
          v-for="(sample, index) in samples"
          :key="index"
        >
          <td>{{ time(sample.time) }}</td>
          <td>{{ format(sample.value) }}</td>
        </tr>
      </table>
    </template>
  </figure>
</template>

<style lang="scss" scoped>
.a2ui-usage {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 180px;
  margin: 0;
}

.label,
.note,
.of {
  color: var(--muted);
}

.note {
  margin: 0;
  font-size: 12px;
}

.value {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
  color: var(--body-text);

  .of {
    font-size: 13px;
    font-weight: normal;
  }
}

.plot {
  position: relative;
}

svg {
  display: block;
  width: 100%;
  height: 48px;
  overflow: visible;
  cursor: crosshair;

  &:focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
  }
}

.line {
  fill: none;
  stroke: var(--primary);
  stroke-width: 2px;
  stroke-linejoin: round;
  stroke-linecap: round;
  vector-effect: non-scaling-stroke;
}

.reference {
  stroke: var(--muted);
  stroke-width: 1px;
  stroke-dasharray: 4 3;
  vector-effect: non-scaling-stroke;
}

.crosshair {
  stroke: var(--border);
  stroke-width: 1px;
  vector-effect: non-scaling-stroke;
}

.marker {
  position: absolute;
  width: 8px;
  height: 8px;
  margin: -4px 0 0 -4px;
  background: var(--primary);
  border-radius: 50%;
  box-shadow: 0 0 0 2px var(--body-bg);
  pointer-events: none;
}

.tooltip {
  position: absolute;
  top: -28px;
  right: 0;
  padding: 2px 8px;
  font-size: 12px;
  white-space: nowrap;
  color: var(--body-text);
  background: var(--body-bg);
  border: 1px solid var(--border);
  border-radius: 4px;
  pointer-events: none;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
</style>
