<script setup lang="ts">
import { computed } from 'vue';
import { useStore } from 'vuex';
import { useI18n } from '@shell/composables/useI18n';
import { flexStyle } from '../a2ui-vue/basic/layout';
import { useVolume } from './live-volume';

// A meter of how full a PVC is, read by the host from the kubelet. A host-path volume reports the
// node's disk, and says so, rather than passing that off as the volume's own size (gap log A66).
const props = defineProps<{
  namespace?: string;
  claim?: string;
  title?: string;
  weight?: number;
}>();

const { t } = useI18n(useStore());
const volume = useVolume()?.({ namespace: props.namespace ?? '', claim: props.claim ?? '' });

const WARNING = 0.8;
const CRITICAL = 0.9;

const reading = computed(() => volume?.reading.value);
const ratio = computed(() => (reading.value && reading.value.capacityBytes > 0 ? Math.min(1, reading.value.usedBytes / reading.value.capacityBytes) : 0));
const level = computed(() => (ratio.value >= CRITICAL ? 'critical' : ratio.value >= WARNING ? 'warning' : 'ok'));

function bytes(value: number) {
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let n = value;
  let i = 0;

  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }

  return `${ n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1) } ${ units[i] }`;
}

const label = computed(() => props.title || t('a2uiDemo.volume.label', { claim: props.claim }, true));
const valueText = computed(() => (reading.value ? t('a2uiDemo.volume.value', {
  used: bytes(reading.value.usedBytes), capacity: bytes(reading.value.capacityBytes), percent: Math.round(ratio.value * 100)
}, true) : ''));
</script>

<template>
  <figure
    class="a2ui-volume"
    :style="flexStyle(undefined, undefined, weight)"
    data-testid="a2ui-volume"
  >
    <figcaption class="label">
      {{ label }}
    </figcaption>
    <p
      v-if="!volume"
      class="note"
    >
      {{ t('a2uiDemo.volume.unavailable', {}, true) }}
    </p>
    <p
      v-else-if="volume.error.value"
      class="note"
    >
      {{ volume.error.value === 'notMounted' ? t('a2uiDemo.volume.notMounted', {}, true) : volume.error.value }}
    </p>
    <template v-else-if="reading">
      <p class="value">
        {{ valueText }}
        <span
          v-if="level !== 'ok'"
          class="status"
        >{{ t(`a2uiDemo.volume.${ level }`) }}</span>
      </p>
      <div
        class="track"
        role="meter"
        :aria-label="label"
        aria-valuemin="0"
        :aria-valuemax="reading.capacityBytes"
        :aria-valuenow="reading.usedBytes"
        :aria-valuetext="valueText"
      >
        <div
          class="fill"
          :class="level"
          :style="{ width: `${ ratio * 100 }%` }"
        />
      </div>
      <p
        v-if="reading.scope === 'node'"
        class="note"
      >
        {{ t('a2uiDemo.volume.nodeDisk', {}, true) }}
      </p>
    </template>
    <p
      v-else
      class="note"
    >
      {{ t('a2uiDemo.volume.loading') }}
    </p>
  </figure>
</template>

<style lang="scss" scoped>
.a2ui-volume {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 180px;
  margin: 0;
}

.label,
.note {
  color: var(--muted);
}

.note {
  margin: 0;
  font-size: 12px;
}

.value {
  margin: 0;
  font-weight: 600;
  color: var(--body-text);
}

.status {
  margin-left: 6px;
  font-weight: normal;
}

.track {
  height: 8px;
  overflow: hidden;
  border-radius: 4px;
  background: color-mix(in srgb, var(--primary) 18%, transparent);
}

.fill {
  height: 100%;
  border-radius: 4px;
  background: var(--primary);

  &.warning {
    background: var(--warning);
  }

  &.critical {
    background: var(--error);
  }
}
</style>
