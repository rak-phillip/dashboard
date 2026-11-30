<script setup lang="ts">
import { computed } from 'vue';
import A2uiNode from '../A2uiNode';
import { childNodes } from '../node-props';
import { flexStyle } from './layout';

const props = defineProps<{
  children?: unknown;
  justify?: string;
  align?: string;
  weight?: number;
}>();

const nodes = computed(() => childNodes(props.children));
</script>

<template>
  <div
    class="a2ui-row"
    :style="flexStyle(justify, align, weight)"
  >
    <A2uiNode
      v-for="child in nodes"
      :key="child.id"
      :node="child"
    />
  </div>
</template>

<style lang="scss" scoped>
.a2ui-row {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: 8px;
}
</style>
