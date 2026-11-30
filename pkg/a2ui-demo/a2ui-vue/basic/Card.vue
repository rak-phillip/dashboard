<script setup lang="ts">
import { computed } from 'vue';
import A2uiNode from '../A2uiNode';
import { childNodes } from '../node-props';
import { flexStyle } from './layout';

const props = defineProps<{
  child?: unknown;
  weight?: number;
}>();

const nodes = computed(() => childNodes(props.child));
</script>

<template>
  <section
    class="a2ui-card"
    :style="flexStyle(undefined, undefined, weight)"
  >
    <A2uiNode
      v-for="node in nodes"
      :key="node.id"
      :node="node"
    />
  </section>
</template>

<style lang="scss" scoped>
.a2ui-card {
  border: 1px solid currentColor;
  border-radius: 4px;
  padding: 12px;
}
</style>
