<script setup lang="ts">
import { computed } from 'vue';
import A2uiNode from '../A2uiNode';
import { childNodes } from '../node-props';
import { flexStyle } from './layout';

const props = defineProps<{
  children?: unknown;
  direction?: string;
  align?: string;
  weight?: number;
}>();

const nodes = computed(() => childNodes(props.children));
</script>

<template>
  <ul
    class="a2ui-list"
    :class="{ horizontal: direction === 'horizontal' }"
    :style="flexStyle(undefined, align, weight)"
  >
    <li
      v-for="child in nodes"
      :key="child.id"
    >
      <A2uiNode :node="child" />
    </li>
  </ul>
</template>

<style lang="scss" scoped>
.a2ui-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;

  &.horizontal {
    flex-direction: row;
  }
}
</style>
