<script setup lang="ts">
import type { InlineSegment, TextBlock } from './markdown';

defineProps<{
  blocks: TextBlock[];
}>();

const lines = (block: TextBlock): InlineSegment[][] => block.items ?? [];
</script>

<template>
  <template
    v-for="(block, index) in blocks"
    :key="index"
  >
    <ul v-if="block.tag === 'ul'">
      <li
        v-for="(item, itemIndex) in lines(block)"
        :key="itemIndex"
      >
        <template
          v-for="(segment, segmentIndex) in item"
          :key="segmentIndex"
        >
          <strong v-if="segment.strong">{{ segment.text }}</strong>
          <code v-else-if="segment.code">{{ segment.text }}</code>
          <template v-else>
            {{ segment.text }}
          </template>
        </template>
      </li>
    </ul>
    <component
      :is="block.tag"
      v-else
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
  </template>
</template>

<style lang="scss" scoped>
p,
ul,
h2,
h3,
h4,
h5,
h6 {
  margin: 0;
}

ul {
  padding-left: 1.25em;
}
</style>
