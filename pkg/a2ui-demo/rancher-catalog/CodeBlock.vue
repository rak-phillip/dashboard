<script setup lang="ts">
import { computed } from 'vue';
import { RcCodeMirror } from '@components/RcCodeMirror';

const props = defineProps<{
  title?: string;
  content?: string;
  language?: string;
}>();

// Logs and other text render without highlighting.
const isHighlighted = (value?: string): value is 'yaml' | 'json' => value === 'yaml' || value === 'json';
const language = computed(() => (isHighlighted(props.language) ? props.language : undefined));
</script>

<template>
  <figure class="a2ui-code-block">
    <figcaption v-if="title">
      {{ title }}
    </figcaption>
    <div class="code">
      <RcCodeMirror
        :model-value="content ?? ''"
        :language="language"
        read-only
        line-numbers
        line-wrapping
        :fold-gutter="false"
        :keymap-indicator="false"
      />
    </div>
  </figure>
</template>

<style lang="scss" scoped>
.a2ui-code-block {
  margin: 0;

  figcaption {
    margin-bottom: 4px;
    color: var(--muted);
  }

  .code {
    max-height: 320px;
    overflow: auto;
  }
}
</style>
