<script setup lang="ts">
import { computed } from 'vue';
import { parseSimpleMarkdown } from './markdown';

const props = defineProps<{
  text?: string;
  variant?: string;
}>();

const blocks = computed(() => parseSimpleMarkdown(props.text ?? ''));
</script>

<template>
  <div
    class="a2ui-text"
    :class="`a2ui-text-${ variant ?? 'body' }`"
  >
    <component
      :is="block.tag"
      v-for="(block, index) in blocks"
      :key="index"
    >
      <template
        v-for="(segment, segmentIndex) in block.segments"
        :key="segmentIndex"
      >
        <strong v-if="segment.strong">{{ segment.text }}</strong>
        <code v-else-if="segment.code">{{ segment.text }}</code>
        <template v-else>
          {{ segment.text }}
        </template>
      </template>
    </component>
  </div>
</template>

<style lang="scss" scoped>
.a2ui-text > * {
  margin: 0;
}

.a2ui-text-caption {
  font-size: 0.85em;
  opacity: 0.8;
}
</style>
