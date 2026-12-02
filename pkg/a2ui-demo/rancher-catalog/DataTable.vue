<script setup lang="ts">
import { computed } from 'vue';
import { useStore } from 'vuex';
import { useI18n } from '@shell/composables/useI18n';
import { A2uiNode, childNodes } from '../a2ui-vue';
import { flexStyle } from '../a2ui-vue/basic/layout';

// Rows are TableRow components, usually one per item of a data model list (a ChildList template),
// so each row's actions resolve against its own item. Dashboard's SortableTable takes rows as data
// and can't host composed rows, so this is a plain table with Dashboard's table colors (gap log A62).
const props = defineProps<{
  title?: string;
  columns?: string[];
  /** Shown instead of the table when there are no rows. */
  emptyText?: string;
  children?: unknown;
  weight?: number;
}>();

const { t } = useI18n(useStore());
const nodes = computed(() => childNodes(props.children));
</script>

<template>
  <figure
    class="a2ui-data-table"
    :style="flexStyle(undefined, undefined, weight)"
  >
    <figcaption
      v-if="title"
      class="caption"
    >
      {{ title }}
    </figcaption>
    <p
      v-if="!nodes.length"
      class="empty"
    >
      {{ emptyText }}
    </p>
    <table v-else>
      <thead>
        <tr>
          <th
            v-for="(column, index) in columns ?? []"
            :key="index"
            scope="col"
          >
            {{ column }}
          </th>
          <th class="actions">
            <span class="sr-only">{{ t('a2uiDemo.table.actions') }}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        <A2uiNode
          v-for="node in nodes"
          :key="node.id"
          :node="node"
        />
      </tbody>
    </table>
  </figure>
</template>

<style lang="scss" scoped>
.a2ui-data-table {
  margin: 0;
  overflow-x: auto;
}

.caption {
  margin-bottom: 8px;
  color: var(--muted);
}

.empty {
  margin: 0;
  color: var(--muted);
}

table {
  width: 100%;
  border-collapse: collapse;
  background: var(--sortable-table-bg, var(--body-bg));
}

th {
  padding: 8px 10px;
  text-align: left;
  font-weight: normal;
  color: var(--body-text);
  background: var(--sortable-table-header-bg);
  border-bottom: 1px solid var(--sortable-table-top-divider, var(--border));
  white-space: nowrap;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
</style>
