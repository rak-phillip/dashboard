<script setup lang="ts">
import { computed } from 'vue';
import { parseSimpleMarkdown } from './markdown';
import MarkdownBlocks from './MarkdownBlocks.vue';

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
    <MarkdownBlocks :blocks="blocks" />
  </div>
</template>

<style lang="scss" scoped>
.a2ui-text-caption {
  font-size: 0.85em;
  opacity: 0.8;
}
</style>
