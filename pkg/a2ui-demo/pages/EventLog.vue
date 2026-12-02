<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import { useStore } from 'vuex';
import { useI18n } from '@shell/composables/useI18n';
import type { LogEntry } from './types';
import { parseSimpleMarkdown } from '../a2ui-vue/basic/markdown';
import MarkdownBlocks from '../a2ui-vue/basic/MarkdownBlocks.vue';

const props = defineProps<{
  entries: LogEntry[];
}>();

const { t } = useI18n(useStore());
const list = ref<HTMLElement>();

watch(() => props.entries.length, async() => {
  await nextTick();
  list.value?.scrollTo?.({ top: list.value.scrollHeight });
});
</script>

<template>
  <section
    v-if="entries.length"
    class="event-log"
  >
    <h2>{{ t('a2uiDemo.page.log') }}</h2>
    <ol
      ref="list"
      data-testid="a2ui-demo-log"
    >
      <li
        v-for="(entry, index) in entries"
        :key="index"
        :class="entry.kind"
      >
        <details v-if="entry.details?.length">
          <summary>
            <span class="kind">{{ entry.kind }}</span> {{ entry.summary }}
          </summary>
          <pre
            v-for="(detail, detailIndex) in entry.details"
            :key="detailIndex"
          >{{ detail }}</pre>
        </details>
        <div
          v-else-if="entry.kind === 'model'"
          class="model-note"
        >
          <span class="kind">{{ entry.kind }}</span>
          <MarkdownBlocks :blocks="parseSimpleMarkdown(entry.summary)" />
        </div>
        <template v-else>
          <span class="kind">{{ entry.kind }}</span> {{ entry.summary }}
        </template>
      </li>
    </ol>
  </section>
</template>

<style lang="scss" scoped>
ol {
  max-height: 70vh;
  overflow: auto;
  padding: 0;
  list-style: none;
  font-family: monospace;
  font-size: 12px;
}

li {
  margin-bottom: 6px;
  overflow-wrap: anywhere;
}

// The model's notes are Markdown; render them like agent Text, never as HTML.
.model-note {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

summary {
  cursor: pointer;
}

pre {
  margin: 4px 0 0 16px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.kind {
  font-weight: bold;
  text-transform: uppercase;
}

.error {
  color: var(--error);
}
</style>
