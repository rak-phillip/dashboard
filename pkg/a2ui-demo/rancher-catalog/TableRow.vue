<script setup lang="ts">
import { computed } from 'vue';
import { A2uiNode, childNodes } from '../a2ui-vue';

// One row of a DataTable. Inside a ChildList template, cells and action contexts bind to the
// item with relative paths, so a row's buttons act on that row.
// Vue casts a missing Boolean prop to false; showActions left out must mean shown.
const props = withDefaults(defineProps<{
  cells?: unknown[];
  highlight?: boolean;
  showActions?: boolean;
  actions?: unknown;
}>(), { showActions: undefined });

// A template row is the same component for every item, so a row hides its buttons by data.
const nodes = computed(() => (props.showActions === false ? [] : childNodes(props.actions)));
const text = (cell: unknown) => (cell === undefined || cell === null ? '' : String(cell));
</script>

<template>
  <tr
    class="a2ui-table-row"
    :class="{ highlight }"
  >
    <td
      v-for="(cell, index) in cells ?? []"
      :key="index"
    >
      {{ text(cell) }}
    </td>
    <td class="actions">
      <div
        v-if="nodes.length"
        class="buttons"
      >
        <A2uiNode
          v-for="node in nodes"
          :key="node.id"
          :node="node"
        />
      </div>
    </td>
  </tr>
</template>

<style lang="scss" scoped>
td {
  padding: 8px 10px;
  vertical-align: top;
  border-bottom: 1px solid var(--sortable-table-top-divider, var(--border));
  overflow-wrap: anywhere;
}

.highlight td {
  background: var(--sortable-table-selected-bg, var(--warning-banner-bg));
}

.highlight td:first-child {
  box-shadow: inset 3px 0 0 var(--warning);
}

.actions {
  width: 1%;
  white-space: nowrap;
}

.buttons {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
}
</style>
