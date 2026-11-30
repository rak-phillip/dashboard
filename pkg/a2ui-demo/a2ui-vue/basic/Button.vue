<script setup lang="ts">
import { computed } from 'vue';
import A2uiNode from '../A2uiNode';
import { childNodes } from '../node-props';

const props = withDefaults(defineProps<{
  child?: unknown;
  variant?: string;
  action?:() => void | Promise<void>;
  isValid?: boolean;
}>(), { isValid: undefined });

const nodes = computed(() => childNodes(props.child));
</script>

<template>
  <button
    type="button"
    class="a2ui-button"
    :class="`a2ui-button-${ variant ?? 'default' }`"
    :disabled="isValid === false"
    @click="action?.()"
  >
    <A2uiNode
      v-for="node in nodes"
      :key="node.id"
      :node="node"
    />
  </button>
</template>

<style lang="scss" scoped>
.a2ui-button-primary {
  font-weight: bold;
}

.a2ui-button-borderless {
  border: none;
  background: none;
}
</style>
